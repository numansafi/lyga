import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import { R2BlobAdapter } from './adapters/blob-storage.ts';
import {
  abortMultipartUpload,
  assertSafeBlobKey,
  completeMultipartUpload,
  createDownloadUrl,
  createMultipartPartUrls,
  createMultipartUpload,
  createUploadUrl,
  deleteBlob,
  deleteBlobsBatch,
  getBlobByteLength,
  isWorkspaceOwnedBlobKey,
  listUploadedParts,
  makeWorkspaceBlobKey,
  readLocalBlob,
  readLocalBlobRange,
  saveLocalBlob,
  saveLocalMultipartPart,
} from './blob-store.ts';
import {
  MULTIPART_PART_PLAIN_BYTES,
  computeMultipartPartEncryptedBytes,
  computeSinglePartV2EncryptedBytes,
} from './constants.ts';
import {
  deriveFileKey,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
} from './crypto.ts';

describe('blob-store & encrypted ContentLength signing', () => {

  it('computeMultipartPartEncryptedBytes matches exact encryptFileFrameV2 frame length', async () => {
    const wmk = generateWorkspaceKey();
    const hkdf = await importWorkspaceHkdfKey(wmk);
    const fileKey = await deriveFileKey(hkdf, 'ws_123_abc12345');

    const tailPlainBytes = 4096;
    const totalPlainBytes = MULTIPART_PART_PLAIN_BYTES + tailPlainBytes;

    const frame0 = await encryptFileFrameV2(fileKey, new Uint8Array(512), 0, 2);
    assert.equal(frame0.byteLength, 512 + 32);

    assert.equal(
      computeMultipartPartEncryptedBytes(totalPlainBytes, 1),
      MULTIPART_PART_PLAIN_BYTES + 32
    );
    assert.equal(
      computeMultipartPartEncryptedBytes(totalPlainBytes, 2),
      tailPlainBytes + 32
    );

    const singleFrame = await encryptFileFrameV2(fileKey, new Uint8Array(1024), 0, 1);
    assert.equal(singleFrame.byteLength, computeSinglePartV2EncryptedBytes(1024));
    assert.equal(
      computeSinglePartV2EncryptedBytes(5 * 1024 * 1024 + 1),
      5 * 1024 * 1024 + 1 + 32
    );
  });

  it('signs exact content-length header into R2 single-part and multipart presigned URLs', async () => {
    const s3 = new S3Client({
      region: 'auto',
      endpoint: 'https://test-account.r2.cloudflarestorage.com',
      credentials: {
        accessKeyId: 'test-access-key',
        secretAccessKey: 'test-secret-key',
      },
    });
    const r2 = new R2BlobAdapter(s3, 'test-bucket');

    const single = await r2.createUploadUrl('ws_abc_12345678', 4128);
    const singleUrl = new URL(single.url);
    assert.match(singleUrl.searchParams.get('X-Amz-SignedHeaders') ?? '', /content-length/);

    const parts = await r2.createMultipartPartUrls('ws_abc_12345678', 'upload-1', [
      { partNumber: 1, contentLength: MULTIPART_PART_PLAIN_BYTES + 32 },
      { partNumber: 2, contentLength: 2048 },
    ]);
    assert.equal(parts.urls.length, 2);
    for (const u of parts.urls) {
      const parsed = new URL(u.url);
      assert.match(parsed.searchParams.get('X-Amz-SignedHeaders') ?? '', /content-length/);
    }
  });

  it('validates contentLength bounds in blob-store facade', async () => {
    await assert.rejects(() => createUploadUrl('ws_abc_12345678', 0));
    await assert.rejects(() => createUploadUrl('ws_abc_12345678', -5));
    await assert.rejects(() =>
      createMultipartPartUrls('ws_abc_12345678', 'upload-id-1234', [
        { partNumber: 1, contentLength: 0 },
      ])
    );
  });
});

