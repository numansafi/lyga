import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeWorkspaceBlobKey, saveLocalBlob } from './blob-store.ts';
import { serveLocalBlobResponse } from './local-blob-response.ts';

describe('serveLocalBlobResponse', () => {
  const prevDir = process.env.LYGA_MVP_DIR;
  let tempDir = '';
  let blobKey = '';
  let missingBlobKey = '';
  const sampleBytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

  before(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-local-blob-response-test-'));
    process.env.LYGA_MVP_DIR = tempDir;

    blobKey = makeWorkspaceBlobKey('ws-test-range');
    missingBlobKey = makeWorkspaceBlobKey('ws-test-missing');
    await saveLocalBlob(blobKey, sampleBytes);
  });

  after(async () => {
    if (prevDir === undefined) {
      delete process.env.LYGA_MVP_DIR;
    } else {
      process.env.LYGA_MVP_DIR = prevDir;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('serves a full 200 download with standard headers and merged extraHeaders', async () => {
    const req = new Request('http://localhost/api/mvp/blobs/test');
    const res = await serveLocalBlobResponse(req, blobKey, {
      'Cache-Control': 'private, no-store',
      'X-Custom-Test': 'enabled',
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.equal(res.headers.get('content-disposition'), 'attachment');
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-custom-test'), 'enabled');

    const body = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(body, sampleBytes);
  });

  it('serves a valid Range: bytes=0-3 request with 206, exact Content-Range, and Content-Length', async () => {
    const req = new Request('http://localhost/api/mvp/blobs/test', {
      headers: { range: 'bytes=0-3' },
    });
    const res = await serveLocalBlobResponse(req, blobKey, {
      'Cache-Control': 'private, no-store',
    });

    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.equal(res.headers.get('content-range'), 'bytes 0-3/16');
    assert.equal(res.headers.get('content-length'), '4');
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');

    const body = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(body, new Uint8Array([0, 1, 2, 3]));
  });

  it('returns 416 for reversed, malformed, or non-safe-integer Range headers', async () => {
    const badRanges = ['bytes=10-5', 'invalid-range', 'bytes=9007199254740992-'];
    for (const range of badRanges) {
      const req = new Request('http://localhost/api/mvp/blobs/test', {
        headers: { range },
      });
      const res = await serveLocalBlobResponse(req, blobKey, {
        'Cache-Control': 'private, no-store',
      });

      assert.equal(res.status, 416, `Expected 416 for Range: ${range}`);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      const json = (await res.json()) as { error?: string };
      assert.equal(json.error, 'Invalid Range header.');
    }
  });

  it('returns 416 with Content-Range: bytes */<totalSize> for out-of-bounds Range: bytes=9999-', async () => {
    const req = new Request('http://localhost/api/mvp/blobs/test', {
      headers: { range: 'bytes=9999-' },
    });
    const res = await serveLocalBlobResponse(req, blobKey, {
      'Cache-Control': 'private, no-store',
    });

    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), 'bytes */16');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const json = (await res.json()) as { error?: string };
    assert.equal(json.error, 'Requested range not satisfiable.');
  });

  it('returns 404 for missing blobs on both full and Range requests', async () => {
    const fullReq = new Request('http://localhost/api/mvp/blobs/missing');
    const fullRes = await serveLocalBlobResponse(fullReq, missingBlobKey, {
      'Cache-Control': 'private, no-store',
    });
    assert.equal(fullRes.status, 404);
    assert.equal(fullRes.headers.get('cache-control'), 'private, no-store');

    const rangeReq = new Request('http://localhost/api/mvp/blobs/missing', {
      headers: { range: 'bytes=0-3' },
    });
    const rangeRes = await serveLocalBlobResponse(rangeReq, missingBlobKey, {
      'Cache-Control': 'private, no-store',
    });
    assert.equal(rangeRes.status, 404);
    assert.equal(rangeRes.headers.get('cache-control'), 'private, no-store');
  });
});
