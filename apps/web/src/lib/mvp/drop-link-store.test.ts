import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  cleanupLocalDropLinksForItems,
  cleanupLocalDropLinksForWorkspace,
  computeDropExpiresAt,
  consumeDropDownload,
  countActiveWorkspaceDropLinks,
  createDropLink,
  getPublicDropLink,
  listWorkspaceDropLinks,
  revokeDropLink,
  revokeDropLinkWithBlobs,
  updateDropLinkExpiry,
} from './drop-link-store.ts';

describe('drop-link-store (local JSON backend)', () => {
  const prevEnv = {
    LYGA_MVP_DIR: process.env.LYGA_MVP_DIR,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  let tempDir = '';

  before(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-drop-link-store-test-'));
    process.env.LYGA_MVP_DIR = tempDir;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  after(async () => {
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('computeDropExpiresAt returns exact ISO timestamps for 1h, 24h, 7d, customSeconds and null for never', () => {
    const baseMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    assert.equal(computeDropExpiresAt('1h', baseMs), '2026-12-05T13:00:00.000Z');
    assert.equal(computeDropExpiresAt('24h', baseMs), '2026-12-06T12:00:00.000Z');
    assert.equal(computeDropExpiresAt('7d', baseMs), '2026-12-12T12:00:00.000Z');
    assert.equal(computeDropExpiresAt({ customSeconds: 180 }, baseMs), '2026-12-05T12:03:00.000Z');
    assert.equal(computeDropExpiresAt('never', baseMs), null);
  });

  it('updateDropLinkExpiry updates active link expiry in place and rejects revoked/other-workspace links', async () => {
    const wsId = '33333333-3333-4333-8333-333333333333';
    const otherWsId = '44444444-4444-4444-8444-444444444444';
    const t0 = Date.UTC(2026, 11, 5, 12, 0, 0);

    const created = await createDropLink({
      workspaceId: wsId,
      itemId: 'bbbb1111-1111-4111-8111-111111111111',
      token: 'tok-update-expiry-1',
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'enc-meta',
      encryptedBody: 'enc-body',
      ownsBlob: false,
      sizeBytes: 12,
      chunkCount: 0,
      expiry: '24h',
      nowMs: t0,
    });
    assert.equal(created.expiresAt, '2026-12-06T12:00:00.000Z');

    const forbidden = await updateDropLinkExpiry(otherWsId, created.id, '1h', t0 + 1000);
    assert.deepEqual(forbidden, { ok: false, reason: 'not_found' });

    const updated = await updateDropLinkExpiry(wsId, created.id, { customSeconds: 3 * 3600 }, t0 + 1000);
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.dropLink.expiresAt, '2026-12-05T15:00:01.000Z');
    }

    await revokeDropLink(wsId, created.id);
    const afterRevoke = await updateDropLinkExpiry(wsId, created.id, '7d', t0 + 2000);
    assert.deepEqual(afterRevoke, { ok: false, reason: 'not_found' });
  });

  it('createDropLink and listWorkspaceDropLinks return newest-first active links and omit blobKey', async () => {
    const wsId = '11111111-1111-4111-8111-111111111111';
    const otherWsId = '22222222-2222-4222-8222-222222222222';
    const t0 = Date.UTC(2026, 11, 5, 10, 0, 0);

    const expiredSoon = await createDropLink({
      workspaceId: wsId,
      itemId: 'aaaa1111-1111-4111-8111-111111111111',
      token: 'tok-expired-soon',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'enc-meta-1',
      encryptedBody: null,
      blobKey: 'ws_1_secretblob1',
      ownsBlob: true,
      sizeBytes: 1024,
      chunkCount: 1,
      expiry: '24h',
      nowMs: t0,
    });

    const middleRevoked = await createDropLink({
      workspaceId: wsId,
      itemId: 'aaaa2222-1111-4111-8111-111111111111',
      token: 'tok-revoked',
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'enc-meta-2',
      encryptedBody: 'enc-body-2',
      blobKey: null,
      ownsBlob: false,
      sizeBytes: 64,
      chunkCount: 0,
      expiry: 'never',
      nowMs: t0 + 1000,
    });

    const activeOlder = await createDropLink({
      workspaceId: wsId,
      itemId: 'aaaa3333-1111-4111-8111-111111111111',
      token: 'tok-active-older',
      kind: 'media',
      formatVersion: 2,
      encryptedMeta: 'enc-meta-3',
      blobKey: 'ws_1_sharedblob3',
      ownsBlob: false,
      sizeBytes: 4096,
      chunkCount: 1,
      expiry: '7d',
      nowMs: t0 + 2000,
    });

    const activeNewest = await createDropLink({
      workspaceId: wsId,
      itemId: 'aaaa4444-1111-4111-8111-111111111111',
      token: 'tok-active-newest',
      kind: 'code',
      formatVersion: 0,
      encryptedMeta: 'enc-meta-4',
      encryptedBody: 'enc-body-4',
      ownsBlob: false,
      sizeBytes: 128,
      chunkCount: 0,
      expiry: 'never',
      nowMs: t0 + 3000,
    });

    await createDropLink({
      workspaceId: otherWsId,
      itemId: 'bbbb1111-1111-4111-8111-111111111111',
      token: 'tok-other-ws',
      kind: 'link',
      formatVersion: 0,
      encryptedMeta: 'enc-meta-other',
      encryptedBody: 'enc-body-other',
      ownsBlob: false,
      sizeBytes: 32,
      chunkCount: 0,
      expiry: 'never',
      nowMs: t0 + 4000,
    });

    assert.equal('blob_key' in expiredSoon, false);
    assert.equal('blobKey' in expiredSoon, false);

    await revokeDropLink(wsId, middleRevoked.id);

    // At t0 + 25h, expiredSoon (24h) is expired, middleRevoked is revoked, activeNewest + activeOlder remain
    const list = await listWorkspaceDropLinks(wsId, t0 + 25 * 60 * 60 * 1000);
    assert.deepEqual(
      list.map((entry) => entry.id),
      [activeNewest.id, activeOlder.id]
    );
    for (const entry of list) {
      assert.equal('blob_key' in entry, false);
      assert.equal('blobKey' in entry, false);
    }
  });

  it('getPublicDropLink returns ok, expired, revoked, not_found, and treats deleted mvp.json parent items as not_found', async () => {
    const wsId = '33333333-3333-4333-8333-333333333333';
    const activeItemId = 'cccc1111-1111-4111-8111-111111111111';
    const deletedItemId = 'cccc2222-1111-4111-8111-111111111111';
    const t0 = Date.UTC(2026, 11, 5, 14, 0, 0);

    const active = await createDropLink({
      workspaceId: wsId,
      itemId: activeItemId,
      token: 'pub-active',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'meta-a',
      blobKey: 'ws_3_blob_a',
      ownsBlob: false,
      sizeBytes: 2048,
      chunkCount: 1,
      expiry: '24h',
      nowMs: t0,
    });

    const revokable = await createDropLink({
      workspaceId: wsId,
      itemId: activeItemId,
      token: 'pub-revoked',
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'meta-r',
      encryptedBody: 'body-r',
      ownsBlob: false,
      sizeBytes: 12,
      chunkCount: 0,
      expiry: 'never',
      nowMs: t0,
    });

    await revokeDropLink(wsId, revokable.id);

    const activeRes = await getPublicDropLink('pub-active', t0 + 1000);
    assert.equal(activeRes.ok, true);
    if (activeRes.ok) {
      assert.equal(activeRes.record.id, active.id);
      assert.equal(activeRes.record.token, 'pub-active');
      assert.equal(activeRes.record.blob_key, 'ws_3_blob_a');
    }

    const expiredRes = await getPublicDropLink('pub-active', t0 + 24 * 60 * 60 * 1000);
    assert.deepEqual(expiredRes, { ok: false, reason: 'expired' });

    const revokedRes = await getPublicDropLink('pub-revoked', t0 + 1000);
    assert.deepEqual(revokedRes, { ok: false, reason: 'revoked' });

    const missingRes = await getPublicDropLink('pub-does-not-exist', t0 + 1000);
    assert.deepEqual(missingRes, { ok: false, reason: 'not_found' });

    // Local cascade check against mvp.json when workspace exists in mvp.json
    await createDropLink({
      workspaceId: wsId,
      itemId: deletedItemId,
      token: 'pub-cascade-deleted',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'meta-d',
      blobKey: 'ws_3_blob_d',
      ownsBlob: false,
      sizeBytes: 512,
      chunkCount: 1,
      expiry: 'never',
      nowMs: t0,
    });

    const mvpPath = path.join(tempDir, 'mvp.json');
    await writeFile(
      mvpPath,
      JSON.stringify({
        workspaces: [{ id: wsId }],
        devices: [],
        items: [
          { id: activeItemId, workspace_id: wsId },
          // Item with same ID in another workspace must not satisfy workspace-scoped cascade check
          { id: deletedItemId, workspace_id: '99999999-9999-4999-8999-999999999999' },
        ],
      }),
      'utf8'
    );

    try {
      const cascadeDeleted = await getPublicDropLink('pub-cascade-deleted', t0 + 1000);
      assert.deepEqual(cascadeDeleted, { ok: false, reason: 'not_found' });

      const stillPresent = await getPublicDropLink('pub-active', t0 + 1000);
      assert.equal(stillPresent.ok, true);

      const listedAfterDelete = await listWorkspaceDropLinks(wsId, t0 + 1000);
      assert.deepEqual(
        listedAfterDelete.map((entry) => entry.id),
        [active.id]
      );
    } finally {
      await rm(mvpPath, { force: true });
    }
  });

  it('createDropLink rejects duplicate token in local JSON backend', async () => {
    const wsId = '77777777-7777-4777-8777-777777777777';
    await createDropLink({
      workspaceId: wsId,
      itemId: 'ffff1111-1111-4111-8111-111111111111',
      token: 'tok-unique-check',
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'meta-u1',
      encryptedBody: 'body-u1',
      ownsBlob: false,
      sizeBytes: 10,
      chunkCount: 0,
      expiry: 'never',
    });

    await assert.rejects(
      () =>
        createDropLink({
          workspaceId: wsId,
          itemId: 'ffff2222-1111-4111-8111-111111111111',
          token: 'tok-unique-check',
          kind: 'text',
          formatVersion: 0,
          encryptedMeta: 'meta-u2',
          encryptedBody: 'body-u2',
          ownsBlob: false,
          sizeBytes: 10,
          chunkCount: 0,
          expiry: 'never',
        }),
      /duplicate token/i
    );
  });

  it('revokeDropLink returns ownedBlobKey only when ownsBlob is true and not_found for wrong workspace', async () => {
    const wsId = '44444444-4444-4444-8444-444444444444';
    const wrongWsId = '55555555-5555-4555-8555-555555555555';

    const owned = await createDropLink({
      workspaceId: wsId,
      itemId: 'dddd1111-1111-4111-8111-111111111111',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'meta-owned',
      blobKey: 'ws_4_ownedblob123',
      ownsBlob: true,
      sizeBytes: 500,
      chunkCount: 1,
      expiry: 'never',
    });

    const unowned = await createDropLink({
      workspaceId: wsId,
      itemId: 'dddd2222-1111-4111-8111-111111111111',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'meta-unowned',
      blobKey: 'ws_4_sharedblob123',
      ownsBlob: false,
      sizeBytes: 500,
      chunkCount: 1,
      expiry: 'never',
    });

    const wrongWsRes = await revokeDropLink(wrongWsId, owned.id);
    assert.deepEqual(wrongWsRes, { ok: false, reason: 'not_found' });

    const ownedRes = await revokeDropLink(wsId, owned.id);
    assert.deepEqual(ownedRes, { ok: true, ownedBlobKey: 'ws_4_ownedblob123' });

    const unownedRes = await revokeDropLink(wsId, unowned.id);
    assert.deepEqual(unownedRes, { ok: true, ownedBlobKey: null });
  });

  it('cleanupLocalDropLinksForItems / ForWorkspace returns owned blobs and deleted workspace in mvp.json fails closed', async () => {
    const wsId = '88888888-8888-4888-8888-888888888888';
    const itemA = '1111aaaa-1111-4111-8111-111111111111';
    const itemB = '2222bbbb-2222-4222-8222-222222222222';

    await createDropLink({
      workspaceId: wsId,
      itemId: itemA,
      token: 'tok-cleanup-owned-a',
      kind: 'file',
      formatVersion: 1,
      encryptedMeta: 'meta-a',
      blobKey: `drop_${wsId}_tok-cleanup-owned-a`,
      ownsBlob: true,
      sizeBytes: 120,
      chunkCount: 1,
      expiry: 'never',
    });

    await createDropLink({
      workspaceId: wsId,
      itemId: itemB,
      token: 'tok-cleanup-shared-b',
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'meta-b',
      encryptedBody: 'body-b',
      ownsBlob: false,
      sizeBytes: 0,
      chunkCount: 0,
      expiry: 'never',
    });

    const itemOwned = await cleanupLocalDropLinksForItems(wsId, [itemA]);
    assert.deepEqual(itemOwned, [`drop_${wsId}_tok-cleanup-owned-a`]);
    assert.deepEqual(await getPublicDropLink('tok-cleanup-owned-a'), {
      ok: false,
      reason: 'not_found',
    });

    // When mvp.json exists without wsId (deleted workspace), remaining link fails closed with not_found
    const mvpPath = path.join(tempDir, 'mvp.json');
    await writeFile(
      mvpPath,
      JSON.stringify({ workspaces: [], devices: [], items: [] }),
      'utf8'
    );
    try {
      assert.deepEqual(await getPublicDropLink('tok-cleanup-shared-b'), {
        ok: false,
        reason: 'not_found',
      });
    } finally {
      await rm(mvpPath, { force: true });
    }

    const wsOwned = await cleanupLocalDropLinksForWorkspace(wsId);
    assert.deepEqual(wsOwned, []);
    assert.deepEqual(await listWorkspaceDropLinks(wsId), []);
  });

  it('consumeDropDownload prevents concurrent burn-after-download races and hides exhausted links', async () => {
    const wsId = '99999999-9999-4999-8999-999999999999';
    const burnLink = await createDropLink({
      workspaceId: wsId,
      itemId: 'item-burn-1',
      token: 'tok-burn-race-check',
      kind: 'file',
      formatVersion: 2,
      encryptedMeta: 'meta-burn',
      blobKey: `ws_${wsId}_burnblob`,
      ownsBlob: false,
      sizeBytes: 2048,
      chunkCount: 1,
      maxDownloads: 1,
      passcodeWrappedKey: 'v1:salt:iv:ct',
      expiry: '7d',
    });

    assert.equal(burnLink.hasPasscode, true);
    assert.equal('passcodeWrappedKey' in burnLink, false);
    assert.equal(burnLink.maxDownloads, 1);
    assert.equal(await countActiveWorkspaceDropLinks(wsId), 1);

    const [r1, r2] = await Promise.all([
      consumeDropDownload(burnLink.id),
      consumeDropDownload(burnLink.id),
    ]);
    const successes = [r1, r2].filter((r) => r.ok);
    const failures = [r1, r2].filter((r) => !r.ok);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    if (successes[0]?.ok) {
      assert.equal(successes[0].newCount, 1);
      assert.equal(successes[0].maxDownloads, 1);
    }
    if (failures[0] && !failures[0].ok) {
      assert.equal(failures[0].reason, 'limit_reached');
    }

    assert.deepEqual(await getPublicDropLink('tok-burn-race-check'), {
      ok: false,
      reason: 'limit_reached',
    });
    assert.equal((await listWorkspaceDropLinks(wsId)).length, 0);
    assert.equal(await countActiveWorkspaceDropLinks(wsId), 0);
  });

  it('album drop links persist drop_link_items, revoke owned blobs cleanly, and cascade per deleted item', async () => {
    const wsId = 'abababab-abab-4bab-8bab-abababababab';
    const album = await createDropLink({
      workspaceId: wsId,
      itemId: null,
      token: 'tok-album-store-1',
      kind: 'album',
      formatVersion: 2,
      encryptedMeta: 'v2:album-meta',
      albumManifest: 'v2:album-manifest',
      ownsBlob: false,
      sizeBytes: 5000,
      chunkCount: 0,
      itemCount: 3,
      items: [
        {
          itemId: 'alb-item-1',
          position: 0,
          blobKey: `drop_${wsId}_tok-album-store-1_0`,
          ownsBlob: true,
          formatVersion: 1,
          chunkCount: 1,
          sizeBytes: 1000,
        },
        {
          itemId: 'alb-item-2',
          position: 1,
          blobKey: `ws_${wsId}_sharedv2`,
          ownsBlob: false,
          formatVersion: 2,
          chunkCount: 2,
          sizeBytes: 4000,
        },
        {
          itemId: 'alb-item-3',
          position: 2,
          blobKey: null,
          ownsBlob: false,
          formatVersion: 0,
          chunkCount: 0,
          sizeBytes: 0,
        },
      ],
      expiry: '7d',
    });

    assert.equal(album.kind, 'album');
    assert.equal(album.itemId, null);
    assert.equal(album.itemCount, 3);
    assert.deepEqual(album.itemIds, ['alb-item-1', 'alb-item-2', 'alb-item-3']);

    // Partial item deletion collects only deleted item's owned blob and shrinks album
    const ownedAfterFirstDelete = await cleanupLocalDropLinksForItems(wsId, ['alb-item-1']);
    assert.deepEqual(ownedAfterFirstDelete, [`drop_${wsId}_tok-album-store-1_0`]);

    const afterDeleteList = await listWorkspaceDropLinks(wsId);
    assert.equal(afterDeleteList.length, 1);
    assert.equal(afterDeleteList[0]?.itemCount, 2);
    assert.deepEqual(afterDeleteList[0]?.itemIds, ['alb-item-2', 'alb-item-3']);

    // Create second album and revoke via revokeDropLinkWithBlobs to collect all owned blobs
    const album2 = await createDropLink({
      workspaceId: wsId,
      itemId: null,
      token: 'tok-album-store-2',
      kind: 'album',
      formatVersion: 1,
      encryptedMeta: 'v2:album2-meta',
      albumManifest: 'v2:album2-manifest',
      ownsBlob: false,
      sizeBytes: 2000,
      chunkCount: 0,
      itemCount: 2,
      items: [
        {
          itemId: 'alb2-item-1',
          position: 0,
          blobKey: `drop_${wsId}_tok-album-store-2_0`,
          ownsBlob: true,
          formatVersion: 1,
          chunkCount: 1,
          sizeBytes: 1000,
        },
        {
          itemId: 'alb2-item-2',
          position: 1,
          blobKey: `drop_${wsId}_tok-album-store-2_1`,
          ownsBlob: true,
          formatVersion: 1,
          chunkCount: 1,
          sizeBytes: 1000,
        },
      ],
      expiry: 'never',
    });

    const revRes = await revokeDropLinkWithBlobs(wsId, album2.id);
    assert.deepEqual(revRes, {
      ok: true,
      ownedBlobKeys: [`drop_${wsId}_tok-album-store-2_0`, `drop_${wsId}_tok-album-store-2_1`],
    });
  });
});
