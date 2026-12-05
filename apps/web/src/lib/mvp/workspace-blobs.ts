'use client';

import { decryptFileChunked } from './crypto.ts';
import {
  deduplicateZipPath,
  isHeicFile,
  isHeicItem,
  isRasterImageFile,
  isSafeImageThumbDataUrl,
  toJpegFileName,
  ZIP32_MAX_BYTES,
  type DecryptedFeedItem,
} from './feed-selectors.ts';
import { downloadV2Streamed } from './multipart-client.ts';
import { buildZipBlobAsync, sanitizeZipSegment, type ZipEntryInput } from './zip.ts';

const ZIP_FETCH_CONCURRENCY = 3;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function fetchDecryptedPlainBlob(
  cryptoKey: CryptoKey,
  item: DecryptedFeedItem,
  hkdfKey?: CryptoKey | null,
  options?: { resolveDownloadUrl?: (forceRefresh?: boolean) => Promise<string>; signal?: AbortSignal }
): Promise<Blob | null> {
  if (!item.raw.blob_key) return null;
  if (item.meta.formatVersion === 2 && hkdfKey) {
    const res = await downloadV2Streamed(hkdfKey, item, {
      saveToDisk: false,
      resolveDownloadUrl: options?.resolveDownloadUrl,
      signal: options?.signal,
    });
    return res.streamedToDisk ? null : res.blob;
  }
  let downloadUrl: string;
  if (options?.resolveDownloadUrl) {
    try {
      downloadUrl = await options.resolveDownloadUrl(false);
    } catch {
      return null;
    }
  } else {
    const urlRes = await fetch(`/api/mvp/download-url?id=${encodeURIComponent(item.raw.id)}`, {
      signal: options?.signal,
    });
    if (!urlRes.ok) return null;
    ({ downloadUrl } = (await urlRes.json()) as { downloadUrl: string });
  }
  const blobRes = await fetch(downloadUrl, { signal: options?.signal });
  if (!blobRes.ok) return null;
  const encBuf = await blobRes.arrayBuffer();
  return decryptFileChunked(
    cryptoKey,
    encBuf,
    item.meta.mimeType || 'application/octet-stream'
  );
}

const DEFAULT_JPEG_QUALITY = 0.92;
const HEIC_DECODE_TIMEOUT_MS = 25_000;
const MICRO_THUMB_MAX_EDGE = 256;

const MICRO_THUMB_ENCODINGS: ReadonlyArray<readonly ['image/webp' | 'image/jpeg', number]> = [
  ['image/webp', 0.68],
  ['image/webp', 0.52],
  ['image/jpeg', 0.68],
  ['image/jpeg', 0.52],
];

/**
 * Generates a small (< 24 KB) WebP/JPEG micro-thumbnail data URL using native browser decoding.
 * Supports all raster images (JPEG, PNG, WebP, GIF, AVIF, and HEIC on Safari/iOS) while
 * rejecting SVG and returning undefined without blocking if native decode fails.
 */
export async function generateImageMicroThumbDataUrl(
  file: Blob & { name?: string; type?: string }
): Promise<string | undefined> {
  if (!isRasterImageFile(file.name ?? '', file.type ?? '')) return undefined;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return undefined;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxDim = Math.max(bitmap.width, bitmap.height);
    if (maxDim <= 0) return undefined;
    const scale = maxDim > MICRO_THUMB_MAX_EDGE ? MICRO_THUMB_MAX_EDGE / maxDim : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(bitmap, 0, 0, width, height);

    for (const [mime, quality] of MICRO_THUMB_ENCODINGS) {
      const dataUrl = canvas.toDataURL(mime, quality);
      if (isSafeImageThumbDataUrl(dataUrl)) {
        return dataUrl;
      }
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    bitmap?.close();
  }
}

/**
 * Backwards-compatible wrapper for HEIC micro-thumbnail generation.
 */
export async function generateHeicMicroThumbDataUrl(
  file: Blob & { name?: string; type?: string }
): Promise<string | undefined> {
  if (!isHeicFile(file.name ?? '', file.type ?? '')) return undefined;
  return generateImageMicroThumbDataUrl(file);
}

export type HeicDecodePriority = 'high' | 'low';

interface QueuedHeicTask {
  getPriority: () => HeicDecodePriority;
  run: () => Promise<void>;
}

const queuedHeicTasks: QueuedHeicTask[] = [];
let heicDecodeActive = false;

function drainHeicQueue(): void {
  if (heicDecodeActive || queuedHeicTasks.length === 0) return;
  let nextIdx = queuedHeicTasks.findIndex((t) => t.getPriority() === 'high');
  if (nextIdx < 0) nextIdx = 0;
  const [next] = queuedHeicTasks.splice(nextIdx, 1);
  if (!next) return;
  heicDecodeActive = true;
  void next.run().finally(() => {
    heicDecodeActive = false;
    drainHeicQueue();
  });
}

