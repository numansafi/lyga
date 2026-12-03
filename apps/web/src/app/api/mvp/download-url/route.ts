import { NextResponse } from 'next/server';
import { mapStoreError, withWorkspaceSession } from '@/lib/mvp/api-context';
import { createDownloadUrl } from '@/lib/mvp/blob-store';
import { getItemBlobKeyForDevice } from '@/lib/mvp/workspace-store';

export async function GET(req: Request) {
  return withWorkspaceSession('mvp download-url GET', 'Unable to prepare download.', async ({ session }) => {
    const itemId = new URL(req.url).searchParams.get('id') ?? '';
    if (!itemId) {
      return NextResponse.json({ error: 'Item ID is required.' }, { status: 400 });
    }

    const found = await getItemBlobKeyForDevice(session.workspaceId, session.deviceId, itemId);
    if (!found.ok) {
      return mapStoreError(
        found.reason,
        found.reason === 'not_found' ? { not_found: 'File not found.' } : undefined
      );
    }

    const target = await createDownloadUrl(found.blobKey);
    return NextResponse.json(
      { downloadUrl: target.url, mode: target.mode },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  });
}
