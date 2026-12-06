import { NextResponse } from 'next/server';
import { mapStoreError, withWorkspaceSession } from '@/lib/mvp/api-context';
import { createUploadUrl, makeWorkspaceBlobKey } from '@/lib/mvp/blob-store';
import {
  computeSinglePartV2EncryptedBytes,
  getWorkspaceLimits,
  MULTIPART_THRESHOLD_BYTES,
} from '@/lib/mvp/constants';
import { getWorkspaceQuotaSummary } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  return withWorkspaceSession('mvp upload-url POST', 'Unable to prepare upload.', async ({ session }) => {
    const body = (await req.json().catch(() => null)) as { sizeBytes?: unknown } | null;
    const sizeBytes =
      typeof body?.sizeBytes === 'number' && Number.isFinite(body.sizeBytes) && body.sizeBytes > 0
        ? Math.floor(body.sizeBytes)
        : 0;

    if (sizeBytes <= 0 || sizeBytes > MULTIPART_THRESHOLD_BYTES) {
      return NextResponse.json(
        { error: 'Valid sizeBytes up to 16 MiB is required.' },
        { status: 400 }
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
    const expectedWireBytes = computeSinglePartV2EncryptedBytes(sizeBytes);
    const target = await createUploadUrl(blobKey, expectedWireBytes);

    return NextResponse.json(
      { blobKey, uploadUrl: target.url, mode: target.mode },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  });
}
