const DEFAULT_PREFETCHED_URL_TTL_MS = 60_000;
const DEFAULT_BATCH_SIZE = 50;

export interface DownloadUrlBatchCacheOptions {
  ttlMs?: number;
  batchSize?: number;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

export interface DownloadUrlBatchCache {
  prefetch: (ids: readonly string[]) => Promise<void>;
  resolve: (itemId: string, forceRefresh?: boolean) => Promise<string>;
  clear: () => void;
}

/**
 * Batches thumbnail download-URL lookups via `POST /api/mvp/download-urls`
 * and falls back to `GET /api/mvp/download-url?id=...` on cache miss or refresh.
 */
export function createDownloadUrlBatchCache(
  options: DownloadUrlBatchCacheOptions = {}
): DownloadUrlBatchCache {
  const ttlMs = options.ttlMs ?? DEFAULT_PREFETCHED_URL_TTL_MS;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? Date.now;

  const cache = new Map<string, { url: string; expiresAt: number }>();
  let inflight: Promise<void> | null = null;

  async function prefetch(rawIds: readonly string[]): Promise<void> {
    if (inflight) {
      await inflight;
      return;
    }
    const now = nowFn();
    const ids = Array.from(new Set(rawIds)).filter((id) => {
      const cached = cache.get(id);
      return !cached || cached.expiresAt <= now;
    });
    if (ids.length < 2) return;

    const task = (async () => {
      for (let i = 0; i < ids.length; i += batchSize) {
        const batch = ids.slice(i, i + batchSize);
        try {
          const res = await fetchFn('/api/mvp/download-urls', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: batch }),
          });
          if (!res.ok) continue;
          const payload = (await res.json()) as {
            urls?: Record<string, { downloadUrl: string; mode: string }>;
          };
          if (!payload.urls) continue;
          const expiresAt = nowFn() + ttlMs;
          for (const [itemId, entry] of Object.entries(payload.urls)) {
            if (entry?.downloadUrl) {
              cache.set(itemId, { url: entry.downloadUrl, expiresAt });
            }
          }
        } catch {
          // Fall back to per-item /api/mvp/download-url in resolve().
        }
      }
    })();

    inflight = task;
    try {
      await task;
    } finally {
      inflight = null;
    }
  }

  async function resolve(itemId: string, forceRefresh = false): Promise<string> {
    if (!forceRefresh) {
      const cached = cache.get(itemId);
      if (cached && cached.expiresAt > nowFn()) {
        return cached.url;
      }
    }
    cache.delete(itemId);
    const urlRes = await fetchFn(`/api/mvp/download-url?id=${encodeURIComponent(itemId)}`);
    if (!urlRes.ok) {
      throw new Error('Unable to get download URL.');
    }
    const payload = (await urlRes.json()) as { downloadUrl: string };
    return payload.downloadUrl;
  }

  function clear(): void {
    cache.clear();
  }

  return { prefetch, resolve, clear };
}
