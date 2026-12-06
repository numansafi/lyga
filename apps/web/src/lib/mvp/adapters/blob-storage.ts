import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface UploadedPartInfo {
  partNumber: number;
  size: number;
  eTag?: string;
}

export type MultipartPartSpec = number | { partNumber: number; contentLength?: number };

function normalizePartSpecs(
  parts: readonly MultipartPartSpec[]
): Array<{ partNumber: number; contentLength?: number }> {
  return parts.map((p) => (typeof p === 'number' ? { partNumber: p } : p));
}

export interface BlobStorage {
  readonly mode: 'r2' | 'local';
  getByteLength(blobKey: string): Promise<number | null>;
  createUploadUrl(
    blobKey: string,
    contentLength?: number
  ): Promise<{ url: string; mode: 'r2' | 'local' }>;
  createDownloadUrl(blobKey: string): Promise<{ url: string; mode: 'r2' | 'local' }>;
  deleteBlob(blobKey: string): Promise<void>;
  putBlob(blobKey: string, body: Uint8Array, contentType?: string): Promise<void>;
  deleteBlobsBatch(blobKeys: readonly string[]): Promise<void>;
  createMultipartUpload(blobKey: string): Promise<{ uploadId: string; mode: 'r2' | 'local' }>;
  createMultipartPartUrls(
    blobKey: string,
    uploadId: string,
    partNumbers: readonly MultipartPartSpec[]
  ): Promise<{ urls: Array<{ partNumber: number; url: string }>; mode: 'r2' | 'local' }>;
  listUploadedParts(blobKey: string, uploadId: string): Promise<UploadedPartInfo[]>;
  completeMultipartUpload(
    blobKey: string,
    uploadId: string,
    expectedParts?: number
  ): Promise<{ sizeBytes: number }>;
  abortMultipartUpload(blobKey: string, uploadId: string): Promise<void>;
}

function getLocalBlobsDir(): string {
  return process.env.LYGA_MVP_DIR
    ? path.join(process.env.LYGA_MVP_DIR, 'blobs')
    : path.resolve(process.cwd(), '..', '..', '.lyga-dev-data', 'blobs');
}

function getR2Config() {
  if (process.env.LYGA_LOCAL_MODE === 'true') {
    return null;
  }
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

let cachedR2: { cacheKey: string; client: S3Client; bucket: string } | null = null;

function getR2Client(): { client: S3Client; bucket: string } | null {
  const cfg = getR2Config();
  if (!cfg) return null;
  const cacheKey = `${cfg.accountId}:${cfg.accessKeyId}:${cfg.secretAccessKey}:${cfg.bucket}`;
  if (cachedR2 && cachedR2.cacheKey === cacheKey) {
    return { client: cachedR2.client, bucket: cachedR2.bucket };
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  cachedR2 = { cacheKey, client, bucket: cfg.bucket };
  return { client, bucket: cfg.bucket };
}

function assertContiguousParts(parts: UploadedPartInfo[], expectedParts?: number): void {
  if (parts.length === 0) {
    throw new Error('No parts uploaded.');
  }
  if (expectedParts !== undefined && parts.length !== expectedParts) {
    throw new Error(`Expected ${expectedParts} parts, found ${parts.length}.`);
  }
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].partNumber !== i + 1) {
      throw new Error(`Missing part ${i + 1}.`);
    }
  }
}

export class R2BlobAdapter implements BlobStorage {
  readonly mode = 'r2' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(client: S3Client, bucket: string) {
    this.client = client;
    this.bucket = bucket;
  }

