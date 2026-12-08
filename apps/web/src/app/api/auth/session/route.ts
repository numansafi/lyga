import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import {
  CLIENT_ID_COOKIE_NAME,
  privateJson,
  SHARED_DEVICE_COOKIE_NAME,
} from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken, encodeAuthToken } from '@/lib/mvp/auth';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import { getWorkspaceState, removeWorkspaceDevice } from '@/lib/mvp/workspace-store';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export async function GET() {
  const cookieStore = await cookies();
  const session = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
  if (session) {
    return privateJson({ authenticated: true, user: session });
  }
  const wsSession = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (wsSession) {
    const state = await getWorkspaceState(wsSession.workspaceId, wsSession.deviceId);
    if (state) {
      return privateJson({ authenticated: true, workspaceId: wsSession.workspaceId });
    }
  }
  return privateJson({ authenticated: false }, 401);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      accessToken?: unknown;
      devEmail?: unknown;
      sharedDevice?: unknown;
    } | null;
    const sharedDevice = body?.sharedDevice === true;

    const supabase = getSupabaseAdmin();
    let userId = '';
    let email = '';

    if (supabase) {
      const accessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
      if (!accessToken) {
        return privateJson({ error: 'Access token is required.' }, 400);
      }
      const { data, error } = await supabase.auth.getUser(accessToken);
      if (error || !data.user) {
        return privateJson({ error: 'Invalid or expired sign-in session.' }, 401);
      }
      if (!data.user.email_confirmed_at && !data.user.confirmed_at) {
        return privateJson(
          {
            error:
              'Please confirm your email address using the link we sent you before signing in.',
          },
          403
        );
      }
      userId = data.user.id;
      email = data.user.email ?? 'user@lyga.app';
    } else if (process.env.NODE_ENV !== 'production') {
      const rawEmail = typeof body?.devEmail === 'string' ? body.devEmail.trim().toLowerCase() : '';
      if (!rawEmail || !rawEmail.includes('@')) {
        return privateJson({ error: 'Enter a valid email address.' }, 400);
      }
      const hash = createHash('sha256').update(rawEmail).digest('hex');
      userId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
      email = rawEmail;
    } else {
      return privateJson({ error: 'Auth service unavailable.' }, 500);
    }

    const SHARED_TTL_MS = 12 * 60 * 60 * 1000;
    const token = encodeAuthToken(
      { userId, email },
      sharedDevice ? SHARED_TTL_MS : undefined
    );
    const res = privateJson({ ok: true, user: { userId, email } });
    res.cookies.delete(SESSION_COOKIE_NAME);
    res.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      ...(sharedDevice ? {} : { maxAge: 60 * 60 * 24 * 30 }),
    });
    if (sharedDevice) {
      res.cookies.set(SHARED_DEVICE_COOKIE_NAME, '1', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
      });
    } else {
      res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
    }
    return res;
  } catch (err) {
    console.error('[auth session POST]', err);
    return privateJson({ error: 'Unable to sign in.' }, 500);
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  const isSharedDevice = cookieStore.get(SHARED_DEVICE_COOKIE_NAME)?.value === '1';
  const wsSession = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (isSharedDevice && wsSession) {
    await removeWorkspaceDevice(
      wsSession.workspaceId,
      wsSession.deviceId,
      wsSession.deviceId,
      { allowLastDevice: true }
    ).catch(() => undefined);
  }
  const res = privateJson({ ok: true });
  res.cookies.delete(AUTH_COOKIE_NAME);
  res.cookies.delete(SESSION_COOKIE_NAME);
  res.cookies.delete(SHARED_DEVICE_COOKIE_NAME);
  if (isSharedDevice) {
    res.cookies.delete(CLIENT_ID_COOKIE_NAME);
  }
  return res;
}
