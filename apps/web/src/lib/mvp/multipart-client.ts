'use client';

import {
  MULTIPART_PART_PLAIN_BYTES,
  MULTIPART_PART_WIRE_BYTES,
  type FeedItemRecord,
} from './constants.ts';
import {
  buildItemFieldAad,
  decryptFileFrameV2,
  deriveFileKey,
  encryptFileFrameV2,
  encryptString,
  type DecryptedItemMeta,
} from './crypto.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';

const IDB_NAME = 'lyga-multipart-resume';
const IDB_STORE = 'uploads';
const URL_BATCH_SIZE = 50;
const URL_PREFETCH_THRESHOLD = 8;
const PREFETCH_ENCRYPT_AHEAD = 2;
const PAUSED_URL_REFRESH_MS = 4 * 60 * 1000;
const MAX_PART_ATTEMPTS = 4;
const MAX_BACKGROUND_RETRIES = 20;
const FINGERPRINT_SAMPLE_BYTES = 64 * 1024;

export type UploadPauseReason = 'background' | 'offline';

export function resolveUploadConcurrency(overrides?: {
  saveData?: boolean;
  effectiveType?: string;
  isTouchMobile?: boolean;
}): number {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        })
      : undefined;
  const saveData = overrides?.saveData ?? nav?.connection?.saveData ?? false;
  const effectiveType = overrides?.effectiveType ?? nav?.connection?.effectiveType;
  if (saveData || effectiveType === '2g' || effectiveType === 'slow-2g') {
    return 2;
  }
  const isTouchMobile =
    overrides?.isTouchMobile ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches);
  return isTouchMobile ? 2 : 6;
}

function isHiddenOrOffline(): UploadPauseReason | null {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 'background';
  return null;
}

function waitUntilVisibleAndOnline(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || !isHiddenOrOffline()) {
      resolve();
      return;
    }
    const check = () => {
      if (signal?.aborted || !isHiddenOrOffline()) {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', check);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', check);
      }
      signal?.removeEventListener('abort', check);
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', check);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', check);
    }
    signal?.addEventListener('abort', check, { once: true });
  });
}

interface ResumeRecord {
  fingerprint: string;
  blobKey: string;
  uploadId: string;
  partsDone: number[];
  updatedAt: number;
}

export async function fileFingerprint(workspaceId: string, file: File): Promise<string> {
  // Hash first + last 64 KiB instead of relying on file.lastModified:
  // iOS Safari assigns a fresh lastModified on each Photos export, while a content
  // sample prevents silently splicing parts from two different same-name/same-size files.
  let sampleHash = '';
  try {
    const headLen = Math.min(file.size, FINGERPRINT_SAMPLE_BYTES);
    const tailStart = Math.max(headLen, file.size - FINGERPRINT_SAMPLE_BYTES);
    const headBuf = new Uint8Array(await file.slice(0, headLen).arrayBuffer());
    const tailBuf =
      tailStart < file.size
        ? new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer())
        : new Uint8Array(0);
    const combined = new Uint8Array(headBuf.byteLength + tailBuf.byteLength);
    combined.set(headBuf, 0);
    combined.set(tailBuf, headBuf.byteLength);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
    sampleHash = Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    sampleHash = String(file.lastModified);
  }
  return `${workspaceId}::${MULTIPART_PART_PLAIN_BYTES}::${file.name}::${file.size}::${sampleHash}`;
}

function openResumeDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'fingerprint' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getResumeRecord(fingerprint: string): Promise<ResumeRecord | null> {
  const db = await openResumeDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fingerprint);
      req.onsuccess = () => resolve((req.result as ResumeRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function putResumeRecord(record: ResumeRecord): Promise<void> {
  const db = await openResumeDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteResumeRecord(fingerprint: string): Promise<void> {
  const db = await openResumeDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(fingerprint);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface PutPartResult {
  ok: boolean;
  status: number;
  networkError: boolean;
  backgroundInterrupted: boolean;
}

function reportMultipartFailure(details: {
  partNumber: number;
  totalChunks: number;
  attempts: number;
  lastStatus: number;
  lastNetworkError: boolean;
  urlHost: string | null;
  fileSizeBytes: number;
}) {
  if (typeof window === 'undefined') return;
  const online = typeof navigator !== 'undefined' ? navigator.onLine : undefined;
  const visibilityState =
    typeof document !== 'undefined' ? document.visibilityState : undefined;
  void import('@sentry/nextjs')
    .then((Sentry) => {
      Sentry.captureMessage('Multipart upload part failed', {
        level: 'error',
        tags: {
          component: 'multipart-upload',
          http_status: String(details.lastStatus),
          network_error: String(details.lastNetworkError),
        },
        extra: {
          ...details,
          online,
          visibilityState,
        },
      });
    })
    .catch(() => undefined);
}

function putPartWithXhr(
  url: string,
  body: Uint8Array,
  onProgress: (loaded: number) => void,
  signal: AbortSignal | undefined,
  activeXhrs: Set<XMLHttpRequest>
): Promise<PutPartResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ ok: false, status: 0, networkError: false, backgroundInterrupted: false });
      return;
    }

    const xhr = new XMLHttpRequest();
    activeXhrs.add(xhr);

    let sawBackgroundOrOffline = isHiddenOrOffline() !== null;
    const onVisibilityOrOffline = () => {
      if (isHiddenOrOffline() !== null) {
        sawBackgroundOrOffline = true;
      }
    };
    const onAbort = () => {
      xhr.abort();
    };
    const cleanup = () => {
      activeXhrs.delete(xhr);
      signal?.removeEventListener('abort', onAbort);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityOrOffline);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('offline', onVisibilityOrOffline);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityOrOffline);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', onVisibilityOrOffline);
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(ev.loaded);
      }
    };
    xhr.onload = () => {
      const ok = xhr.status >= 200 && xhr.status < 300;
      const status = xhr.status;
      cleanup();
      resolve({
        ok,
        status,
        networkError: false,
        // Real HTTP responses (e.g. 400/403/500) are server rejections, not background socket kills.
        backgroundInterrupted: false,
      });
    };
    xhr.onerror = () => {
      cleanup();
      resolve({
        ok: false,
        status: xhr.status || 0,
        networkError: true,
        backgroundInterrupted: sawBackgroundOrOffline || isHiddenOrOffline() !== null,
      });
    };
    xhr.onabort = () => {
      cleanup();
      resolve({
        ok: false,
        status: 0,
        networkError: false,
        backgroundInterrupted:
          !signal?.aborted && (sawBackgroundOrOffline || isHiddenOrOffline() !== null),
      });
    };

    try {
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      const payload: BlobPart =
        body.buffer instanceof ArrayBuffer &&
        body.byteOffset === 0 &&
        body.byteLength === body.buffer.byteLength
          ? body.buffer
          : (body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer);
      xhr.send(new Blob([payload], { type: 'application/octet-stream' }));
    } catch {
      cleanup();
      resolve({
        ok: false,
        status: 0,
        networkError: true,
        backgroundInterrupted: sawBackgroundOrOffline || isHiddenOrOffline() !== null,
      });
    }
  });
}

export interface MultipartUploadCallbacks {
  onProgress: (pct: number) => void;
  onPauseChange?: (paused: UploadPauseReason | null) => void;
  signal?: AbortSignal;
}

export async function uploadFileMultipart(
  workspaceId: string,
  file: File,
  cryptoKey: CryptoKey,
  hkdfKey: CryptoKey,
  meta: DecryptedItemMeta,
  kind: 'media' | 'file',
  callbacks: MultipartUploadCallbacks
): Promise<
  | { ok: true; item: FeedItemRecord }
  | { ok: false; cancelled?: boolean; error: string; code?: string }