  async getByteLength(blobKey: string): Promise<number | null> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: blobKey,
        })
      );
      return typeof head.ContentLength === 'number' ? head.ContentLength : null;
    } catch {
      return null;
    }
  }

  async createUploadUrl(
    blobKey: string,
    contentLength?: number
  ): Promise<{ url: string; mode: 'r2' }> {
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: blobKey,
      ContentType: 'application/octet-stream',
      ...(typeof contentLength === 'number' && contentLength > 0
        ? { ContentLength: contentLength }
        : {}),
    });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: 900 });
    return { url, mode: 'r2' };
  }

  async createDownloadUrl(blobKey: string): Promise<{ url: string; mode: 'r2' }> {
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: blobKey,
    });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: 900 });
    return { url, mode: 'r2' };
  }

  async deleteBlob(blobKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: blobKey }));
  }

  async putBlob(blobKey: string, body: Uint8Array, contentType?: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: blobKey,
        Body: body,
        ContentType: contentType || 'application/octet-stream',
      })
    );
  }

  async deleteBlobsBatch(blobKeys: readonly string[]): Promise<void> {
    for (let i = 0; i < blobKeys.length; i += 1000) {
      const batch = blobKeys.slice(i, i + 1000);
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
    }
  }

  async createMultipartUpload(blobKey: string): Promise<{ uploadId: string; mode: 'r2' }> {
    const res = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: blobKey,
        ContentType: 'application/octet-stream',
      })
    );
    if (!res.UploadId) {
      throw new Error('R2 did not return an UploadId.');
    }
    return { uploadId: res.UploadId, mode: 'r2' };
  }

  async createMultipartPartUrls(
    blobKey: string,
    uploadId: string,
    partSpecs: readonly MultipartPartSpec[]
  ): Promise<{ urls: Array<{ partNumber: number; url: string }>; mode: 'r2' }> {
    const specs = normalizePartSpecs(partSpecs);
    const urls = await Promise.all(
      specs.map(async ({ partNumber, contentLength }) => {
        const cmd = new UploadPartCommand({
          Bucket: this.bucket,
          Key: blobKey,
          UploadId: uploadId,
          PartNumber: partNumber,
          ...(typeof contentLength === 'number' && contentLength > 0
            ? { ContentLength: contentLength }
            : {}),
        });
        const url = await getSignedUrl(this.client, cmd, { expiresIn: 900 });
        return { partNumber, url };
      })
    );
    return { urls, mode: 'r2' };
  }

  async listUploadedParts(blobKey: string, uploadId: string): Promise<UploadedPartInfo[]> {
    const parts: UploadedPartInfo[] = [];
    let partNumberMarker: string | undefined;

    for (;;) {
      const res = await this.client.send(
        new ListPartsCommand({
          Bucket: this.bucket,
          Key: blobKey,
          UploadId: uploadId,
          PartNumberMarker: partNumberMarker,
        })
      );

      for (const p of res.Parts ?? []) {
        if (typeof p.PartNumber === 'number') {
          parts.push({
            partNumber: p.PartNumber,
            size: p.Size ?? 0,
            eTag: p.ETag,
          });
        }
      }

      if (!res.IsTruncated || !res.NextPartNumberMarker) {
        break;
      }
      partNumberMarker = String(res.NextPartNumberMarker);
    }

    parts.sort((a, b) => a.partNumber - b.partNumber);
    return parts;
  }

  async completeMultipartUpload(
    blobKey: string,
    uploadId: string,
    expectedParts?: number
  ): Promise<{ sizeBytes: number }> {
    const parts = await this.listUploadedParts(blobKey, uploadId);
    assertContiguousParts(parts, expectedParts);

    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: blobKey,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts.map((p) => ({
            PartNumber: p.partNumber,
            ETag: p.eTag,
          })),
        },
      })
    );

    const head = await this.client.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: blobKey,
      })
    );
    return { sizeBytes: head.ContentLength ?? 0 };
  }

  async abortMultipartUpload(blobKey: string, uploadId: string): Promise<void> {
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: blobKey,
        UploadId: uploadId,
      })
    );
  }
}

export class LocalFsBlobAdapter implements BlobStorage {
  readonly mode = 'local' as const;

  async getByteLength(blobKey: string): Promise<number | null> {
    try {
      const st = await stat(path.join(getLocalBlobsDir(), blobKey));
      return st.size;
    } catch {
      return null;
    }
  }

  async createUploadUrl(
    blobKey: string,
    _contentLength?: number
  ): Promise<{ url: string; mode: 'local' }> {
    return { url: `/api/mvp/blobs/${blobKey}`, mode: 'local' };
  }

  async createDownloadUrl(blobKey: string): Promise<{ url: string; mode: 'local' }> {
    return { url: `/api/mvp/blobs/${blobKey}`, mode: 'local' };
  }

  async deleteBlob(blobKey: string): Promise<void> {
    await rm(path.join(getLocalBlobsDir(), blobKey), { force: true });
  }

