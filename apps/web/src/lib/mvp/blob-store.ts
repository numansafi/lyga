import { randomBytes } from 'node:crypto';
import {
  getBlobStorage,
  readLocalBlobFile,
  readLocalBlobFileRange,
  saveLocalBlobFile,
  saveLocalMultipartPartFile,
  type MultipartPartSpec,
  type UploadedPartInfo,
} from './adapters/blob-storage.ts';

export type { MultipartPartSpec, UploadedPartInfo };

const SAFE_KEY_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const SAFE_UPLOAD_ID_REGEX = /^[a-zA-Z0-9._~-]{8,256}$/;

function assertSafeUploadId(uploadId: string): void {
  if (!SAFE_UPLOAD_ID_REGEX.test(uploadId) || uploadId.includes('..')) {
    throw new Error('Invalid upload ID.');
  }
}

export function assertSafeBlobKey(blobKey: string): void {
  if (!SAFE_KEY_REGEX.test(blobKey)) {
    throw new Error('Invalid blob key.');
  }
}

export function makeWorkspaceBlobKey(workspaceId: string): string {
  const cleanWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `ws_${cleanWs}_${randomBytes(16).toString('hex')}`;
}

export function isWorkspaceOwnedBlobKey(blobKey: string, workspaceId: string): boolean {
  const cleanWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanWs) return false;
  return blobKey.startsWith(`ws_${cleanWs}_`);
}

export async function getBlobByteLength(blobKey: string): Promise<number | null> {
  assertSafeBlobKey(blobKey);
  return getBlobStorage().getByteLength(blobKey);
}

export async function createUploadUrl(
  blobKey: string,
  contentLength?: number
): Promise<{ url: string; mode: 'r2' | 'local' }> {
  assertSafeBlobKey(blobKey);
  if (contentLength !== undefined && (!Number.isFinite(contentLength) || contentLength <= 0)) {
    throw new Error('Invalid upload contentLength.');
  }
  return getBlobStorage().createUploadUrl(blobKey, contentLength);
}

export async function createDownloadUrl(blobKey: string): Promise<{ url: string; mode: 'r2' | 'local' }> {
  assertSafeBlobKey(blobKey);
  return getBlobStorage().createDownloadUrl(blobKey);
}

export async function saveLocalBlob(blobKey: string, data: Uint8Array): Promise<void> {
  assertSafeBlobKey(blobKey);
  await saveLocalBlobFile(blobKey, data);
}

export async function readLocalBlob(blobKey: string): Promise<Buffer | null> {
  assertSafeBlobKey(blobKey);
  return readLocalBlobFile(blobKey);
}

export async function deleteBlob(blobKey: string): Promise<void> {
  assertSafeBlobKey(blobKey);
  await getBlobStorage().deleteBlob(blobKey);
}

export async function deleteBlobsBatch(blobKeys: readonly string[]): Promise<void> {
  const validKeys: string[] = [];
  for (const key of blobKeys) {
    try {
      assertSafeBlobKey(key);
      validKeys.push(key);
    } catch {
      // skip invalid keys
    }
  }
  if (validKeys.length === 0) return;
  await getBlobStorage().deleteBlobsBatch(validKeys);
}

export async function createMultipartUpload(
  blobKey: string
): Promise<{ uploadId: string; mode: 'r2' | 'local' }> {
  assertSafeBlobKey(blobKey);
  return getBlobStorage().createMultipartUpload(blobKey);
}

export async function createMultipartPartUrls(
  blobKey: string,
  uploadId: string,
  partSpecs: readonly MultipartPartSpec[]
): Promise<{ urls: Array<{ partNumber: number; url: string }>; mode: 'r2' | 'local' }> {
  assertSafeBlobKey(blobKey);
  assertSafeUploadId(uploadId);

  for (const spec of partSpecs) {
    const partNumber = typeof spec === 'number' ? spec : spec.partNumber;
    const contentLength = typeof spec === 'number' ? undefined : spec.contentLength;
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
      throw new Error(`Invalid part number: ${partNumber}`);
    }
    if (contentLength !== undefined && (!Number.isFinite(contentLength) || contentLength <= 0)) {
      throw new Error(`Invalid part contentLength: ${contentLength}`);
    }
  }

  return getBlobStorage().createMultipartPartUrls(blobKey, uploadId, partSpecs);
}

export async function saveLocalMultipartPart(
  uploadId: string,
  partNumber: number,
  data: Uint8Array
): Promise<void> {
  assertSafeUploadId(uploadId);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
    throw new Error(`Invalid part number: ${partNumber}`);
  }
  await saveLocalMultipartPartFile(uploadId, partNumber, data);
}

export async function listUploadedParts(
  blobKey: string,
  uploadId: string
): Promise<UploadedPartInfo[]> {
  assertSafeBlobKey(blobKey);
  assertSafeUploadId(uploadId);
  return getBlobStorage().listUploadedParts(blobKey, uploadId);
}

export async function completeMultipartUpload(
  blobKey: string,
  uploadId: string,
  expectedParts?: number
): Promise<{ sizeBytes: number }> {
  assertSafeBlobKey(blobKey);
  assertSafeUploadId(uploadId);
  return getBlobStorage().completeMultipartUpload(blobKey, uploadId, expectedParts);
}

export async function abortMultipartUpload(blobKey: string, uploadId: string): Promise<void> {
  assertSafeBlobKey(blobKey);
  assertSafeUploadId(uploadId);
  await getBlobStorage().abortMultipartUpload(blobKey, uploadId);
}

export async function readLocalBlobRange(
  blobKey: string,
  start: number,
  endInclusive?: number
): Promise<{ chunk: Buffer; totalSize: number; start: number; end: number } | null> {
  assertSafeBlobKey(blobKey);
  return readLocalBlobFileRange(blobKey, start, endInclusive);
}
