import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { after, NextResponse } from 'next/server';
import { PLANS } from '@/lib/pricingplan';
import {
  CLIENT_ID_COOKIE_NAME,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
  withWorkspaceSession,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import {
  detectDeviceNameFromUserAgent,
  sanitizeClientInstanceId,
} from '@/lib/mvp/device-label';
import { SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import {
  loadSessionWorkspaceSnapshot,
  sanitizeDevices,
  sanitizeWorkspace,
} from '@/lib/mvp/workspace-snapshot';
import {
  deleteWorkspaceAndAccount,
  resolveOrAttachUserWorkspace,
} from '@/lib/mvp/workspace-store';

export async function GET(req: Request) {
  try {
    const cookieStore = await cookies();
    const snapshot = await loadSessionWorkspaceSnapshot(cookieStore, after);

    if (snapshot.status === 'ready') {
      const { payload } = snapshot;
      const hash = createHash('sha256');
      hash.update(
        [
          payload.workspace.id,
          payload.workspace.pair_code,
          payload.workspace.plan ?? 'free',
          payload.workspace.hasWrappedKey ? '1' : '0',
          payload.workspace.storage_limit_bytes,
          payload.workspace.max_devices,
          payload.usedBytes,
          payload.devices.map((d) => `${d.id}:${d.label}:${d.color_slot ?? ''}`).join(','),
        ].join('|')
      );
      for (const it of payload.items) {
        hash.update(`|${it.id}:${it.kind}:${it.encrypted_meta}:${it.encrypted_body ?? ''}`);
      }
      const etag = `W/"${hash.digest('hex').slice(0, 16)}"`;
      const backfillClientId = sanitizeClientInstanceId(snapshot.clientInstanceId);
      const needsClientIdCookie = Boolean(
        backfillClientId && !sanitizeClientInstanceId(cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value)
      );
      if (!needsClientIdCookie && req.headers.get('if-none-match') === etag) {
        return new NextResponse(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'private, no-cache' },
        });
      }
      const res = NextResponse.json(payload, {
        headers: { ETag: etag, 'Cache-Control': 'private, no-cache' },
      });
      if (needsClientIdCookie && backfillClientId) {
        setClientIdCookie(res, backfillClientId, Boolean(payload.isSharedDevice));
      }
      return res;
    }

    if (snapshot.status === 'disconnected') {
      const isSharedDevice = cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';
      const res = NextResponse.json({ error: 'Device disconnected.' }, { status: 401 });
      res.cookies.delete(SESSION_COOKIE_NAME);
      res.cookies.delete(AUTH_COOKIE_NAME);
      res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
      if (isSharedDevice) {
        res.cookies.delete(CLIENT_ID_COOKIE_NAME);
      }
      return res;
    }

    if (snapshot.status === 'unauthenticated') {
      return NextResponse.json(
        { error: 'Please sign in to open your feed.', code: 'AUTH_REQUIRED' },
        { status: 401 }
      );
    }

    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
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
          error: `Free plan is limited to ${PLANS.free.maxDevices} paired devices. Choose a device to replace.`,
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
    const isSharedDevice = cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';
    const res = NextResponse.json(
      {
        workspace: sanitizeWorkspace(result.workspace),
        devices: sanitizeDevices(result.devices),
        items: result.items,
        usedBytes: result.usedBytes,
        userEmail: auth.email,
        deviceId: result.deviceId,
        isSharedDevice,
      },
      { headers: { 'Cache-Control': 'private, no-cache' } }
    );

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
