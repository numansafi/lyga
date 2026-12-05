'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { FeedItemRecord } from '@/lib/mvp/constants';
import type { DecryptedItemMeta } from '@/lib/mvp/crypto';
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import {
  getLinkPreviewInfo,
  getPreviewKind,
  getPreviewSizeLimit,
  isHeicFile,
  isSafeImageThumbDataUrl,
  sanitizePreviewBlobMime,
  type DecryptedFeedItem,
} from '@/lib/mvp/feed-selectors';
import {
  clearVideoStreams,
  registerVideoStream,
  unregisterVideoStream,
} from '@/lib/mvp/sw-preview-client';
import {
  createDownloadUrlBatchCache,
  type DownloadUrlBatchCache,
} from '@/lib/mvp/preview-download-batch';
import {
  deleteCachedPreviewBlob,
  getCachedPreviewBlob,
  putCachedPreviewBlob,
} from '@/lib/mvp/preview-blob-cache';
import {
  convertHeicIfNeeded,
  fetchDecryptedPlainBlob as fetchPlainBlobWithKey,
  type HeicDecodePriority,
} from '@/lib/mvp/workspace-blobs';

const MAX_CACHED_PREVIEW_URLS = 40;
const MAX_AUTO_THUMB_BYTES = 10 * 1024 * 1024;
const MAX_PREFETCH_IMAGE_BYTES = 20 * 1024 * 1024;
const HOVER_PREFETCH_DELAY_MS = 80;
const THUMB_CONCURRENCY = 3;

interface UseWorkspacePreviewArgs {
  workspaceId: string | null;
  items: DecryptedFeedItem[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  externalLinkPreviews: boolean;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
}

interface InFlightPreviewTask {
  promise: Promise<string | null>;
  taskController: AbortController;
  priorityRef: { current: HeicDecodePriority };
  waiters: number;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

const CONVERTED_HEIC_CACHE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function isConvertedHeicCacheMime(mime?: string | null): boolean {
  return CONVERTED_HEIC_CACHE_MIMES.has((mime || '').split(';')[0].trim().toLowerCase());
}

async function predecodeImageUrl(url: string): Promise<void> {
  if (typeof Image === 'undefined') return;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
  } catch {
    // Ignore decode hints (the visible <img> will still render)
  }
}

export function useWorkspacePreview({
  workspaceId,
  items,
  cryptoKey,
  hkdfKey,
  externalLinkPreviews,
  setErrorMsg,
}: UseWorkspacePreviewArgs) {
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [previewItem, setPreviewItem] = useState<DecryptedFeedItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUpgrading, setPreviewUpgrading] = useState(false);

  const previewUrlsRef = useRef<Record<string, string>>({});
  const previewLruRef = useRef<string[]>([]);
  const previewInFlightRef = useRef<Map<string, InFlightPreviewTask>>(new Map());
  const previewSeqRef = useRef(0);
  const activePreviewAbortRef = useRef<AbortController | null>(null);
  const hoverPrefetchTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const thumbQueueRef = useRef<DecryptedFeedItem[]>([]);
  const queuedThumbIdsRef = useRef<Set<string>>(new Set());
  const activeThumbWorkersRef = useRef(0);
  const thumbPumpScheduledRef = useRef(false);
  const downloadUrlBatchCacheRef = useRef<DownloadUrlBatchCache | null>(null);
  if (!downloadUrlBatchCacheRef.current) {
    downloadUrlBatchCacheRef.current = createDownloadUrlBatchCache();
  }
  const activeStreamIdRef = useRef<string | null>(null);
  const cryptoKeyRef = useRef<CryptoKey | null>(cryptoKey);
  cryptoKeyRef.current = cryptoKey;
  const workspaceIdRef = useRef<string | null>(workspaceId);
  workspaceIdRef.current = workspaceId;
  const unmountedRef = useRef(false);

