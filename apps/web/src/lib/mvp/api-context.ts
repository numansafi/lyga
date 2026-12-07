import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers.js';
import { NextResponse } from 'next/server.js';
import { PLANS } from '../pricingplan.ts';
import { AUTH_COOKIE_NAME, decodeAuthToken } from './auth.ts';
import { sanitizeClientInstanceId } from './device-label.ts';
import {
  decodeSessionToken,
  encodeSessionToken,
  SESSION_COOKIE_NAME,
} from './session.ts';
import { getWorkspaceOwnerUserId } from './workspace-store.ts';

export type SessionPayload = NonNullable<ReturnType<typeof decodeSessionToken>>;
export type AuthPayload = NonNullable<ReturnType<typeof decodeAuthToken>>;

export function isAuthWorkspaceMatch(
  workspaceUserId: string | null | undefined,
  auth: Pick<AuthPayload, 'userId'> | null | undefined
): boolean {
  return !auth || !workspaceUserId || workspaceUserId === auth.userId;
}

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
export const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
} as const;

export function privateJson(
  data: unknown,
  status = 200,
  extraHeaders?: Readonly<Record<string, string>>
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: extraHeaders
      ? { ...PRIVATE_NO_STORE_HEADERS, ...extraHeaders }
      : PRIVATE_NO_STORE_HEADERS,
  });
}

export const SHARED_DEVICE_COOKIE_NAME = 'lyga_shared';
export const CLIENT_ID_COOKIE_NAME = 'lyga_client_id';

export type StoreErrorReason =
  | 'unauthorized'
  | 'not_found'
  | 'file_too_large'
  | 'storage_full'
  | 'device_limit'
  | 'last_device'
  | 'invalid';

export function setSessionCookie(
  res: NextResponse,
  payload: SessionPayload,
  sharedDevice = false
): void {
  const token = encodeSessionToken(payload);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    ...(sharedDevice ? {} : { maxAge: THIRTY_DAYS_SECONDS }),
  });
}

/**
 * Resolve ordered candidate browser-instance IDs from the HttpOnly `lyga_client_id`
 * cookie and the client-supplied `localStorage` ID, plus a canonical ID to assign.
 */
export function resolveClientInstanceIds(
  cookieValue: unknown,
  explicitClientId: unknown
): { candidateIds: string[]; assignedClientId: string } {
  const cookieId = sanitizeClientInstanceId(cookieValue);
  const explicitId = sanitizeClientInstanceId(explicitClientId);
  const candidateIds: string[] = [];
  if (cookieId) candidateIds.push(cookieId);
  if (explicitId && explicitId !== cookieId) candidateIds.push(explicitId);
  const assignedClientId = candidateIds[0] ?? randomUUID();
  return { candidateIds, assignedClientId };
}

export function setClientIdCookie(
  res: NextResponse,
  clientId: string,
  sharedDevice = false
): void {
  const clean = sanitizeClientInstanceId(clientId);
  if (!clean) return;
  res.cookies.set(CLIENT_ID_COOKIE_NAME, clean, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    ...(sharedDevice ? {} : { maxAge: ONE_YEAR_SECONDS }),
  });
}

export function mapStoreError(
  reason: StoreErrorReason,
  customMessages?: Partial<Record<StoreErrorReason, string>>
): NextResponse {
  switch (reason) {
    case 'file_too_large':
      return privateJson(
        { error: customMessages?.file_too_large ?? `Free plan supports files up to ${PLANS.free.maxFileLabel}.`, code: 'FILE_TOO_LARGE' },
        413
      );
    case 'storage_full':
      return privateJson(
        { error: customMessages?.storage_full ?? `Free plan ${PLANS.free.maxStorageLabel} storage limit reached.`, code: 'STORAGE_FULL' },
        413
      );
    case 'device_limit':
      return privateJson(
        { error: customMessages?.device_limit ?? `Free plan is limited to ${PLANS.free.maxDevices} paired devices.`, code: 'DEVICE_LIMIT' },
        403
      );
    case 'last_device':
      return privateJson(
        { error: customMessages?.last_device ?? 'Cannot remove the only remaining device in the workspace.' },
        409
      );
    case 'not_found':
      return privateJson(
        { error: customMessages?.not_found ?? 'Not found.' },
        404
      );
    case 'invalid':
      return privateJson(
        { error: customMessages?.invalid ?? 'Invalid request.' },
        400
      );
    case 'unauthorized':
    default:
      return privateJson(
        { error: customMessages?.unauthorized ?? 'Unauthorized.' },
        401
      );
  }
}

/**
 * Wrap an MVP route handler with session cookie verification and uniform 500 error handling.
 */
export async function withWorkspaceSession(
  logLabel: string,
  errorMessage: string,
  handler: (ctx: { session: SessionPayload; auth: AuthPayload | null }) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const cookieStore = await cookies();
    const session = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    if (!session) {
      return privateJson({ error: 'Unauthorized.' }, 401);
    }
    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    if (auth) {
      const ownerUserId = await getWorkspaceOwnerUserId(session.workspaceId);
      if (ownerUserId !== undefined && !isAuthWorkspaceMatch(ownerUserId, auth)) {
        return privateJson(
          { error: 'Session does not match signed-in account.', code: 'session_mismatch' },
          401
        );
      }
    }
    return await handler({ session, auth });
  } catch (err) {
    console.error(`[${logLabel}]`, err);
    return privateJson({ error: errorMessage }, 500);
  }
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

/** Best-effort per-instance sliding-window rate limiter for anonymous endpoints. */
export function checkRateLimit(req: Request, bucket: string, limit = 20, windowMs = 60_000): boolean {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || req.headers.get('x-real-ip')?.trim() || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  if (rateLimitStore.size > 500) {
    for (const [k, v] of rateLimitStore) {
      if (v.resetAt <= now) {
        rateLimitStore.delete(k);
      }
    }
  }
  const entry = rateLimitStore.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}
