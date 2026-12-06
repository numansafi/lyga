import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, it } from 'node:test';
import { encryptFileFrameV2 } from './crypto.ts';
import { generateDropKey, importRawAesKey } from './drop-crypto.ts';
import {
  isAllowedSwDownloadEndpoint,
  registerDropDownloadStream,
  registerDropVideoStream,
} from './sw-preview-client.ts';

const origWindow = (globalThis as { window?: unknown }).window;
const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

afterEach(() => {
  if (origWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = origWindow;
  }
  if (origNavigatorDesc) {
    Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
  } else {
    delete (globalThis as { navigator?: unknown }).navigator;
  }
});

describe('sw-preview-client isAllowedSwDownloadEndpoint', () => {
  it('accepts valid workspace and drop download-url endpoints (with optional ?refresh=1)', () => {
    assert.equal(isAllowedSwDownloadEndpoint('/api/mvp/download-url?id=123'), true);
    assert.equal(isAllowedSwDownloadEndpoint('/api/drop/abcDEF_1234567890/download-url'), true);
    assert.equal(isAllowedSwDownloadEndpoint('/api/drop/abcDEF_1234567890/download-url?refresh=1'), true);
  });

  it('rejects absolute URLs, protocol-relative URLs, path traversal, and invalid drop routes', () => {
    const rejected = [
      'https://evil.com/x',
      '//evil.com/x',
      '/api/drop/../mvp/workspace',
      '/api/billing/checkout',
      '/api/drop/short/download-url',
      '/api/drop/abc/download-url?extra=1',
      '/api/drop/abcDEF_1234567890/download-url?extra=1',
      '',
    ];
    for (const endpoint of rejected) {
      assert.equal(isAllowedSwDownloadEndpoint(endpoint), false, `Expected rejection for ${endpoint}`);
    }
  });
});