  const touchPreviewLru = useCallback((itemId: string) => {
    const lru = previewLruRef.current.filter(
      (id) => id !== itemId && Boolean(previewUrlsRef.current[id]?.startsWith('blob:'))
    );
    lru.push(itemId);
    previewLruRef.current = lru;
  }, []);

  const cachePreviewBlobUrl = useCallback((itemId: string, objectUrl: string) => {
    const prevUrl = previewUrlsRef.current[itemId];
    if (prevUrl && prevUrl !== objectUrl && prevUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrl);
    }
    previewUrlsRef.current[itemId] = objectUrl;
    const lru = previewLruRef.current.filter(
      (id) => id !== itemId && Boolean(previewUrlsRef.current[id]?.startsWith('blob:'))
    );
    lru.push(itemId);

    const evictedIds: string[] = [];
    while (lru.length > MAX_CACHED_PREVIEW_URLS) {
      const evictIdx = lru.findIndex(
        (id) => id !== itemId && id !== activeStreamIdRef.current
      );
      if (evictIdx < 0) break;
      const [evictedId] = lru.splice(evictIdx, 1);
      const evictedUrl = previewUrlsRef.current[evictedId];
      if (evictedUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(evictedUrl);
      }
      delete previewUrlsRef.current[evictedId];
      evictedIds.push(evictedId);
    }
    previewLruRef.current = lru;

    setPreviewUrls((curr) => {
      const next = { ...curr, [itemId]: objectUrl };
      for (const evictedId of evictedIds) {
        delete next[evictedId];
      }
      return next;
    });
  }, []);

  const fetchDecryptedPlainBlob = useCallback(
    async (item: DecryptedFeedItem, signal?: AbortSignal): Promise<Blob | null> => {
      if (!cryptoKey) return null;
      const resolveDownloadUrl = (forceRefresh = false) =>
        downloadUrlBatchCacheRef.current!.resolve(item.raw.id, forceRefresh);
      if (item.meta.formatVersion === 2 && hkdfKey && item.raw.blob_key) {
        const res = await downloadV2Streamed(hkdfKey, item, {
          saveToDisk: false,
          resolveDownloadUrl,
          signal,
        });
        return res.streamedToDisk ? null : res.blob;
      }
      return fetchPlainBlobWithKey(cryptoKey, item, undefined, { resolveDownloadUrl, signal });
    },
    [cryptoKey, hkdfKey]
  );

  const getDecryptedBlobUrl = useCallback(
    async (
      item: DecryptedFeedItem,
      options?: { priority?: HeicDecodePriority; signal?: AbortSignal }
    ): Promise<string | null> => {
      const callerSignal = options?.signal;
      if (callerSignal?.aborted || unmountedRef.current) return null;
      if (!cryptoKey || !item.raw.blob_key) return null;

      const existing = previewUrlsRef.current[item.raw.id];
      if (existing && !existing.startsWith('data:')) {
        if (existing.startsWith('blob:')) {
          touchPreviewLru(item.raw.id);
        }
        return existing;
      }

      const priority = options?.priority ?? 'high';
      let entry = previewInFlightRef.current.get(item.raw.id);
      if (entry && entry.taskController.signal.aborted) {
        previewInFlightRef.current.delete(item.raw.id);
        entry = undefined;
      }

      if (entry) {
        if (priority === 'high') {
          entry.priorityRef.current = 'high';
        }
      } else {
        const pKind = getPreviewKind(item);
        const isHeic = isHeicFile(item.meta.fileName || item.meta.title, item.meta.mimeType);
        const wsId = workspaceIdRef.current;
        const capturedKey = cryptoKey;
        const blobKey = item.raw.blob_key;
        const taskController = new AbortController();
        const priorityRef: { current: HeicDecodePriority } = { current: priority };

        const isSessionStillValid = () =>
          !unmountedRef.current &&
          cryptoKeyRef.current === capturedKey &&
          workspaceIdRef.current === wsId &&
          !taskController.signal.aborted;

        const createdEntry: InFlightPreviewTask = {
          promise: Promise.resolve(null),
          taskController,
          priorityRef,
          waiters: 0,
        };
        createdEntry.promise = (async () => {
          try {
            if (!isSessionStillValid()) return null;

            if (pKind === 'image' && wsId) {
              const cachedBlob = await getCachedPreviewBlob(wsId, blobKey, capturedKey);
              if (!isSessionStillValid()) return null;
              if (cachedBlob && cachedBlob.size > 0) {
                if (isHeic && !isConvertedHeicCacheMime(cachedBlob.type)) {
                  void deleteCachedPreviewBlob(blobKey);
                } else {
                  const safeMime = sanitizePreviewBlobMime(
                    pKind,
                    cachedBlob.type || item.meta.mimeType
                  );
                  const safeBlob =
                    cachedBlob.type === safeMime
                      ? cachedBlob
                      : new Blob([cachedBlob], { type: safeMime });
                  const objectUrl = URL.createObjectURL(safeBlob);
                  if (previewUrlsRef.current[item.raw.id]?.startsWith('data:')) {
                    await predecodeImageUrl(objectUrl);
                  }
                  if (!isSessionStillValid()) {
                    URL.revokeObjectURL(objectUrl);
                    return null;
                  }
                  cachePreviewBlobUrl(item.raw.id, objectUrl);
                  return objectUrl;
                }
              }
            }

            const plainBlob = await fetchDecryptedPlainBlob(item, taskController.signal);
            if (!plainBlob || !isSessionStillValid()) return null;
            const displayBlob = await convertHeicIfNeeded(plainBlob, item, {
              priority: priorityRef,
            });
            if (!isSessionStillValid()) return null;

            const safeMime = sanitizePreviewBlobMime(
              pKind,
              displayBlob.type || item.meta.mimeType
            );
            const safeBlob =
              displayBlob.type === safeMime
                ? displayBlob
                : new Blob([displayBlob], { type: safeMime });
            if (
              pKind === 'image' &&
              wsId &&
              (!isHeic || isConvertedHeicCacheMime(safeBlob.type))
            ) {
              void putCachedPreviewBlob(wsId, blobKey, safeBlob, capturedKey);
            }

            const objectUrl = URL.createObjectURL(safeBlob);
            if (pKind === 'image' && previewUrlsRef.current[item.raw.id]?.startsWith('data:')) {
              await predecodeImageUrl(objectUrl);
            }
            if (!isSessionStillValid()) {
              URL.revokeObjectURL(objectUrl);
              return null;
            }
            cachePreviewBlobUrl(item.raw.id, objectUrl);
            return objectUrl;
          } catch (err) {
            if (isAbortError(err)) {
              return null;
            }
            return null;
          } finally {
            if (previewInFlightRef.current.get(item.raw.id) === createdEntry) {
              previewInFlightRef.current.delete(item.raw.id);
            }
          }
        })();
        entry = createdEntry;
        previewInFlightRef.current.set(item.raw.id, entry);
      }

      const targetEntry = entry;
      targetEntry.waiters += 1;
      let callerDetached = false;
      const onCallerAbort = () => {
        if (callerDetached) return;
        callerDetached = true;
        targetEntry.waiters = Math.max(0, targetEntry.waiters - 1);
        if (targetEntry.waiters === 0) {
          targetEntry.taskController.abort();
          if (previewInFlightRef.current.get(item.raw.id) === targetEntry) {
            previewInFlightRef.current.delete(item.raw.id);
          }
        }
      };

      if (callerSignal) {
        callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }

      try {
        const resultUrl = await targetEntry.promise;
        if (callerSignal?.aborted) return null;
        return resultUrl;
      } finally {
        if (callerSignal) {
          callerSignal.removeEventListener('abort', onCallerAbort);
        }
        if (!callerDetached) {
          targetEntry.waiters = Math.max(0, targetEntry.waiters - 1);
        }
      }
    },
    [cachePreviewBlobUrl, cryptoKey, fetchDecryptedPlainBlob, touchPreviewLru]
  );

  const getDecryptedBlobUrlRef = useRef(getDecryptedBlobUrl);
  getDecryptedBlobUrlRef.current = getDecryptedBlobUrl;

  const pumpThumbnailQueue = useCallback(() => {
    if (thumbQueueRef.current.length === 0) return;
    void (async () => {
      await downloadUrlBatchCacheRef.current!.prefetch(
        thumbQueueRef.current.map((item) => item.raw.id)
      );
      while (activeThumbWorkersRef.current < THUMB_CONCURRENCY && thumbQueueRef.current.length > 0) {
        activeThumbWorkersRef.current += 1;
        void (async () => {
          try {
            while (cryptoKeyRef.current && thumbQueueRef.current.length > 0) {
              const next = thumbQueueRef.current.shift();
              if (!next) break;
              queuedThumbIdsRef.current.delete(next.raw.id);
              if (!previewUrlsRef.current[next.raw.id]) {
                await getDecryptedBlobUrlRef.current(next, { priority: 'low' });
              }
            }
          } finally {
            activeThumbWorkersRef.current = Math.max(0, activeThumbWorkersRef.current - 1);
            if (cryptoKeyRef.current && thumbQueueRef.current.length > 0) {
              pumpThumbnailQueue();
            }
          }
        })();
      }
    })();
  }, []);

  const requestThumbnail = useCallback(
    (item: DecryptedFeedItem) => {
      if (!cryptoKeyRef.current || !item.raw.blob_key) return;
      if (getPreviewKind(item) !== 'image') return;
      if (item.raw.size_bytes > MAX_AUTO_THUMB_BYTES) return;
      if (previewUrlsRef.current[item.raw.id]) return;
      if (isSafeImageThumbDataUrl(item.meta.thumbDataUrl)) {
        const thumbUrl = item.meta.thumbDataUrl;
        previewUrlsRef.current[item.raw.id] = thumbUrl;
        setPreviewUrls((curr) => (curr[item.raw.id] ? curr : { ...curr, [item.raw.id]: thumbUrl }));
        return;
      }
      if (previewInFlightRef.current.has(item.raw.id)) return;
      if (queuedThumbIdsRef.current.has(item.raw.id)) return;
      queuedThumbIdsRef.current.add(item.raw.id);
      thumbQueueRef.current.push(item);
      if (!thumbPumpScheduledRef.current) {
        thumbPumpScheduledRef.current = true;
        queueMicrotask(() => {
          thumbPumpScheduledRef.current = false;
          if (cryptoKeyRef.current && thumbQueueRef.current.length > 0) {
            pumpThumbnailQueue();
          }
        });
      }
    },
    [pumpThumbnailQueue]
  );

  const cancelPrefetchPreview = useCallback((itemId: string) => {
    const timer = hoverPrefetchTimersRef.current.get(itemId);
    if (timer !== undefined) {
      clearTimeout(timer);
      hoverPrefetchTimersRef.current.delete(itemId);
    }
  }, []);

  const prefetchPreview = useCallback(
    (item: DecryptedFeedItem, options?: { immediate?: boolean }) => {
      if (!cryptoKeyRef.current || !item.raw.blob_key) return;
      if (getPreviewKind(item) !== 'image') return;
      if (item.raw.size_bytes > MAX_PREFETCH_IMAGE_BYTES) return;
      const existing = previewUrlsRef.current[item.raw.id];
      if (existing && !existing.startsWith('data:')) return;

      if (options?.immediate) {
        cancelPrefetchPreview(item.raw.id);
        void getDecryptedBlobUrlRef.current(item, { priority: 'high' });
        return;
      }

      if (previewInFlightRef.current.has(item.raw.id)) return;
      if (hoverPrefetchTimersRef.current.has(item.raw.id)) return;
      const timer = setTimeout(() => {
        hoverPrefetchTimersRef.current.delete(item.raw.id);
        if (!cryptoKeyRef.current) return;
        const curr = previewUrlsRef.current[item.raw.id];
        if ((curr && !curr.startsWith('data:')) || previewInFlightRef.current.has(item.raw.id)) {
          return;
        }
        void getDecryptedBlobUrlRef.current(item, { priority: 'low' });
      }, HOVER_PREFETCH_DELAY_MS);
      hoverPrefetchTimersRef.current.set(item.raw.id, timer);
    },
    [cancelPrefetchPreview]
  );

  const prefetchDownloadUrls = useCallback((itemIds: readonly string[]) => {
    if (!cryptoKeyRef.current || itemIds.length < 2) return;
    void downloadUrlBatchCacheRef.current!.prefetch(itemIds);
  }, []);

  const seedLocalPreview = useCallback(
    (rawItem: FeedItemRecord, file: File, meta: DecryptedItemMeta) => {
      const capturedKey = cryptoKeyRef.current;
      const wsId = workspaceIdRef.current;
      if (unmountedRef.current || !capturedKey || !rawItem.blob_key) return;
      const synthetic: DecryptedFeedItem = { raw: rawItem, meta, bodyText: null };
      if (getPreviewKind(synthetic) !== 'image') return;
      const blobKey = rawItem.blob_key;

      if (!isHeicFile(file.name, file.type)) {
        const safeMime = sanitizePreviewBlobMime('image', file.type || meta.mimeType);
        const safeBlob =
          file.type === safeMime ? file : new Blob([file], { type: safeMime });
        const objectUrl = URL.createObjectURL(safeBlob);
        cachePreviewBlobUrl(rawItem.id, objectUrl);
        if (wsId) {
          void putCachedPreviewBlob(wsId, blobKey, safeBlob, capturedKey);
        }
        return;
      }

      void (async () => {
        try {
          const displayBlob = await convertHeicIfNeeded(file, synthetic, { priority: 'low' });
          if (
            unmountedRef.current ||
            cryptoKeyRef.current !== capturedKey ||
            workspaceIdRef.current !== wsId
          ) {
            return;
          }
          if (displayBlob === file) return;
          const safeMime = sanitizePreviewBlobMime('image', displayBlob.type || meta.mimeType);
          const safeBlob =
            displayBlob.type === safeMime
              ? displayBlob
              : new Blob([displayBlob], { type: safeMime });
          if (wsId && isConvertedHeicCacheMime(safeBlob.type)) {
            void putCachedPreviewBlob(wsId, blobKey, safeBlob, capturedKey);
          }
          const existing = previewUrlsRef.current[rawItem.id];
          if (!existing || existing.startsWith('data:')) {
            const objectUrl = URL.createObjectURL(safeBlob);
            cachePreviewBlobUrl(rawItem.id, objectUrl);
          }
        } catch {
          // Ignore background seeding failure for HEIC
        }
      })();
    },
    [cachePreviewBlobUrl]
  );

  useEffect(() => {
    if (!cryptoKey) {
      thumbQueueRef.current = [];
      queuedThumbIdsRef.current.clear();
      for (const timer of hoverPrefetchTimersRef.current.values()) {
        clearTimeout(timer);
      }
      hoverPrefetchTimersRef.current.clear();
      for (const entry of previewInFlightRef.current.values()) {
        entry.taskController.abort();
      }
      previewInFlightRef.current.clear();
      downloadUrlBatchCacheRef.current?.clear();
    }
  }, [cryptoKey]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      thumbQueueRef.current = [];
      queuedThumbIdsRef.current.clear();
      activePreviewAbortRef.current?.abort();
      for (const entry of previewInFlightRef.current.values()) {
        entry.taskController.abort();
      }
      previewInFlightRef.current.clear();
      for (const timer of hoverPrefetchTimersRef.current.values()) {
        clearTimeout(timer);
      }
      hoverPrefetchTimersRef.current.clear();
      for (const url of Object.values(previewUrlsRef.current)) {
        if (url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      }
      previewLruRef.current = [];
      void clearVideoStreams();
    };
  }, []);

  useEffect(() => {
    if (!hkdfKey) {
      void clearVideoStreams();
    }
  }, [hkdfKey]);

  useEffect(() => {
    const prevId = activeStreamIdRef.current;
    const nextId = previewItem?.raw.id ?? null;
    if (prevId && prevId !== nextId) {
      if (previewUrlsRef.current[prevId]?.startsWith('/sw-preview/')) {
        delete previewUrlsRef.current[prevId];
        setPreviewUrls((curr) => {
          if (!curr[prevId]?.startsWith('/sw-preview/')) return curr;
          const next = { ...curr };
          delete next[prevId];
          return next;
        });
      }
      void unregisterVideoStream(prevId);
    }
    if (!nextId) {
      previewSeqRef.current += 1;
      activePreviewAbortRef.current?.abort();
      activePreviewAbortRef.current = null;
      setPreviewUpgrading(false);
    }
    activeStreamIdRef.current = nextId;
  }, [previewItem]);

  const previewableItems = useMemo(
    () =>
      items.filter((it) => {
        if (it.raw.kind === 'media' || it.raw.kind === 'file') {
          return getPreviewKind(it) !== null;
        }
        if (externalLinkPreviews && it.raw.kind === 'link' && it.bodyText) {
          return Boolean(getLinkPreviewInfo(it.bodyText)?.youtubeEmbedUrl);
        }
        return false;
      }),
    [externalLinkPreviews, items]
  );

  const previewableItemsRef = useRef(previewableItems);
  previewableItemsRef.current = previewableItems;

  const prewarmAdjacentImages = useCallback((centerItemId: string) => {
    const list = previewableItemsRef.current;
    if (list.length <= 1) return;
    const idx = list.findIndex((it) => it.raw.id === centerItemId);
    if (idx < 0) return;

    const neighborIndices = new Set<number>([
      (idx + 1) % list.length,
      (idx - 1 + list.length) % list.length,
    ]);
    for (const nIdx of neighborIndices) {
      if (nIdx === idx) continue;
      const neighbor = list[nIdx];
      if (!neighbor || !neighbor.raw.blob_key) continue;
      if (getPreviewKind(neighbor) !== 'image') continue;
      if (neighbor.raw.size_bytes > MAX_PREFETCH_IMAGE_BYTES) continue;
      const existing = previewUrlsRef.current[neighbor.raw.id];
      if (existing && !existing.startsWith('data:')) continue;
      if (previewInFlightRef.current.has(neighbor.raw.id)) continue;
      void getDecryptedBlobUrlRef.current(neighbor, { priority: 'low' });
    }
  }, []);

  const handlePreview = useCallback(
    async (item: DecryptedFeedItem) => {
      const seq = ++previewSeqRef.current;
      activePreviewAbortRef.current?.abort();
      const abortController = new AbortController();
      activePreviewAbortRef.current = abortController;

      setPreviewItem(item);
      setPreviewText(null);
      if (item.raw.kind === 'link') {
        setPreviewLoading(false);
        setPreviewUpgrading(false);
        return;
      }
      const pKind = getPreviewKind(item);
      if (pKind === 'video' && item.meta.formatVersion === 2 && hkdfKey && item.raw.blob_key) {
        setPreviewLoading(true);
        setPreviewUpgrading(false);
        try {
          const swUrl = await registerVideoStream(item, hkdfKey);
          if (seq !== previewSeqRef.current) {
            if (swUrl) void unregisterVideoStream(item.raw.id);
            return;
          }
          if (swUrl) {
            previewUrlsRef.current[item.raw.id] = swUrl;
            setPreviewUrls((curr) => ({ ...curr, [item.raw.id]: swUrl }));
            return;
          }
        } finally {
          if (seq === previewSeqRef.current) {
            setPreviewLoading(false);
          }
        }
      }

      const maxPreviewBytes = getPreviewSizeLimit(pKind);
      if (maxPreviewBytes !== null && item.raw.size_bytes > maxPreviewBytes) {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
          setPreviewUpgrading(false);
        }
        return;
      }
      const fastThumbUrl =
        pKind === 'image' && isSafeImageThumbDataUrl(item.meta.thumbDataUrl)
          ? item.meta.thumbDataUrl
          : null;
      if (fastThumbUrl && !previewUrlsRef.current[item.raw.id]) {
        previewUrlsRef.current[item.raw.id] = fastThumbUrl;
        setPreviewUrls((curr) =>
          curr[item.raw.id] ? curr : { ...curr, [item.raw.id]: fastThumbUrl }
        );
      }
      const existingUrl = previewUrlsRef.current[item.raw.id] ?? fastThumbUrl ?? null;
      const hasImmediatePreview = Boolean(existingUrl);
      const isDataThumbOnly = Boolean(
        pKind === 'image' && existingUrl && existingUrl.startsWith('data:')
      );
      setPreviewLoading(!hasImmediatePreview);
      setPreviewUpgrading(isDataThumbOnly);
      try {
        const url = await getDecryptedBlobUrl(item, {
          priority: 'high',
          signal: abortController.signal,
        });
        if (seq !== previewSeqRef.current) return;
        if (!url) {
          if (!abortController.signal.aborted) {
            setErrorMsg(
              isDataThumbOnly
                ? 'Unable to load full-resolution preview.'
                : 'Unable to decrypt file preview.'
            );
          }
          return;
        }
        if (pKind === 'text') {
          const txt = await (await fetch(url)).text();
          if (seq !== previewSeqRef.current) return;
          setPreviewText(
            txt.length > 50000
              ? `${txt.slice(0, 50000)}\n\n… (Preview truncated to first 50,000 characters. Use Save to view the full file.)`
              : txt
          );
        }
        if (pKind === 'image') {
          prewarmAdjacentImages(item.raw.id);
        }
      } catch (err) {
        if (seq === previewSeqRef.current && !isAbortError(err)) {
          setErrorMsg('Unable to load file preview.');
        }
      } finally {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
          setPreviewUpgrading(false);
          if (activePreviewAbortRef.current === abortController) {
            activePreviewAbortRef.current = null;
          }
        }
      }
    },
    [getDecryptedBlobUrl, hkdfKey, prewarmAdjacentImages, setErrorMsg]
  );

  const retryVideoStream = useCallback(
    async (item: DecryptedFeedItem) => {
      if (previewUrlsRef.current[item.raw.id]?.startsWith('/sw-preview/')) {
        delete previewUrlsRef.current[item.raw.id];
        setPreviewUrls((curr) => {
          if (!curr[item.raw.id]?.startsWith('/sw-preview/')) return curr;
          const next = { ...curr };
          delete next[item.raw.id];
          return next;
        });
      }
      await unregisterVideoStream(item.raw.id);
      await handlePreview(item);
    },
    [handlePreview]
  );

  const previewIndex = previewItem
    ? previewableItems.findIndex((it) => it.raw.id === previewItem.raw.id)
    : -1;

  const stepPreview = useCallback(
    (delta: -1 | 1) => {
      if (previewIndex < 0 || previewableItems.length <= 1) return;
      const nextIdx = (previewIndex + delta + previewableItems.length) % previewableItems.length;
      void handlePreview(previewableItems[nextIdx]);
    },
    [handlePreview, previewIndex, previewableItems]
  );

  return {
    previewUrls,
    setPreviewUrls,
    previewUrlsRef,
    previewItem,
    setPreviewItem,
    previewText,
    setPreviewText,
    previewLoading,
    previewUpgrading,
    fetchDecryptedPlainBlob,
    getDecryptedBlobUrl,
    requestThumbnail,
    prefetchPreview,
    cancelPrefetchPreview,
    prefetchDownloadUrls,
    seedLocalPreview,
    handlePreview,
    retryVideoStream,
    previewableItems,
    previewIndex,
    stepPreview,
  };
}
