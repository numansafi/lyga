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
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import {
  getLinkPreviewInfo,
  getPreviewKind,
  getPreviewSizeLimit,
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
  convertHeicIfNeeded,
  fetchDecryptedPlainBlob as fetchPlainBlobWithKey,
} from '@/lib/mvp/workspace-blobs';

const MAX_CACHED_PREVIEW_URLS = 40;
const MAX_AUTO_THUMB_BYTES = 10 * 1024 * 1024;
const THUMB_CONCURRENCY = 3;

interface UseWorkspacePreviewArgs {
  items: DecryptedFeedItem[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  externalLinkPreviews: boolean;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
}

export function useWorkspacePreview({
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

  const previewUrlsRef = useRef<Record<string, string>>({});
  const previewLruRef = useRef<string[]>([]);
  const previewInFlightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const previewSeqRef = useRef(0);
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

  const touchPreviewLru = useCallback((itemId: string) => {
    const lru = previewLruRef.current.filter(
      (id) => id !== itemId && Boolean(previewUrlsRef.current[id]?.startsWith('blob:'))
    );
    lru.push(itemId);
    previewLruRef.current = lru;
  }, []);

  const cachePreviewBlobUrl = useCallback(
    (itemId: string, objectUrl: string) => {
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
    },
    []
  );

  const fetchDecryptedPlainBlob = useCallback(
    async (item: DecryptedFeedItem): Promise<Blob | null> => {
      if (!cryptoKey) return null;
      const resolveDownloadUrl = (forceRefresh = false) =>
        downloadUrlBatchCacheRef.current!.resolve(item.raw.id, forceRefresh);
      if (item.meta.formatVersion === 2 && hkdfKey && item.raw.blob_key) {
        const res = await downloadV2Streamed(hkdfKey, item, {
          saveToDisk: false,
          resolveDownloadUrl,
        });
        return res.streamedToDisk ? null : res.blob;
      }
      return fetchPlainBlobWithKey(cryptoKey, item, undefined, { resolveDownloadUrl });
    },
    [cryptoKey, hkdfKey]
  );

  const getDecryptedBlobUrl = useCallback(
    async (item: DecryptedFeedItem): Promise<string | null> => {
      if (!cryptoKey || !item.raw.blob_key) return null;
      const existing = previewUrlsRef.current[item.raw.id];
      if (existing && !existing.startsWith('data:')) {
        if (existing.startsWith('blob:')) {
          touchPreviewLru(item.raw.id);
        }
        return existing;
      }

      const inflight = previewInFlightRef.current.get(item.raw.id);
      if (inflight) return inflight;

      const task = (async () => {
        try {
          const plainBlob = await fetchDecryptedPlainBlob(item);
          if (!plainBlob) return null;
          const displayBlob = await convertHeicIfNeeded(plainBlob, item);
          const safeMime = sanitizePreviewBlobMime(
            getPreviewKind(item),
            displayBlob.type || item.meta.mimeType
          );
          const safeBlob =
            displayBlob.type === safeMime
              ? displayBlob
              : new Blob([displayBlob], { type: safeMime });
          const objectUrl = URL.createObjectURL(safeBlob);
          cachePreviewBlobUrl(item.raw.id, objectUrl);
          return objectUrl;
        } catch {
          return null;
        } finally {
          previewInFlightRef.current.delete(item.raw.id);
        }
      })();

      previewInFlightRef.current.set(item.raw.id, task);
      return task;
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
                await getDecryptedBlobUrlRef.current(next);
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

  useEffect(() => {
    if (!cryptoKey) {
      thumbQueueRef.current = [];
      queuedThumbIdsRef.current.clear();
      downloadUrlBatchCacheRef.current?.clear();
    }
  }, [cryptoKey]);

  useEffect(() => {
    return () => {
      thumbQueueRef.current = [];
      queuedThumbIdsRef.current.clear();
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
    }
    activeStreamIdRef.current = nextId;
  }, [previewItem]);

  const handlePreview = useCallback(
    async (item: DecryptedFeedItem) => {
      const seq = ++previewSeqRef.current;
      setPreviewItem(item);
      setPreviewText(null);
      if (item.raw.kind === 'link') {
        setPreviewLoading(false);
        return;
      }
      const pKind = getPreviewKind(item);
      if (pKind === 'video' && item.meta.formatVersion === 2 && hkdfKey && item.raw.blob_key) {
        setPreviewLoading(true);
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
      const hasImmediatePreview = Boolean(
        previewUrlsRef.current[item.raw.id] || fastThumbUrl
      );
      setPreviewLoading(!hasImmediatePreview);
      try {
        const url = await getDecryptedBlobUrl(item);
        if (seq !== previewSeqRef.current) return;
        if (!url) {
          if (!hasImmediatePreview) {
            setErrorMsg('Unable to decrypt file preview.');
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
      } catch {
        if (seq === previewSeqRef.current) {
          setErrorMsg('Unable to load file preview.');
        }
      } finally {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
        }
      }
    },
    [getDecryptedBlobUrl, hkdfKey, setErrorMsg]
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
    fetchDecryptedPlainBlob,
    getDecryptedBlobUrl,
    requestThumbnail,
    handlePreview,
    retryVideoStream,
    previewableItems,
    previewIndex,
    stepPreview,
  };
}