describe('sw-preview-client drop stream registration & sw-preview.js refresh behavior', () => {
  it('registers drop video and download streams under drop:${token} with allowlisted endpoint and direct fileKey', async () => {
    const messages: Array<Record<string, unknown>> = [];
    const controller = {
      postMessage: (msg: Record<string, unknown>, ports?: MessagePort[]) => {
        messages.push(msg);
        ports?.[0]?.postMessage({ ok: true });
      },
    };
    (globalThis as { window?: unknown }).window = {};
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        serviceWorker: {
          register: async () => ({ active: controller }),
          ready: Promise.resolve({}),
          controller,
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      },
    });

    const token = 'dropTok_1234567890abcdef';
    const fileKey = await importRawAesKey(generateDropKey());
    const meta = {
      title: 'clip.mp4',
      fileName: 'clip.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 1024,
      formatVersion: 2 as const,
      totalChunks: 1,
    };

    const videoUrl = await registerDropVideoStream(token, fileKey, meta, 1);
    const dlUrl = await registerDropDownloadStream(token, fileKey, meta, 1);
    const rejectedUrl = await registerDropVideoStream('short', fileKey, meta, 1);

    assert.equal(videoUrl, `/sw-preview/${encodeURIComponent(`drop-preview:${token}`)}`);
    assert.equal(dlUrl, `/sw-preview/${encodeURIComponent(`drop-dl:${token}`)}?download=1`);
    assert.equal(rejectedUrl, null);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].itemId, `drop-preview:${token}`);
    assert.equal(
      messages[0].downloadUrlEndpoint,
      `/api/drop/${token}/download-url?purpose=preview&refresh=1`
    );
    assert.equal(messages[0].disposition, 'inline');
    assert.equal(messages[0].fileKey, fileKey);
    assert.equal(messages[1].itemId, `drop-dl:${token}`);
    assert.equal(messages[1].downloadUrlEndpoint, `/api/drop/${token}/download-url?refresh=1`);
    assert.equal(messages[1].disposition, 'attachment');

    const albumVideoUrl = await registerDropVideoStream(token, fileKey, meta, 1, { itemIndex: 2 });
    assert.equal(albumVideoUrl, `/sw-preview/${encodeURIComponent(`drop-preview:${token}:2`)}`);
    assert.equal(messages[2].itemId, `drop-preview:${token}:2`);
    assert.equal(
      messages[2].downloadUrlEndpoint,
      `/api/drop/${token}/download-url?purpose=preview&itemIndex=2&refresh=1`
    );
  });

  it('sw-preview.js rejects invalid downloadUrlEndpoint and passes ?refresh=1 only on refresh for drop streams', async () => {
    const swSource = readFileSync(
      path.resolve(process.cwd(), 'public/sw-preview.js'),
      'utf8'
    );
    const listeners = new Map<string, (ev: unknown) => void>();
    const requestedUrls: string[] = [];
    const fileKey = await importRawAesKey(generateDropKey());
    const frame0 = await encryptFileFrameV2(fileKey, new TextEncoder().encode('stream-ok'), 0, 1);
    let r2Call = 0;

    const fakeSelf = {
      location: { origin: 'https://uselyga.com' },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      addEventListener: (name: string, fn: (ev: unknown) => void) => {
        listeners.set(name, fn);
      },
    };

    const fakeFetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url === '/api/drop/tok_sw_1234567890abcd/download-url') {
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/drop-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/drop/tok_sw_1234567890abcd/download-url?refresh=1') {
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/drop-2' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://r2.test/drop-1') {
        r2Call += 1;
        // First chunk succeeds; second call simulates expired R2 presigned URL -> 403
        return r2Call === 1
          ? new Response(Uint8Array.from(frame0), { status: 206 })
          : new Response(null, { status: 403 });
      }
      if (url === 'https://r2.test/drop-2') {
        return new Response(Uint8Array.from(frame0), { status: 206 });
      }
      throw new Error(`Unexpected SW fetch: ${url}`);
    };

    vm.runInNewContext(swSource, {
      self: fakeSelf,
      fetch: fakeFetch,
      crypto: globalThis.crypto,
      TextEncoder,
      DataView,
      Uint8Array,
      ReadableStream,
      Response,
      Request,
      Headers,
      URL,
      Map,
      Date,
      Number,
      Math,
      String,
      Boolean,
      Error,
      encodeURIComponent,
      decodeURIComponent,
    });

    const onMessage = listeners.get('message');
    const onFetch = listeners.get('fetch');
    assert.ok(onMessage && onFetch);

    // 1. Invalid downloadUrlEndpoint is rejected
    const badReplies: unknown[] = [];
    onMessage({
      data: {
        type: 'REGISTER_STREAM',
        itemId: 'drop:bad',
        fileKey,
        downloadUrlEndpoint: 'https://evil.com/steal',
      },
      ports: [{ postMessage: (d: unknown) => badReplies.push(d) }],
    });
    assert.deepEqual(JSON.parse(JSON.stringify(badReplies)), [{ ok: false }]);

    // 2. Valid drop stream registers cleanly
    const okReplies: unknown[] = [];
    const token = 'tok_sw_1234567890abcd';
    onMessage({
      data: {
        type: 'REGISTER_STREAM',
        itemId: `drop:${token}`,
        totalPlainBytes: 9,
        totalChunks: 1,
        mimeType: 'video/mp4',
        disposition: 'inline',
        fileKey,
        downloadUrlEndpoint: `/api/drop/${token}/download-url`,
      },
      ports: [{ postMessage: (d: unknown) => okReplies.push(d) }],
    });
    assert.deepEqual(JSON.parse(JSON.stringify(okReplies)), [{ ok: true }]);

    // 3. First range request fetches initial URL without ?refresh=1
    let resPromise: Promise<Response> | null = null;
    onFetch({
      request: new Request(`https://uselyga.com/sw-preview/${encodeURIComponent(`drop:${token}`)}`, {
        headers: { Range: 'bytes=0-8' },
      }),
      respondWith: (p: Promise<Response>) => {
        resPromise = p;
      },
    });
    assert.ok(resPromise);
    const firstRes = await (resPromise as Promise<Response>);
    assert.equal(firstRes.status, 206);
    assert.equal(await firstRes.text(), 'stream-ok');
    assert.deepEqual(requestedUrls, [
      `/api/drop/${token}/download-url`,
      'https://r2.test/drop-1',
    ]);

    // 4. Re-registering same drop stream within URL_TTL_MS keeps cached URL; 403 triggers ?refresh=1
    onMessage({
      data: {
        type: 'REGISTER_STREAM',
        itemId: `drop:${token}`,
        totalPlainBytes: 9,
        totalChunks: 1,
        mimeType: 'video/mp4',
        disposition: 'inline',
        fileKey,
        downloadUrlEndpoint: `/api/drop/${token}/download-url`,
      },
      ports: [{ postMessage: () => {} }],
    });

    // Clear chunk cache by requesting after EVICT? Actually getDecryptedChunk hits chunkCache first unless we clear/re-test;
    // let's unregister and register fresh or test uncached chunk!
    //Wait: if we UNREGISTER_STREAM, streams.delete removes cached URL too. Instead, check requestedUrls count stays 2 on cached chunk,
    // and test ?refresh=1 on a second stream where first R2 call returns 403!
    const token2 = 'tok_sw2_1234567890abc';
    onMessage({
      data: {
        type: 'REGISTER_STREAM',
        itemId: `drop:${token2}`,
        totalPlainBytes: 9,
        totalChunks: 1,
        mimeType: 'video/mp4',
        disposition: 'inline',
        fileKey,
        downloadUrlEndpoint: `/api/drop/${token}/download-url`,
      },
      ports: [{ postMessage: () => {} }],
    });

    let res2Promise: Promise<Response> | null = null;
    onFetch({
      request: new Request(`https://uselyga.com/sw-preview/${encodeURIComponent(`drop:${token2}`)}`, {
        headers: { Range: 'bytes=0-8' },
      }),
      respondWith: (p: Promise<Response>) => {
        res2Promise = p;
      },
    });
    assert.ok(res2Promise);
    const secondRes = await (res2Promise as Promise<Response>);
    assert.equal(secondRes.status, 206);
    assert.equal(await secondRes.text(), 'stream-ok');
    assert.deepEqual(requestedUrls.slice(2), [
      `/api/drop/${token}/download-url`,
      'https://r2.test/drop-1',
      `/api/drop/${token}/download-url?refresh=1`,
      'https://r2.test/drop-2',
    ]);

    // 5. Preview stream configured with ?refresh=1 does not double-append ?refresh=1 on 403
    const prevCount = requestedUrls.length;
    onMessage({
      data: {
        type: 'REGISTER_STREAM',
        itemId: `drop-preview:${token}`,
        totalPlainBytes: 9,
        totalChunks: 1,
        mimeType: 'video/mp4',
        disposition: 'inline',
        fileKey,
        downloadUrlEndpoint: `/api/drop/${token}/download-url?refresh=1`,
      },
      ports: [{ postMessage: () => {} }],
    });
    let previewResPromise: Promise<Response> | null = null;
    onFetch({
      request: new Request(`https://uselyga.com/sw-preview/${encodeURIComponent(`drop-preview:${token}`)}`, {
        headers: { Range: 'bytes=0-8' },
      }),
      respondWith: (p: Promise<Response>) => {
        previewResPromise = p;
      },
    });
    assert.ok(previewResPromise);
    const previewRes = await (previewResPromise as Promise<Response>);
    assert.equal(previewRes.status, 206);
    assert.deepEqual(requestedUrls.slice(prevCount), [
      `/api/drop/${token}/download-url?refresh=1`,
      'https://r2.test/drop-2',
    ]);
  });
});
