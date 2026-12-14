import { cookies } from 'next/headers';
import {
  checkRateLimit,
  CLIENT_ID_COOKIE_NAME,
  mapStoreError,
  privateJson,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import { pairDeviceByCode } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  if (!checkRateLimit(req, 'pair', 15, 60_000)) {
    return privateJson({ error: 'Too many pairing attempts. Try again shortly.' }, 429);
  }
  try {
    const body = (await req.json().catch(() => null)) as {
      code?: unknown;
      label?: unknown;
      deviceId?: unknown;
      clientId?: unknown;
    } | null;
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    const label = typeof body?.label === 'string' ? body.label.trim() : 'Phone Browser';
    const deviceId =
      typeof body?.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : undefined;

    if (!code) {
      return privateJson({ error: 'Pairing code is required.' }, 400);
    }

    const cookieStore = await cookies();
    const existingSession = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    const candidateDeviceIds = [existingSession?.deviceId, deviceId].filter(
      (id): id is string => Boolean(id)
    );
    const { candidateIds, assignedClientId } = resolveClientInstanceIds(
      cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
      body?.clientId
    );
    const result = await pairDeviceByCode(
      code,
      label,
      candidateDeviceIds,
      candidateIds.length > 0 ? candidateIds : [assignedClientId]
    );
    if (!result.ok) {
      return mapStoreError(result.reason, { not_found: 'Workspace not found.' });
    }

    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);

    const res = privateJson({
      ok: true,
      workspaceId: result.workspace.id,
      deviceId: result.device.id,
    });

    setSessionCookie(
      res,
      {
        workspaceId: result.workspace.id,
        deviceId: result.device.id,
      },
      false
    );
    setClientIdCookie(
      res,
      result.device.client_instance_id ?? assignedClientId,
      false
    );
    res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);

    if (auth && (!result.workspace.user_id || auth.userId !== result.workspace.user_id)) {
      res.cookies.delete(AUTH_COOKIE_NAME);
    }

    return res;
  } catch (err) {
    console.error('[mvp pair POST]', err);
    return privateJson({ error: 'Unable to pair device.' }, 500);
  }
}
