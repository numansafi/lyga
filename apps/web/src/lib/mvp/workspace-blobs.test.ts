import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encryptFileChunked, generateWorkspaceKey, importWorkspaceKey } from './crypto.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';
import { fetchDecryptedPlainBlob } from './workspace-blobs.ts';

function makeFeedItem(id: string, blobKey: string | null = 'ws_1_blob'): DecryptedFeedItem {
  return {
    raw: {
      id,
      workspace_id: 'ws_1',
      kind: 'media',
      encrypted_meta: 'meta',
      encrypted_body: null,
      blob_key: blobKey,
      size_bytes: 12,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
    },
    meta: {
      title: 'photo.png',
      fileName: 'photo.png',
      mimeType: 'image/png',
    },
    bodyText: '',
  };
}

describe('fetchDecryptedPlainBlob', () => {
  it('uses options.resolveDownloadUrl when provided instead of calling /api/mvp/download-url', async () => {
    const key = await importWorkspaceKey(generateWorkspaceKey());
    const plaintext = new File(['hello-lyga-png'], 'photo.png', { type: 'image/png' });
    const encrypted = await encryptFileChunked(key, plaintext);
    const item = makeFeedItem('item-custom-url');

    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === 'https://r2.test/prefetched-blob') {
        return new Response(encrypted.blob, { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    try {
      const blob = await fetchDecryptedPlainBlob(key, item, null, {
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

  it('returns null when options.resolveDownloadUrl rejects', async () => {
    const key = await importWorkspaceKey(generateWorkspaceKey());
    const item = makeFeedItem('item-err');

    const blob = await fetchDecryptedPlainBlob(key, item, null, {
      resolveDownloadUrl: async () => {
        throw new Error('Unable to get download URL.');
      },
    });
    assert.equal(blob, null);
  });

  it('falls back to /api/mvp/download-url when options.resolveDownloadUrl is omitted', async () => {
    const key = await importWorkspaceKey(generateWorkspaceKey());
    const plaintext = new File(['fallback-bytes'], 'photo.png', { type: 'image/png' });
    const encrypted = await encryptFileChunked(key, plaintext);
    const item = makeFeedItem('item-default');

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
        return new Response(encrypted.blob, { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    try {
      const blob = await fetchDecryptedPlainBlob(key, item);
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