describe('blob-store facade guards and local delegation', () => {
  const prevEnv = {
    LYGA_MVP_DIR: process.env.LYGA_MVP_DIR,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  };
  let tempDir = '';

  before(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-blob-store-test-'));
    process.env.LYGA_MVP_DIR = tempDir;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;
  });

  after(async () => {
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('validates blob keys and workspace ownership prefixes', () => {
    assert.doesNotThrow(() => assertSafeBlobKey('ws_abc_12345678'));
    assert.throws(() => assertSafeBlobKey('short'), /Invalid blob key/);
    assert.throws(() => assertSafeBlobKey('../escape123'), /Invalid blob key/);
    assert.throws(() => assertSafeBlobKey('bad key with spaces'), /Invalid blob key/);

    const key = makeWorkspaceBlobKey('ws:123/abc');
    assert.match(key, /^ws_ws123abc_[0-9a-f]{32}$/);
    assert.equal(isWorkspaceOwnedBlobKey(key, 'ws:123/abc'), true);
    assert.equal(isWorkspaceOwnedBlobKey(key, 'ws_other'), false);
    assert.equal(isWorkspaceOwnedBlobKey(key, '!!!'), false);
  });

  it('delegates single-part blob lifecycle and skips invalid keys in batch delete', async () => {
    const key1 = makeWorkspaceBlobKey('ws1');
    const key2 = makeWorkspaceBlobKey('ws1');

    const up = await createUploadUrl(key1, 11);
    assert.deepEqual(up, { url: `/api/mvp/blobs/${key1}`, mode: 'local' });

    const down = await createDownloadUrl(key1);
    assert.deepEqual(down, { url: `/api/mvp/blobs/${key1}`, mode: 'local' });

    const payload = new TextEncoder().encode('hello-lyga!');
    await saveLocalBlob(key1, payload);
    await saveLocalBlob(key2, new Uint8Array([1, 2, 3]));

    assert.equal(await getBlobByteLength(key1), 11);
    assert.equal((await readLocalBlob(key1))?.toString('utf8'), 'hello-lyga!');
    const slice = await readLocalBlobRange(key1, 6, 9);
    assert.equal(slice?.chunk.toString('utf8'), 'lyga');

    await deleteBlob(key1);
    assert.equal(await getBlobByteLength(key1), null);

    // No-op when all keys are invalid
    await deleteBlobsBatch(['bad', '../nope']);
    assert.equal(await getBlobByteLength(key2), 3);

    // Deletes valid keys while skipping invalid ones
    await deleteBlobsBatch(['bad', key2]);
    assert.equal(await getBlobByteLength(key2), null);
  });

  it('validates uploadId/partNumber and runs multipart facade lifecycle', async () => {
    const key = makeWorkspaceBlobKey('ws_mp');
    const { uploadId, mode } = await createMultipartUpload(key);
    assert.equal(mode, 'local');

    await assert.rejects(() => createMultipartPartUrls(key, 'short', [1]), /Invalid upload ID/);
    await assert.rejects(() => createMultipartPartUrls(key, 'bad..uploadId', [1]), /Invalid upload ID/);
    await assert.rejects(() => createMultipartPartUrls(key, uploadId, [0]), /Invalid part number/);
    await assert.rejects(() => createMultipartPartUrls(key, uploadId, [10001]), /Invalid part number/);
    await assert.rejects(() => saveLocalMultipartPart(uploadId, 0, new Uint8Array([1])), /Invalid part number/);
    await assert.rejects(() => saveLocalMultipartPart('bad..id!', 1, new Uint8Array([1])), /Invalid upload ID/);
    await assert.rejects(() => saveLocalMultipartPart('has/slash/id', 1, new Uint8Array([1])), /Invalid upload ID/);
    await assert.rejects(() => listUploadedParts(key, 'has/slash/id'), /Invalid upload ID/);
    await assert.rejects(() => completeMultipartUpload(key, '////////'), /Invalid upload ID/);
    await assert.rejects(() => abortMultipartUpload(key, '././././'), /Invalid upload ID/);

    // Accepts opaque R2/S3-style upload IDs (+, /, =, >256 chars) for presigned URLs
    const r2UploadId = `${'ABm+CD/EF0123456789='.repeat(15)}==`;
    assert.ok(r2UploadId.length > 256);
    const r2PartUrls = await createMultipartPartUrls(key, r2UploadId, [1]);
    assert.equal(r2PartUrls.urls.length, 1);
    assert.ok(r2PartUrls.urls[0].url.includes(encodeURIComponent(r2UploadId)));

    const partUrls = await createMultipartPartUrls(key, uploadId, [1, { partNumber: 2, contentLength: 4 }]);
    assert.equal(partUrls.mode, 'local');
    assert.equal(partUrls.urls.length, 2);

    await saveLocalMultipartPart(uploadId, 1, new TextEncoder().encode('part1-'));
    await saveLocalMultipartPart(uploadId, 2, new TextEncoder().encode('part2'));

    const listed = await listUploadedParts(key, uploadId);
    assert.deepEqual(
      listed.map((p) => ({ partNumber: p.partNumber, size: p.size })),
      [
        { partNumber: 1, size: 6 },
        { partNumber: 2, size: 5 },
      ]
    );

    const completed = await completeMultipartUpload(key, uploadId, 2);
    assert.equal(completed.sizeBytes, 11);
    assert.equal((await readLocalBlob(key))?.toString('utf8'), 'part1-part2');

    // Abort cleans up staged multipart upload
    const key2 = makeWorkspaceBlobKey('ws_mp');
    const up2 = await createMultipartUpload(key2);
    await saveLocalMultipartPart(up2.uploadId, 1, new Uint8Array([9, 9]));
    await abortMultipartUpload(key2, up2.uploadId);
    assert.deepEqual(await listUploadedParts(key2, up2.uploadId), []);
  });
});
