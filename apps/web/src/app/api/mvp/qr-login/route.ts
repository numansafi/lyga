import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  CLIENT_ID_COOKIE_NAME,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
} from '@/lib/mvp/api-context';
import {
  createQrLoginChallenge,
  pollQrLoginChallenge,
} from '@/lib/mvp/qr-login-store';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import { pairDeviceByCode } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  if (!checkRateLimit(req, 'qr-login', 20, 60_000)) {
    return NextResponse.json({ error: 'Too many QR requests. Try again shortly.' }, { status: 429 });
  }
  try {
    const challenge = await createQrLoginChallenge();
    return NextResponse.json(challenge);
  } catch (err) {
    console.error('[mvp qr-login POST]', err);
    return NextResponse.json(
      { error: 'Unable to create QR session.' },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get('id')?.trim() ?? '';
  const secret = url.searchParams.get('secret')?.trim() ?? '';
  const label = url.searchParams.get('label')?.trim() || 'Desktop Browser';

  if (!id || !secret) {
    return NextResponse.json({ status: 'expired' }, { status: 400 });
  }

  try {
    const state = await pollQrLoginChallenge(id, secret);
    if (state.status !== 'approved') {
      return NextResponse.json(state);
    }

    const cookieStore = await cookies();
    const session = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    const queryDeviceId = url.searchParams.get('deviceId')?.trim() || undefined;
    const { candidateIds, assignedClientId } = resolveClientInstanceIds(
      cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
      url.searchParams.get('clientId')
    );
    const existingDeviceId = session?.deviceId ?? queryDeviceId;

    const paired = await pairDeviceByCode(
      state.pairCode,
      label,
      existingDeviceId,
      candidateIds.length > 0 ? candidateIds : [assignedClientId]
    );
    if (!paired.ok) {
      return NextResponse.json(
        {
          status: 'error',
          code: paired.reason,
          error:
            paired.reason === 'device_limit'
              ? 'Free plan is limited to 2 paired devices. Disconnect one in Devices, or sign in with your email.'
              : 'Workspace not found.',
        },
        { status: paired.reason === 'device_limit' ? 403 : 404 }
      );
    }

    const res = NextResponse.json({
      status: 'approved',
      workspaceId: paired.workspace.id,
      deviceId: paired.device.id,
      encryptedWmk: state.encryptedWmk,
    });

    setSessionCookie(res, {
      workspaceId: paired.workspace.id,
      deviceId: paired.device.id,
    });
    setClientIdCookie(res, paired.device.client_instance_id ?? assignedClientId);

    return res;
  } catch (err) {
    console.error('[mvp qr-login GET]', err);
    return NextResponse.json(
      {
        status: 'error',
        error: 'Unable to complete QR pairing.',
      },
      { status: 500 }
    );
  }
}
