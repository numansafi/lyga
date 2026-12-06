import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveFileKey,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
} from './crypto.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';
import { fetchDecryptedPlainBlob } from './workspace-blobs.ts';

function makeV2FeedItem(
  id: string,
  sizeBytes: number,
  blobKey: string | null = 'ws_1_blob'
): DecryptedFeedItem {
  return {
    raw: {
      id,
      workspace_id: 'ws_1',
      kind: 'media',
      encrypted_meta: 'meta',
      encrypted_body: null,
      blob_key: blobKey,
      size_bytes: sizeBytes,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
    },
    meta: {
      title: 'photo.png',
      fileName: 'photo.png',
      mimeType: 'image/png',
      sizeBytes,
      formatVersion: 2,
      totalChunks: 1,
    },
    bodyText: '',
  };
}

describe('fetchDecryptedPlainBlob', () => {
  it('uses options.resolveDownloadUrl when provided instead of calling /api/mvp/download-url', async () => {
    const wmk = generateWorkspaceKey();
    const [key, hkdfKey] = await Promise.all([
      importWorkspaceKey(wmk),
      importWorkspaceHkdfKey(wmk),
    ]);
    const plain = new TextEncoder().encode('hello-lyga-png');
    const fileKey = await deriveFileKey(hkdfKey, 'ws_1_blob');
    const frame = await encryptFileFrameV2(fileKey, plain, 0, 1);
    const item = makeV2FeedItem('item-custom-url', plain.byteLength);

    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === 'https://r2.test/prefetched-blob') {
        return new Response(new Uint8Array(frame), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    try {
      const blob = await fetchDecryptedPlainBlob(key, item, hkdfKey, {
        resolveDownloadUrl: async (forceRefresh) => {
          assert.equal(forceRefresh, false);
          return 'https://r2.test/prefetched-blob';
        },
      });
      assert.ok(blob);
      assert.equal(blob.type, 'image/png');
      assert.equal(await blob.text(), 'hello-lyga-png');
      assert.deepEqual(requestedUrls, ['https://r2.test/prefetched-blob']);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns null when hkdfKey is missing or options.resolveDownloadUrl rejects', async () => {
    const wmk = generateWorkspaceKey();
    const [key, hkdfKey] = await Promise.all([
      importWorkspaceKey(wmk),
      importWorkspaceHkdfKey(wmk),
    ]);
    const item = makeV2FeedItem('item-err', 12);

    assert.equal(await fetchDecryptedPlainBlob(key, item, null), null);

    await assert.rejects(() =>
      fetchDecryptedPlainBlob(key, item, hkdfKey, {
        resolveDownloadUrl: async () => {
          throw new Error('Unable to get download URL.');
        },
      })
    );
  });

  it('falls back to /api/mvp/download-url when options.resolveDownloadUrl is omitted', async () => {
    const wmk = generateWorkspaceKey();
    const [key, hkdfKey] = await Promise.all([
      importWorkspaceKey(wmk),
      importWorkspaceHkdfKey(wmk),
    ]);
    const plain = new TextEncoder().encode('fallback-bytes');
    const fileKey = await deriveFileKey(hkdfKey, 'ws_1_blob');
    const frame = await encryptFileFrameV2(fileKey, plain, 0, 1);
    const item = makeV2FeedItem('item-default', plain.byteLength);

    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === '/api/mvp/download-url?id=item-default') {
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/default-blob' }), {
          status: 200,
        });
      }
      if (url === 'https://r2.test/default-blob') {
        return new Response(new Uint8Array(frame), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    try {
      const blob = await fetchDecryptedPlainBlob(key, item, hkdfKey);
      assert.ok(blob);
      assert.equal(await blob.text(), 'fallback-bytes');
      assert.deepEqual(requestedUrls, [
        '/api/mvp/download-url?id=item-default',
        'https://r2.test/default-blob',
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
