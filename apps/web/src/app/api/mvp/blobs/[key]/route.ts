import { after } from 'next/server';
import {
  PRIVATE_NO_STORE_HEADERS,
  privateJson,
  withWorkspaceSession,
} from '@/lib/mvp/api-context';
import {
  assertSafeBlobKey,
  isWorkspaceOwnedBlobKey,
  saveLocalBlob,
} from '@/lib/mvp/blob-store';
import { getWorkspaceLimits } from '@/lib/mvp/constants';
import { serveLocalBlobResponse } from '@/lib/mvp/local-blob-response';
import { getWorkspaceState } from '@/lib/mvp/workspace-store';

export async function PUT(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  return withWorkspaceSession('mvp blobs PUT', 'Unable to store blob.', async ({ session }) => {
    const [{ key }, state] = await Promise.all([
      context.params,
      getWorkspaceState(session.workspaceId, session.deviceId, after),
    ]);
    if (!state) {
      return privateJson({ error: 'Unauthorized.' }, 401);
    }

    try {
      assertSafeBlobKey(key);
    } catch {
      return privateJson({ error: 'Unable to store blob.' }, 400);
    }
    if (!isWorkspaceOwnedBlobKey(key, session.workspaceId)) {
      return privateJson({ error: 'Forbidden blob key.' }, 403);
    }

    const maxAllowedBytes = getWorkspaceLimits(state.workspace).maxFileBytes + 4 * 1024 * 1024;
    const contentLen = Number(req.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLen) && contentLen > maxAllowedBytes) {
      return privateJson({ error: 'File exceeds size limit.' }, 413);
    }

    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxAllowedBytes) {
      return privateJson({ error: 'File exceeds size limit.' }, 413);
    }
    if (state.usedBytes + buf.byteLength > state.workspace.storage_limit_bytes + 4 * 1024 * 1024) {
      return privateJson({ error: 'Workspace storage limit reached.' }, 413);
    }

    await saveLocalBlob(key, buf);
    return privateJson({ ok: true });
  });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  return withWorkspaceSession('mvp blobs GET', 'Unable to read blob.', async ({ session }) => {
    const [{ key }, state] = await Promise.all([
      context.params,
      getWorkspaceState(session.workspaceId, session.deviceId, after),
    ]);
    try {
      assertSafeBlobKey(key);
    } catch {
      return privateJson({ error: 'Unable to read blob.' }, 400);
    }

    if (!state || !state.items.some((it) => it.blob_key === key)) {
      return privateJson({ error: 'Not found.' }, 404);
    }

    return serveLocalBlobResponse(req, key, PRIVATE_NO_STORE_HEADERS);
  });
}
