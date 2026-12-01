import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  CLIENT_ID_COOKIE_NAME,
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
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as {
      replaceDeviceId?: unknown;
      clientId?: unknown;
      label?: unknown;
    } | null;

    const replaceDeviceId =
      typeof body?.replaceDeviceId === 'string' ? body.replaceDeviceId.trim() : '';
    if (!replaceDeviceId) {
      return NextResponse.json({ error: 'Device to replace is required.' }, { status: 400 });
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
      return NextResponse.json({ error: 'Device to replace was not found.' }, { status: 404 });
    }

    const res = NextResponse.json({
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
    return NextResponse.json({ error: 'Unable to replace device.' }, { status: 500 });
  }
}
