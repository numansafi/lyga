import { NextResponse } from 'next/server';
import { mapStoreError, withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  abortMultipartUpload,
  createMultipartPartUrls,
  createMultipartUpload,
  makeWorkspaceBlobKey,
} from '@/lib/mvp/blob-store';
import {
  computeMultipartPartEncryptedBytes,
  getWorkspaceLimits,
  MULTIPART_PART_PLAIN_BYTES,
} from '@/lib/mvp/constants';
import {
  getWorkspaceQuotaSummary,
  releaseUploadQuota,
  reserveUploadQuota,
} from '@/lib/mvp/workspace-store';

const INITIAL_URL_BATCH = 50;

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp upload-multipart init POST',
    'Unable to start multipart upload.',
    async ({ session }) => {
      const body = (await req.json().catch(() => null)) as {
        sizeBytes?: unknown;
        totalParts?: unknown;
      } | null;

      const sizeBytes =
        typeof body?.sizeBytes === 'number' &&
        Number.isFinite(body.sizeBytes) &&
        body.sizeBytes > 0
          ? Math.floor(body.sizeBytes)
          : 0;
      const totalParts =
        typeof body?.totalParts === 'number' &&
        Number.isInteger(body.totalParts) &&
        body.totalParts >= 1 &&
        body.totalParts <= 10000
          ? body.totalParts
          : 0;

      if (sizeBytes <= 0 || totalParts <= 0) {
        return NextResponse.json(
          { error: 'Valid sizeBytes and totalParts are required.' },
          { status: 400 }
        );
      }

      const expectedParts = Math.max(1, Math.ceil(sizeBytes / MULTIPART_PART_PLAIN_BYTES));
      if (totalParts !== expectedParts) {
        return NextResponse.json(
          {
            error: 'App was updated — refresh the page and try again.',
            code: 'CLIENT_VERSION_MISMATCH',
          },
          { status: 409 }
        );
      }

      const quota = await getWorkspaceQuotaSummary(session.workspaceId, session.deviceId);
      if (!quota.ok) {
        return mapStoreError('unauthorized');
      }
      const limits = getWorkspaceLimits(quota.workspace);
      if (sizeBytes > limits.maxFileBytes) {
        return mapStoreError('file_too_large');
      }
      if (quota.usedBytes + sizeBytes > quota.workspace.storage_limit_bytes) {
        return mapStoreError('storage_full');
      }

      const blobKey = makeWorkspaceBlobKey(session.workspaceId);
      const { uploadId, mode } = await createMultipartUpload(blobKey);

      try {
        const reservation = await reserveUploadQuota(
          session.workspaceId,
          session.deviceId,
          blobKey,
          uploadId,
          sizeBytes,
          totalParts
        );
        if (!reservation.ok) {
          await abortMultipartUpload(blobKey, uploadId).catch(() => undefined);
          if (reservation.reason === 'too_many_uploads') {
            return NextResponse.json(
              { error: 'Too many concurrent uploads. Wait for one to finish.' },
              { status: 429 }
            );
          }
          return mapStoreError(reservation.reason);
        }

        const batchCount = Math.min(INITIAL_URL_BATCH, totalParts);
        const partSpecs = Array.from({ length: batchCount }, (_, i) => {
          const partNumber = i + 1;
          return {
            partNumber,
            contentLength: computeMultipartPartEncryptedBytes(sizeBytes, partNumber),
          };
        });
        const { urls } = await createMultipartPartUrls(blobKey, uploadId, partSpecs);

        return NextResponse.json(
          {
            blobKey,
            uploadId,
            mode,
            urls,
          },
          { headers: { 'Cache-Control': 'private, no-store' } }
        );
      } catch (err) {
        await releaseUploadQuota(session.workspaceId, blobKey).catch(() => undefined);
        await abortMultipartUpload(blobKey, uploadId).catch(() => undefined);
        throw err;
      }
    }
  );
}