> {
  const totalChunks = Math.max(1, Math.ceil(file.size / MULTIPART_PART_PLAIN_BYTES));
  const fingerprint = await fileFingerprint(workspaceId, file);
  const v2Meta: DecryptedItemMeta = {
    ...meta,
    formatVersion: 2,
    totalChunks,
  };
  const encryptedMeta = await encryptString(
    cryptoKey,
    JSON.stringify(v2Meta),
    buildItemFieldAad(workspaceId, 'meta')
  );

  let blobKey = '';
  let uploadId = '';
  const urlCache = new Map<number, string>();
  const completedParts = new Set<number>();

  // Try resuming an existing upload if present in IndexedDB
  const existing = await getResumeRecord(fingerprint);
  if (existing) {
    try {
      const nextToSign = Array.from({ length: totalChunks }, (_, i) => i + 1)
        .filter((n) => !existing.partsDone.includes(n))
        .slice(0, URL_BATCH_SIZE);
      const reconcileRes = await fetch('/api/mvp/upload-multipart/parts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blobKey: existing.blobKey,
          uploadId: existing.uploadId,
          partNumbers: nextToSign,
          includeUploadedParts: true,
        }),
      });
      if (reconcileRes.ok) {
        const data = (await reconcileRes.json()) as {
          urls: Array<{ partNumber: number; url: string }>;
          uploadedParts: number[];
        };
        blobKey = existing.blobKey;
        uploadId = existing.uploadId;
        for (const p of data.uploadedParts) {
          completedParts.add(p);
        }
        for (const u of data.urls) {
          urlCache.set(u.partNumber, u.url);
        }
      } else {
        await deleteResumeRecord(fingerprint);
      }
    } catch {
      await deleteResumeRecord(fingerprint);
    }
  }

  if (!uploadId) {
    const initRes = await fetch('/api/mvp/upload-multipart/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sizeBytes: file.size,
        totalParts: totalChunks,
      }),
    });

    if (!initRes.ok) {
      const err = (await initRes.json().catch(() => null)) as {
        error?: string;
        code?: string;
      } | null;
      return {
        ok: false,
        error: err?.error ?? 'Unable to start multipart upload.',
        ...(typeof err?.code === 'string' ? { code: err.code } : {}),
      };
    }

    const initData = (await initRes.json()) as {
      blobKey: string;
      uploadId: string;
      urls: Array<{ partNumber: number; url: string }>;
    };
    blobKey = initData.blobKey;
    uploadId = initData.uploadId;
    for (const u of initData.urls) {
      urlCache.set(u.partNumber, u.url);
    }
    await putResumeRecord({
      fingerprint,
      blobKey,
      uploadId,
      partsDone: [],
      updatedAt: Date.now(),
    });
  }

  const fileKey = await deriveFileKey(hkdfKey, blobKey);
  const pendingParts = Array.from({ length: totalChunks }, (_, i) => i + 1).filter(
    (n) => !completedParts.has(n)
  );

  const inFlightBytes = new Map<number, number>();
  let completedPlainBytes = Array.from(completedParts).reduce((sum, partNum) => {
    const start = (partNum - 1) * MULTIPART_PART_PLAIN_BYTES;
    const end = Math.min(file.size, partNum * MULTIPART_PART_PLAIN_BYTES);
    return sum + Math.max(0, end - start);
  }, 0);

  const reportProgress = () => {
    let activeBytes = 0;
    for (const loaded of inFlightBytes.values()) {
      activeBytes += loaded;
    }
    const pct = Math.min(
      95,
      Math.max(1, Math.round(((completedPlainBytes + activeBytes) / file.size) * 95))
    );
    callbacks.onProgress(pct);
  };
  reportProgress();

  // Keep screen awake during active upload on mobile/supported browsers
  interface WakeLockSentinelLike {
    release: () => Promise<void>;
    addEventListener?: (type: string, listener: () => void) => void;
  }
  let wakeLock: WakeLockSentinelLike | null = null;
  let uploadFinished = false;
  const acquireWakeLock = async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && !wakeLock && !uploadFinished) {
        const sentinel = await nav.wakeLock.request('screen');
        if (uploadFinished) {
          await sentinel.release().catch(() => undefined);
          return;
        }
        sentinel.addEventListener?.('release', () => {
          if (wakeLock === sentinel) wakeLock = null;
        });
        wakeLock = sentinel;
      }
    } catch {
      // Wake Lock is optional
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      void acquireWakeLock();
    }
  };
  await acquireWakeLock();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }

  const activeXhrs = new Set<XMLHttpRequest>();
  let urlFetchLock: Promise<void> = Promise.resolve();
  let urlPrefetchInFlight = false;

  const fetchUrlBatch = async (fromPartNumber: number): Promise<void> => {
    const batch = pendingParts
      .filter((n) => n >= fromPartNumber && !completedParts.has(n) && !urlCache.has(n))
      .slice(0, URL_BATCH_SIZE);
    if (!batch.includes(fromPartNumber) && !completedParts.has(fromPartNumber) && !urlCache.has(fromPartNumber)) {
      batch.unshift(fromPartNumber);
    }
    if (batch.length === 0) return;
    try {
      const res = await fetch('/api/mvp/upload-multipart/parts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: callbacks.signal,
        body: JSON.stringify({
          blobKey,
          uploadId,
          partNumbers: batch.slice(0, URL_BATCH_SIZE),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        urls: Array<{ partNumber: number; url: string }>;
      };
      for (const u of data.urls) {
        urlCache.set(u.partNumber, u.url);
      }
    } catch {
      // Leave cache empty so runWorker's backoff loop retries
    }
  };

  const getPartUrl = async (partNumber: number): Promise<string | null> => {
    const cached = urlCache.get(partNumber);
    if (cached) return cached;

    const task = urlFetchLock.then(async () => {
      if (urlCache.has(partNumber)) return;
      await fetchUrlBatch(partNumber);
    });
    urlFetchLock = task.catch(() => undefined);
    await urlFetchLock;
    return urlCache.get(partNumber) ?? null;
  };

  const maybePrefetchUrls = (fromIdx: number) => {
    if (urlPrefetchInFlight || failedError || callbacks.signal?.aborted) return;
    let remainingCached = 0;
    let firstUncached: number | undefined;
    for (let i = fromIdx; i < pendingParts.length; i++) {
      const n = pendingParts[i];
      if (completedParts.has(n)) continue;
      if (urlCache.has(n)) {
        remainingCached += 1;
        if (remainingCached > URL_PREFETCH_THRESHOLD) return;
      } else if (firstUncached === undefined) {
        firstUncached = n;
      }
    }
    if (firstUncached === undefined) return;
    const targetPart = firstUncached;
    urlPrefetchInFlight = true;
    const task = urlFetchLock
      .then(() => fetchUrlBatch(targetPart))
      .finally(() => {
        urlPrefetchInFlight = false;
      });
    urlFetchLock = task.catch(() => undefined);
  };

  const preparedFrames = new Map<number, Promise<Uint8Array>>();
  const preparePartFrame = (partNumber: number): Promise<Uint8Array> => {
    const existing = preparedFrames.get(partNumber);
    if (existing) return existing;
    const chunkIndex = partNumber - 1;
    const start = chunkIndex * MULTIPART_PART_PLAIN_BYTES;
    const end = Math.min(file.size, start + MULTIPART_PART_PLAIN_BYTES);
    const promise = file
      .slice(start, end)
      .arrayBuffer()
      .then((plainBuf) => encryptFileFrameV2(fileKey, plainBuf, chunkIndex, totalChunks));
    preparedFrames.set(partNumber, promise);
    return promise;
  };

  const warmNextFrames = (fromIdx: number) => {
    if (failedError || callbacks.signal?.aborted) return;
    const endIdx = Math.min(pendingParts.length, fromIdx + PREFETCH_ENCRYPT_AHEAD);
    for (let i = fromIdx; i < endIdx; i++) {
      void preparePartFrame(pendingParts[i]).catch(() => undefined);
    }
  };

  let activePauseReason: UploadPauseReason | null = null;
  let pausedWorkers = 0;
  const pauseUntilReady = async (reason: UploadPauseReason) => {
    pausedWorkers += 1;
    if (activePauseReason !== reason) {
      activePauseReason = reason;
      callbacks.onPauseChange?.(reason);
    }
    const pausedAt = Date.now();
    try {
      await waitUntilVisibleAndOnline(callbacks.signal);
    } finally {
      pausedWorkers = Math.max(0, pausedWorkers - 1);
      if (pausedWorkers === 0 && activePauseReason !== null) {
        activePauseReason = null;
        callbacks.onPauseChange?.(null);
      }
    }
    if (Date.now() - pausedAt > PAUSED_URL_REFRESH_MS) {
      urlCache.clear();
    }
  };

  let nextIdx = 0;
  let failedError: string | null = null;
  const concurrency = Math.min(
    Math.max(1, pendingParts.length),
    resolveUploadConcurrency()
  );

  const runWorker = async () => {
    while (!failedError && !callbacks.signal?.aborted) {
      const idx = nextIdx++;
      if (idx >= pendingParts.length) return;
      const partNumber = pendingParts[idx];
      const chunkIndex = partNumber - 1;
      const start = chunkIndex * MULTIPART_PART_PLAIN_BYTES;
      const end = Math.min(file.size, start + MULTIPART_PART_PLAIN_BYTES);

      warmNextFrames(idx + 1);
      maybePrefetchUrls(idx + 1);

      const frame = await preparePartFrame(partNumber);
      preparedFrames.delete(partNumber);

      let uploaded = false;
      let attempt = 0;
      let backgroundRetries = 0;
      let lastStatus = 0;
      let lastNetworkError = false;
      let lastUrlHost: string | null = null;
      while (attempt < MAX_PART_ATTEMPTS && !callbacks.signal?.aborted) {
        const prePauseReason = isHiddenOrOffline();
        if (prePauseReason) {
          await pauseUntilReady(prePauseReason);
          continue;
        }

        const url = await getPartUrl(partNumber);
        if (!url) {
          const postUrlPause = isHiddenOrOffline();
          if (postUrlPause && !callbacks.signal?.aborted) {
            await pauseUntilReady(postUrlPause);
            continue;
          }
          lastStatus = 0;
          lastNetworkError = true;
          attempt += 1;
          if (!callbacks.signal?.aborted && attempt < MAX_PART_ATTEMPTS) {
            await sleep(500 * 2 ** (attempt - 1));
          }
          continue;
        }

        try {
          lastUrlHost = new URL(url, 'https://localhost').host;
        } catch {
          lastUrlHost = null;
        }

        inFlightBytes.set(partNumber, 0);
        const putRes = await putPartWithXhr(
          url,
          frame,
          (loaded) => {
            inFlightBytes.set(partNumber, Math.min(end - start, loaded));
            reportProgress();
          },
          callbacks.signal,
          activeXhrs
        );
        if (putRes.ok) {
          uploaded = true;
          break;
        }

        lastStatus = putRes.status;
        lastNetworkError = putRes.networkError;
        urlCache.delete(partNumber);
        const postFailPause = isHiddenOrOffline();
        if (postFailPause && !callbacks.signal?.aborted) {
          await pauseUntilReady(postFailPause);
          continue;
        }
        // iOS Safari often freezes JS while backgrounded and fires XHR onerror right after
        // visibilityState returns to 'visible'. Retry with a short delay without burning
        // normal attempts, bounded by MAX_BACKGROUND_RETRIES.
        if (
          putRes.backgroundInterrupted &&
          backgroundRetries < MAX_BACKGROUND_RETRIES &&
          !callbacks.signal?.aborted
        ) {
          backgroundRetries += 1;
          await sleep(300);
          continue;
        }

        attempt += 1;
        if (!callbacks.signal?.aborted && attempt < MAX_PART_ATTEMPTS) {
          const jitter = Math.floor(Math.random() * 250);
          await sleep(500 * 2 ** (attempt - 1) + jitter);
        }
      }

      inFlightBytes.delete(partNumber);
      if (!uploaded) {
        if (!callbacks.signal?.aborted && !failedError) {
          reportMultipartFailure({
            partNumber,
            totalChunks,
            attempts: attempt,
            lastStatus,
            lastNetworkError,
            urlHost: lastUrlHost,
            fileSizeBytes: file.size,
          });
          failedError = `Failed to upload part ${partNumber} of ${totalChunks}.`;
        }
        return;
      }

      completedParts.add(partNumber);
      completedPlainBytes += end - start;
      reportProgress();
      void putResumeRecord({
        fingerprint,
        blobKey,
        uploadId,
        partsDone: Array.from(completedParts),
        updatedAt: Date.now(),
      });
    }
  };

  try {
    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

    if (callbacks.signal?.aborted) {
      for (const xhr of activeXhrs) {
        xhr.abort();
      }
      await fetch('/api/mvp/upload-multipart/abort', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blobKey, uploadId }),
      }).catch(() => undefined);
      await deleteResumeRecord(fingerprint);
      return { ok: false, cancelled: true, error: 'Upload cancelled.' };
    }

    if (failedError) {
      return { ok: false, error: failedError };
    }

    callbacks.onProgress(96);
    const completeRes = await fetch('/api/mvp/upload-multipart/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blobKey,
        uploadId,
        kind,
        encryptedMeta,
        chunkCount: totalChunks,
      }),
    });

    if (!completeRes.ok) {
      const err = (await completeRes.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: err?.error ?? 'Failed to finalize upload.' };
    }

    const payload = (await completeRes.json()) as { item: FeedItemRecord };
    await deleteResumeRecord(fingerprint);
    callbacks.onProgress(100);
    return { ok: true, item: payload.item };
  } finally {
    uploadFinished = true;
    preparedFrames.clear();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (wakeLock) {
      await (wakeLock as WakeLockSentinelLike).release().catch(() => undefined);
      wakeLock = null;
    }
  }
}

