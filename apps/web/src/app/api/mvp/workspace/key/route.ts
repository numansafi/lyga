import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { PLANS } from '@/lib/pricingplan';
import {
  CLIENT_ID_COOKIE_NAME,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { detectDeviceNameFromUserAgent } from '@/lib/mvp/device-label';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import {
  getWorkspaceState,
  getWorkspaceWrappedKey,
  resetWorkspaceKeyAndFeed,
  resolveOrAttachUserWorkspace,
  saveWorkspaceWrappedKey,
  type WorkspaceWrappedKeyRow,
} from '@/lib/mvp/workspace-store';
import { parseWrappedKeyRow } from '@/lib/mvp/workspace-domain';

async function resolveWorkspaceContext(
  req: Request,
  allowDeviceLimitRead = false
): Promise<
  | {
      ok: true;
      workspaceId: string;
      deviceId: string;
      newDeviceId?: string;
      clientInstanceId?: string;
      hasExistingData: boolean;
      isSharedDevice: boolean;
      wrappedKey?: WorkspaceWrappedKeyRow | null;
    }
  | { ok: false; reason: 'auth_required' | 'device_limit' }
> {
  const cookieStore = await cookies();
  const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
  const session = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  const isSharedDevice = cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';

  if (session) {
    const state = await getWorkspaceState(session.workspaceId, session.deviceId);
    if (state && (!auth || !state.workspace.user_id || state.workspace.user_id === auth.userId)) {
      return {
        ok: true,
        workspaceId: session.workspaceId,
        deviceId: session.deviceId,
        hasExistingData: state.items.length > 0 || state.devices.length > 1,
        isSharedDevice,
        wrappedKey: parseWrappedKeyRow(state.workspace),
      };
    }
  }

  if (!auth) return { ok: false, reason: 'auth_required' };

  const url = new URL(req.url);
  const queryLabel = url.searchParams.get('label')?.trim().slice(0, 40);
  const deviceLabel =
    queryLabel || detectDeviceNameFromUserAgent(req.headers.get('user-agent') ?? '');
  const queryDeviceId = url.searchParams.get('deviceId')?.trim() || undefined;
  const { candidateIds, assignedClientId } = resolveClientInstanceIds(
    cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
    url.searchParams.get('clientId')
  );
  const created = await resolveOrAttachUserWorkspace(
    auth.userId,
    deviceLabel,
    queryDeviceId,
    candidateIds.length > 0 ? candidateIds : [assignedClientId]
  );
  if (!created.ok) {
    if (allowDeviceLimitRead) {
      return {
        ok: true,
        workspaceId: created.workspace.id,
        deviceId: '',
        hasExistingData: true,
        isSharedDevice,
        wrappedKey: parseWrappedKeyRow(created.workspace),
      };
    }
    return { ok: false, reason: 'device_limit' };
  }
  return {
    ok: true,
    workspaceId: created.workspace.id,
    deviceId: created.deviceId,
    newDeviceId: created.deviceId,
    clientInstanceId: created.clientInstanceId ?? assignedClientId,
    hasExistingData: created.items.length > 0 || created.devices.length > 1,
    isSharedDevice,
    wrappedKey: parseWrappedKeyRow(created.workspace),
  };
}

function attachNewDeviceCookies(
  res: NextResponse,
  ctx: { workspaceId: string; newDeviceId?: string; clientInstanceId?: string; isSharedDevice: boolean }
): void {
  if (!ctx.newDeviceId) return;
  setSessionCookie(
    res,
    { workspaceId: ctx.workspaceId, deviceId: ctx.newDeviceId },
    ctx.isSharedDevice
  );
  if (ctx.clientInstanceId) {
    setClientIdCookie(res, ctx.clientInstanceId, ctx.isSharedDevice);
  }
}

export async function GET(req: Request) {
  try {
    const ctx = await resolveWorkspaceContext(req, true);
    if (!ctx.ok) {
      return NextResponse.json(
        {
          error:
            ctx.reason === 'device_limit'
              ? `Free plan is limited to ${PLANS.free.maxDevices} paired devices.`
              : 'Authentication required.',
          code: ctx.reason === 'device_limit' ? 'DEVICE_LIMIT' : 'AUTH_REQUIRED',
        },
        { status: ctx.reason === 'device_limit' ? 403 : 401 }
      );
    }
    const wrappedKey =
      ctx.wrappedKey !== undefined ? ctx.wrappedKey : await getWorkspaceWrappedKey(ctx.workspaceId);
    const res = NextResponse.json(
      {
        workspaceId: ctx.workspaceId,
        deviceId: ctx.deviceId,
        hasWrappedKey: Boolean(wrappedKey),
        hasExistingData: ctx.hasExistingData,
        wrappedKey,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
    attachNewDeviceCookies(res, ctx);
    return res;
  } catch (err) {
    console.error('[mvp workspace/key GET]', err);
    return NextResponse.json({ error: 'Unable to load workspace key metadata.' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const ctx = await resolveWorkspaceContext(req);
    if (!ctx.ok) {
      return NextResponse.json(
        {
          error:
            ctx.reason === 'device_limit'
              ? `Free plan is limited to ${PLANS.free.maxDevices} paired devices.`
              : 'Authentication required.',
          code: ctx.reason === 'device_limit' ? 'DEVICE_LIMIT' : 'AUTH_REQUIRED',
        },
        { status: ctx.reason === 'device_limit' ? 403 : 401 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      wrappedWmk?: unknown;
      salt?: unknown;
      iv?: unknown;
      iterations?: unknown;
      kind?: unknown;
      fingerprint?: unknown;
      reset?: unknown;
    } | null;

    const wrappedWmk = typeof body?.wrappedWmk === 'string' ? body.wrappedWmk.trim() : '';
    const salt = typeof body?.salt === 'string' ? body.salt.trim() : '';
    const iv = typeof body?.iv === 'string' ? body.iv.trim() : '';
    const iterations = typeof body?.iterations === 'number' ? Math.floor(body.iterations) : 0;
    const kind = body?.kind === 'password' ? 'password' : null;
    const fingerprint = typeof body?.fingerprint === 'string' ? body.fingerprint.trim() : '';
    const reset = body?.reset === true;

    if (!wrappedWmk || !salt || !iv || !fingerprint || !kind || iterations < 100_000) {
      return NextResponse.json({ error: 'Invalid wrapped key payload.' }, { status: 400 });
    }

    if (reset) {
      const ok = await resetWorkspaceKeyAndFeed(ctx.workspaceId, ctx.deviceId, {
        wrappedWmk,
        salt,
        iv,
        iterations,
        kind,
        fingerprint,
      });
      if (!ok) {
        return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
      }
      const res = NextResponse.json({ ok: true, workspaceId: ctx.workspaceId, kind, reset: true });
      attachNewDeviceCookies(res, ctx);
      return res;
    }

    const saved = await saveWorkspaceWrappedKey(ctx.workspaceId, {
      wrappedWmk,
      salt,
      iv,
      iterations,
      kind,
      fingerprint,
    });

    if (!saved.ok) {
      return NextResponse.json(
        {
          error:
            saved.reason === 'fingerprint_mismatch'
              ? 'This workspace already has a different encryption key. Unlock from a paired device or backup link first.'
              : 'Workspace not found.',
          code: saved.reason,
        },
        { status: saved.reason === 'fingerprint_mismatch' ? 409 : 404 }
      );
    }

    const res = NextResponse.json({ ok: true, workspaceId: ctx.workspaceId, kind });
    attachNewDeviceCookies(res, ctx);
    return res;
  } catch (err) {
    console.error('[mvp workspace/key PUT]', err);
    return NextResponse.json({ error: 'Unable to save workspace key.' }, { status: 500 });
  }
}
