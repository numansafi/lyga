import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  decryptFileChunked,
  encryptFileChunked,
  encryptString,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
} from './crypto.ts';
import {
  createDropLinkForItem,
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkItemTitle,
  pruneDropLinksForItems,
  resolveShareUrlForActiveDropLink,
} from './drop-client.ts';
import { decryptDropBody, decryptDropMeta, importRawAesKey } from './drop-crypto.ts';
import type { DropLinkSummary } from './constants.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';
import { deleteLocalDropKey, getLocalDropKey, saveLocalDropKey } from './key-store.ts';

const origFetch = globalThis.fetch;
const origWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  globalThis.fetch = origFetch;
  if (origWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = origWindow;
  }
});

function setOrigin(origin = 'https://uselyga.com') {
  (globalThis as { window?: unknown }).window = {
    location: { origin },
  };
}

describe('drop-client createDropLinkForItem & resolveShareUrlForActiveDropLink', () => {
  it('creates an instant v2 Drop Link using derived file subkey and re-derives URL cleanly', async () => {
    setOrigin('https://uselyga.com');
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);

    const item: DecryptedFeedItem = {
      raw: {
        id: 'item_v2_1',
        workspace_id: 'ws_1',
        kind: 'media',
        encrypted_meta: await encryptString(cryptoKey, JSON.stringify({ title: '4k.mp4' })),
        encrypted_body: null,
        blob_key: 'ws_1_blob_v2_abc',
        size_bytes: 1024 * 1024 * 50,
        chunk_count: 4,
        expires_at: null,
        created_at: new Date().toISOString(),
      },
      meta: {
        title: '4k.mp4',
        fileName: '4k.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024 * 1024 * 50,
        formatVersion: 2,
        totalChunks: 4,
      },
      bodyText: null,
    };

    const postedBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      assert.equal(url, '/api/mvp/drop-links');
      assert.equal(init?.method, 'POST');
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      postedBodies.push(body);
      const summary: DropLinkSummary = {
        id: 'dl_v2_1',
        itemId: item.raw.id,
        token: String(body.token),
        kind: 'media',
        formatVersion: 2,
        encryptedMeta: String(body.encryptedMeta),
        sizeBytes: item.raw.size_bytes,
        downloadCount: 0,
        expiresAt: null,
        createdAt: new Date().toISOString(),
      };
      return new Response(JSON.stringify({ dropLink: summary }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await createDropLinkForItem({
      item,
      cryptoKey,
      hkdfKey,
      expiry: '7d',
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(postedBodies.length, 1);
    const postedBody = postedBodies[0];
    assert.equal(postedBody.itemId, 'item_v2_1');
    assert.equal(postedBody.expiry, '7d');
    assert.equal(postedBody.formatVersion, 2);
    assert.match(String(postedBody.token), /^[A-Za-z0-9_-]{16,64}$/);
    assert.equal(result.shareUrl, `https://uselyga.com/drop/${result.dropLink.token}#key=${result.keyBase64Url}`);
    assert.equal(result.shareUrl.includes(wmk), false);

    const dropKey = await importRawAesKey(result.keyBase64Url);
    const decryptedMeta = await decryptDropMeta(dropKey, String(postedBody.encryptedMeta), result.dropLink.token);
    assert.equal(decryptedMeta.title, '4k.mp4');
    assert.equal(decryptedMeta.formatVersion, 2);
    assert.equal(decryptedMeta.totalChunks, 4);

    // Re-deriving share URL on another device (no local drop key stored) yields identical URL
    const resolved = await resolveShareUrlForActiveDropLink({
      dropLink: result.dropLink,
      item,
      hkdfKey,
    });
    assert.equal(resolved, result.shareUrl);
  });

  it('re-encrypts v1 file with fresh drop key, uploads, creates drop link, and persists local drop key', async () => {
    setOrigin('https://uselyga.com');
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const plainBytes = new TextEncoder().encode('hello v1 drop link payload');
    const workspaceEncrypted = await encryptFileChunked(
      cryptoKey,
      new File([plainBytes], 'note.txt', { type: 'text/plain' })
    );
    const workspaceEncBuf = await workspaceEncrypted.blob.arrayBuffer();

    const item: DecryptedFeedItem = {
      raw: {
        id: 'item_v1_1',
        workspace_id: 'ws_1',
        kind: 'file',
        encrypted_meta: 'meta',
        encrypted_body: null,
        blob_key: 'ws_1_blob_v1',
        size_bytes: plainBytes.byteLength,
        chunk_count: 1,
        expires_at: null,
        created_at: new Date().toISOString(),
      },
      meta: {
        title: 'note.txt',
        fileName: 'note.txt',
        mimeType: 'text/plain',
        sizeBytes: plainBytes.byteLength,
        formatVersion: 1,
      },
      bodyText: null,
    };

    const serverToken = 'tok_v1_1234567890abcdef';
    const serverBlobKey = `drop_ws_1_${serverToken}`;
    const uploadedBuffers: ArrayBuffer[] = [];
    const createPayloads: Array<Record<string, unknown>> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === `/api/mvp/download-url?id=${item.raw.id}`) {
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/v1-src' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://r2.test/v1-src') {
        return new Response(workspaceEncBuf, { status: 200 });
      }
      if (url === '/api/mvp/drop-links/upload-url') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { sizeBytes: number };
        assert.equal(body.sizeBytes, plainBytes.byteLength);
        return new Response(
          JSON.stringify({
            token: serverToken,
            blobKey: serverBlobKey,
            uploadUrl: 'https://r2.test/drop-put',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://r2.test/drop-put') {
        assert.equal(init?.method, 'PUT');
        const bodyBlob = init?.body as Blob;
        uploadedBuffers.push(await bodyBlob.arrayBuffer());
        return new Response(null, { status: 200 });
      }
      if (url === '/api/mvp/drop-links') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        createPayloads.push(body);
        return new Response(
          JSON.stringify({
            dropLink: {
              id: 'dl_v1_1',
              itemId: item.raw.id,
              token: serverToken,
              kind: 'file',
              formatVersion: 1,
              encryptedMeta: String(body.encryptedMeta),
              sizeBytes: plainBytes.byteLength,
              downloadCount: 0,
              expiresAt: null,
              createdAt: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const progress: number[] = [];
    const result = await createDropLinkForItem({
      item,
      cryptoKey,
      hkdfKey,
      expiry: '24h',
      onProgress: (p) => progress.push(p),
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(uploadedBuffers.length, 1);
    assert.equal(createPayloads.length, 1);
    const uploadedBytes = uploadedBuffers[0];
    const createPayload = createPayloads[0];
    assert.equal(createPayload.token, serverToken);
    assert.equal(createPayload.dropBlobKey, serverBlobKey);
    assert.equal(createPayload.formatVersion, 1);

    const dropKey = await importRawAesKey(result.keyBase64Url);
    const decryptedBlob = await decryptFileChunked(dropKey, uploadedBytes, 'text/plain');
    assert.equal(await decryptedBlob.text(), 'hello v1 drop link payload');
    assert.equal(await getLocalDropKey(serverToken), result.keyBase64Url);
    assert.equal(progress[progress.length - 1], 100);

    await deleteLocalDropKey(serverToken);
  });

  it('creates a formatVersion 0 text/link/code Drop Link and resolves via local drop key', async () => {
    setOrigin('https://uselyga.com');
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);

    const item: DecryptedFeedItem = {
      raw: {
        id: 'item_text_1',
        workspace_id: 'ws_1',
        kind: 'code',
        encrypted_meta: 'meta',
        encrypted_body: 'body',
        blob_key: null,
        size_bytes: 18,
        chunk_count: 0,
        expires_at: null,
        created_at: new Date().toISOString(),
      },
      meta: {
        title: 'Snippet',
        sizeBytes: 18,
      },
      bodyText: 'console.log("hi");',
    };

    const createPayloads: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      createPayloads.push(body);
      return new Response(
        JSON.stringify({
          dropLink: {
            id: 'dl_text_1',
            itemId: item.raw.id,
            token: String(body.token),
            kind: 'code',
            formatVersion: 0,
            encryptedMeta: String(body.encryptedMeta),
            sizeBytes: 0,
            downloadCount: 0,
            expiresAt: null,
            createdAt: new Date().toISOString(),
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const result = await createDropLinkForItem({
      item,
      cryptoKey,
      hkdfKey: null,
      expiry: 'never',
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(createPayloads.length, 1);
    const createPayload = createPayloads[0];
    assert.equal(createPayload.formatVersion, 0);
    const dropKey = await importRawAesKey(result.keyBase64Url);
    assert.equal(
      await decryptDropBody(dropKey, String(createPayload.encryptedBody), result.dropLink.token),
      'console.log("hi");'
    );
    assert.equal(
      await resolveShareUrlForActiveDropLink({ dropLink: result.dropLink }),
      result.shareUrl
    );

    await deleteLocalDropKey(result.dropLink.token);
    assert.equal(await resolveShareUrlForActiveDropLink({ dropLink: result.dropLink }), null);

    // Explicitly verify saveLocalDropKey works when pre-seeded
    await saveLocalDropKey(result.dropLink.token, result.keyBase64Url);
    assert.equal(
      await resolveShareUrlForActiveDropLink({ dropLink: result.dropLink }),
      result.shareUrl
    );
    await deleteLocalDropKey(result.dropLink.token);
  });

  it('surfaces pro_required error code when server returns 403', async () => {
    setOrigin('https://uselyga.com');
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);

    const item: DecryptedFeedItem = {
      raw: {
        id: 'item_free_1',
        workspace_id: 'ws_1',
        kind: 'text',
        encrypted_meta: 'meta',
        encrypted_body: 'body',
        blob_key: null,
        size_bytes: 5,
        chunk_count: 0,
        expires_at: null,
        created_at: new Date().toISOString(),
      },
      meta: { title: 'hello' },
      bodyText: 'hello',
    };

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          code: 'pro_required',
          error: 'Upgrade to Lyga Pro to share encrypted Drop Links.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await createDropLinkForItem({
      item,
      cryptoKey,
      hkdfKey: null,
      expiry: '24h',
    });

    assert.deepEqual(result, {
      ok: false,
      code: 'pro_required',
      error: 'Upgrade to Lyga Pro to share encrypted Drop Links.',
    });
  });

  it('formats Drop Link expiry, download counts, item titles, and prunes deleted item links', () => {
    const now = Date.parse('2026-12-05T12:00:00.000Z');
    assert.deepEqual(formatDropLinkExpiry(null, now), {
      label: "Doesn't expire",
      urgent: false,
    });
    assert.deepEqual(formatDropLinkExpiry('2026-12-05T18:00:00.000Z', now), {
      label: '6h left',
      urgent: true,
    });
    assert.deepEqual(formatDropLinkExpiry('2026-12-10T12:00:00.000Z', now), {
      label: '5d left',
      urgent: false,
    });

    assert.equal(formatDropDownloadCount(0), '0 downloads');
    assert.equal(formatDropDownloadCount(1), '1 download');
    assert.equal(formatDropDownloadCount(4), '4 downloads');

    assert.equal(getDropLinkItemTitle(undefined), 'Encrypted item');
    assert.equal(
      getDropLinkItemTitle({ meta: { title: 'Note title', fileName: 'video.mov' } }),
      'video.mov'
    );
    assert.equal(getDropLinkItemTitle({ meta: { title: 'Note title' } }), 'Note title');

    const links: DropLinkSummary[] = [
      {
        id: 'dl-1',
        itemId: 'item-1',
        token: 'tok-1',
        kind: 'file',
        formatVersion: 2,
        encryptedMeta: 'm1',
        sizeBytes: 100,
        downloadCount: 0,
        expiresAt: null,
        createdAt: '2026-12-05T00:00:00.000Z',
      },
      {
        id: 'dl-2',
        itemId: 'item-2',
        token: 'tok-2',
        kind: 'text',
        formatVersion: 0,
        encryptedMeta: 'm2',
        sizeBytes: 10,
        downloadCount: 2,
        expiresAt: null,
        createdAt: '2026-12-05T00:00:00.000Z',
      },
    ];
    assert.deepEqual(
      pruneDropLinksForItems(links, ['item-1']).map((d) => d.id),
      ['dl-2']
    );
    assert.deepEqual(
      pruneDropLinksForItems(links, new Set(['item-1', 'item-2'])),
      []
    );
  });
});
