import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import {
  getBlobStorage,
  LocalFsBlobAdapter,
  R2BlobAdapter,
  readLocalBlobFile,
  readLocalBlobFileRange,
  saveLocalBlobFile,
  saveLocalMultipartPartFile,
} from './blob-storage.ts';

describe('blob-storage adapters', () => {
  const prevEnv = {
    LYGA_MVP_DIR: process.env.LYGA_MVP_DIR,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  };
  let tempDir = '';

  function clearR2Env() {
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;
  }

  beforeEach(async () => {
    clearR2Env();
    if (!tempDir) {
      tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-blob-storage-test-'));
    }
    process.env.LYGA_MVP_DIR = tempDir;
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

  it('selects LocalFsBlobAdapter or cached R2BlobAdapter based on R2 env config', () => {
    assert.equal(getBlobStorage().mode, 'local');

    process.env.R2_ACCOUNT_ID = 'acct-1';
    process.env.R2_ACCESS_KEY_ID = 'key-1';
    process.env.R2_SECRET_ACCESS_KEY = 'secret-1';
    process.env.R2_BUCKET_NAME = 'bucket-1';

    const r2First = getBlobStorage();
    const r2Second = getBlobStorage();
    assert.equal(r2First.mode, 'r2');
    assert.equal(r2Second.mode, 'r2');

    // Cache invalidation when bucket changes
    process.env.R2_BUCKET_NAME = 'bucket-2';
    const r2Third = getBlobStorage();
    assert.equal(r2Third.mode, 'r2');
  });

  it('handles R2BlobAdapter commands, pagination, batching, and error paths', async () => {
    const sentCommands: unknown[] = [];
    let listCallCount = 0;

    const fakeS3 = {
      async send(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
        sentCommands.push(cmd);
        const name = cmd.constructor.name;
        if (name === 'HeadObjectCommand') {
          if (cmd.input.Key === 'missing') throw new Error('NotFound');
          if (cmd.input.Key === 'no-length') return {};
          return { ContentLength: 2048 };
        }
        if (name === 'CreateMultipartUploadCommand') {
          if (cmd.input.Key === 'no-upload-id') return {};
          return { UploadId: 'r2-upload-123' };
        }
        if (name === 'ListPartsCommand') {
          listCallCount += 1;
          if (cmd.input.Key === 'empty-parts') {
            return { Parts: [], IsTruncated: false };
          }
          if (cmd.input.Key === 'gap-parts') {
            return {
              Parts: [
                { PartNumber: 1, Size: 5, ETag: '"e1"' },
                { PartNumber: 3, Size: 5, ETag: '"e3"' },
              ],
              IsTruncated: false,
            };
          }
          if (listCallCount === 1) {
            return {
              Parts: [
                { PartNumber: 2, Size: 512, ETag: '"e2"' },
                { Size: 10 }, // skipped because PartNumber is missing
              ],
              IsTruncated: true,
              NextPartNumberMarker: 2,
            };
          }
          return {
            Parts: [{ PartNumber: 1, Size: 1024, ETag: '"e1"' }],
            IsTruncated: false,
          };
        }
        return {};
      },
    } as unknown as S3Client;

    const r2 = new R2BlobAdapter(fakeS3, 'my-bucket');

    assert.equal(await r2.getByteLength('present'), 2048);
    assert.equal(await r2.getByteLength('no-length'), null);
    assert.equal(await r2.getByteLength('missing'), null);

    await r2.deleteBlob('present');

    // 1005 keys splits into 2 DeleteObjectsCommand batches (1000 + 5)
    const manyKeys = Array.from({ length: 1005 }, (_, i) => `key_${i}`);
    const beforeBatchCount = sentCommands.length;
    await r2.deleteBlobsBatch(manyKeys);
    assert.equal(sentCommands.length - beforeBatchCount, 2);

    assert.deepEqual(await r2.createMultipartUpload('ok-key'), {
      uploadId: 'r2-upload-123',
      mode: 'r2',
    });
    await assert.rejects(() => r2.createMultipartUpload('no-upload-id'), /UploadId/);

    // Paginated list + sort + complete
    const completed = await r2.completeMultipartUpload('ok-key', 'r2-upload-123', 2);
    assert.deepEqual(completed, { sizeBytes: 2048 });

    // Contiguous part assertions
    await assert.rejects(
      () => r2.completeMultipartUpload('empty-parts', 'up-1'),
      /No parts uploaded/
    );
    await assert.rejects(
      () => r2.completeMultipartUpload('gap-parts', 'up-1', 3),
      /Expected 3 parts, found 2/
    );
    await assert.rejects(
      () => r2.completeMultipartUpload('gap-parts', 'up-1'),
      /Missing part 2/
    );

    await r2.abortMultipartUpload('ok-key', 'r2-upload-123');

    // Real S3Client presigns download URL cleanly offline
    const realS3 = new S3Client({
      region: 'auto',
      endpoint: 'https://test-account.r2.cloudflarestorage.com',
      credentials: { accessKeyId: 'ak', secretAccessKey: 'sk' },
    });
    const presigner = new R2BlobAdapter(realS3, 'my-bucket');
    const dl = await presigner.createDownloadUrl('ws_a_12345678');
    assert.equal(dl.mode, 'r2');
    assert.match(dl.url, /https:\/\/my-bucket\.test-account\.r2\.cloudflarestorage\.com\/ws_a_12345678/);
  });

  it('covers LocalFsBlobAdapter and local file range helpers', async () => {
    const adapter = new LocalFsBlobAdapter();
    const key1 = 'ws_local_blob_01';
    const key2 = 'ws_local_blob_02';

    assert.equal(await adapter.getByteLength(key1), null);
    assert.deepEqual(await adapter.createUploadUrl(key1), {
      url: `/api/mvp/blobs/${key1}`,
      mode: 'local',
    });
    assert.deepEqual(await adapter.createDownloadUrl(key1), {
      url: `/api/mvp/blobs/${key1}`,
      mode: 'local',
    });

    await saveLocalBlobFile(key1, new TextEncoder().encode('0123456789'));
    await saveLocalBlobFile(key2, new Uint8Array([1, 2]));
    // Duplicate write with wx flag fails
    await assert.rejects(() => saveLocalBlobFile(key1, new Uint8Array([1])));

    assert.equal(await adapter.getByteLength(key1), 10);
    assert.equal((await readLocalBlobFile(key1))?.toString('utf8'), '0123456789');
    assert.equal(await readLocalBlobFile('missing_blob_key'), null);

    // Range reads: missing, empty, open-ended, bounded, clamped
    assert.equal(await readLocalBlobFileRange('missing_blob_key', 0), null);
    await saveLocalBlobFile('empty_blob_key', new Uint8Array(0));
    const emptyRange = await readLocalBlobFileRange('empty_blob_key', 0, 10);
    assert.deepEqual(emptyRange, {
      chunk: Buffer.alloc(0),
      totalSize: 0,
      start: 0,
      end: 0,
    });

    const openRange = await readLocalBlobFileRange(key1, 4);
    assert.equal(openRange?.chunk.toString('utf8'), '456789');
    assert.deepEqual(
      { totalSize: openRange?.totalSize, start: openRange?.start, end: openRange?.end },
      { totalSize: 10, start: 4, end: 9 }
    );

    const clamped = await readLocalBlobFileRange(key1, -5, 999);
    assert.equal(clamped?.chunk.toString('utf8'), '0123456789');
    assert.equal(clamped?.start, 0);
    assert.equal(clamped?.end, 9);

    await adapter.deleteBlob(key1);
    assert.equal(await adapter.getByteLength(key1), null);

    await adapter.deleteBlobsBatch([key2, 'empty_blob_key']);
    assert.equal(await adapter.getByteLength(key2), null);

    // Multipart lifecycle on local filesystem
    const mpKey = 'ws_local_mp_01';
    const { uploadId } = await adapter.createMultipartUpload();
    const partUrls = await adapter.createMultipartPartUrls(mpKey, uploadId, [1, 2]);
    assert.equal(partUrls.mode, 'local');
    assert.match(partUrls.urls[0].url, /partNumber=1/);

    await saveLocalMultipartPartFile(uploadId, 2, new TextEncoder().encode('world'));
    await saveLocalMultipartPartFile(uploadId, 1, new TextEncoder().encode('hello-'));
    // Unrelated file in parts dir should be ignored by listUploadedParts
    await writeFile(path.join(tempDir, 'blobs', '.parts', uploadId, 'ignore.txt'), 'x');

    const parts = await adapter.listUploadedParts(mpKey, uploadId);
    assert.deepEqual(
      parts.map((p) => p.partNumber),
      [1, 2]
    );
    assert.deepEqual(await adapter.listUploadedParts(mpKey, 'nonexistent-upload'), []);

    await assert.rejects(
      () => adapter.completeMultipartUpload(mpKey, uploadId, 3),
      /Expected 3 parts/
    );
    const done = await adapter.completeMultipartUpload(mpKey, uploadId, 2);
    assert.equal(done.sizeBytes, 11);
    assert.equal((await readLocalBlobFile(mpKey))?.toString('utf8'), 'hello-world');

    const up2 = await adapter.createMultipartUpload();
    await saveLocalMultipartPartFile(up2.uploadId, 1, new Uint8Array([42]));
    await adapter.abortMultipartUpload('ignored', up2.uploadId);
    assert.deepEqual(await adapter.listUploadedParts('ignored', up2.uploadId), []);
  });
});