function runHeicDecodeWithPriority<T>(
  priorityOrRef: HeicDecodePriority | { current: HeicDecodePriority },
  fn: () => Promise<T>
): Promise<T> {
  const getPriority =
    typeof priorityOrRef === 'string' ? () => priorityOrRef : () => priorityOrRef.current;
  return new Promise<T>((resolve, reject) => {
    queuedHeicTasks.push({
      getPriority,
      run: async () => {
        try {
          resolve(await fn());
        } catch (err) {
          reject(err);
        }
      },
    });
    drainHeicQueue();
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

class HeicWorkerDecodeError extends Error {}

let sharedHeicWorker: Worker | null = null;
let heicWorkerSeq = 0;

function resetHeicWorker(): void {
  if (sharedHeicWorker) {
    sharedHeicWorker.terminate();
    sharedHeicWorker = null;
  }
}

export async function decodeHeicInWorkerOrMainThread(
  blob: Blob,
  quality: number,
  timeoutMs: number,
  options?: {
    createWorker?: () => Worker;
    mainThreadFallback?: (input: Blob, q: number) => Promise<Blob>;
  }
): Promise<Blob> {
  if (typeof Worker !== 'undefined' || options?.createWorker) {
    try {
      const worker =
        options?.createWorker
          ? options.createWorker()
          : (sharedHeicWorker ??
            (sharedHeicWorker = new Worker(new URL('./heic-decode.worker.ts', import.meta.url))));
      const requestId = ++heicWorkerSeq;
      const inputBuffer = await blob.arrayBuffer();

      const workerPromise = new Promise<Blob>((resolve, reject) => {
        const onMessage = (
          event: MessageEvent<{ id: number; ok: boolean; buffer?: ArrayBuffer; error?: string }>
        ) => {
          if (event.data?.id !== requestId) return;
          cleanup();
          if (event.data.ok && event.data.buffer && event.data.buffer.byteLength > 0) {
            resolve(new Blob([event.data.buffer], { type: 'image/jpeg' }));
          } else {
            reject(new HeicWorkerDecodeError(event.data?.error || 'HEIC conversion failed.'));
          }
        };
        const onError = () => {
          cleanup();
          if (!options?.createWorker) resetHeicWorker();
          reject(new Error('HEIC worker error.'));
        };
        const cleanup = () => {
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onError);
        };
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onError);
        worker.postMessage(
          {
            id: requestId,
            buffer: inputBuffer,
            mimeType: blob.type || 'image/heic',
            quality,
          },
          [inputBuffer]
        );
      });

      return await withTimeout(workerPromise, timeoutMs, 'HEIC conversion timed out.');
    } catch (err) {
      if (err instanceof HeicWorkerDecodeError) {
        throw err;
      }
      if (err instanceof Error && /timed out/i.test(err.message)) {
        if (!options?.createWorker) resetHeicWorker();
        throw err;
      }
      if (!options?.createWorker) resetHeicWorker();
    }
  }

  if (options?.mainThreadFallback) {
    return withTimeout(
      options.mainThreadFallback(blob, quality),
      timeoutMs,
      'HEIC conversion timed out.'
    );
  }
  const { heicTo } = await import('heic-to/csp');
  return withTimeout(
    heicTo({
      blob,
      type: 'image/jpeg',
      quality,
    }),
    timeoutMs,
    'HEIC conversion timed out.'
  );
}

async function tryNativeImageToJpeg(blob: Blob, quality: number): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((out) => resolve(out), 'image/jpeg', quality)
    );
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

/**
 * Strictly converts a HEIC/HEIF blob to a JPEG blob (throws on failure).
 * Tries native browser decoding first (Safari/iOS), then falls back to Web Worker / `heic-to/csp`.
 */
export async function convertHeicBlobToJpeg(
  blob: Blob,
  quality: number = DEFAULT_JPEG_QUALITY,
  fallbackConverter?: (input: Blob, q: number) => Promise<Blob>,
  timeoutMs: number = HEIC_DECODE_TIMEOUT_MS,
  priority: HeicDecodePriority | { current: HeicDecodePriority } = 'high'
): Promise<Blob> {
  const nativeJpg = await tryNativeImageToJpeg(blob, quality);
  if (nativeJpg && nativeJpg.type === 'image/jpeg' && nativeJpg.size > 0) {
    return nativeJpg;
  }

  return runHeicDecodeWithPriority(priority, async () => {
    let result: Blob;
    if (fallbackConverter) {
      result = await withTimeout(
        fallbackConverter(blob, quality),
        timeoutMs,
        'HEIC conversion timed out.'
      );
    } else {
      result = await decodeHeicInWorkerOrMainThread(blob, quality, timeoutMs);
    }
    if (!(result instanceof Blob) || result.size === 0) {
      throw new Error('HEIC conversion produced an empty file.');
    }
    return result.type === 'image/jpeg' ? result : new Blob([result], { type: 'image/jpeg' });
  });
}

