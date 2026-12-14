import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

let tempDir = '';

before(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-mvp-test-'));
  process.env.LYGA_MVP_DIR = tempDir;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});

after(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe('mvp session & workspace-store', () => {
  it('signs and verifies workspace session tokens and rejects tampered tokens', async () => {
    const { encodeSessionToken, decodeSessionToken } = await import('./session.ts');
    const token = encodeSessionToken({ workspaceId: 'ws-1', deviceId: 'dev-1' });
    assert.deepEqual(decodeSessionToken(token), { workspaceId: 'ws-1', deviceId: 'dev-1' });
    assert.equal(decodeSessionToken(`${token}x`), null);
    assert.equal(decodeSessionToken(`${token}.extra`), null);
    assert.equal(decodeSessionToken('malformed'), null);

    const { encodeAuthToken, decodeAuthToken } = await import('./auth.ts');
    const authToken = encodeAuthToken({ userId: 'user-1', email: 'u@example.com' });
    const decodedAuth = decodeAuthToken(authToken);
    assert.equal(decodedAuth?.userId, 'user-1');
    assert.equal(decodedAuth?.email, 'u@example.com');
    assert.equal(decodeAuthToken(token), null);
    assert.equal(
      decodeAuthToken(encodeAuthToken({ userId: 'user-1', email: 'u@example.com' }, -1000)),
      null
    );
  });

  it('creates a workspace, enforces 2-device cap, and manages feed items + caps', async () => {
    const {
      createWorkspaceWithDevice,
      pairDeviceByCode,
      getWorkspaceState,
      addFeedItem,
      clearWorkspaceFeed,
      deleteWorkspaceAndAccount,
      removeFeedItem,
      removeFeedItemsBatch,
      removeWorkspaceDevice,
      renameWorkspaceDevice,
      updateFeedItem,
    } = await import('./workspace-store.ts');
    const { FREE_MAX_FILE_BYTES } = await import('./constants.ts');

    const { workspace, device } = await createWorkspaceWithDevice('Windows Chrome');
    assert.ok(workspace.id);
    assert.ok(workspace.pair_code.length >= 32);

    const paired2 = await pairDeviceByCode(workspace.pair_code, 'iPhone Safari');
    assert.equal(paired2.ok, true);

    const paired3 = await pairDeviceByCode(workspace.pair_code, 'Third Device');
    assert.deepEqual(paired3, { ok: false, reason: 'device_limit' });

    const reused = await pairDeviceByCode(
      workspace.pair_code,
      'iPhone Safari',
      paired2.ok ? paired2.device.id : undefined
    );
    assert.equal(reused.ok, true);
    if (reused.ok && paired2.ok) {
      assert.equal(reused.device.id, paired2.device.id);
    }

    const tooBig = await addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'enc-meta',
      encryptedBody: null,
      blobKey: 'ws_12345678',
      sizeBytes: FREE_MAX_FILE_BYTES + 1,
      chunkCount: 1,
    });
    assert.deepEqual(tooBig, { ok: false, reason: 'file_too_large' });

    const added = await addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'text',
      encryptedMeta: 'enc-meta',
      encryptedBody: 'enc-body',
      blobKey: null,
      sizeBytes: 0,
      chunkCount: 0,
    });
    assert.equal(added.ok, true);
    if (!added.ok) return;

    const state = await getWorkspaceState(workspace.id, device.id);
    assert.equal(state?.items.length, 1);
    assert.equal(state?.devices.length, 2);

    const updated = await updateFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      itemId: added.item.id,
      kind: 'code',
      encryptedMeta: 'meta-edited',
      encryptedBody: 'body-edited',
    });
    assert.equal(updated?.encrypted_body, 'body-edited');
    assert.equal(updated?.kind, 'code');

    const deleted = await removeFeedItem(workspace.id, device.id, added.item.id);
    assert.equal(deleted, true);

    const afterDelete = await getWorkspaceState(workspace.id, device.id);
    assert.equal(afterDelete?.items.length, 0);

    const bulk = await Promise.all([
      addFeedItem({
        workspaceId: workspace.id,
        deviceId: device.id,
        kind: 'text',
        encryptedMeta: 'm1',
        encryptedBody: 'b1',
        blobKey: null,
        sizeBytes: 0,
        chunkCount: 0,
      }),
      addFeedItem({
        workspaceId: workspace.id,
        deviceId: device.id,
        kind: 'text',
        encryptedMeta: 'm2',
        encryptedBody: 'b2',
        blobKey: null,
        sizeBytes: 0,
        chunkCount: 0,
      }),
    ]);
    const bulkIds = bulk.map((r) => (r.ok ? r.item.id : '')).filter(Boolean);
    assert.equal(bulkIds.length, 2);
    const batchDeleted = await removeFeedItemsBatch(workspace.id, device.id, bulkIds);
    assert.equal(batchDeleted, 2);
    const afterBulkDelete = await getWorkspaceState(workspace.id, device.id);
    assert.equal(afterBulkDelete?.items.length, 0);

    if (paired2.ok) {
      const renamed = await renameWorkspaceDevice(
        workspace.id,
        device.id,
        paired2.device.id,
        '  My iPhone 16  '
      );
      assert.deepEqual(renamed, { ok: true, label: 'My iPhone 16' });

      const removed = await removeWorkspaceDevice(workspace.id, device.id, paired2.device.id);
      assert.equal(removed.ok, true);
      if (removed.ok) {
        assert.equal(typeof removed.pairCode, 'string');
        assert.notEqual(removed.pairCode, workspace.pair_code);
      }

      const afterRemove = await getWorkspaceState(workspace.id, device.id);
      assert.equal(afterRemove?.devices.length, 1);
      if (removed.ok) {
        assert.equal(afterRemove?.workspace.pair_code, removed.pairCode);
      }
      assert.deepEqual(await pairDeviceByCode(workspace.pair_code, 'Revoked Device'), {
        ok: false,
        reason: 'not_found',
      });

      const cannotRemoveLast = await removeWorkspaceDevice(workspace.id, device.id, device.id);
      assert.deepEqual(cannotRemoveLast, { ok: false, reason: 'last_device' });
    }

    // Clear feed removes items but keeps workspace + device
    assert.equal(await clearWorkspaceFeed(workspace.id, 'bad-device'), false);
    assert.equal(await clearWorkspaceFeed(workspace.id, device.id), true);
    const afterClear = await getWorkspaceState(workspace.id, device.id);
    assert.equal(afterClear?.items.length, 0);

    // Delete workspace wipes workspace & devices
    assert.equal(await deleteWorkspaceAndAccount(workspace.id, 'bad-device'), false);
    assert.equal(await deleteWorkspaceAndAccount(workspace.id, device.id), true);
    const afterWipe = await getWorkspaceState(workspace.id, device.id);
    assert.equal(afterWipe, null);
  });

  it('registers distinct devices per browser login up to max_devices', async () => {
    const { resolveOrAttachUserWorkspace } = await import('./workspace-store.ts');
    const first = await resolveOrAttachUserWorkspace('user-multi', 'Desktop Chrome');
    const second = await resolveOrAttachUserWorkspace('user-multi', 'Desktop Edge');
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(first.workspace.id, second.workspace.id);
    assert.notEqual(first.deviceId, second.deviceId);
    assert.equal(second.devices.length, 2);
  });

  it('upgrades and downgrades workspace plan limits and resolves Stripe customer IDs', async () => {
    const {
      createWorkspaceWithDevice,
      findWorkspaceByStripeCustomerId,
      getWorkspaceState,
      setWorkspacePlan,
    } = await import('./workspace-store.ts');
    const { getWorkspaceLimits } = await import('./constants.ts');

    const { workspace, device } = await createWorkspaceWithDevice('Mac');
    assert.equal(getWorkspaceLimits(workspace).plan, 'free');

    const ok = await setWorkspacePlan(workspace.id, {
      plan: 'pro',
      stripeCustomerId: 'cus_test_123',
      stripeSubscriptionId: 'sub_test_123',
      subscriptionStatus: 'active',
    });
    assert.equal(ok, true);

    const proState = await getWorkspaceState(workspace.id, device.id);
    assert.equal(proState?.workspace.plan, 'pro');
    assert.equal(proState?.workspace.max_devices, 5);
    assert.equal(getWorkspaceLimits(proState?.workspace).expiryDays, null);

    const byCustomer = await findWorkspaceByStripeCustomerId('cus_test_123');
    assert.equal(byCustomer?.id, workspace.id);

    await setWorkspacePlan(workspace.id, {
      plan: 'free',
      subscriptionStatus: 'canceled',
    });
    const freeState = await getWorkspaceState(workspace.id, device.id);
    assert.equal(freeState?.workspace.plan, 'free');
    assert.equal(freeState?.workspace.max_devices, 2);
  });

  it('enforces upload session ownership, quota reservations, and max 3 concurrent uploads', async () => {
    const {
      createWorkspaceWithDevice,
      releaseUploadQuota,
      reserveUploadQuota,
      verifyUploadSession,
    } = await import('./workspace-store.ts');

    const wsA = await createWorkspaceWithDevice('Phone A');
    const wsB = await createWorkspaceWithDevice('Phone B');

    const r1 = await reserveUploadQuota(wsA.workspace.id, wsA.device.id, 'ws_blob_1_abcdefgh', 'up_1', 100 * 1024 * 1024, 7);
    assert.deepEqual(r1, { ok: true });

    // Cross-workspace ownership check must fail for wsB
    assert.deepEqual(await verifyUploadSession(wsB.workspace.id, 'ws_blob_1_abcdefgh', 'up_1'), { ok: false });
    assert.deepEqual(await verifyUploadSession(wsA.workspace.id, 'ws_blob_1_abcdefgh', 'up_1'), {
      ok: true,
      totalParts: 7,
      sizeBytes: 100 * 1024 * 1024,
    });

    // 2 more concurrent uploads allowed (total 3), 4th rejected
    assert.deepEqual(await reserveUploadQuota(wsA.workspace.id, wsA.device.id, 'ws_blob_2_abcdefgh', 'up_2', 50 * 1024 * 1024, 4), { ok: true });
    assert.deepEqual(await reserveUploadQuota(wsA.workspace.id, wsA.device.id, 'ws_blob_3_abcdefgh', 'up_3', 50 * 1024 * 1024, 4), { ok: true });
    assert.deepEqual(
      await reserveUploadQuota(wsA.workspace.id, wsA.device.id, 'ws_blob_4_abcdefgh', 'up_4', 50 * 1024 * 1024, 4),
      { ok: false, reason: 'too_many_uploads' }
    );

    await releaseUploadQuota(wsA.workspace.id, 'ws_blob_1_abcdefgh');
    assert.deepEqual(await verifyUploadSession(wsA.workspace.id, 'ws_blob_1_abcdefgh', 'up_1'), { ok: false });

    // Fill 880 MB via feed items (4 x 220 MB), plus 100 MB reserved = 980 MB; next 100 MB exceeds 1 GB
    const { addFeedItem } = await import('./workspace-store.ts');
    for (let i = 0; i < 4; i++) {
      await addFeedItem({
        workspaceId: wsA.workspace.id,
        deviceId: wsA.device.id,
        kind: 'file',
        encryptedMeta: `m${i}`,
        encryptedBody: null,
        blobKey: `ws_fill_${i}_abcdefgh`,
        sizeBytes: 220 * 1024 * 1024,
        chunkCount: 1,
      });
    }
    assert.deepEqual(
      await reserveUploadQuota(wsA.workspace.id, wsA.device.id, 'ws_blob_5_abcdefgh', 'up_5', 100 * 1024 * 1024, 7),
      { ok: false, reason: 'storage_full' }
    );
  });

  it('stores wrapped workspace key and blocks overwriting with a mismatched fingerprint', async () => {
    const {
      createWorkspaceWithDevice,
      getWorkspaceWrappedKey,
      saveWorkspaceWrappedKey,
    } = await import('./workspace-store.ts');

    const { workspace, device } = await createWorkspaceWithDevice('Primary Laptop');
    assert.equal(await getWorkspaceWrappedKey(workspace.id), null);

    const first = await saveWorkspaceWrappedKey(workspace.id, {
      wrappedWmk: 'cipher-1',
      salt: 'salt-1',
      iv: 'iv-1',
      iterations: 600_000,
      kind: 'password',
      fingerprint: 'fp-abc',
    });
    assert.deepEqual(first, { ok: true });

    const loaded = await getWorkspaceWrappedKey(workspace.id);
    assert.equal(loaded?.wrappedWmk, 'cipher-1');
    assert.equal(loaded?.kind, 'password');

    // Rotation with matching fingerprint succeeds
    const rotated = await saveWorkspaceWrappedKey(workspace.id, {
      wrappedWmk: 'cipher-2',
      salt: 'salt-2',
      iv: 'iv-2',
      iterations: 600_000,
      kind: 'password',
      fingerprint: 'fp-abc',
    });
    assert.deepEqual(rotated, { ok: true });

    // Overwrite with a different fingerprint is rejected
    const clobber = await saveWorkspaceWrappedKey(workspace.id, {
      wrappedWmk: 'evil-cipher',
      salt: 'salt-3',
      iv: 'iv-3',
      iterations: 600_000,
      kind: 'password',
      fingerprint: 'fp-different',
    });
    assert.deepEqual(clobber, { ok: false, reason: 'fingerprint_mismatch' });

    // Explicit reset clears existing items and rotates wrapped key to a new fingerprint
    const {
      addFeedItem,
      getWorkspaceState,
      resetWorkspaceKeyAndFeed,
    } = await import('./workspace-store.ts');
    const stateBefore = await getWorkspaceState(workspace.id, device.id);
    assert.ok(stateBefore);
    const added = await addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'text',
      encryptedMeta: 'meta-old',
      encryptedBody: 'body-old',
      blobKey: null,
      sizeBytes: 0,
      chunkCount: 0,
    });
    assert.equal(added.ok, true);

    const resetOk = await resetWorkspaceKeyAndFeed(workspace.id, device.id, {
      wrappedWmk: 'cipher-new',
      salt: 'salt-new',
      iv: 'iv-new',
      iterations: 600_000,
      kind: 'password',
      fingerprint: 'fp-new',
    });
    assert.equal(resetOk, true);

    const stateAfter = await getWorkspaceState(workspace.id, device.id);
    assert.equal(stateAfter?.items.length, 0);
    const reloadedKey = await getWorkspaceWrappedKey(workspace.id);
    assert.equal(reloadedKey?.wrappedWmk, 'cipher-new');
    assert.equal(reloadedKey?.fingerprint, 'fp-new');
  });

  it('reuses existingDeviceId in resolveOrAttachUserWorkspace and formats OS + browser labels', async () => {
    const { resolveOrAttachUserWorkspace } = await import('./workspace-store.ts');
    const { detectDeviceNameFromUserAgent } = await import('./device-label.ts');

    assert.equal(
      detectDeviceNameFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      ),
      'Windows PC · Chrome'
    );
    assert.equal(
      detectDeviceNameFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0'
      ),
      'Windows PC · Edge'
    );
    assert.equal(
      detectDeviceNameFromUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      ),
      'iPhone · Safari'
    );

    const first = await resolveOrAttachUserWorkspace('user-reuse-1', 'Windows PC · Chrome');
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.devices.length, 1);

    const second = await resolveOrAttachUserWorkspace(
      'user-reuse-1',
      'Windows PC · Chrome',
      first.deviceId
    );
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.deviceId, first.deviceId);
    assert.equal(second.devices.length, 1);
  });

  it('resolves by clientInstanceId, backfills null client_instance_id, enforces device_limit, and replaces device for user', async () => {
    const {
      resolveOrAttachUserWorkspace,
      pairDeviceByCode,
      replaceWorkspaceDeviceForUser,
    } = await import('./workspace-store.ts');

    const browserA = 'browser_instance_aaaaaaaaaaaaaaaa';
    const browserB = 'browser_instance_bbbbbbbbbbbbbbbb';
    const browserC = 'browser_instance_cccccccccccccccc';

    // Browser A creates workspace without clientInstanceId first (legacy device)
    const first = await resolveOrAttachUserWorkspace('user-ident-1', 'Windows PC · Chrome');
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.devices.length, 1);
    assert.equal(typeof first.devices[0].color_slot, 'number');

    // Backfill client_instance_id when Browser A returns with existingDeviceId + clientInstanceId
    const backfilled = await resolveOrAttachUserWorkspace(
      'user-ident-1',
      'Windows PC · Chrome',
      first.deviceId,
      browserA
    );
    assert.equal(backfilled.ok, true);
    if (!backfilled.ok) return;
    assert.equal(backfilled.deviceId, first.deviceId);
    assert.equal(backfilled.devices[0].client_instance_id, browserA);

    // Browser B joins (2 of 2) with clientInstanceId
    const second = await resolveOrAttachUserWorkspace(
      'user-ident-1',
      'iPhone · Safari',
      undefined,
      browserB
    );
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.devices.length, 2);
    assert.notEqual(second.devices[0].color_slot, second.devices[1].color_slot);

    // Browser A signs out (no deviceId) and returns with only clientInstanceId -> reuses slot!
    const aReturned = await resolveOrAttachUserWorkspace(
      'user-ident-1',
      'Windows PC · Chrome',
      undefined,
      browserA
    );
    assert.equal(aReturned.ok, true);
    if (!aReturned.ok) return;
    assert.equal(aReturned.deviceId, first.deviceId);
    assert.equal(aReturned.devices.length, 2);

    // Browser B re-pairs via QR with only clientInstanceId at 2/2 -> reuses slot!
    const bQrReuse = await pairDeviceByCode(
      first.workspace.pair_code,
      'iPhone · Safari',
      undefined,
      browserB
    );
    assert.equal(bQrReuse.ok, true);
    if (bQrReuse.ok) {
      assert.equal(bQrReuse.device.id, second.deviceId);
    }

    // Browser C (unknown) hits explicit device_limit instead of hijacking devices[0]
    const blocked = await resolveOrAttachUserWorkspace(
      'user-ident-1',
      'Mac · Safari',
      undefined,
      browserC
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.reason, 'device_limit');
      assert.equal(blocked.devices.length, 2);
    }

    // Browser C replaces Browser A and inherits Browser A's color_slot
    const oldSlot = first.devices[0].color_slot;
    const replaced = await replaceWorkspaceDeviceForUser(
      'user-ident-1',
      first.deviceId,
      'Mac · Safari',
      browserC
    );
    assert.equal(replaced.ok, true);
    if (replaced.ok) {
      assert.equal(replaced.devices.length, 2);
      assert.notEqual(replaced.workspace.pair_code, first.workspace.pair_code);
      assert.deepEqual(
        await pairDeviceByCode(first.workspace.pair_code, 'Old Code Replay'),
        { ok: false, reason: 'not_found' }
      );
      const newDev = replaced.devices.find((d) => d.id === replaced.deviceId);
      assert.equal(newDev?.client_instance_id, browserC);
      assert.equal(newDev?.color_slot, oldSlot);
    }

    // Cross-user isolation: another user cannot replace user-ident-1's devices
    const crossUser = await replaceWorkspaceDeviceForUser(
      'other-user-999',
      second.deviceId,
      'Evil Browser',
      'evil_client_instance_1234'
    );
    assert.deepEqual(crossUser, { ok: false, reason: 'not_found' });

    // Replacing with a clientInstanceId already owned by a surviving device reuses it without deleting target
    const concurrentReuse = await replaceWorkspaceDeviceForUser(
      'user-ident-1',
      second.deviceId,
      'Mac · Safari',
      browserC
    );
    assert.equal(concurrentReuse.ok, true);
    if (concurrentReuse.ok) {
      assert.equal(concurrentReuse.deviceId, replaced.ok ? replaced.deviceId : '');
      assert.equal(concurrentReuse.devices.some((d) => d.id === second.deviceId), true);
    }

    // sanitizeClientInstanceId boundary validation
    const { sanitizeClientInstanceId } = await import('./device-label.ts');
    assert.equal(sanitizeClientInstanceId('too_short'), undefined);
    assert.equal(sanitizeClientInstanceId('a'.repeat(65)), undefined);
    assert.equal(sanitizeClientInstanceId('bad/chars?in!id_123456'), undefined);
    assert.equal(sanitizeClientInstanceId('valid_id-12345678'), 'valid_id-12345678');
  });

  it('labels standalone PWA as OS · App, auto-numbers duplicate device labels, and renames peer devices', async () => {
    const { detectDeviceNameFromUserAgent } = await import('./device-label.ts');
    const {
      resolveOrAttachUserWorkspace,
      pairDeviceByCode,
      renameWorkspaceDevice,
    } = await import('./workspace-store.ts');

    const iphoneUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    assert.equal(detectDeviceNameFromUserAgent(iphoneUa, true), 'iPhone · App');
    assert.equal(detectDeviceNameFromUserAgent('UnknownAgent', true), 'Lyga App');

    const first = await resolveOrAttachUserWorkspace(
      'user-dup-1',
      'iPhone · Safari',
      undefined,
      'client_dup_aaaaaaaaaaaa'
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.devices[0]?.label, 'iPhone · Safari');

    const paired = await pairDeviceByCode(
      first.workspace.pair_code,
      'iPhone · Safari',
      undefined,
      'client_dup_bbbbbbbbbbbb'
    );
    assert.equal(paired.ok, true);
    if (!paired.ok) return;
    assert.equal(paired.device.label, 'iPhone · Safari (2)');

    // First device can rename the peer device directly
    const renamed = await renameWorkspaceDevice(
      first.workspace.id,
      first.deviceId,
      paired.device.id,
      'Numan Work iPhone'
    );
    assert.deepEqual(renamed, { ok: true, label: 'Numan Work iPhone' });
  });

  it('reuses same device across email login -> sign-out -> QR pair even when localStorage ID is regenerated', async () => {
    const { resolveOrAttachUserWorkspace, pairDeviceByCode } = await import('./workspace-store.ts');
    const cookieClientId = 'cookie_client_id_relogin_01';
    const regeneratedLocalId = 'local_client_id_relogin_02';

    const attached = await resolveOrAttachUserWorkspace(
      'user-relogin-qr-1',
      'iPhone · Safari',
      undefined,
      [cookieClientId]
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;
    assert.equal(attached.devices.length, 1);

    // Simulate sign-out + localStorage eviction where browser sends cookie first and a new localStorage ID
    const paired = await pairDeviceByCode(
      attached.workspace.pair_code,
      'iPhone · Safari',
      undefined,
      [cookieClientId, regeneratedLocalId]
    );
    assert.equal(paired.ok, true);
    if (!paired.ok) return;
    assert.equal(paired.device.id, attached.deviceId);
    assert.equal(paired.device.label, 'iPhone · Safari');
  });

  it('rejects deleteWorkspaceAndAccount when caller userId mismatches workspace owner', async () => {
    const {
      resolveOrAttachUserWorkspace,
      deleteWorkspaceAndAccount,
      getWorkspaceState,
    } = await import('./workspace-store.ts');

    const owned = await resolveOrAttachUserWorkspace(
      'owner-user-1',
      'Mac · Safari',
      undefined,
      'owner_client_id_123456'
    );
    assert.equal(owned.ok, true);
    if (!owned.ok) return;

    const blocked = await deleteWorkspaceAndAccount(
      owned.workspace.id,
      owned.deviceId,
      'other-user-2'
    );
    assert.equal(blocked, false);
    assert.notEqual(await getWorkspaceState(owned.workspace.id, owned.deviceId), null);

    const allowed = await deleteWorkspaceAndAccount(
      owned.workspace.id,
      owned.deviceId,
      'owner-user-1'
    );
    assert.equal(allowed, true);
    assert.equal(await getWorkspaceState(owned.workspace.id, owned.deviceId), null);
  });

  it('supports targeted device verification, single-item blob lookup, and quota summary', async () => {
    const {
      createWorkspaceWithDevice,
      addFeedItem,
      verifyWorkspaceDevice,
      getItemBlobKeyForDevice,
      getItemBlobKeysForDevice,
      getWorkspaceQuotaSummary,
    } = await import('./workspace-store.ts');

    const { workspace, device } = await createWorkspaceWithDevice('Mac');
    const other = await createWorkspaceWithDevice('Other');

    assert.equal(await verifyWorkspaceDevice(workspace.id, device.id), true);
    assert.equal(await verifyWorkspaceDevice(workspace.id, 'bad-device'), false);

    const added = await addFeedItem({
      workspaceId: workspace.id,
      deviceId: device.id,
      kind: 'file',
      encryptedMeta: 'meta-cipher',
      encryptedBody: null,
      blobKey: `ws_${workspace.id}_blob1`,
      sizeBytes: 4096,
      chunkCount: 1,
    });
    assert.equal(added.ok, true);
    if (!added.ok) return;

    const okLookup = await getItemBlobKeyForDevice(workspace.id, device.id, added.item.id);
    assert.deepEqual(okLookup, { ok: true, blobKey: `ws_${workspace.id}_blob1` });

    assert.deepEqual(
      await getItemBlobKeyForDevice(workspace.id, 'bad-device', added.item.id),
      { ok: false, reason: 'unauthorized' }
    );
    assert.deepEqual(
      await getItemBlobKeyForDevice(other.workspace.id, other.device.id, added.item.id),
      { ok: false, reason: 'not_found' }
    );

    assert.deepEqual(
      await getItemBlobKeysForDevice(workspace.id, device.id, [added.item.id, 'missing-id']),
      { ok: true, blobKeys: { [added.item.id]: `ws_${workspace.id}_blob1` } }
    );
    assert.deepEqual(
      await getItemBlobKeysForDevice(workspace.id, 'bad-device', [added.item.id]),
      { ok: false, reason: 'unauthorized' }
    );

    const quota = await getWorkspaceQuotaSummary(workspace.id, device.id);
    assert.equal(quota.ok, true);
    if (!quota.ok) return;
    assert.equal(quota.usedBytes, 4096);
    assert.equal(quota.workspace.id, workspace.id);
    assert.deepEqual(
      await getWorkspaceQuotaSummary(workspace.id, 'bad-device'),
      { ok: false, reason: 'unauthorized' }
    );
  });

  it('refreshes stale client_instance_id when reconnecting by existingDeviceId without colliding', async () => {
    const { resolveOrAttachUserWorkspace, pairDeviceByCode } = await import('./workspace-store.ts');
    const first = await resolveOrAttachUserWorkspace(
      'user-sync-client-1',
      'Numan Surface',
      undefined,
      'stale_client_id_0001'
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const second = await resolveOrAttachUserWorkspace(
      'user-sync-client-1',
      'iPhone · Safari',
      undefined,
      'other_device_client_0002'
    );
    assert.equal(second.ok, true);
    if (!second.ok) return;

    // Matching by existingDeviceId with a rotated clientId syncs the new client_instance_id
    const reconnected = await pairDeviceByCode(
      first.workspace.pair_code,
      'Windows PC · Edge',
      first.deviceId,
      'fresh_client_id_0003'
    );
    assert.equal(reconnected.ok, true);
    if (!reconnected.ok) return;
    assert.equal(reconnected.device.id, first.deviceId);
    assert.equal(reconnected.device.client_instance_id, 'fresh_client_id_0003');

    // Subsequent login with only the refreshed clientId still reuses Numan Surface
    const byFreshClient = await resolveOrAttachUserWorkspace(
      'user-sync-client-1',
      'Windows PC · Edge',
      undefined,
      'fresh_client_id_0003'
    );
    assert.equal(byFreshClient.ok, true);
    if (!byFreshClient.ok) return;
    assert.equal(byFreshClient.deviceId, first.deviceId);
    assert.equal(byFreshClient.devices.length, 2);

    // Passing existingDeviceId with another device's clientId must not steal it
    const guarded = await pairDeviceByCode(
      first.workspace.pair_code,
      'Windows PC · Edge',
      first.deviceId,
      'other_device_client_0002'
    );
    assert.equal(guarded.ok, true);
    if (!guarded.ok) return;
    assert.equal(guarded.device.id, first.deviceId);
    assert.equal(guarded.device.client_instance_id, 'fresh_client_id_0003');

    // Passing multiple candidate deviceIds (e.g. session cookie from another workspace + localStorage deviceId)
    // still reuses the matching device in the target workspace instead of creating a duplicate
    const multiCandidate = await pairDeviceByCode(
      first.workspace.pair_code,
      'iPhone · Safari',
      ['foreign-workspace-device-id', second.deviceId],
      'brand_new_client_id_0004'
    );
    assert.equal(multiCandidate.ok, true);
    if (!multiCandidate.ok) return;
    assert.equal(multiCandidate.device.id, second.deviceId);
    assert.equal(multiCandidate.device.client_instance_id, 'brand_new_client_id_0004');
  });

  it('allows allowLastDevice removal only on account-backed workspaces so shared sign-out leaves no duplicate', async () => {
    const {
      createWorkspaceWithDevice,
      removeWorkspaceDevice,
      resolveOrAttachUserWorkspace,
    } = await import('./workspace-store.ts');

    // Anonymous workspace must still reject allowLastDevice
    const anon = await createWorkspaceWithDevice('Windows PC · Edge');
    assert.deepEqual(
      await removeWorkspaceDevice(anon.workspace.id, anon.device.id, anon.device.id, {
        allowLastDevice: true,
      }),
      { ok: false, reason: 'last_device' }
    );

    // Account-backed workspace: standard call rejects last_device, allowLastDevice removes cleanly
    const attached = await resolveOrAttachUserWorkspace(
      'user-shared-last-1',
      'Windows PC · Edge',
      undefined,
      'shared_client_id_0001'
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;

    assert.deepEqual(
      await removeWorkspaceDevice(attached.workspace.id, attached.deviceId, attached.deviceId),
      { ok: false, reason: 'last_device' }
    );
    const removed = await removeWorkspaceDevice(
      attached.workspace.id,
      attached.deviceId,
      attached.deviceId,
      { allowLastDevice: true }
    );
    assert.equal(removed.ok, true);

    // Re-attaching with a brand-new clientId creates 1 clean device with no (2) suffix
    const reAttached = await resolveOrAttachUserWorkspace(
      'user-shared-last-1',
      'Windows PC · Edge',
      undefined,
      'shared_client_id_0002'
    );
    assert.equal(reAttached.ok, true);
    if (!reAttached.ok) return;
    assert.equal(reAttached.devices.length, 1);
    assert.equal(reAttached.devices[0]?.label, 'Windows PC · Edge');
    assert.notEqual(reAttached.deviceId, attached.deviceId);
  });
});
