import { cookies } from 'next/headers';
import { after, NextResponse } from 'next/server';
import {
  CLIENT_ID_COOKIE_NAME,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
  withWorkspaceSession,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { detectDeviceNameFromUserAgent } from '@/lib/mvp/device-label';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import {
  deleteWorkspaceAndAccount,
  getOrCreateUserWorkspace,
  getWorkspaceState,
  resolveOrAttachUserWorkspace,
} from '@/lib/mvp/workspace-store';

function sanitizeWorkspace(workspace: Awaited<ReturnType<typeof getOrCreateUserWorkspace>>['workspace']) {
  const {
    wrapped_wmk,
    wmk_salt: _salt,
    wmk_iv: _iv,
    wmk_kdf_iterations: _iter,
    wmk_wrap_kind,
    wmk_fingerprint: _fp,
    ...rest
  } = workspace;
  return {
    ...rest,
    hasWrappedKey: Boolean(wrapped_wmk),
    wmkWrapKind: wmk_wrap_kind ?? null,
  };
}

function sanitizeDevices(devices: Awaited<ReturnType<typeof getOrCreateUserWorkspace>>['devices']) {
  return devices.map(({ id, workspace_id, label, color_slot, created_at, last_seen_at }) => ({
    id,
    workspace_id,
    label,
    color_slot: color_slot ?? null,
    created_at,
    last_seen_at,
  }));
}

export async function GET(req: Request) {
  try {
    const cookieStore = await cookies();
    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const session = decodeSessionToken(token);

    if (session) {
      const state = await getWorkspaceState(session.workspaceId, session.deviceId, after);
      if (state && (!auth || !state.workspace.user_id || state.workspace.user_id === auth.userId)) {
        let userEmail = auth?.email ?? null;
        if (!userEmail && state.workspace.user_id) {
          const supabase = getSupabaseAdmin();
          if (supabase) {
            try {
              const { data } = await supabase.auth.admin.getUserById(state.workspace.user_id);
              userEmail = data.user?.email ?? null;
            } catch {
              userEmail = null;
            }
          }
        }
        return NextResponse.json({
          ...state,
          devices: sanitizeDevices(state.devices),
          workspace: sanitizeWorkspace(state.workspace),
          userEmail,
          deviceId: session.deviceId,
        });
      }
      if (!state || !auth) {
        const res = NextResponse.json({ error: 'Device disconnected.' }, { status: 401 });
        res.cookies.delete(SESSION_COOKIE_NAME);
        res.cookies.delete(AUTH_COOKIE_NAME);
        res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
        return res;
      }
    }

    if (!auth) {
      return NextResponse.json(
        { error: 'Please sign in to open your feed.', code: 'AUTH_REQUIRED' },
        { status: 401 }
      );
    }

    const url = new URL(req.url);
    const queryLabel = url.searchParams.get('label')?.trim().slice(0, 40);
    const deviceLabel =
      queryLabel || detectDeviceNameFromUserAgent(req.headers.get('user-agent') ?? '');
    const queryDeviceId = url.searchParams.get('deviceId')?.trim() || undefined;
    const { candidateIds, assignedClientId } = resolveClientInstanceIds(
      cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
      url.searchParams.get('clientId')
    );
    const result = await resolveOrAttachUserWorkspace(
      auth.userId,
      deviceLabel,
      queryDeviceId,
      candidateIds.length > 0 ? candidateIds : [assignedClientId]
    );
    if (!result.ok) {
      return NextResponse.json(
        {
          error: 'Free plan is limited to 2 paired devices. Choose a device to replace.',
          code: 'DEVICE_LIMIT',
          maxDevices: result.workspace.max_devices,
          devices: result.devices.map((d) => ({
            id: d.id,
            label: d.label,
            last_seen_at: d.last_seen_at,
          })),
        },
        { status: 403 }
      );
    }
    const res = NextResponse.json({
      workspace: sanitizeWorkspace(result.workspace),
      devices: sanitizeDevices(result.devices),
      items: result.items,
      usedBytes: result.usedBytes,
      userEmail: auth.email,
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
    console.error('[mvp workspace GET]', err);
    return NextResponse.json({ error: 'Unable to load workspace.' }, { status: 500 });
  }
}

export async function DELETE() {
  return withWorkspaceSession(
    'mvp workspace DELETE',
    'Unable to delete account.',
    async ({ session, auth }) => {
      const deleted = await deleteWorkspaceAndAccount(
        session.workspaceId,
        session.deviceId,
        auth?.userId ?? null
      );
      if (!deleted) {
        return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
      }

      const res = NextResponse.json({ ok: true });
      res.cookies.delete(SESSION_COOKIE_NAME);
      res.cookies.delete(AUTH_COOKIE_NAME);
      res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
      res.cookies.delete(CLIENT_ID_COOKIE_NAME);
      return res;
    }
  );
}
