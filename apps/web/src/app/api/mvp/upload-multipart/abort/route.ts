import { mapStoreError, privateJson, withWorkspaceSession } from '@/lib/mvp/api-context';
import { abortMultipartUpload, assertSafeBlobKey } from '@/lib/mvp/blob-store';
import {
  releaseUploadQuota,
  verifyUploadSession,
  verifyWorkspaceDevice,
} from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp upload-multipart abort POST',
    'Unable to abort multipart upload.',
    async ({ session }) => {
      const body = (await req.json().catch(() => null)) as {
        blobKey?: unknown;
        uploadId?: unknown;
      } | null;

      const blobKey = typeof body?.blobKey === 'string' ? body.blobKey : '';
      const uploadId = typeof body?.uploadId === 'string' ? body.uploadId : '';

      if (!blobKey || !uploadId) {
        return privateJson(
          { error: 'blobKey and uploadId are required.' },
          400
        );
      }

      try {
        assertSafeBlobKey(blobKey);
      } catch {
        return privateJson({ error: 'Invalid blobKey.' }, 400);
      }

      const [hasDevice, owned] = await Promise.all([
        verifyWorkspaceDevice(session.workspaceId, session.deviceId),
        verifyUploadSession(session.workspaceId, blobKey, uploadId),
      ]);
      if (!hasDevice) {
        return mapStoreError('unauthorized');
      }
      if (!owned.ok) {
        return privateJson({ error: 'Upload session not found.' }, 404);
      }

      await abortMultipartUpload(blobKey, uploadId).catch(() => undefined);
      await releaseUploadQuota(session.workspaceId, blobKey);

      return privateJson({ ok: true });
    }
  );
}
