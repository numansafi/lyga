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
import { getPublicDropLink, revokeDropLink } from './drop-link-store.ts';
import {
  handleCreateDropLink,
  handleListDropLinks,
  handlePrepareDropUpload,
  handlePutLocalDropBlob,
  handleRevokeDropLink,
  handleUpdateDropLink,
  isWorkspaceDropBlobKey,
  makeDropAlbumBlobKey,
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

  it('Starter Free allows 1 active 24h single-item Drop Link and blocks 2nd link / Pro features with 403 pro_required', async () => {
    // Pro-only features blocked upfront for Starter
    const expiry7dRes = await handleCreateDropLink(session, {
      itemId: v2Item.id,
      expiry: '7d',
      formatVersion: 2,
      encryptedMeta: 'v2:drop-meta',
    });
    assert.equal(expiry7dRes.status, 403);
    const expiry7dBody = (await expiry7dRes.json()) as { code?: string; proReason?: string };
    assert.equal(expiry7dBody.code, 'pro_required');
    assert.equal(expiry7dBody.proReason, 'free_expiry_cap');

    const burnFreeRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      expiry: '24h',
      formatVersion: 1,
      maxDownloads: 1,
      encryptedMeta: 'v2:drop-meta',
    });
    assert.equal(burnFreeRes.status, 403);
    assert.equal(((await burnFreeRes.json()) as { proReason?: string }).proReason, 'free_burn');

    const passcodeFreeRes = await handleCreateDropLink(session, {
      itemId: textItem.id,
      expiry: '24h',
      formatVersion: 0,
      passcodeWrappedKey: 'v1:salt:iv:ct',
      encryptedMeta: 'v2:meta',
      encryptedBody: 'v2:body',
    });
    assert.equal(passcodeFreeRes.status, 403);
    assert.equal(((await passcodeFreeRes.json()) as { proReason?: string }).proReason, 'free_passcode');

    const albumFreeRes = await handleCreateDropLink(session, {
      token: 'free_album_token_123456',
      expiry: '24h',
      encryptedMeta: 'v2:meta',
      albumManifest: 'v2:manifest',
      items: [
        { itemId: v2Item.id, formatVersion: 2 },
        { itemId: textItem.id, formatVersion: 0 },
      ],
    });
    assert.equal(albumFreeRes.status, 403);
    assert.equal(((await albumFreeRes.json()) as { proReason?: string }).proReason, 'free_album');

    // Starter Free creates its 1 allowed active 24h link (including v1 upload!)
    const prepFreeRes = await handlePrepareDropUpload(session, { sizeBytes: 1024 });
    assert.equal(prepFreeRes.status, 200);
    const prepFree = (await prepFreeRes.json()) as { token: string; blobKey: string };
    const putFreeRes = await handlePutLocalDropBlob(
      session,
      prepFree.blobKey,
      new Uint8Array([1, 2, 3])
    );
    assert.equal(putFreeRes.status, 200);

    const firstFreeRes = await handleCreateDropLink(session, {
      itemId: v1Item.id,
      token: prepFree.token,
      expiry: '24h',
      formatVersion: 1,
      encryptedMeta: 'v2:free-taste',
      dropBlobKey: prepFree.blobKey,
    });
    assert.equal(firstFreeRes.status, 201);
    const { dropLink: freeTasteLink } = (await firstFreeRes.json()) as {
      dropLink: DropLinkSummary;
    };

    // 2nd active Drop Link & 2nd upload prepare are blocked on Free with free_active_limit
    const secondPrepRes = await handlePrepareDropUpload(session, { sizeBytes: 1024 });
    assert.equal(secondPrepRes.status, 403);
    assert.equal(
      ((await secondPrepRes.json()) as { proReason?: string }).proReason,
      'free_active_limit'
    );

    const secondCreateRes = await handleCreateDropLink(session, {
      itemId: textItem.id,
      expiry: '1h',
      formatVersion: 0,
      encryptedMeta: 'v2:second-free',
      encryptedBody: 'v2:body',
    });
    assert.equal(secondCreateRes.status, 403);
    const secondErr = (await secondCreateRes.json()) as { code?: string; proReason?: string };
    assert.equal(secondErr.code, 'pro_required');
    assert.equal(secondErr.proReason, 'free_active_limit');

    // Clean up Starter taste link so Pro tests start fresh
    await revokeDropLink(session.workspaceId, freeTasteLink.id);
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
    const free1hUpdate = await handleUpdateDropLink(session, dropLink.id, { expiry: '1h' });
    assert.equal(free1hUpdate.status, 200);

    await revokeDropLink(session.workspaceId, dropLink.id);
  });

  it('Pro creates album Drop Link (v2 + v1 + v0) with burn cap & passcode, and revoke cleans only owned album blobs', async () => {
    await setWorkspacePlan(session.workspaceId, { plan: 'pro' });
    const albumToken = 'pro_album_tok_12345678';

    const prepV1 = await handlePrepareDropUpload(session, {
      sizeBytes: 256,
      token: albumToken,
      itemIndex: 1,
    });
    assert.equal(prepV1.status, 200);
    const prepJson = (await prepV1.json()) as { token: string; blobKey: string };
    assert.equal(prepJson.blobKey, makeDropAlbumBlobKey(session.workspaceId, albumToken, 1));

    const putRes = await handlePutLocalDropBlob(
      session,
      prepJson.blobKey,
      new Uint8Array([99, 98, 97, 96])
    );
    assert.equal(putRes.status, 200);

    const albumRes = await handleCreateDropLink(session, {
      token: albumToken,
      expiry: '7d',
      maxDownloads: 3,
      passcodeWrappedKey: 'v1:c2FsdDEyMzQ1Njc4OTA:aXYxMjM0NTY3ODkw:Y2lwaGVydGV4dDEyMzQ1Njc4OTA',
      encryptedMeta: 'v2:album-meta-enc',
      albumManifest: 'v2:album-manifest-enc',
      items: [
        { itemId: v2Item.id, formatVersion: 2 },
        { itemId: v1Item.id, formatVersion: 1, dropBlobKey: prepJson.blobKey },
        { itemId: textItem.id, formatVersion: 0 },
      ],
    });
    assert.equal(albumRes.status, 201);
    const { dropLink } = (await albumRes.json()) as { dropLink: DropLinkSummary };
    assert.equal(dropLink.kind, 'album');
    assert.equal(dropLink.itemId, null);
    assert.equal(dropLink.itemCount, 3);
    assert.deepEqual(dropLink.itemIds, [v2Item.id, v1Item.id, textItem.id]);
    assert.equal(dropLink.maxDownloads, 3);
    assert.equal(dropLink.hasPasscode, true);

    // Duplicate itemId in album rejected with 400
    const dupRes = await handleCreateDropLink(session, {
      token: 'pro_album_dup_12345678',
      expiry: '7d',
      encryptedMeta: 'v2:m',
      albumManifest: 'v2:man',
      items: [
        { itemId: v2Item.id, formatVersion: 2 },
        { itemId: v2Item.id, formatVersion: 2 },
      ],
    });
    assert.equal(dupRes.status, 400);

    // Revoke deletes owned album v1 blob while preserving v2 workspace blob
    assert.notEqual(await getBlobByteLength(prepJson.blobKey), null);
    const revokeRes = await handleRevokeDropLink(session, dropLink.id);
    assert.equal(revokeRes.status, 200);
    assert.equal(await getBlobByteLength(prepJson.blobKey), null);
    assert.notEqual(await getBlobByteLength(v2BlobKey), null);
  });

  it('enforces free_size_cap, 50-item album cap, cross-workspace album item isolation, and input validation', async () => {
    // Seed a 300 MB item while on Pro, then downgrade to Free (tests 250 MB Free Drop Link cap)
    await setWorkspacePlan(session.workspaceId, { plan: 'pro' });
    const bigBlobKey = makeWorkspaceBlobKey(session.workspaceId);
    await saveLocalBlob(bigBlobKey, new Uint8Array([1, 2, 3, 4]));
    const bigItemRes = await addFeedItem({
      workspaceId: session.workspaceId,
      deviceId: session.deviceId,
      kind: 'file',
      encryptedMeta: 'v2:big',
      encryptedBody: null,
      blobKey: bigBlobKey,
      sizeBytes: 300 * 1024 * 1024,
      chunkCount: 60,
    });
    assert.equal(bigItemRes.ok, true);
    if (!bigItemRes.ok) throw new Error('Seed big item failed');

    await setWorkspacePlan(session.workspaceId, { plan: 'free' });
    const freeSizeRes = await handleCreateDropLink(session, {
      itemId: bigItemRes.item.id,
      expiry: '24h',
      formatVersion: 2,
      encryptedMeta: 'v2:big-meta',
    });
    assert.equal(freeSizeRes.status, 403);
    assert.equal(((await freeSizeRes.json()) as { proReason?: string }).proReason, 'free_size_cap');

    // Re-upgrade to Pro to validate album boundaries and invalid inputs
    await setWorkspacePlan(session.workspaceId, { plan: 'pro' });

    // > 50 album items rejected with 400
    const tooManyRes = await handleCreateDropLink(session, {
      token: 'pro_alb_51_1234567890',
      expiry: '7d',
      encryptedMeta: 'v2:m',
      albumManifest: 'v2:man',
      items: Array.from({ length: 51 }, () => ({ itemId: v2Item.id, formatVersion: 2 })),
    });
    assert.equal(tooManyRes.status, 400);

    // Cross-workspace itemId injection inside album rejected with 404
    const otherItemRes = await addFeedItem({
      workspaceId: otherSession.workspaceId,
      deviceId: otherSession.deviceId,
      kind: 'text',
      encryptedMeta: 'v2:other',
      encryptedBody: 'v2:body',
      blobKey: null,
      sizeBytes: 10,
      chunkCount: 1,
    });
    assert.equal(otherItemRes.ok, true);
    if (!otherItemRes.ok) throw new Error('Seed other ws item failed');

    const crossWsAlbum = await handleCreateDropLink(session, {
      token: 'pro_alb_cross_1234567',
      expiry: '7d',
      encryptedMeta: 'v2:m',
      albumManifest: 'v2:man',
      items: [
        { itemId: v2Item.id, formatVersion: 0 },
        { itemId: otherItemRes.item.id, formatVersion: 0 },
      ],
    });
    assert.equal(crossWsAlbum.status, 404);

    // Invalid maxDownloads (0 / 10001) and malformed passcodeWrappedKey rejected with 400
    for (const badMax of [0, 10001]) {
      const res = await handleCreateDropLink(session, {
        itemId: v2Item.id,
        expiry: '7d',
        formatVersion: 2,
        maxDownloads: badMax,
      });
      assert.equal(res.status, 400);
    }

    const badPassRes = await handleCreateDropLink(session, {
      itemId: v2Item.id,
      expiry: '7d',
      formatVersion: 2,
      passcodeWrappedKey: 'not-a-valid-wrapped-envelope',
    });
    assert.equal(badPassRes.status, 400);
  });
});
