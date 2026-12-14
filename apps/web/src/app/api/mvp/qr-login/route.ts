import { cookies } from 'next/headers';
import { PLANS } from '@/lib/pricingplan';
import {
  checkRateLimit,
  CLIENT_ID_COOKIE_NAME,
  privateJson,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
  SHARED_DEVICE_COOKIE_NAME,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import {
  createQrLoginChallenge,
  pollQrLoginChallenge,
} from '@/lib/mvp/qr-login-store';
import { pairDeviceByCode } from '@/lib/mvp/workspace-store';

export async function POST(req: Request) {
  if (!checkRateLimit(req, 'qr-login', 20, 60_000)) {
    return privateJson({ error: 'Too many QR requests. Try again shortly.' }, 429);
  }
  try {
    const challenge = await createQrLoginChallenge();
    return privateJson(challenge);
  } catch (err) {
    console.error('[mvp qr-login POST]', err);
    return privateJson(
      { error: 'Unable to create QR session.' },
      500
    );
  }
}

export async function GET(req: Request) {
  if (!checkRateLimit(req, 'qr-login-poll', 60, 60_000)) {
    return privateJson({ status: 'error', error: 'Too many requests.' }, 429);
  }
  const url = new URL(req.url);
  const id = url.searchParams.get('id')?.trim() ?? '';
  const secret = url.searchParams.get('secret')?.trim() ?? '';
  const label = url.searchParams.get('label')?.trim() || 'Desktop Browser';
  const deviceId = url.searchParams.get('deviceId')?.trim() || undefined;

  if (!id || !secret) {
    return privateJson({ status: 'expired' }, 400);
  }

  try {
    const state = await pollQrLoginChallenge(id, secret);
    if (state.status !== 'approved') {
      return privateJson(state);
    }

    const cookieStore = await cookies();
    const existingSession = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    const candidateDeviceIds = [existingSession?.deviceId, deviceId].filter(
      (id): id is string => Boolean(id)
    );
    const { candidateIds, assignedClientId } = resolveClientInstanceIds(
      cookieStore.get(CLIENT_ID_COOKIE_NAME)?.value,
      url.searchParams.get('clientId')
    );

    const paired = await pairDeviceByCode(
      state.pairCode,
      label,
      candidateDeviceIds,
      candidateIds.length > 0 ? candidateIds : [assignedClientId]
    );
    if (!paired.ok) {
      return privateJson(
        {
          status: 'error',
          code: paired.reason,
          error:
            paired.reason === 'device_limit'
              ? `Free plan is limited to ${PLANS.free.maxDevices} paired devices. Disconnect one in Devices, or sign in with your email.`
              : 'Workspace not found.',
        },
        paired.reason === 'device_limit' ? 403 : 404
      );
    }

    const res = privateJson({
      status: 'approved',
      workspaceId: paired.workspace.id,
      deviceId: paired.device.id,
      encryptedWmk: state.encryptedWmk,
    });

    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    const sharedParam = url.searchParams.get('sharedDevice');
    const isSharedDevice =
      sharedParam === '1'
        ? true
        : sharedParam === '0'
          ? false
          : cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';

    setSessionCookie(
      res,
      {
        workspaceId: paired.workspace.id,
        deviceId: paired.device.id,
      },
      isSharedDevice
    );
    setClientIdCookie(
      res,
      paired.device.client_instance_id ?? assignedClientId,
      isSharedDevice
    );

    if (isSharedDevice) {
      res.cookies.set(SHARED_DEVICE_COOKIE_NAME, '1', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
      });
    } else {
      res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
    }

    if (auth && (!paired.workspace.user_id || auth.userId !== paired.workspace.user_id)) {
      res.cookies.delete(AUTH_COOKIE_NAME);
    }

    return res;
  } catch (err) {
    console.error('[mvp qr-login GET]', err);
    return privateJson(
      {
        status: 'error',
        error: 'Unable to complete QR pairing.',
      },
      500
    );
  }
}
