import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { DeviceRecord, WorkspaceRecord } from './constants.ts';

let tempDir = '';

before(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-snapshot-test-'));
  process.env.LYGA_MVP_DIR = tempDir;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});

after(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

function makeCookieReader(values: Record<string, string | undefined>) {
  return {
    get(name: string) {
      const value = values[name];
      return value === undefined ? undefined : { value };
    },
  };
}

describe('workspace-snapshot', () => {
  it('sanitizes workspace secrets and device client_instance_id', async () => {
    const { sanitizeWorkspace, sanitizeDevices } = await import('./workspace-snapshot.ts');

    const rawWorkspace: WorkspaceRecord = {
      id: 'ws-1',
      user_id: 'user-1',
      pair_code: 'ABCD1234',
      max_devices: 2,
      storage_limit_bytes: 2 * 1024 * 1024 * 1024,
      wrapped_wmk: 'secret-wrapped-cipher',
      wmk_salt: 'salt-1',
      wmk_iv: 'iv-1',
      wmk_kdf_iterations: 600000,
      wmk_wrap_kind: 'password',
      wmk_fingerprint: 'fp-1',
      created_at: '2026-01-01T00:00:00.000Z',
    };

    const sanitizedWs = sanitizeWorkspace(rawWorkspace);
    assert.equal(sanitizedWs.hasWrappedKey, true);
    assert.equal(sanitizedWs.wmkWrapKind, 'password');
    assert.equal('wrapped_wmk' in sanitizedWs, false);
    assert.equal('wmk_salt' in sanitizedWs, false);
    assert.equal('wmk_iv' in sanitizedWs, false);
    assert.equal('wmk_kdf_iterations' in sanitizedWs, false);
    assert.equal('wmk_fingerprint' in sanitizedWs, false);

    const rawDevices: DeviceRecord[] = [
      {
        id: 'dev-1',
        workspace_id: 'ws-1',
        label: 'Windows Chrome',
        client_instance_id: 'secret-client-id',
        color_slot: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        last_seen_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    const sanitizedDevs = sanitizeDevices(rawDevices);
    assert.equal(sanitizedDevs.length, 1);
    assert.equal(sanitizedDevs[0]?.id, 'dev-1');
    assert.equal('client_instance_id' in (sanitizedDevs[0] as object), false);
  });

  it('returns unauthenticated, needs_attach, ready, and disconnected states accurately', async () => {
    const { loadSessionWorkspaceSnapshot } = await import('./workspace-snapshot.ts');
    const { SHARED_DEVICE_COOKIE_NAME } = await import('./api-context.ts');
    const { createWorkspaceWithDevice, addFeedItem } = await import('./workspace-store.ts');
    const { encodeSessionToken, SESSION_COOKIE_NAME } = await import('./session.ts');
    const { encodeAuthToken, AUTH_COOKIE_NAME } = await import('./auth.ts');

    const unauth = await loadSessionWorkspaceSnapshot(makeCookieReader({}));
    assert.deepEqual(unauth, { status: 'unauthenticated' });

    const authToken = encodeAuthToken({ userId: 'user-snap-1', email: 'snap@lyga.app' });
    const needsAttach = await loadSessionWorkspaceSnapshot(
      makeCookieReader({ [AUTH_COOKIE_NAME]: authToken })
    );
    assert.deepEqual(needsAttach, { status: 'needs_attach' });

    const { workspace, device } = await createWorkspaceWithDevice(
      'Windows Chrome',
      'user-snap-1',
      'client-snap-1'
    );
    await addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'text',
      encryptedMeta: 'enc-meta',
      encryptedBody: 'enc-body',
      blobKey: null,
      sizeBytes: 128,
      chunkCount: 0,
    });

    const wsToken = encodeSessionToken({ workspaceId: workspace.id, deviceId: device.id });
    const ready = await loadSessionWorkspaceSnapshot(
      makeCookieReader({
        [AUTH_COOKIE_NAME]: authToken,
        [SESSION_COOKIE_NAME]: wsToken,
      })
    );
    assert.equal(ready.status, 'ready');
    if (ready.status === 'ready') {
      assert.equal(ready.clientInstanceId, 'client-snap-1');
      assert.equal(ready.payload.workspace.id, workspace.id);
      assert.equal(ready.payload.deviceId, device.id);
      assert.equal(ready.payload.userEmail, 'snap@lyga.app');
      assert.equal(ready.payload.isSharedDevice, false);
      assert.equal(ready.payload.items.length, 1);
      assert.equal(ready.payload.usedBytes, 128);
      assert.equal('client_instance_id' in (ready.payload.devices[0] as object), false);
    }

    const readyShared = await loadSessionWorkspaceSnapshot(
      makeCookieReader({
        [AUTH_COOKIE_NAME]: authToken,
        [SESSION_COOKIE_NAME]: wsToken,
        [SHARED_DEVICE_COOKIE_NAME]: '1',
      })
    );
    assert.equal(readyShared.status, 'ready');
    if (readyShared.status === 'ready') {
      assert.equal(readyShared.payload.isSharedDevice, true);
    }

    const staleToken = encodeSessionToken({ workspaceId: workspace.id, deviceId: 'removed-dev' });
    const disconnected = await loadSessionWorkspaceSnapshot(
      makeCookieReader({ [SESSION_COOKIE_NAME]: staleToken })
    );
    assert.deepEqual(disconnected, { status: 'disconnected' });
  });
});