export async function convertHeicIfNeeded(
  blob: Blob,
  item: DecryptedFeedItem,
  options?: { priority?: HeicDecodePriority | { current: HeicDecodePriority } }
): Promise<Blob> {
  if (!isHeicFile(item.meta.fileName || item.meta.title, item.meta.mimeType)) {
    return blob;
  }
  try {
    return await convertHeicBlobToJpeg(
      blob,
      0.9,
      undefined,
      HEIC_DECODE_TIMEOUT_MS,
      options?.priority ?? 'high'
    );
  } catch {
    // Fall back to raw blob (works natively on Safari)
    return blob;
  }
}

export interface ExportZipOptions {
  convertHeicToJpg?: boolean;
  /** Optional seam for tests to supply decrypted item blobs without network/WebCrypto. */
  fetchPlainBlob?: (item: DecryptedFeedItem) => Promise<Blob | null>;
  /** Optional seam for tests to supply a HEIC -> JPG converter. */
  convertHeicBlob?: (blob: Blob) => Promise<Blob>;
  /** Optional seam for tests to inspect or capture the generated ZIP blob instead of triggering DOM download. */
  onZipReady?: (blob: Blob, fileName: string) => void;
}

export async function exportItemsToZip(
  cryptoKey: CryptoKey,
  items: DecryptedFeedItem[],
  hkdfKey?: CryptoKey | null,
  options: ExportZipOptions = {}
): Promise<{ ok: true } | { ok: false; error: string }> {
  const entries: ZipEntryInput[] = [];
  const notesLines: string[] = [];
  const linksLines: string[] = [];
  const enc = new TextEncoder();

  const fileItems = items.filter((item) => item.raw.kind === 'media' || item.raw.kind === 'file');
  const estimatedFileBytes = fileItems.reduce((sum, item) => sum + Number(item.raw.size_bytes || 0), 0);
  if (estimatedFileBytes > ZIP32_MAX_BYTES) {
    return {
      ok: false,
      error: 'Export exceeds 4 GB ZIP limit. Download large files individually.',
    };
  }

  const convertHeic = Boolean(options.convertHeicToJpg);
  const fetchBlob =
    options.fetchPlainBlob ??
    ((item: DecryptedFeedItem) => fetchDecryptedPlainBlob(cryptoKey, item, hkdfKey));
  const convertHeicBlob =
    options.convertHeicBlob ?? ((blob: Blob) => convertHeicBlobToJpeg(blob));

  const fileEntries = await mapWithConcurrency(
    fileItems,
    ZIP_FETCH_CONCURRENCY,
    async (item): Promise<ZipEntryInput | null> => {
      const plainBlob = await fetchBlob(item);
      if (!plainBlob) return null;

      let outputBlob = plainBlob;
      let rawFileName = item.meta.fileName || item.meta.title || `${item.raw.id}.bin`;

      if (convertHeic && isHeicItem(item)) {
        try {
          outputBlob = await convertHeicBlob(plainBlob);
          rawFileName = toJpegFileName(rawFileName);
        } catch {
          // Keep original HEIC if a single corrupt image fails to decode
        }
      }

      const buf = new Uint8Array(await outputBlob.arrayBuffer());
      const folder = item.raw.kind === 'media' ? 'Media' : 'Files';
      const sanitized = sanitizeZipSegment(rawFileName.replace(/\//g, '_'));
      const safeFileName =
        sanitized && sanitized !== '.' && sanitized !== '..'
          ? sanitized
          : `${item.raw.id}.bin`;
      return {
        name: `${folder}/${safeFileName}`,
        data: buf,
      };
    }
  );

  const usedPaths = new Set<string>();
  for (const entry of fileEntries) {
    if (!entry) continue;
    entries.push({
      ...entry,
      name: deduplicateZipPath(entry.name, usedPaths),
    });
  }
  for (const item of items) {
    if (item.raw.kind === 'media' || item.raw.kind === 'file') continue;
    const content = item.bodyText ?? item.meta.title;
    if (!content) continue;
    const line = `[${new Date(item.raw.created_at).toISOString()}] (${item.raw.kind})\n${content}\n`;
    if (item.raw.kind === 'link') {
      linksLines.push(line);
    } else {
      notesLines.push(line);
    }
  }

  if (notesLines.length > 0) {
    entries.push({
      name: 'Notes/lyga-notes.txt',
      data: enc.encode(notesLines.join('\n---\n\n')),
    });
  }

  if (linksLines.length > 0) {
    entries.push({
      name: 'Links/lyga-links.txt',
      data: enc.encode(linksLines.join('\n---\n\n')),
    });
  }

  if (entries.length === 0) {
    return { ok: false, error: 'No items could be decrypted for export.' };
  }

  let blob: Blob;
  try {
    blob = await buildZipBlobAsync(entries);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to build ZIP archive.',
    };
  }
  const fileName = `lyga-export-${new Date().toISOString().slice(0, 10)}.zip`;
  if (options.onZipReady) {
    options.onZipReady(blob, fileName);
    return { ok: true };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { ok: true };
}
