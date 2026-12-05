import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { getBlobByteLength, makeWorkspaceBlobKey, saveLocalBlob } from './blob-store.ts';
import {
  computeSinglePartEncryptedBytes,
  MULTIPART_THRESHOLD_BYTES,
  type DropLinkSummary,
  type FeedItemRecord,
} from './constants.ts';
import { getPublicDropLink } from './drop-link-store.ts';
import {
  handleCreateDropLink,
  handleListDropLinks,
  handlePrepareDropUpload,
  handlePutLocalDropBlob,
  handleRevokeDropLink,
  handleUpdateDropLink,
  isWorkspaceDropBlobKey,
  makeDropBlobKey,
  parseDropExpiryInput,
} from './drop-links-service.ts';
import type { SessionPayload } from './api-context.ts';
import { addFeedItem, createWorkspaceWithDevice, setWorkspacePlan } from './workspace-store.ts';

describe('drop-links-service', () => {
  const prevEnv = {
    LYGA_MVP_DIR: process.env.LYGA_MVP_DIR,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  };
  let tempDir = '';
  let session: SessionPayload;
  let otherSession: SessionPayload;
  let v2Item: FeedItemRecord;
  let v1Item: FeedItemRecord;
  let textItem: FeedItemRecord;
  let v2BlobKey: string;
  let v1DropLinkId = '';
  let v1DropBlobKey = '';
  let v2DropLinkId = '';

  before(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-drop-links-service-test-'));
    process.env.LYGA_MVP_DIR = tempDir;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;

    const primary = await createWorkspaceWithDevice('Primary Laptop');
    session = { workspaceId: primary.workspace.id, deviceId: primary.device.id };

    const secondary = await createWorkspaceWithDevice('Other Workspace');
    otherSession = { workspaceId: secondary.workspace.id, deviceId: secondary.device.id };

    v2BlobKey = makeWorkspaceBlobKey(session.workspaceId);
    await saveLocalBlob(v2BlobKey, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));

    const v2Res = await addFeedItem({
      workspaceId: session.workspaceId,
      deviceId: session.deviceId,
      kind: 'file',
      encryptedMeta: 'v2:ws-meta-v2',
      encryptedBody: null,
      blobKey: v2BlobKey,
      sizeBytes: 20 * 1024 * 1024,
      chunkCount: 2,
    });
    assert.equal(v2Res.ok, true);
    if (!v2Res.ok) throw new Error('Failed to seed v2 item');
    v2Item = v2Res.item;

    const v1WsBlobKey = makeWorkspaceBlobKey(session.workspaceId);
    await saveLocalBlob(v1WsBlobKey, new Uint8Array([9, 10, 11, 12]));

    const v1Res = await addFeedItem({
      workspaceId: session.workspaceId,
      deviceId: session.deviceId,
      kind: 'file',
      encryptedMeta: 'v2:ws-meta-v1',
      encryptedBody: null,
      blobKey: v1WsBlobKey,
      sizeBytes: 1024,
      chunkCount: 1,
    });
    assert.equal(v1Res.ok, true);
    if (!v1Res.ok) throw new Error('Failed to seed v1 item');
    v1Item = v1Res.item;

    const textRes = await addFeedItem({
      workspaceId: session.workspaceId,
      deviceId: session.deviceId,
      kind: 'text',
      encryptedMeta: 'v2:ws-meta-text',
      encryptedBody: 'v2:ws-body-text',
      blobKey: null,
      sizeBytes: 42,
      chunkCount: 0,
    });
    assert.equal(textRes.ok, true);
    if (!textRes.ok) throw new Error('Failed to seed text item');
    textItem = textRes.item;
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

  it('rejects Starter (free) workspace on upload-url and create with 403 pro_required', async () => {
    const prepRes = await handlePrepareDropUpload(session, { sizeBytes: 1024 });
    assert.equal(prepRes.status, 403);
    assert.deepEqual(await prepRes.json(), {
      error: 'Upgrade to Lyga Pro to share encrypted Drop Links.',
      code: 'pro_required',
    });

    const createRes = await handleCreateDropLink(session, {
      itemId: v2Item.id,
      expiry: '7d',
      formatVersion: 2,
      encryptedMeta: 'v2:drop-meta',
    });
    assert.equal(createRes.status, 403);
    assert.deepEqual(await createRes.json(), {
      error: 'Upgrade to Lyga Pro to share encrypted Drop Links.',
      code: 'pro_required',
    });

    const putRes = await handlePutLocalDropBlob(
      session,
      makeDropBlobKey(session.workspaceId, 'validtoken1234567890'),
      new Uint8Array([1, 2, 3])
    );
    assert.equal(putRes.status, 403);
    assert.deepEqual(await putRes.json(), {
      error: 'Upgrade to Lyga Pro to share encrypted Drop Links.',
      code: 'pro_required',
    });
  });

  it('upgrades to pro, creates a v2 Drop Link using item blob_key (ownsBlob=false), and lists it', async () => {
    const upgraded = await setWorkspacePlan(session.workspaceId, { plan: 'pro' });
    assert.equal(upgraded, true);

    const createRes = await handleCreateDropLink(session, {
      itemId: v2Item.id,
      expiry: '7d',
      formatVersion: 2,
      encryptedMeta: 'v2:drop-meta-v2',
      // Client-supplied dropBlobKey must be ignored for formatVersion 2
      dropBlobKey: 'drop_evil_hijack_key',
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers.get('cache-control'), 'private, no-store');

    const body = (await createRes.json()) as { dropLink: DropLinkSummary };
    assert.equal(body.dropLink.itemId, v2Item.id);
    assert.equal(body.dropLink.formatVersion, 2);
    assert.equal(body.dropLink.sizeBytes, v2Item.size_bytes);
    v2DropLinkId = body.dropLink.id;

    const pub = await getPublicDropLink(body.dropLink.token);
    assert.equal(pub.ok, true);
    if (pub.ok) {
      assert.equal(pub.record.blob_key, v2BlobKey);
      assert.equal(pub.record.owns_blob, false);
      assert.equal(pub.record.chunk_count, v2Item.chunk_count);
    }

    const listRes = await handleListDropLinks(session);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers.get('cache-control'), 'private, no-store');
    const listBody = (await listRes.json()) as { dropLinks: DropLinkSummary[] };
    assert.equal(listBody.dropLinks.some((d) => d.id === v2DropLinkId), true);
  });

  it('rejects formatVersion 1 with cross-workspace dropBlobKey or mismatched token with 400', async () => {
    const otherToken = 'abcdef1234567890abcdef';
    const otherWsDropBlobKey = makeDropBlobKey(otherSession.workspaceId, otherToken);
    await saveLocalBlob(otherWsDropBlobKey, new Uint8Array([7, 7, 7, 7]));

    const crossWsRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      token: otherToken,
      expiry: '24h',
      formatVersion: 1,
      encryptedMeta: 'v2:drop-meta-cross',
      dropBlobKey: otherWsDropBlobKey,
    });
    assert.equal(crossWsRes.status, 400);

    const myPrepRes = await handlePrepareDropUpload(session, { sizeBytes: 16 });
    assert.equal(myPrepRes.status, 200);
    const prep = (await myPrepRes.json()) as { token: string; blobKey: string };

    const mismatchRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      token: 'differenttoken12345678',
      expiry: '24h',
      formatVersion: 1,
      encryptedMeta: 'v2:drop-meta-mismatch',
      dropBlobKey: prep.blobKey,
    });
    assert.equal(mismatchRes.status, 400);

    const unuploadedRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      token: prep.token,
      expiry: '24h',
      formatVersion: 1,
      encryptedMeta: 'v2:drop-meta-missing-blob',
      dropBlobKey: prep.blobKey,
    });
    assert.equal(unuploadedRes.status, 400);
  });

  it('prepares local upload-url, uploads v1 re-encrypted blob, and creates v1 Drop Link (ownsBlob=true)', async () => {
    const prepRes = await handlePrepareDropUpload(session, { sizeBytes: 1024 });
    assert.equal(prepRes.status, 200);
    assert.equal(prepRes.headers.get('cache-control'), 'private, no-store');

    const prep = (await prepRes.json()) as {
      token: string;
      blobKey: string;
      uploadUrl: string;
      mode: 'local' | 'r2';
    };
    assert.equal(prep.mode, 'local');
    assert.equal(isWorkspaceDropBlobKey(prep.blobKey, session.workspaceId), true);
    assert.equal(
      prep.uploadUrl,
      `/api/mvp/drop-links/upload-url?blobKey=${encodeURIComponent(prep.blobKey)}`
    );

    const putRes = await handlePutLocalDropBlob(
      session,
      prep.blobKey,
      new Uint8Array([11, 22, 33, 44, 55])
    );
    assert.equal(putRes.status, 200);
    assert.deepEqual(await putRes.json(), { ok: true });

    const createRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      token: prep.token,
      expiry: '24h',
      formatVersion: 1,
      encryptedMeta: 'v2:drop-meta-v1',
      dropBlobKey: prep.blobKey,
    });
    assert.equal(createRes.status, 201);
    const body = (await createRes.json()) as { dropLink: DropLinkSummary };
    assert.equal(body.dropLink.formatVersion, 1);
    assert.equal(body.dropLink.token, prep.token);
    v1DropLinkId = body.dropLink.id;
    v1DropBlobKey = prep.blobKey;

    const pub = await getPublicDropLink(prep.token);
    assert.equal(pub.ok, true);
    if (pub.ok) {
      assert.equal(pub.record.owns_blob, true);
      assert.equal(pub.record.blob_key, prep.blobKey);
      assert.equal(pub.record.chunk_count, 1);
    }
  });

  it('creates a formatVersion 0 Drop Link for text/link/code and validates payload rules', async () => {
    const textCreate = await handleCreateDropLink(session, {
      itemId: textItem.id,
      expiry: 'never',
      formatVersion: 0,
      encryptedMeta: 'v2:drop-meta-text',
      encryptedBody: 'v2:drop-body-text',
    });
    assert.equal(textCreate.status, 201);
    const textBody = (await textCreate.json()) as { dropLink: DropLinkSummary };
    assert.equal(textBody.dropLink.formatVersion, 0);
    assert.equal(textBody.dropLink.sizeBytes, 0);

    const missingBody = await handleCreateDropLink(session, {
      itemId: textItem.id,
      expiry: 'never',
      formatVersion: 0,
      encryptedMeta: 'v2:drop-meta-text',
    });
    assert.equal(missingBody.status, 400);

    const wrongKindForV0 = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      expiry: 'never',
      formatVersion: 0,
      encryptedMeta: 'v2:drop-meta-wrong',
      encryptedBody: 'v2:drop-body-wrong',
    });
    assert.equal(wrongKindForV0.status, 400);

    const notFound = await handleCreateDropLink(session, {
      itemId: '00000000-0000-4000-8000-000000000000',
      expiry: '7d',
      formatVersion: 0,
      encryptedMeta: 'v2:meta',
      encryptedBody: 'v2:body',
    });
    assert.equal(notFound.status, 404);

    const badSize = await handlePrepareDropUpload(session, {
      sizeBytes: MULTIPART_THRESHOLD_BYTES + 1,
    });
    assert.equal(badSize.status, 400);

    const oversizedPut = await handlePutLocalDropBlob(
      session,
      v1DropBlobKey,
      new Uint8Array(computeSinglePartEncryptedBytes(MULTIPART_THRESHOLD_BYTES) + 1)
    );
    assert.equal(oversizedPut.status, 413);
  });

  it('allows downgraded free workspace to revoke own links, deleting owned v1 blob while preserving v2 blob', async () => {
    const downgraded = await setWorkspacePlan(session.workspaceId, { plan: 'free' });
    assert.equal(downgraded, true);

    assert.notEqual(await getBlobByteLength(v1DropBlobKey), null);
    assert.notEqual(await getBlobByteLength(v2BlobKey), null);

    // Other workspace cannot revoke this workspace's link
    const forbiddenRevoke = await handleRevokeDropLink(otherSession, v1DropLinkId);
    assert.equal(forbiddenRevoke.status, 404);

    // Invalid device session gets 401
    const unauthRevoke = await handleRevokeDropLink(
      { workspaceId: session.workspaceId, deviceId: 'nonexistent-device' },
      v1DropLinkId
    );
    assert.equal(unauthRevoke.status, 401);

    // Downgraded workspace revokes its owned v1 Drop Link -> 200 and deletes v1 drop blob
    const revokeV1 = await handleRevokeDropLink(session, v1DropLinkId);
    assert.equal(revokeV1.status, 200);
    assert.deepEqual(await revokeV1.json(), { ok: true });
    assert.equal(await getBlobByteLength(v1DropBlobKey), null);

    // Downgraded workspace revokes its v2 Drop Link -> 200 and preserves workspace v2 blob
    const revokeV2 = await handleRevokeDropLink(session, v2DropLinkId);
    assert.equal(revokeV2.status, 200);
    assert.deepEqual(await revokeV2.json(), { ok: true });
    assert.notEqual(await getBlobByteLength(v2BlobKey), null);

    // Revoking again returns 404
    const revokeAgain = await handleRevokeDropLink(session, v1DropLinkId);
    assert.equal(revokeAgain.status, 404);
  });

  it('validates 1h + custom expiry bounds and updates active link expiry in place for Pro', async () => {
    assert.deepEqual(parseDropExpiryInput({ expiry: '1h' }), '1h');
    assert.deepEqual(parseDropExpiryInput({ expiry: 'custom', customSeconds: 1800 }), {
      customSeconds: 1800,
    });
    assert.equal(parseDropExpiryInput({ expiry: 'custom', customSeconds: 30 }), null);
    assert.equal(parseDropExpiryInput({ expiry: 'custom', customSeconds: 400 * 86400 }), null);

    await setWorkspacePlan(session.workspaceId, { plan: 'pro' });
    const createRes = await handleCreateDropLink(session, {
      itemId: textItem.id,
      token: 'tok-service-custom-1234',
      expiry: 'custom',
      customSeconds: 7200,
      formatVersion: 0,
      encryptedMeta: 'meta',
      encryptedBody: 'body',
    });
    assert.equal(createRes.status, 201);
    const { dropLink } = (await createRes.json()) as { dropLink: DropLinkSummary };
    assert.ok(dropLink.expiresAt);

    const badUpdate = await handleUpdateDropLink(session, dropLink.id, {
      expiry: 'custom',
      customSeconds: 10,
    });
    assert.equal(badUpdate.status, 400);

    const okUpdate = await handleUpdateDropLink(session, dropLink.id, { expiry: '1h' });
    assert.equal(okUpdate.status, 200);
    const updatedBody = (await okUpdate.json()) as { dropLink: DropLinkSummary };
    assert.equal(updatedBody.dropLink.id, dropLink.id);
    assert.ok(updatedBody.dropLink.expiresAt);

    await setWorkspacePlan(session.workspaceId, { plan: 'free' });
    const freeUpdate = await handleUpdateDropLink(session, dropLink.id, { expiry: 'never' });
    assert.equal(freeUpdate.status, 403);
  });
});
