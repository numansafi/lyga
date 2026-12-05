import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDownloadUrlBatchCache } from './preview-download-batch.ts';

describe('createDownloadUrlBatchCache', () => {
  it('skips batch prefetch when fewer than 2 uncached IDs are requested', async () => {
    const calls: string[] = [];
    const cache = createDownloadUrlBatchCache({
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/single' }), {
          status: 200,
        });
      }) as typeof fetch,
    });

    await cache.prefetch(['item-1']);
    assert.equal(calls.length, 0);

    const url = await cache.resolve('item-1');
    assert.equal(url, 'https://r2.test/single');
    assert.deepEqual(calls, ['/api/mvp/download-url?id=item-1']);
  });

  it('batches >= 2 IDs in chunks, serves cached URLs, and refreshes on forceRefresh or expiry', async () => {
    let now = 1_000;
    const batchRequests: string[][] = [];
    const singleRequests: string[] = [];

    const cache = createDownloadUrlBatchCache({
      ttlMs: 5_000,
      batchSize: 2,
      nowFn: () => now,
      fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/mvp/download-urls') {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { ids: string[] };
          batchRequests.push(parsed.ids);
          const urls = Object.fromEntries(
            parsed.ids.map((id) => [id, { downloadUrl: `https://r2.test/${id}`, mode: 'r2' }])
          );
          return new Response(JSON.stringify({ urls }), { status: 200 });
        }
        singleRequests.push(url);
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/refreshed' }), {
          status: 200,
        });
      }) as typeof fetch,
    });

    await cache.prefetch(['a', 'b', 'c', 'a']);
    assert.deepEqual(batchRequests, [['a', 'b'], ['c']]);

    assert.equal(await cache.resolve('a'), 'https://r2.test/a');
    assert.equal(await cache.resolve('b'), 'https://r2.test/b');
    assert.equal(await cache.resolve('c'), 'https://r2.test/c');
    assert.equal(singleRequests.length, 0);

    // forceRefresh bypasses cache and hits single endpoint
    assert.equal(await cache.resolve('a', true), 'https://r2.test/refreshed');
    assert.deepEqual(singleRequests, ['/api/mvp/download-url?id=a']);

    // Expired entry falls back to single endpoint
    now += 6_000;
    assert.equal(await cache.resolve('b'), 'https://r2.test/refreshed');
    assert.deepEqual(singleRequests, [
      '/api/mvp/download-url?id=a',
      '/api/mvp/download-url?id=b',
    ]);
  });

  it('falls back gracefully to single endpoint when batch prefetch fails', async () => {
    const cache = createDownloadUrlBatchCache({
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/mvp/download-urls') {
          return new Response('Server error', { status: 500 });
        }
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/fallback' }), {
          status: 200,
        });
      }) as typeof fetch,
    });

    await cache.prefetch(['x', 'y']);
    assert.equal(await cache.resolve('x'), 'https://r2.test/fallback');
  });
});
