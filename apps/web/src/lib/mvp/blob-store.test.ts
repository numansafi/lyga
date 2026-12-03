import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import { R2BlobAdapter } from './adapters/blob-storage.ts';
import { createMultipartPartUrls, createUploadUrl } from './blob-store.ts';
import {
  CHUNK_SIZE_BYTES,
  MULTIPART_PART_PLAIN_BYTES,
  computeMultipartPartEncryptedBytes,
  computeSinglePartEncryptedBytes,
} from './constants.ts';
import {
  deriveFileKey,
  encryptFileChunked,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
} from './crypto.ts';

describe('blob-store & encrypted ContentLength signing', () => {
  it('computeSinglePartEncryptedBytes matches exact encryptFileChunked output length', async () => {
    const wmk = generateWorkspaceKey();
    const key = await importWorkspaceKey(wmk);

    const smallFile = new File([new Uint8Array(1024)], 'small.bin');
    const smallEnc = await encryptFileChunked(key, smallFile);
    assert.equal(smallEnc.blob.size, computeSinglePartEncryptedBytes(1024));

    // Boundary: exact 1 chunk (5 MiB) and 2 chunks (5 MiB + 1 byte)
    assert.equal(
      computeSinglePartEncryptedBytes(CHUNK_SIZE_BYTES),
      CHUNK_SIZE_BYTES + 32
    );
    assert.equal(
      computeSinglePartEncryptedBytes(CHUNK_SIZE_BYTES + 1),
      CHUNK_SIZE_BYTES + 1 + 64
    );
  });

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
