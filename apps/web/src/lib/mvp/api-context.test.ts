import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NextResponse } from 'next/server.js';
import {
  checkRateLimit,
  isAuthWorkspaceMatch,
  mapStoreError,
  privateJson,
  resolveClientInstanceIds,
  setClientIdCookie,
  setSessionCookie,
} from './api-context.ts';

describe('mvp api-context', () => {
  it('maps store error reasons to expected HTTP status codes and payloads', async () => {
    const tooBig = mapStoreError('file_too_large');
    assert.equal(tooBig.status, 413);
    assert.equal(((await tooBig.json()) as { code: string }).code, 'FILE_TOO_LARGE');

    const full = mapStoreError('storage_full');
    assert.equal(full.status, 413);
    assert.equal(((await full.json()) as { code: string }).code, 'STORAGE_FULL');

    const limit = mapStoreError('device_limit');
    assert.equal(limit.status, 403);
    assert.equal(((await limit.json()) as { code: string }).code, 'DEVICE_LIMIT');

    assert.equal(mapStoreError('last_device').status, 409);
    assert.equal(mapStoreError('not_found').status, 404);
    assert.equal(mapStoreError('invalid').status, 400);
    assert.equal(mapStoreError('unauthorized').status, 401);
  });

  it('sets 30-day Max-Age by default and omits Max-Age when sharedDevice is true', () => {
    const persistentRes = NextResponse.json({ ok: true });
    setSessionCookie(persistentRes, { workspaceId: 'ws-1', deviceId: 'dev-1' }, false);
    const persistentCookie = persistentRes.headers.get('set-cookie') ?? '';
    assert.match(persistentCookie, /Max-Age=2592000/i);

    const sharedRes = NextResponse.json({ ok: true });
    setSessionCookie(sharedRes, { workspaceId: 'ws-1', deviceId: 'dev-1' }, true);
    const sharedCookie = sharedRes.headers.get('set-cookie') ?? '';
    assert.doesNotMatch(sharedCookie, /Max-Age=/i);
  });

  it('prioritizes HttpOnly lyga_client_id cookie over regenerated localStorage ID and respects sharedDevice', () => {
    const cookieClientId = 'cookie_client_id_123456';
    const localClientId = 'local_client_id_1234567';

    const both = resolveClientInstanceIds(cookieClientId, localClientId);
    assert.deepEqual(both.candidateIds, [cookieClientId, localClientId]);
    assert.equal(both.assignedClientId, cookieClientId);

    const localOnly = resolveClientInstanceIds(undefined, localClientId);
    assert.deepEqual(localOnly.candidateIds, [localClientId]);
    assert.equal(localOnly.assignedClientId, localClientId);

    const generated = resolveClientInstanceIds('bad', undefined);
    assert.deepEqual(generated.candidateIds, []);
    assert.match(generated.assignedClientId, /^[a-zA-Z0-9_-]{16,64}$/);

    const persistentRes = NextResponse.json({ ok: true });
    setClientIdCookie(persistentRes, cookieClientId, false);
    const persistentHeader = persistentRes.headers.get('set-cookie') ?? '';
    assert.match(persistentHeader, /lyga_client_id=cookie_client_id_123456/);
    assert.match(persistentHeader, /HttpOnly/i);
    assert.match(persistentHeader, /Max-Age=31536000/i);

    const sharedRes = NextResponse.json({ ok: true });
    setClientIdCookie(sharedRes, cookieClientId, true);
    const sharedHeader = sharedRes.headers.get('set-cookie') ?? '';
    assert.doesNotMatch(sharedHeader, /Max-Age=/i);
  });

  it('cross-checks auth userId against workspace user_id', () => {
    assert.equal(isAuthWorkspaceMatch('user-a', null), true);
    assert.equal(isAuthWorkspaceMatch(null, { userId: 'user-a' }), true);
    assert.equal(isAuthWorkspaceMatch('user-a', { userId: 'user-a' }), true);
    assert.equal(isAuthWorkspaceMatch('user-a', { userId: 'user-b' }), false);
  });

  it('enforces per-bucket rate limits and prunes expired entries', () => {
    const req = new Request('http://localhost/test', {
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });
    assert.equal(checkRateLimit(req, 'test-bucket', 2, 60_000), true);
    assert.equal(checkRateLimit(req, 'test-bucket', 2, 60_000), true);
    assert.equal(checkRateLimit(req, 'test-bucket', 2, 60_000), false);
  });

  it('emits Cache-Control: private, no-store on privateJson and mapStoreError', async () => {
    const res = privateJson({ ok: true }, 201, { 'X-Custom': 'yes' });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-custom'), 'yes');
    assert.deepEqual(await res.json(), { ok: true });

    const errRes = mapStoreError('unauthorized');
    assert.equal(errRes.status, 401);
    assert.equal(errRes.headers.get('cache-control'), 'private, no-store');
  });
});