  async putBlob(blobKey: string, body: Uint8Array): Promise<void> {
    const filePath = path.join(getLocalBlobsDir(), blobKey);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, body);
  }

  async deleteBlobsBatch(blobKeys: readonly string[]): Promise<void> {
    const dir = getLocalBlobsDir();
    await Promise.allSettled(blobKeys.map((key) => rm(path.join(dir, key), { force: true })));
  }

  async createMultipartUpload(): Promise<{ uploadId: string; mode: 'local' }> {
    const uploadId = randomUUID();
    const partsDir = path.join(getLocalBlobsDir(), '.parts', uploadId);
    await mkdir(partsDir, { recursive: true });
    return { uploadId, mode: 'local' };
  }

  async createMultipartPartUrls(
    blobKey: string,
    uploadId: string,
    partSpecs: readonly MultipartPartSpec[]
  ): Promise<{ urls: Array<{ partNumber: number; url: string }>; mode: 'local' }> {
    const specs = normalizePartSpecs(partSpecs);
    return {
      urls: specs.map(({ partNumber }) => ({
        partNumber,
        url: `/api/mvp/blobs/${blobKey}/part?uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`,
      })),
      mode: 'local',
    };
  }

  async listUploadedParts(_blobKey: string, uploadId: string): Promise<UploadedPartInfo[]> {
    const partsDir = path.join(getLocalBlobsDir(), '.parts', uploadId);
    try {
      const entries = await readdir(partsDir);
      const parts: UploadedPartInfo[] = [];
      for (const entry of entries) {
        const match = /^part-(\d+)$/.exec(entry);
        if (!match) continue;
        const partNumber = Number(match[1]);
        const st = await stat(path.join(partsDir, entry));
        parts.push({ partNumber, size: st.size });
      }
      parts.sort((a, b) => a.partNumber - b.partNumber);
      return parts;
    } catch {
      return [];
    }
  }

  async completeMultipartUpload(
    blobKey: string,
    uploadId: string,
    expectedParts?: number
  ): Promise<{ sizeBytes: number }> {
    const parts = await this.listUploadedParts(blobKey, uploadId);
    assertContiguousParts(parts, expectedParts);

    const dir = getLocalBlobsDir();
    await mkdir(dir, { recursive: true });
    const targetPath = path.join(dir, blobKey);
    const partsDir = path.join(dir, '.parts', uploadId);

    const fh = await open(targetPath, 'wx');
    try {
      for (const p of parts) {
        const chunk = await readFile(path.join(partsDir, `part-${p.partNumber}`));
        await fh.write(chunk);
      }
    } finally {
      await fh.close();
    }

    const st = await stat(targetPath);
    await rm(partsDir, { recursive: true, force: true });
    return { sizeBytes: st.size };
  }

  async abortMultipartUpload(_blobKey: string, uploadId: string): Promise<void> {
    await rm(path.join(getLocalBlobsDir(), '.parts', uploadId), { recursive: true, force: true });
  }
}

const localFsAdapter = new LocalFsBlobAdapter();

export function getBlobStorage(): BlobStorage {
  const r2 = getR2Client();
  if (r2) {
    return new R2BlobAdapter(r2.client, r2.bucket);
  }
  return localFsAdapter;
}

export function saveLocalBlobFile(blobKey: string, data: Uint8Array): Promise<void> {
  const dir = getLocalBlobsDir();
  return mkdir(dir, { recursive: true }).then(() =>
    writeFile(path.join(dir, blobKey), data, { flag: 'wx' })
  );
}

export async function readLocalBlobFile(blobKey: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(getLocalBlobsDir(), blobKey));
  } catch {
    return null;
  }
}

export async function saveLocalMultipartPartFile(
  uploadId: string,
  partNumber: number,
  data: Uint8Array
): Promise<void> {
  const partsDir = path.join(getLocalBlobsDir(), '.parts', uploadId);
  await mkdir(partsDir, { recursive: true });
  await writeFile(path.join(partsDir, `part-${partNumber}`), data);
}

export async function readLocalBlobFileRange(
  blobKey: string,
  start: number,
  endInclusive?: number
): Promise<{ chunk: Buffer; totalSize: number; start: number; end: number } | null> {
  const filePath = path.join(getLocalBlobsDir(), blobKey);
  try {
    const fh = await open(filePath, 'r');
    try {
      const st = await fh.stat();
      const totalSize = st.size;
      if (totalSize === 0) {
        return { chunk: Buffer.alloc(0), totalSize: 0, start: 0, end: 0 };
      }

      const clampedStart = Math.max(0, Math.min(start, totalSize - 1));
      const clampedEnd =
        endInclusive !== undefined
          ? Math.max(clampedStart, Math.min(endInclusive, totalSize - 1))
          : totalSize - 1;
      const length = clampedEnd - clampedStart + 1;
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await fh.read(buffer, 0, length, clampedStart);

      return {
        chunk: buffer.subarray(0, bytesRead),
        totalSize,
        start: clampedStart,
        end: clampedStart + bytesRead - 1,
      };
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}