export async function downloadV2Streamed(
  hkdfKey: CryptoKey | null,
  item: DecryptedFeedItem,
  options?: {
    saveToDisk?: boolean;
    writableStream?: {
      write: (data: Uint8Array) => Promise<void>;
      close: () => Promise<void>;
      abort: () => Promise<void>;
    };
    onProgress?: (pct: number) => void;
    overrideFileKey?: CryptoKey;
    resolveDownloadUrl?: (refresh?: boolean) => Promise<string>;
    streamRegistration?: { registerSwStream: () => Promise<string | null> };
    signal?: AbortSignal;
  }
): Promise<{ streamedToDisk: true } | { streamedToDisk: false; blob: Blob }> {
  if (!item.raw.blob_key) {
    throw new Error('Missing blob key.');
  }
  const overrideFileKey = options?.overrideFileKey;
  if (!overrideFileKey && !hkdfKey) {
    throw new Error('Missing decryption key.');
  }

  const canPickFile =
    !options?.writableStream &&
    Boolean(options?.saveToDisk) &&
    typeof window !== 'undefined' &&
    'showSaveFilePicker' in window;

  let writable: {
    write: (data: Uint8Array) => Promise<void>;
    close: () => Promise<void>;
    abort: () => Promise<void>;
  } | null = options?.writableStream ?? null;

  if (!writable && canPickFile) {
    const picker = (
      window as unknown as {
        showSaveFilePicker: (opts?: { suggestedName?: string }) => Promise<{
          createWritable: () => Promise<{
            write: (data: Uint8Array) => Promise<void>;
            close: () => Promise<void>;
            abort: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;

    const handle = await picker({
      suggestedName: item.meta.fileName || 'lyga-download',
    });
    writable = await handle.createWritable();
  } else if (!writable && options?.saveToDisk && typeof document !== 'undefined') {
    try {
      let swUrl: string | null = null;
      if (options.streamRegistration) {
        swUrl = await options.streamRegistration.registerSwStream();
      } else if (hkdfKey) {
        const { registerV2DownloadStream } = await import('./sw-preview-client.ts');
        swUrl = await registerV2DownloadStream(item, hkdfKey);
      }
      if (swUrl) {
        const a = document.createElement('a');
        a.href = swUrl;
        a.download = item.meta.fileName || item.meta.title || 'lyga-download';
        document.body.appendChild(a);
        a.click();
        window.setTimeout(() => a.remove(), 1000);
        options?.onProgress?.(100);
        return { streamedToDisk: true };
      }
    } catch {
      // Fall through to in-memory chunk download if SW attachment stream cannot start
    }
  }

  try {
    const resolveDownloadUrl =
      options?.resolveDownloadUrl ??
      (async () => {
        const urlRes = await fetch(`/api/mvp/download-url?id=${encodeURIComponent(item.raw.id)}`);
        if (!urlRes.ok) {
          throw new Error('Unable to get download URL.');
        }
        const payload = (await urlRes.json()) as { downloadUrl: string };
        return payload.downloadUrl;
      });

    let downloadUrl = await resolveDownloadUrl(false);
    let refreshPromise: Promise<string> | null = null;
    const refreshDownloadUrl = async (staleUrl: string): Promise<string> => {
      if (downloadUrl !== staleUrl) {
        return downloadUrl;
      }
      if (!refreshPromise) {
        refreshPromise = resolveDownloadUrl(true)
          .then((fresh) => {
            downloadUrl = fresh;
            return fresh;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }
      return refreshPromise;
    };

    const fileKey = overrideFileKey ?? (await deriveFileKey(hkdfKey!, item.raw.blob_key));
    const totalChunks = item.meta.totalChunks ?? item.raw.chunk_count;

    const signal = options?.signal;
    const fetchChunkWithRetry = async (chunkIndex: number): Promise<Uint8Array> => {
      const start = chunkIndex * MULTIPART_PART_WIRE_BYTES;
      const end = (chunkIndex + 1) * MULTIPART_PART_WIRE_BYTES - 1;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (signal?.aborted) {
          throw new DOMException('Download aborted.', 'AbortError');
        }
        try {
          const urlUsed = downloadUrl;
          let res = await fetch(urlUsed, {
            headers: { Range: `bytes=${start}-${end}` },
            signal,
          });
          if (res.status === 401 || res.status === 403) {
            const freshUrl = await refreshDownloadUrl(urlUsed);
            res = await fetch(freshUrl, {
              headers: { Range: `bytes=${start}-${end}` },
              signal,
            });
          }
          if (res.status !== 206 && !(res.status === 200 && totalChunks === 1)) {
            throw new Error(`Failed to fetch chunk ${chunkIndex + 1}.`);
          }
          const frameBytes = new Uint8Array(await res.arrayBuffer());
          return await decryptFileFrameV2(fileKey, frameBytes, chunkIndex, totalChunks);
        } catch (err) {
          if (
            signal?.aborted ||
            (err instanceof DOMException && err.name === 'AbortError') ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            throw err;
          }
          if (attempt === 2) throw err;
          await sleep(500 * 2 ** attempt);
        }
      }
      throw new Error(`Failed to fetch chunk ${chunkIndex + 1}.`);
    };

    if (writable) {
      let downloadWakeLock: { release: () => Promise<void> } | null = null;
      if (typeof navigator !== 'undefined') {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          downloadWakeLock = await nav.wakeLock.request('screen').catch(() => null);
        }
      }
      try {
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
          const plain = await fetchChunkWithRetry(chunkIndex);
          await writable.write(plain);
          options?.onProgress?.(Math.round(((chunkIndex + 1) / totalChunks) * 100));
        }
        await writable.close();
        return { streamedToDisk: true };
      } finally {
        if (downloadWakeLock) {
          await downloadWakeLock.release().catch(() => undefined);
        }
      }
    }

    const parts = new Array<BlobPart>(totalChunks);
    let nextChunkIndex = 0;
    let completedChunks = 0;
    const downloadConcurrency = Math.min(3, Math.max(1, totalChunks));

    const runDownloadWorker = async (): Promise<void> => {
      while (true) {
        const chunkIndex = nextChunkIndex;
        nextChunkIndex += 1;
        if (chunkIndex >= totalChunks) break;
        const plain = await fetchChunkWithRetry(chunkIndex);
        parts[chunkIndex] =
          plain.buffer instanceof ArrayBuffer &&
            plain.byteOffset === 0 &&
            plain.byteLength === plain.buffer.byteLength
            ? plain.buffer
            : (plain as BlobPart);
        completedChunks += 1;
        options?.onProgress?.(Math.round((completedChunks / totalChunks) * 100));
      }
    };

    await Promise.all(Array.from({ length: downloadConcurrency }, () => runDownloadWorker()));

    return {
      streamedToDisk: false,
      blob: new Blob(parts, {
        type: item.meta.mimeType || 'application/octet-stream',
      }),
    };
  } catch (err) {
    if (writable) {
      await writable.abort().catch(() => undefined);
    }
    throw err;
  }
}
