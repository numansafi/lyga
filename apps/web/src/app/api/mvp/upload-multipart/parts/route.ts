import { NextResponse } from 'next/server';
import { mapStoreError, withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  assertSafeBlobKey,
  createMultipartPartUrls,
  listUploadedParts,
} from '@/lib/mvp/blob-store';
import { computeMultipartPartEncryptedBytes } from '@/lib/mvp/constants';
import { verifyUploadSession, verifyWorkspaceDevice } from '@/lib/mvp/workspace-store';

const MAX_PART_URLS_PER_REQUEST = 50;

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp upload-multipart parts POST',
    'Unable to sign upload parts.',
    async ({ session }) => {
      const body = (await req.json().catch(() => null)) as {
        blobKey?: unknown;
        uploadId?: unknown;
        partNumbers?: unknown;
        includeUploadedParts?: unknown;
      } | null;

      const blobKey = typeof body?.blobKey === 'string' ? body.blobKey : '';
      const uploadId = typeof body?.uploadId === 'string' ? body.uploadId : '';
      const includeUploadedParts = body?.includeUploadedParts === true;
      const partNumbers = Array.isArray(body?.partNumbers)
        ? body.partNumbers.filter(
            (n): n is number => Number.isInteger(n) && n >= 1 && n <= 10000
          )
        : [];

      if (!blobKey || !uploadId || partNumbers.length > MAX_PART_URLS_PER_REQUEST) {
        return NextResponse.json(
          { error: `Valid blobKey, uploadId, and up to ${MAX_PART_URLS_PER_REQUEST} partNumbers are required.` },
          { status: 400 }
        );
      }

      try {
        assertSafeBlobKey(blobKey);
      } catch {
        return NextResponse.json({ error: 'Invalid blobKey.' }, { status: 400 });
      }

      const [hasDevice, owned] = await Promise.all([
        verifyWorkspaceDevice(session.workspaceId, session.deviceId),
        verifyUploadSession(session.workspaceId, blobKey, uploadId),
      ]);
      if (!hasDevice) {
        return mapStoreError('unauthorized');
      }
      if (!owned.ok) {
        return NextResponse.json({ error: 'Upload session not found.' }, { status: 404 });
      }
      if (partNumbers.some((partNumber) => partNumber > owned.totalParts)) {
        return NextResponse.json(
          { error: 'Requested partNumber exceeds upload totalParts.' },
          { status: 400 }
        );
      }

      const partSpecs = partNumbers.map((partNumber) => ({
        partNumber,
        contentLength: computeMultipartPartEncryptedBytes(owned.sizeBytes, partNumber),
      }));

      const [uploaded, signed] = await Promise.all([
        includeUploadedParts ? listUploadedParts(blobKey, uploadId) : Promise.resolve([]),
        partSpecs.length > 0
          ? createMultipartPartUrls(blobKey, uploadId, partSpecs)
          : Promise.resolve({ urls: [], mode: 'r2' as const }),
      ]);

      return NextResponse.json(
        {
          urls: signed.urls,
          uploadedParts: uploaded.map((p) => p.partNumber),
          mode: signed.mode,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
  );
}
