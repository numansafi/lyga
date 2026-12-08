import { cookies } from 'next/headers';
import {
  CLIENT_ID_COOKIE_NAME,
  privateJson,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { detectDeviceNameFromUserAgent } from '@/lib/mvp/device-label';
import { replaceWorkspaceDeviceForUser } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    if (!auth) {
      return privateJson({ error: 'Authentication required.' }, 401);
    }

    const body = (await req.json().catch(() => null)) as {
      replaceDeviceId?: unknown;
      clientId?: unknown;
      label?: unknown;
    } | null;

    const replaceDeviceId =
      typeof body?.replaceDeviceId === 'string' ? body.replaceDeviceId.trim() : '';
    if (!replaceDeviceId) {
      return privateJson({ error: 'Device to replace is required.' }, 400);
    }

    const { candidateIds, assignedClientId } = resolveClientInstanceIds(
      cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
      body?.clientId
    );
    const fallbackLabel = detectDeviceNameFromUserAgent(req.headers.get('user-agent') ?? '');
    const label =
      typeof body?.label === 'string' && body.label.trim() ? body.label.trim() : fallbackLabel;

    const result = await replaceWorkspaceDeviceForUser(
      auth.userId,
      replaceDeviceId,
      label,
      candidateIds.length > 0 ? candidateIds : [assignedClientId]
    );
    if (!result.ok) {
      return privateJson({ error: 'Device to replace was not found.' }, 404);
    }

    const res = privateJson({
      ok: true,
      workspaceId: result.workspace.id,
      deviceId: result.deviceId,
    });
    const isSharedDevice = cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';
    setSessionCookie(
      res,
      {
        workspaceId: result.workspace.id,
        deviceId: result.deviceId,
      },
      isSharedDevice
    );
    setClientIdCookie(res, result.clientInstanceId ?? assignedClientId, isSharedDevice);
    return res;
  } catch (err) {
    console.error('[mvp workspace replace-device POST]', err);
    return privateJson({ error: 'Unable to replace device.' }, 500);
  }
}
