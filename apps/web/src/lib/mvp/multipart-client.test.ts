import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  deriveFileKey,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
} from './crypto.ts';
import { MULTIPART_PART_WIRE_BYTES } from './constants.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';
import {
  downloadV2Streamed,
  fileFingerprint,
  resolveUploadConcurrency,
  uploadFileMultipart,
} from './multipart-client.ts';

const origFetch = globalThis.fetch;
const origXhr = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
const origWindow = (globalThis as { window?: unknown }).window;
const origDocument = (globalThis as { document?: unknown }).document;
const origSetTimeout = globalThis.setTimeout;

function installFastTimers() {
  globalThis.setTimeout = ((cb: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => {
    return origSetTimeout(cb, 0, ...args);
  }) as typeof setTimeout;
}

afterEach(() => {
  globalThis.fetch = origFetch;
  if (origXhr === undefined) {
    delete (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
  } else {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = origXhr;
  }
  if (origWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = origWindow;
  }
  if (origDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    (globalThis as { document?: unknown }).document = origDocument;
  }
  globalThis.setTimeout = origSetTimeout;
});

function makeV2Item(blobKey: string, totalChunks: number): DecryptedFeedItem {
  return {
    raw: {
      id: 'item_v2_test',
      workspace_id: 'ws_test',
      kind: 'file',
      encrypted_meta: 'meta',
      encrypted_body: null,
      blob_key: blobKey,
      size_bytes: 100,
      chunk_count: totalChunks,
      expires_at: null,
      created_at: new Date().toISOString(),
    },
    meta: {
      title: 'archive.bin',
      fileName: 'archive.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: 100,
      formatVersion: 2,
      totalChunks,
    },
    bodyText: null,
  };
}

describe('multipart-client upload & download resilience', () => {
  it('re-fetches signed part URL on failure and completes uploadFileMultipart', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const file = new File([new Uint8Array([1, 2, 3, 4, 5, 6])], 'video.mp4', {
      type: 'video/mp4',
    });

    const putUrls: string[] = [];
    let partsFetchCount = 0;
    let firstPut = true;

    class MockXMLHttpRequest {
      status = 0;
      upload: { onprogress?: (ev: { lengthComputable: boolean; loaded: number }) => void } = {};
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      private targetUrl = '';

      open(_method: string, url: string) {
        this.targetUrl = url;
      }

      setRequestHeader() {}
      abort() {}

      send(body: Blob) {
        putUrls.push(this.targetUrl);
        this.upload.onprogress?.({ lengthComputable: true, loaded: body.size });
        if (firstPut) {
          firstPut = false;
          this.status = 403;
        } else {
          this.status = 200;
        }
        queueMicrotask(() => this.onload?.());
      }
    }

    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = MockXMLHttpRequest;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/mvp/upload-multipart/init')) {
        return new Response(
          JSON.stringify({
            blobKey: 'ws_test_abc12345',
            uploadId: 'up_1',
            urls: [{ partNumber: 1, url: 'https://r2.test/part1?sig=stale' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/mvp/upload-multipart/parts')) {
        partsFetchCount += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as { partNumbers?: number[] };
        assert.deepEqual(body.partNumbers, [1]);
        return new Response(
          JSON.stringify({
            urls: [{ partNumber: 1, url: 'https://r2.test/part1?sig=fresh' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/mvp/upload-multipart/complete')) {
        return new Response(
          JSON.stringify({
            item: {
              id: 'item_uploaded',
              workspace_id: 'ws_test',
              kind: 'media',
              encrypted_meta: 'v2:abc',
              encrypted_body: null,
              blob_key: 'ws_test_abc12345',
              size_bytes: 38,
              chunk_count: 1,
              expires_at: null,
              created_at: new Date().toISOString(),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const progressValues: number[] = [];
    const res = await uploadFileMultipart(
      'ws_test',
      file,
      cryptoKey,
      hkdfKey,
      { title: 'video.mp4', fileName: 'video.mp4', mimeType: 'video/mp4', sizeBytes: file.size },
      'media',
      { onProgress: (pct) => progressValues.push(pct) }
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.item.id, 'item_uploaded');
    }
    assert.equal(partsFetchCount, 1);
    assert.deepEqual(putUrls, [
      'https://r2.test/part1?sig=stale',
      'https://r2.test/part1?sig=fresh',
    ]);
    assert.equal(progressValues[progressValues.length - 1], 100);
  });

  it('downloadV2Streamed reassembles chunks, refreshes expired URLs on 403, and retries transient errors', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_dl123456';
    const fileKey = await deriveFileKey(hkdfKey, blobKey);

    const chunk0Plain = new TextEncoder().encode('hello-part-zero-');
    const chunk1Plain = new TextEncoder().encode('world-part-one!');
    const frame0 = await encryptFileFrameV2(fileKey, chunk0Plain, 0, 2);
    const frame1 = await encryptFileFrameV2(fileKey, chunk1Plain, 1, 2);

    let urlIssuance = 0;
    let chunk1Attempt = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/mvp/download-url')) {
        urlIssuance += 1;
        return new Response(
          JSON.stringify({ downloadUrl: `https://r2.test/blob?token=t${urlIssuance}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://r2.test/blob?token=t1')) {
        // First request hits 403 -> must refresh to t2
        return new Response(null, { status: 403 });
      }
      if (url.startsWith('https://r2.test/blob?token=t2')) {
        const rangeHeader = new Headers(init?.headers).get('Range') ?? '';
        const match = rangeHeader.match(/bytes=(\d+)-/);
        const start = match ? Number(match[1]) : 0;
        if (start === 0) {
          return new Response(Uint8Array.from(frame0), { status: 206 });
        }
        // Chunk 1 succeeds on attempt 2 after transient 500
        if (chunk1Attempt === 0) {
          chunk1Attempt += 1;
          return new Response(null, { status: 500 });
        }
        return new Response(Uint8Array.from(frame1), { status: 206 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const progress: number[] = [];
    const result = await downloadV2Streamed(hkdfKey, makeV2Item(blobKey, 2), {
      onProgress: (pct) => progress.push(pct),
    });

    assert.equal(result.streamedToDisk, false);
    if (!result.streamedToDisk) {
      assert.equal(await result.blob.text(), 'hello-part-zero-world-part-one!');
    }
    assert.equal(urlIssuance, 2);
    assert.deepEqual(progress, [50, 100]);
  });

  it('downloadV2Streamed aborts writable handle when all chunk retries fail', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);

    let aborted = false;
    let closed = false;
    (globalThis as { window?: unknown }).window = {
      showSaveFilePicker: async () => ({
        createWritable: async () => ({
          write: async () => {},
          close: async () => {
            closed = true;
          },
          abort: async () => {
            aborted = true;
          },
        }),
      }),
    };

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/mvp/download-url')) {
        return new Response(JSON.stringify({ downloadUrl: 'https://r2.test/fail' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 500 });
    }) as typeof fetch;

    await assert.rejects(() =>
      downloadV2Streamed(hkdfKey, makeV2Item('ws_test_abort123', 1), { saveToDisk: true })
    );
    assert.equal(aborted, true);
    assert.equal(closed, false);
  });

  it('downloadV2Streamed supports null hkdfKey with overrideFileKey and custom resolveDownloadUrl(refresh)', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_override_01';
    const fileKey = await deriveFileKey(hkdfKey, blobKey);

    const frame0 = await encryptFileFrameV2(fileKey, new TextEncoder().encode('drop-v2-payload'), 0, 1);
    const refreshCalls: Array<boolean | undefined> = [];
    let attempt = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://r2.test/drop-initial') {
        attempt += 1;
        return new Response(null, { status: 403 });
      }
      if (url === 'https://r2.test/drop-refreshed') {
        return new Response(Uint8Array.from(frame0), { status: 206 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await downloadV2Streamed(null, makeV2Item(blobKey, 1), {
      overrideFileKey: fileKey,
      resolveDownloadUrl: async (refresh) => {
        refreshCalls.push(refresh);
        return refresh ? 'https://r2.test/drop-refreshed' : 'https://r2.test/drop-initial';
      },
    });

    assert.equal(result.streamedToDisk, false);
    if (!result.streamedToDisk) {
      assert.equal(await result.blob.text(), 'drop-v2-payload');
    }
    assert.equal(attempt, 1);
    assert.deepEqual(refreshCalls, [false, true]);
  });

  it('downloadV2Streamed throws Missing decryption key when both hkdfKey and overrideFileKey are omitted', async () => {
    await assert.rejects(
      () => downloadV2Streamed(null, makeV2Item('ws_test_nokey', 1)),
      /Missing decryption key\./
    );
  });

  it('downloadV2Streamed uses streamRegistration.registerSwStream for saveToDisk non-FSA fallback', async () => {
    let clickedHref = '';
    let registeredCount = 0;
    const fakeAnchor = {
      href: '',
      download: '',
      click: () => {
        clickedHref = fakeAnchor.href;
      },
      remove: () => {},
    };
    (globalThis as { window?: unknown }).window = {
      setTimeout: origSetTimeout,
    };
    (globalThis as { document?: unknown }).document = {
      createElement: () => fakeAnchor,
      body: {
        appendChild: () => {},
      },
    };

    const result = await downloadV2Streamed(null, makeV2Item('ws_test_swreg', 1), {
      saveToDisk: true,
      overrideFileKey: {} as CryptoKey,
      streamRegistration: {
        registerSwStream: async () => {
          registeredCount += 1;
          return '/sw-preview/drop%3Atoken_1234567890abcdef?download=1';
        },
      },
    });

    assert.equal(registeredCount, 1);
    assert.equal(clickedHref, '/sw-preview/drop%3Atoken_1234567890abcdef?download=1');
    assert.deepEqual(result, { streamedToDisk: true });
  });

  it('downloadV2Streamed downloads multiple chunks in parallel and preserves exact order', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_parallel_01';
    const fileKey = await deriveFileKey(hkdfKey, blobKey);

    const frame0 = await encryptFileFrameV2(fileKey, new TextEncoder().encode('AAA-'), 0, 3);
    const frame1 = await encryptFileFrameV2(fileKey, new TextEncoder().encode('BBB-'), 1, 3);
    const frame2 = await encryptFileFrameV2(fileKey, new TextEncoder().encode('CCC'), 2, 3);
    const frames = [frame0, frame1, frame2];

    let inFlight = 0;
    let maxInFlight = 0;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const rangeHeader = new Headers(init?.headers).get('Range') ?? '';
      const match = rangeHeader.match(/bytes=(\d+)-/);
      const start = match ? Number(match[1]) : 0;
      const chunkIdx = Math.round(start / MULTIPART_PART_WIRE_BYTES);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // Make chunk 0 resolve slower than chunks 1 and 2 to verify ordering
      await new Promise((r) => origSetTimeout(r, chunkIdx === 0 ? 30 : 5));
      inFlight -= 1;
      return new Response(Uint8Array.from(frames[chunkIdx]), { status: 206 });
    }) as typeof fetch;

    const result = await downloadV2Streamed(hkdfKey, makeV2Item(blobKey, 3), {
      resolveDownloadUrl: async () => 'https://r2.test/parallel',
    });

    assert.equal(result.streamedToDisk, false);
    if (!result.streamedToDisk) {
      assert.equal(await result.blob.text(), 'AAA-BBB-CCC');
    }
    assert.equal(maxInFlight > 1, true);
  });

  it('downloadV2Streamed aborts immediately when signal is aborted', async () => {
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const controller = new AbortController();
    controller.abort();
    let fetchCalls = 0;

    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(null, { status: 500 });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        downloadV2Streamed(hkdfKey, makeV2Item('ws_test_abort_sig', 1), {
          resolveDownloadUrl: async () => 'https://r2.test/aborted',
          signal: controller.signal,
        }),
      /abort/i
    );
    assert.equal(fetchCalls, 0);
  });

  it('downloadV2Streamed coalesces concurrent 403 URL refreshes across parallel chunks', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_coalesce_01';
    const fileKey = await deriveFileKey(hkdfKey, blobKey);

    const frames = [
      await encryptFileFrameV2(fileKey, new TextEncoder().encode('C0-'), 0, 3),
      await encryptFileFrameV2(fileKey, new TextEncoder().encode('C1-'), 1, 3),
      await encryptFileFrameV2(fileKey, new TextEncoder().encode('C2'), 2, 3),
    ];

    let refreshCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://r2.test/expired') {
        await new Promise((r) => origSetTimeout(r, 10));
        return new Response(null, { status: 403 });
      }
      if (url === 'https://r2.test/fresh') {
        const rangeHeader = new Headers(init?.headers).get('Range') ?? '';
        const match = rangeHeader.match(/bytes=(\d+)-/);
        const start = match ? Number(match[1]) : 0;
        const chunkIdx = Math.round(start / MULTIPART_PART_WIRE_BYTES);
        return new Response(Uint8Array.from(frames[chunkIdx]), { status: 206 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await downloadV2Streamed(hkdfKey, makeV2Item(blobKey, 3), {
      resolveDownloadUrl: async (refresh) => {
        if (refresh) {
          refreshCount += 1;
          await new Promise((r) => origSetTimeout(r, 10));
          return 'https://r2.test/fresh';
        }
        return 'https://r2.test/expired';
      },
    });

    assert.equal(refreshCount, 1);
    assert.equal(result.streamedToDisk, false);
    if (!result.streamedToDisk) {
      assert.equal(await result.blob.text(), 'C0-C1-C2');
    }
  });

  it('propagates limit error code from upload-multipart/init', async () => {
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const file = new File([new Uint8Array([1, 2, 3])], 'big.mov', { type: 'video/quicktime' });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/mvp/upload-multipart/init') {
        return new Response(
          JSON.stringify({
            error: 'Free plan supports files up to 250 MB.',
            code: 'FILE_TOO_LARGE',
          }),
          { status: 413, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const result = await uploadFileMultipart(
      'ws_test',
      file,
      cryptoKey,
      hkdfKey,
      { title: 'big.mov', fileName: 'big.mov', mimeType: 'video/quicktime', sizeBytes: 3 },
      'media',
      { onProgress: () => {} }
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, 'FILE_TOO_LARGE');
      assert.match(result.error, /250 MB/);
    }
  });

  it('downloadV2Streamed writes decrypted chunks directly to provided writableStream and closes it', async () => {
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_writable_01';
    const fileKey = await deriveFileKey(hkdfKey, blobKey);

    const frames = [
      await encryptFileFrameV2(fileKey, new TextEncoder().encode('hello '), 0, 2),
      await encryptFileFrameV2(fileKey, new TextEncoder().encode('folder!'), 1, 2),
    ];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const rangeHeader = new Headers(init?.headers).get('Range') ?? '';
      const match = rangeHeader.match(/bytes=(\d+)-/);
      const start = match ? Number(match[1]) : 0;
      const chunkIdx = Math.round(start / MULTIPART_PART_WIRE_BYTES);
      return new Response(Uint8Array.from(frames[chunkIdx]), { status: 206 });
    }) as typeof fetch;

    const written: Uint8Array[] = [];
    let closed = false;
    let aborted = false;

    const result = await downloadV2Streamed(hkdfKey, makeV2Item(blobKey, 2), {
      resolveDownloadUrl: async () => 'https://r2.test/direct-writable',
      writableStream: {
        write: async (data) => {
          written.push(data instanceof Uint8Array ? data : new Uint8Array(await new Blob([data]).arrayBuffer()));
        },
        close: async () => {
          closed = true;
        },
        abort: async () => {
          aborted = true;
        },
      },
    });

    assert.equal(result.streamedToDisk, true);
    assert.equal(closed, true);
    assert.equal(aborted, false);
    const combined = new TextDecoder().decode(
      await new Blob(written as BlobPart[]).arrayBuffer()
    );
    assert.equal(combined, 'hello folder!');
  });

  it('downloadV2Streamed aborts provided writableStream when chunk fetch fails', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const blobKey = 'ws_test_writable_fail';

    globalThis.fetch = (async () => new Response(null, { status: 500 })) as typeof fetch;

    let closed = false;
    let aborted = false;

    await assert.rejects(
      () =>
        downloadV2Streamed(hkdfKey, makeV2Item(blobKey, 1), {
          resolveDownloadUrl: async () => 'https://r2.test/fail-writable',
          writableStream: {
            write: async () => undefined,
            close: async () => {
              closed = true;
            },
            abort: async () => {
              aborted = true;
            },
          },
        }),
      /Failed to fetch chunk/
    );

    assert.equal(closed, false);
    assert.equal(aborted, true);
  });

  it('resolveUploadConcurrency adapts to desktop, mobile touch, and Save-Data/2G', () => {
    assert.equal(resolveUploadConcurrency({ isTouchMobile: false, saveData: false }), 6);
    assert.equal(resolveUploadConcurrency({ isTouchMobile: true, saveData: false }), 2);
    assert.equal(resolveUploadConcurrency({ isTouchMobile: false, saveData: true }), 2);
    assert.equal(resolveUploadConcurrency({ isTouchMobile: false, effectiveType: '2g' }), 2);
    assert.equal(resolveUploadConcurrency({ isTouchMobile: false, effectiveType: 'slow-2g' }), 2);
  });

  it('uploadFileMultipart pauses without burning retries while page is hidden and resumes on visible', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const file = new File([new Uint8Array([10, 20, 30, 40])], 'clip.mp4', { type: 'video/mp4' });

    const listeners = new Map<string, Set<() => void>>();
    const winListeners = new Map<string, Set<() => void>>();
    const mockDoc = {
      visibilityState: 'visible' as 'visible' | 'hidden',
      addEventListener(type: string, fn: () => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type: string) {
        for (const fn of Array.from(listeners.get(type) ?? [])) fn();
      },
    };
    const mockWin = {
      addEventListener(type: string, fn: () => void) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        winListeners.get(type)?.delete(fn);
      },
    };
    (globalThis as { document?: unknown }).document = mockDoc;
    (globalThis as { window?: unknown }).window = mockWin;

    let putAttempts = 0;
    const pauseEvents: Array<'background' | 'offline' | null> = [];

    class MockPauseXhr {
      status = 0;
      upload: { onprogress?: (ev: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      onabort?: () => void;
      open() {}
      setRequestHeader() {}
      abort() {
        this.onabort?.();
      }
      send() {
        putAttempts += 1;
        origSetTimeout(() => {
          // Simulate iOS Safari suspending the page mid-PUT for 5 consecutive background failures
          // (more than MAX_PART_ATTEMPTS = 4) before returning to foreground.
          if (putAttempts <= 5) {
            mockDoc.visibilityState = 'hidden';
            this.onerror?.();
            origSetTimeout(() => {
              mockDoc.visibilityState = 'visible';
              mockDoc.dispatch('visibilitychange');
            }, 5);
          } else {
            this.status = 200;
            this.onload?.();
          }
        }, 0);
      }
    }
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = MockPauseXhr;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/mvp/upload-multipart/init') {
        return new Response(
          JSON.stringify({
            blobKey: 'ws_test/blob_pause_1',
            uploadId: 'upload_pause_1234',
            urls: [{ partNumber: 1, url: 'https://r2.test/part1' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/mvp/upload-multipart/parts') {
        return new Response(
          JSON.stringify({
            urls: [{ partNumber: 1, url: 'https://r2.test/part1-refreshed' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/mvp/upload-multipart/complete') {
        return new Response(
          JSON.stringify({
            item: {
              id: 'item_pause_ok',
              workspace_id: 'ws_test',
              kind: 'media',
              encrypted_meta: 'meta',
              encrypted_body: null,
              blob_key: 'ws_test/blob_pause_1',
              size_bytes: 4,
              chunk_count: 1,
              expires_at: null,
              created_at: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const result = await uploadFileMultipart(
      'ws_test',
      file,
      cryptoKey,
      hkdfKey,
      { title: 'clip.mp4', fileName: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 4 },
      'media',
      {
        onProgress: () => {},
        onPauseChange: (reason) => pauseEvents.push(reason),
      }
    );

    assert.equal(result.ok, true);
    assert.equal(putAttempts, 6);
    assert.equal(pauseEvents.includes('background'), true);
    assert.equal(pauseEvents[pauseEvents.length - 1], null);
  });

  it('uploadFileMultipart cancels cleanly when aborted while paused in background', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'paused-cancel.mp4', { type: 'video/mp4' });

    const listeners = new Map<string, Set<() => void>>();
    const mockDoc = {
      visibilityState: 'hidden' as 'visible' | 'hidden',
      addEventListener(type: string, fn: () => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners.get(type)?.delete(fn);
      },
    };
    (globalThis as { document?: unknown }).document = mockDoc;

    let abortEndpointCalled = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/mvp/upload-multipart/init') {
        return new Response(
          JSON.stringify({
            blobKey: 'ws_test/blob_pause_abort_1',
            uploadId: 'upload_pause_abort_1234',
            urls: [{ partNumber: 1, url: 'https://r2.test/part1' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/mvp/upload-multipart/abort') {
        abortEndpointCalled = true;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const controller = new AbortController();
    const result = await uploadFileMultipart(
      'ws_test',
      file,
      cryptoKey,
      hkdfKey,
      { title: 'paused-cancel.mp4', fileName: 'paused-cancel.mp4', mimeType: 'video/mp4', sizeBytes: 4 },
      'media',
      {
        signal: controller.signal,
        onProgress: () => {},
        onPauseChange: (reason) => {
          if (reason === 'background') {
            origSetTimeout(() => controller.abort(), 5);
          }
        },
      }
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.cancelled, true);
    }
    assert.equal(abortEndpointCalled, true);
    assert.equal(listeners.get('visibilitychange')?.size ?? 0, 0);
  });

  it('uploadFileMultipart does not burn retries when iOS fires XHR onerror after returning to visible', async () => {
    installFastTimers();
    const wmk = generateWorkspaceKey();
    const cryptoKey = await importWorkspaceKey(wmk);
    const hkdfKey = await importWorkspaceHkdfKey(wmk);
    const file = new File([new Uint8Array([10, 20, 30, 40])], 'ios-freeze.mp4', {
      type: 'video/mp4',
    });

    const listeners = new Map<string, Set<() => void>>();
    const winListeners = new Map<string, Set<() => void>>();
    const mockDoc = {
      visibilityState: 'visible' as 'visible' | 'hidden',
      addEventListener(type: string, fn: () => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type: string) {
        for (const fn of Array.from(listeners.get(type) ?? [])) fn();
      },
    };
    const mockWin = {
      addEventListener(type: string, fn: () => void) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        winListeners.get(type)?.delete(fn);
      },
    };
    (globalThis as { document?: unknown }).document = mockDoc;
    (globalThis as { window?: unknown }).window = mockWin;

    let putAttempts = 0;

    class MockIosFreezeXhr {
      status = 0;
      upload: { onprogress?: (ev: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      onabort?: () => void;
      open() {}
      setRequestHeader() {}
      abort() {
        this.onabort?.();
      }
      send() {
        putAttempts += 1;
        origSetTimeout(() => {
          // Simulate iOS Safari freezing JS on background: tab goes hidden, then becomes visible
          // BEFORE the killed XHR fires onerror. Repeat 5 times (> MAX_PART_ATTEMPTS = 4).
          if (putAttempts <= 5) {
            mockDoc.visibilityState = 'hidden';
            mockDoc.dispatch('visibilitychange');
            mockDoc.visibilityState = 'visible';
            mockDoc.dispatch('visibilitychange');
            this.onerror?.();
          } else {
            this.status = 200;
            this.onload?.();
          }
        }, 0);
      }
    }
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = MockIosFreezeXhr;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/mvp/upload-multipart/init') {
        return new Response(
          JSON.stringify({
            blobKey: 'ws_test/blob_ios_freeze_1',
            uploadId: 'upload_ios_freeze_1234',
            urls: [{ partNumber: 1, url: 'https://r2.test/part1' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/mvp/upload-multipart/parts') {
        return new Response(
          JSON.stringify({
            urls: [{ partNumber: 1, url: 'https://r2.test/part1-refreshed' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/mvp/upload-multipart/complete') {
        return new Response(
          JSON.stringify({
            item: {
              id: 'item_ios_freeze_ok',
              workspace_id: 'ws_test',
              kind: 'media',
              encrypted_meta: 'meta',
              encrypted_body: null,
              blob_key: 'ws_test/blob_ios_freeze_1',
              size_bytes: 4,
              chunk_count: 1,
              expires_at: null,
              created_at: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const result = await uploadFileMultipart(
      'ws_test',
      file,
      cryptoKey,
      hkdfKey,
      { title: 'ios-freeze.mp4', fileName: 'ios-freeze.mp4', mimeType: 'video/mp4', sizeBytes: 4 },
      'media',
      {
        onProgress: () => {},
      }
    );

    assert.equal(result.ok, true);
    assert.equal(putAttempts, 6);
    assert.equal(listeners.get('visibilitychange')?.size ?? 0, 0);
    assert.equal(winListeners.get('offline')?.size ?? 0, 0);
  });

  it('fileFingerprint stays stable across iOS Photos lastModified changes and distinguishes different content', async () => {
    const fileA1 = new File([new Uint8Array([1, 2, 3, 4])], 'IMG_001.MOV', { lastModified: 1000 });
    const fileA2 = new File([new Uint8Array([1, 2, 3, 4])], 'IMG_001.MOV', { lastModified: 9999 });
    const fileB = new File([new Uint8Array([9, 8, 7, 6])], 'IMG_001.MOV', { lastModified: 1000 });

    const fpA1 = await fileFingerprint('ws_test', fileA1);
    const fpA2 = await fileFingerprint('ws_test', fileA2);
    const fpB = await fileFingerprint('ws_test', fileB);

    assert.equal(fpA1, fpA2);
    assert.notEqual(fpA1, fpB);
  });
});
