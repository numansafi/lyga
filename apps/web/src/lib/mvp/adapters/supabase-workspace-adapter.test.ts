import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBlobByteLength, makeWorkspaceBlobKey, saveLocalBlob } from '../blob-store.ts';
import type { DeviceRecord, FeedItemRecord, WorkspaceRecord } from '../constants.ts';
import { MAX_CONCURRENT_MULTIPART_UPLOADS } from '../workspace-domain.ts';
import { SupabaseWorkspaceAdapter } from './supabase-workspace-adapter.ts';

type TableName =
  | 'workspaces'
  | 'workspace_devices'
  | 'feed_items'
  | 'upload_sessions'
  | 'drop_links';
type OpName = 'select' | 'insert' | 'update' | 'delete';
type Row = Record<string, unknown>;

interface FakeDbError {
  message: string;
  code?: string;
}

function createFakeSupabase() {
  const tables: Record<TableName, Row[]> = {
    workspaces: [],
    workspace_devices: [],
    feed_items: [],
    upload_sessions: [],
    drop_links: [],
  };
  const deletedUserIds: string[] = [];
  let deleteUserError: Error | null = null;
  const queuedErrors: Array<{
    table: TableName;
    op: OpName;
    err: FakeDbError;
    onTrigger?: () => void;
  }> = [];

  function failNext(table: TableName, op: OpName, err: FakeDbError, onTrigger?: () => void) {
    queuedErrors.push({ table, op, err, onTrigger });
  }

  function takeError(table: TableName, op: OpName): FakeDbError | null {
    const idx = queuedErrors.findIndex((e) => e.table === table && e.op === op);
    if (idx === -1) return null;
    const [item] = queuedErrors.splice(idx, 1);
    item.onTrigger?.();
    return item.err;
  }

  function makeQuery(table: TableName) {
    let op: OpName = 'select';
    let payload: unknown = null;
    let returnRows = false;
    let singleMode = false;
    let orderBy: { col: string; ascending: boolean } | null = null;
    let limitCount: number | null = null;
    const predicates: Array<(row: Row) => boolean> = [];

    const execute = async (): Promise<{ data: unknown; error: FakeDbError | null }> => {
      const injected = takeError(table, op);
      if (injected) {
        return { data: null, error: injected };
      }

      const list = tables[table];
      const matches = () => list.filter((r) => predicates.every((fn) => fn(r)));

      if (op === 'insert') {
        const inserted = { ...(payload as Row) };
        list.push(inserted);
        return { data: returnRows ? (singleMode ? inserted : [inserted]) : null, error: null };
      }

      if (op === 'update') {
        const matched = matches();
        const patch = payload as Row;
        for (const r of matched) {
          Object.assign(r, patch);
        }
        if (!returnRows) return { data: null, error: null };
        const copy = matched.map((r) => ({ ...r }));
        return { data: singleMode ? (copy[0] ?? null) : copy, error: null };
      }

      if (op === 'delete') {
        const remaining: Row[] = [];
        const deleted: Row[] = [];
        for (const r of list) {
          if (predicates.every((fn) => fn(r))) {
            deleted.push({ ...r });
          } else {
            remaining.push(r);
          }
        }
        tables[table] = remaining;
        if (!returnRows) return { data: null, error: null };
        return { data: singleMode ? (deleted[0] ?? null) : deleted, error: null };
      }

      // select
      let result = matches().map((r) => ({ ...r }));
      if (orderBy) {
        const { col, ascending } = orderBy;
        result.sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitCount !== null) {
        result = result.slice(0, limitCount);
      }
      if (singleMode) {
        return { data: result[0] ?? null, error: null };
      }
      return { data: result, error: null };
    };

    const builder = {
      select(_cols?: string) {
        returnRows = true;
        return builder;
      },
      insert(row: Row) {
        op = 'insert';
        payload = row;
        return builder;
      },
      update(patch: Row) {
        op = 'update';
        payload = patch;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        predicates.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        predicates.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: readonly unknown[]) {
        const set = new Set(vals);
        predicates.push((r) => set.has(r[col]));
        return builder;
      },
      lt(col: string, val: string) {
        predicates.push((r) => String(r[col] ?? '') < val);
        return builder;
      },
      gt(col: string, val: string) {
        predicates.push((r) => String(r[col] ?? '') > val);
        return builder;
      },
      not(col: string, operator: string, val: unknown) {
        if (operator === 'is' && val === null) {
          predicates.push((r) => r[col] !== null && r[col] !== undefined);
        }
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderBy = { col, ascending: opts?.ascending !== false };
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      maybeSingle() {
        singleMode = true;
        return builder;
      },
      then<TResult1 = { data: unknown; error: FakeDbError | null }, TResult2 = never>(
        onfulfilled?:
          | ((value: { data: unknown; error: FakeDbError | null }) => TResult1 | PromiseLike<TResult1>)
          | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  const client = {
    from(table: TableName) {
      return makeQuery(table);
    },
    auth: {
      admin: {
        async deleteUser(userId: string) {
          if (deleteUserError) throw deleteUserError;
          deletedUserIds.push(userId);
          return { data: { user: null }, error: null };
        },
      },
    },
  } as unknown as SupabaseClient;

  return {
    client,
    tables,
    deletedUserIds,
    failNext,
    setDeleteUserError(err: Error | null) {
      deleteUserError = err;
    },
  };
}

describe('SupabaseWorkspaceAdapter', () => {
  const prevEnv = {
    LYGA_MVP_DIR: process.env.LYGA_MVP_DIR,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  };
  let tempDir = '';

  beforeEach(async () => {
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;
    if (!tempDir) {
      tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-supa-adapter-test-'));
    }
    process.env.LYGA_MVP_DIR = tempDir;
  });

  after(async () => {
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('creates and resolves user workspaces, handles 23505 races, and enforces device limits', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);

    // First-time user creates workspace + first device
    const first = await adapter.resolveOrAttachUserWorkspace('user-1', 'Mac · Chrome', undefined, 'client-a');
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.devices.length, 1);
    assert.equal(first.clientInstanceId, 'client-a');

    // Add an active item and an expired item directly
    const activeItem: FeedItemRecord = {
      id: 'item-active',
      workspace_id: first.workspace.id,
      kind: 'text',
      encrypted_meta: 'm',
      encrypted_body: 'b',
      blob_key: null,
      size_bytes: 120,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    };
    const expiredItem: FeedItemRecord = {
      ...activeItem,
      id: 'item-expired',
      size_bytes: 999,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    };
    db.tables.feed_items.push({ ...activeItem }, { ...expiredItem });

    // Existing device match updates last_seen_at and client_instance_id (and tolerates 23505 update error)
    db.failNext('workspace_devices', 'update', { message: 'dup', code: '23505' });
    const reused = await adapter.resolveOrAttachUserWorkspace(
      'user-1',
      'Mac · Chrome',
      first.deviceId,
      'client-a'
    );
    assert.equal(reused.ok, true);
    if (!reused.ok) return;
    assert.equal(reused.deviceId, first.deviceId);
    assert.equal(reused.items.length, 1);
    assert.equal(reused.usedBytes, 120);

    // New client attaches second device, recovering from 23505 insert race
    db.failNext('workspace_devices', 'insert', { message: 'race', code: '23505' }, () => {
      db.tables.workspace_devices.push({
        id: 'dev-winner',
        workspace_id: first.workspace.id,
        label: 'Winner',
        color_slot: 1,
        client_instance_id: 'client-b',
        created_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
      });
    });
    const attached = await adapter.resolveOrAttachUserWorkspace(
      'user-1',
      'iPhone · Safari',
      undefined,
      'client-b'
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;
    assert.equal(attached.deviceId, 'dev-winner');

    // Third device hits max_devices (2 on free plan)
    const limited = await adapter.resolveOrAttachUserWorkspace(
      'user-1',
      'iPad · Safari',
      undefined,
      'client-c'
    );
    assert.deepEqual(
      { ok: limited.ok, reason: limited.ok ? null : limited.reason },
      { ok: false, reason: 'device_limit' }
    );

    // Error propagation on workspace insert
    db.failNext('workspaces', 'insert', { message: 'insert failed' });
    await assert.rejects(
      () => adapter.createWorkspaceWithDevice('Laptop', 'user-2'),
      /Supabase workspace insert error/
    );
  });

  it('replaces devices, rotates pair codes, and reuses matching client devices', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);

    assert.deepEqual(await adapter.replaceWorkspaceDeviceForUser('missing-user', 'd1', 'Phone'), {
      ok: false,
      reason: 'not_found',
    });

    const created = await adapter.createWorkspaceWithDevice('Old Mac', 'user-r', 'cid-1');
    const secondDev: DeviceRecord = {
      id: 'dev-2',
      workspace_id: created.workspace.id,
      label: 'Phone',
      color_slot: 1,
      client_instance_id: 'cid-2',
      created_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    };
    db.tables.workspace_devices.push({ ...secondDev });

    // Matching another device for the same clientInstanceId reuses it without deleting target
    const reused = await adapter.replaceWorkspaceDeviceForUser(
      'user-r',
      created.device.id,
      'New Browser',
      'cid-2'
    );
    assert.equal(reused.ok, true);
    if (reused.ok) {
      assert.equal(reused.deviceId, 'dev-2');
    }

    // Target device not found
    assert.deepEqual(
      await adapter.replaceWorkspaceDeviceForUser('user-r', 'nonexistent-dev', 'New', 'cid-3'),
      { ok: false, reason: 'not_found' }
    );

    // Happy path replaces target, rotates pair_code, preserves color_slot
    const replaced = await adapter.replaceWorkspaceDeviceForUser(
      'user-r',
      created.device.id,
      'Replaced Mac',
      'cid-3'
    );
    assert.equal(replaced.ok, true);
    if (replaced.ok) {
      assert.notEqual(replaced.deviceId, created.device.id);
      assert.notEqual(replaced.workspace.pair_code, created.workspace.pair_code);
      const newDev = replaced.devices.find((d) => d.id === replaced.deviceId);
      assert.equal(newDev?.color_slot, created.device.color_slot);
    }
  });

  it('reads workspace state, cleans expired items/blobs, verifies devices, blobs, and quota', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);
    const { workspace, device } = await adapter.createWorkspaceWithDevice('Desktop', 'user-s');

    assert.equal(await adapter.getWorkspaceState('missing-ws', device.id), null);
    assert.equal(await adapter.getWorkspaceState(workspace.id, 'bad-dev'), null);

    assert.equal(await adapter.verifyWorkspaceDevice(workspace.id, device.id), true);
    assert.equal(await adapter.verifyWorkspaceDevice(workspace.id, 'bad-dev'), false);

    const expiredBlobKey = makeWorkspaceBlobKey(workspace.id);
    const liveBlobKey = makeWorkspaceBlobKey(workspace.id);
    await saveLocalBlob(expiredBlobKey, new Uint8Array([1, 2, 3, 4]));
    await saveLocalBlob(liveBlobKey, new Uint8Array([5, 6]));

    db.tables.feed_items.push(
      {
        id: 'it-exp',
        workspace_id: workspace.id,
        device_id: device.id,
        kind: 'file',
        encrypted_meta: 'm',
        encrypted_body: null,
        blob_key: expiredBlobKey,
        size_bytes: 4,
        chunk_count: 1,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() - 10_000).toISOString(),
      },
      {
        id: 'it-live',
        workspace_id: workspace.id,
        device_id: device.id,
        kind: 'file',
        encrypted_meta: 'm2',
        encrypted_body: null,
        blob_key: liveBlobKey,
        size_bytes: 2,
        chunk_count: 1,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      {
        id: 'it-note',
        workspace_id: workspace.id,
        device_id: device.id,
        kind: 'note',
        encrypted_meta: 'm3',
        encrypted_body: 'body',
        blob_key: null,
        size_bytes: 10,
        chunk_count: 1,
        created_at: new Date().toISOString(),
        expires_at: null,
      }
    );

    const bgTasks: Promise<void>[] = [];
    const state = await adapter.getWorkspaceState(workspace.id, device.id, (fn) => {
      bgTasks.push(fn());
    });
    assert.ok(state);
    assert.equal(state.items.length, 2);
    assert.equal(state.usedBytes, 12);

    await Promise.all(bgTasks);
    assert.equal(await getBlobByteLength(expiredBlobKey), null);
    assert.equal(db.tables.feed_items.some((i) => i.id === 'it-exp'), false);

    // getItemBlobKeyForDevice
    assert.deepEqual(await adapter.getItemBlobKeyForDevice(workspace.id, 'bad-dev', 'it-live'), {
      ok: false,
      reason: 'unauthorized',
    });
    assert.deepEqual(await adapter.getItemBlobKeyForDevice(workspace.id, device.id, 'it-note'), {
      ok: false,
      reason: 'not_found',
    });
    assert.deepEqual(await adapter.getItemBlobKeyForDevice(workspace.id, device.id, 'it-live'), {
      ok: true,
      blobKey: liveBlobKey,
    });

    // Expired blob row still in DB returns not_found
    db.tables.feed_items.push({
      id: 'it-exp-2',
      workspace_id: workspace.id,
      device_id: device.id,
      kind: 'file',
      encrypted_meta: 'm',
      encrypted_body: null,
      blob_key: 'ws_x_expired12345',
      size_bytes: 50,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    assert.deepEqual(await adapter.getItemBlobKeyForDevice(workspace.id, device.id, 'it-exp-2'), {
      ok: false,
      reason: 'not_found',
    });

    // getItemBlobKeysForDevice
    assert.deepEqual(
      await adapter.getItemBlobKeysForDevice(workspace.id, 'bad-dev', ['it-live']),
      { ok: false, reason: 'unauthorized' }
    );
    assert.deepEqual(
      await adapter.getItemBlobKeysForDevice(workspace.id, device.id, [
        'it-live',
        'it-note',
        'it-exp-2',
        'it-missing',
      ]),
      { ok: true, blobKeys: { 'it-live': liveBlobKey } }
    );

    // getWorkspaceQuotaSummary
    assert.deepEqual(await adapter.getWorkspaceQuotaSummary(workspace.id, 'bad-dev'), {
      ok: false,
      reason: 'unauthorized',
    });
    const quota = await adapter.getWorkspaceQuotaSummary(workspace.id, device.id);
    assert.equal(quota.ok, true);
    if (quota.ok) {
      assert.equal(quota.usedBytes, 12);
    }
  });

  it('pairs devices by code and manages device rename/remove/account deletion', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);
    const { workspace, device } = await adapter.createWorkspaceWithDevice('Primary', 'user-p', 'cid-p1');

    assert.deepEqual(await adapter.pairDeviceByCode('NOPE9999', 'Phone'), {
      ok: false,
      reason: 'not_found',
    });

    // Reuses existing device when reuseId matches
    const reusePair = await adapter.pairDeviceByCode(
      workspace.pair_code.toLowerCase(),
      'Primary',
      device.id,
      'cid-p1'
    );
    assert.equal(reusePair.ok, true);
    if (reusePair.ok) {
      assert.equal(reusePair.device.id, device.id);
    }

    // Cannot remove last device
    assert.deepEqual(await adapter.removeWorkspaceDevice(workspace.id, device.id, device.id), {
      ok: false,
      reason: 'last_device',
    });

    // Pair second device
    const paired2 = await adapter.pairDeviceByCode(workspace.pair_code, 'Phone', undefined, 'cid-p2');
    assert.equal(paired2.ok, true);
    if (!paired2.ok) return;

    // Hits device_limit (max_devices = 2)
    assert.deepEqual(await adapter.pairDeviceByCode(workspace.pair_code, 'Tablet', undefined, 'cid-p3'), {
      ok: false,
      reason: 'device_limit',
    });

    // Rename device checks
    assert.deepEqual(await adapter.renameWorkspaceDevice(workspace.id, 'bad', device.id, 'X'), {
      ok: false,
      reason: 'unauthorized',
    });
    assert.deepEqual(await adapter.renameWorkspaceDevice(workspace.id, device.id, 'missing', 'X'), {
      ok: false,
      reason: 'not_found',
    });
    assert.deepEqual(
      await adapter.renameWorkspaceDevice(workspace.id, device.id, paired2.device.id, 'My iPhone'),
      { ok: true, label: 'My iPhone' }
    );

    // Remove device checks
    assert.deepEqual(await adapter.removeWorkspaceDevice(workspace.id, 'bad', paired2.device.id), {
      ok: false,
      reason: 'unauthorized',
    });
    assert.deepEqual(await adapter.removeWorkspaceDevice(workspace.id, device.id, 'missing'), {
      ok: false,
      reason: 'not_found',
    });
    const removed = await adapter.removeWorkspaceDevice(workspace.id, device.id, paired2.device.id);
    assert.equal(removed.ok, true);
    if (removed.ok) {
      assert.notEqual(removed.pairCode, workspace.pair_code);
    }

    // deleteWorkspaceAndAccount
    const blobKey = makeWorkspaceBlobKey(workspace.id);
    await saveLocalBlob(blobKey, new Uint8Array([7, 8]));
    db.tables.feed_items.push({
      id: 'it-del',
      workspace_id: workspace.id,
      device_id: device.id,
      kind: 'file',
      encrypted_meta: 'm',
      encrypted_body: null,
      blob_key: blobKey,
      size_bytes: 2,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
    });

    assert.equal(await adapter.deleteWorkspaceAndAccount(workspace.id, 'bad-dev', 'user-p'), false);
    assert.equal(await adapter.deleteWorkspaceAndAccount(workspace.id, device.id, 'wrong-user'), false);
    assert.equal(await adapter.deleteWorkspaceAndAccount(workspace.id, device.id, 'user-p'), true);
    assert.deepEqual(db.deletedUserIds, ['user-p']);
    assert.equal(await getBlobByteLength(blobKey), null);
  });

  it('creates, updates, removes, batch-removes, and clears feed items with blob cleanup', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);
    const { workspace, device } = await adapter.createWorkspaceWithDevice('Desktop');

    const unauthAdd = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: 'bad-dev',
      kind: 'text',
      encryptedMeta: 'm',
      encryptedBody: 'b',
      blobKey: null,
      sizeBytes: 10,
      chunkCount: 1,
    });
    assert.deepEqual(unauthAdd, { ok: false, reason: 'unauthorized' });

    const blobKey1 = makeWorkspaceBlobKey(workspace.id);
    const blobKey2 = makeWorkspaceBlobKey(workspace.id);
    const blobKey3 = makeWorkspaceBlobKey(workspace.id);
    await saveLocalBlob(blobKey1, new Uint8Array([1]));
    await saveLocalBlob(blobKey2, new Uint8Array([2]));
    await saveLocalBlob(blobKey3, new Uint8Array([3]));

    const added1 = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'm1',
      encryptedBody: null,
      blobKey: blobKey1,
      sizeBytes: 100,
      chunkCount: 1,
    });
    const added2 = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'm2',
      encryptedBody: null,
      blobKey: blobKey2,
      sizeBytes: 100,
      chunkCount: 1,
    });
    const added3 = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'm3',
      encryptedBody: null,
      blobKey: blobKey3,
      sizeBytes: 100,
      chunkCount: 1,
    });
    assert.equal(added1.ok && added2.ok && added3.ok, true);
    if (!added1.ok || !added2.ok || !added3.ok) return;

    // Quota exceeded rejection
    const tooBig = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'big',
      encryptedBody: null,
      blobKey: null,
      sizeBytes: (workspace as WorkspaceRecord).storage_limit_bytes + 1,
      chunkCount: 1,
    });
    assert.equal(tooBig.ok, false);

    // updateFeedItem
    assert.equal(
      await adapter.updateFeedItem({
        workspaceId: workspace.id,
        deviceId: 'bad-dev',
        itemId: added1.item.id,
        kind: 'text',
        encryptedMeta: 'u',
        encryptedBody: 'ub',
      }),
      null
    );
    const updated = await adapter.updateFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      itemId: added1.item.id,
      kind: 'text',
      encryptedMeta: 'm1-updated',
      encryptedBody: 'body-updated',
    });
    assert.equal(updated?.encrypted_meta, 'm1-updated');

    // removeFeedItem
    assert.equal(await adapter.removeFeedItem(workspace.id, 'bad-dev', added1.item.id), false);
    assert.equal(await adapter.removeFeedItem(workspace.id, device.id, added1.item.id), true);
    assert.equal(await getBlobByteLength(blobKey1), null);

    // removeFeedItemsBatch
    assert.equal(await adapter.removeFeedItemsBatch(workspace.id, device.id, ['  ']), 0);
    assert.equal(await adapter.removeFeedItemsBatch(workspace.id, 'bad-dev', [added2.item.id]), 0);
    assert.equal(await adapter.removeFeedItemsBatch(workspace.id, device.id, ['missing-id']), 0);
    assert.equal(
      await adapter.removeFeedItemsBatch(workspace.id, device.id, [added2.item.id, added2.item.id]),
      1
    );
    assert.equal(await getBlobByteLength(blobKey2), null);

    // clearWorkspaceFeed
    assert.equal(await adapter.clearWorkspaceFeed(workspace.id, 'bad-dev'), false);
    assert.equal(await adapter.clearWorkspaceFeed(workspace.id, device.id), true);
    assert.equal(await getBlobByteLength(blobKey3), null);
    assert.equal(db.tables.feed_items.length, 0);
  });

  it('manages upload quota reservations, plan updates, Stripe lookup, and wrapped keys', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);
    const { workspace, device } = await adapter.createWorkspaceWithDevice('Desktop', 'user-q');

    assert.deepEqual(
      await adapter.reserveUploadQuota(workspace.id, 'bad-dev', 'b1', 'u1', 100, 1),
      { ok: false, reason: 'unauthorized' }
    );
    assert.deepEqual(
      await adapter.reserveUploadQuota(
        workspace.id,
        device.id,
        'b1',
        'u1',
        workspace.storage_limit_bytes + 1,
        1
      ),
      { ok: false, reason: 'file_too_large' }
    );

    // Storage full with active reservation (within maxFileBytes per upload)
    assert.deepEqual(
      await adapter.reserveUploadQuota(workspace.id, device.id, 'b1', 'u1', 100, 1),
      { ok: true }
    );
    db.tables.feed_items.push({
      id: 'it-big',
      workspace_id: workspace.id,
      device_id: device.id,
      kind: 'file',
      encrypted_meta: 'm',
      encrypted_body: null,
      blob_key: null,
      size_bytes: workspace.storage_limit_bytes - 150,
      chunk_count: 1,
      created_at: new Date().toISOString(),
      expires_at: null,
    });
    assert.deepEqual(
      await adapter.reserveUploadQuota(workspace.id, device.id, 'b2', 'u2', 100, 1),
      { ok: false, reason: 'storage_full' }
    );

    // verifyUploadSession & releaseUploadQuota
    assert.deepEqual(await adapter.verifyUploadSession(workspace.id, 'b1', 'wrong-upload'), {
      ok: false,
    });
    assert.deepEqual(await adapter.verifyUploadSession(workspace.id, 'missing', 'u1'), {
      ok: false,
    });
    assert.deepEqual(await adapter.verifyUploadSession(workspace.id, 'b1', 'u1'), {
      ok: true,
      totalParts: 1,
      sizeBytes: 100,
    });
    await adapter.releaseUploadQuota(workspace.id, 'b1');
    assert.deepEqual(await adapter.verifyUploadSession(workspace.id, 'b1', 'u1'), { ok: false });

    // Free up storage before testing too_many_uploads guard
    db.tables.feed_items = [];
    for (let i = 0; i < MAX_CONCURRENT_MULTIPART_UPLOADS; i++) {
      const res = await adapter.reserveUploadQuota(workspace.id, device.id, `bk_${i}`, `up_${i}`, 10, 1);
      assert.deepEqual(res, { ok: true });
    }
    assert.deepEqual(
      await adapter.reserveUploadQuota(workspace.id, device.id, 'bk_extra', 'up_extra', 10, 1),
      { ok: false, reason: 'too_many_uploads' }
    );

    // Plan update + Stripe customer lookup
    assert.equal(await adapter.setWorkspacePlan('missing-ws', { plan: 'pro' }), false);
    assert.equal(
      await adapter.setWorkspacePlan(workspace.id, { plan: 'pro', stripeCustomerId: 'cus_123' }),
      true
    );
    const foundByStripe = await adapter.findWorkspaceByStripeCustomerId('cus_123');
    assert.equal(foundByStripe?.id, workspace.id);
    assert.equal(await adapter.findWorkspaceByStripeCustomerId('cus_none'), null);

    // Owner lookup
    assert.equal(await adapter.getWorkspaceOwnerUserId('missing-ws'), undefined);
    assert.equal(await adapter.getWorkspaceOwnerUserId(workspace.id), 'user-q');

    // Wrapped key read/save/fingerprint guard/rotation
    assert.equal(await adapter.getWorkspaceWrappedKey(workspace.id), null);
    assert.deepEqual(
      await adapter.saveWorkspaceWrappedKey('missing-ws', {
        wrappedWmk: 'w1',
        salt: 's1',
        iv: 'iv1',
        iterations: 600000,
        kind: 'passphrase',
        fingerprint: 'fp-1',
      }),
      { ok: false, reason: 'not_found' }
    );

    assert.deepEqual(
      await adapter.saveWorkspaceWrappedKey(workspace.id, {
        wrappedWmk: 'w1',
        salt: 's1',
        iv: 'iv1',
        iterations: 600000,
        kind: 'passphrase',
        fingerprint: 'fp-1',
      }),
      { ok: true }
    );
    assert.deepEqual(await adapter.getWorkspaceWrappedKey(workspace.id), {
      wrappedWmk: 'w1',
      salt: 's1',
      iv: 'iv1',
      iterations: 600000,
      kind: 'passphrase',
      fingerprint: 'fp-1',
    });

    assert.deepEqual(
      await adapter.saveWorkspaceWrappedKey(workspace.id, {
        wrappedWmk: 'w2',
        salt: 's2',
        iv: 'iv2',
        iterations: 600000,
        kind: 'passphrase',
        fingerprint: 'fp-2',
      }),
      { ok: false, reason: 'fingerprint_mismatch' }
    );

    assert.deepEqual(
      await adapter.saveWorkspaceWrappedKey(
        workspace.id,
        {
          wrappedWmk: 'w2',
          salt: 's2',
          iv: 'iv2',
          iterations: 600000,
          kind: 'passphrase',
          fingerprint: 'fp-2',
        },
        { allowRotate: true }
      ),
      { ok: true }
    );
  });

  it('allows allowLastDevice removal only on account-backed workspaces', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);

    // Anonymous workspace rejects allowLastDevice
    const anon = await adapter.createWorkspaceWithDevice('Windows PC · Edge');
    assert.deepEqual(
      await adapter.removeWorkspaceDevice(anon.workspace.id, anon.device.id, anon.device.id, {
        allowLastDevice: true,
      }),
      { ok: false, reason: 'last_device' }
    );

    // Account-backed workspace allows allowLastDevice removal and re-attaches without (2)
    const attached = await adapter.resolveOrAttachUserWorkspace(
      'user-supa-shared-1',
      'Windows PC · Edge',
      undefined,
      'supa_shared_cid_1'
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;

    assert.deepEqual(
      await adapter.removeWorkspaceDevice(attached.workspace.id, attached.deviceId, attached.deviceId),
      { ok: false, reason: 'last_device' }
    );
    const removed = await adapter.removeWorkspaceDevice(
      attached.workspace.id,
      attached.deviceId,
      attached.deviceId,
      { allowLastDevice: true }
    );
    assert.equal(removed.ok, true);

    const reAttached = await adapter.resolveOrAttachUserWorkspace(
      'user-supa-shared-1',
      'Windows PC · Edge',
      undefined,
      'supa_shared_cid_2'
    );
    assert.equal(reAttached.ok, true);
    if (!reAttached.ok) return;
    assert.equal(reAttached.devices.length, 1);
    assert.equal(reAttached.devices[0]?.label, 'Windows PC · Edge');
    assert.notEqual(reAttached.deviceId, attached.deviceId);
  });

  it('deletes owned drop_links blobs on removeFeedItem and deleteWorkspaceAndAccount', async () => {
    const db = createFakeSupabase();
    const adapter = new SupabaseWorkspaceAdapter(db.client);
    const { workspace, device } = await adapter.createWorkspaceWithDevice('Desktop');

    const item1Res = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'm1',
      encryptedBody: null,
      blobKey: makeWorkspaceBlobKey(workspace.id),
      sizeBytes: 12,
      chunkCount: 1,
    });
    const item2Res = await adapter.addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'm2',
      encryptedBody: null,
      blobKey: makeWorkspaceBlobKey(workspace.id),
      sizeBytes: 12,
      chunkCount: 1,
    });
    assert.equal(item1Res.ok && item2Res.ok, true);
    if (!item1Res.ok || !item2Res.ok) return;

    const dropKey1 = `drop_${workspace.id}_owned1`;
    const dropKey2 = `drop_${workspace.id}_owned2`;
    await saveLocalBlob(dropKey1, new Uint8Array([1, 2, 3]));
    await saveLocalBlob(dropKey2, new Uint8Array([4, 5, 6]));

    db.tables.drop_links.push(
      {
        id: 'dl-1',
        workspace_id: workspace.id,
        item_id: item1Res.item.id,
        blob_key: dropKey1,
        owns_blob: true,
      },
      {
        id: 'dl-2',
        workspace_id: workspace.id,
        item_id: item2Res.item.id,
        blob_key: dropKey2,
        owns_blob: true,
      }
    );

    assert.equal(await adapter.removeFeedItem(workspace.id, device.id, item1Res.item.id), true);
    assert.equal(await getBlobByteLength(dropKey1), null);
    assert.notEqual(await getBlobByteLength(dropKey2), null);

    assert.equal(await adapter.deleteWorkspaceAndAccount(workspace.id, device.id), true);
    assert.equal(await getBlobByteLength(dropKey2), null);
  });
});
