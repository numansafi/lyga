import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { makeWorkspaceBlobKey, saveLocalBlob } from './blob-store.ts';
import { createDropLink, revokeDropLink } from './drop-link-store.ts';
import {
  handleGetPublicDrop,
  handleGetPublicDropDownloadUrl,
  handleGetPublicDropLocalBlob,
} from './drop-public-service.ts';
import { addFeedItem, createWorkspaceWithDevice, setWorkspacePlan } from './workspace-store.ts';

function assertPublicSecurityHeaders(res: Response): void {
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
}

describe('drop-public-service', () => {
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
  let workspaceId = '';
  let deviceId = '';
  let fileToken = '';
  let textToken = '';
  let expiredToken = '';
  let revokedToken = '';
  let revocableToken = '';
  let revocableId = '';
  const sampleBlobBytes = new Uint8Array([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  ]);

  before(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'lyga-drop-public-service-test-'));
    process.env.LYGA_MVP_DIR = tempDir;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;

    const created = await createWorkspaceWithDevice('Public Drop Test Device');
    workspaceId = created.workspace.id;
    deviceId = created.device.id;
    await setWorkspacePlan(workspaceId, { plan: 'pro' });

    const blobKey = makeWorkspaceBlobKey(workspaceId);
    await saveLocalBlob(blobKey, sampleBlobBytes);

    const fileItemRes = await addFeedItem({
      workspaceId,
      deviceId: created.device.id,
      kind: 'file',
      encryptedMeta: 'v2:file-meta',
      encryptedBody: null,
      blobKey,
      sizeBytes: 16,
      chunkCount: 1,
    });
    assert.equal(fileItemRes.ok, true);
    if (!fileItemRes.ok) throw new Error('Failed to seed file item');

    const textItemRes = await addFeedItem({
      workspaceId,
      deviceId: created.device.id,
      kind: 'text',
      encryptedMeta: 'v2:text-meta',
      encryptedBody: 'v2:text-body',
      blobKey: null,
      sizeBytes: 12,
      chunkCount: 0,
    });
    assert.equal(textItemRes.ok, true);
    if (!textItemRes.ok) throw new Error('Failed to seed text item');

    const fileLink = await createDropLink({
      workspaceId,
      itemId: fileItemRes.item.id,
      kind: 'file',
      formatVersion: 2,
      encryptedMeta: 'v2:drop-file-meta',
      encryptedBody: null,
      blobKey,
      ownsBlob: false,
      sizeBytes: 16,
      chunkCount: 1,
      expiry: '7d',
    });
    fileToken = fileLink.token;

    const textLink = await createDropLink({
      workspaceId,
      itemId: textItemRes.item.id,
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'v2:drop-text-meta',
      encryptedBody: 'v2:drop-text-body',
      blobKey: null,
      ownsBlob: false,
      sizeBytes: 0,
      chunkCount: 0,
      expiry: 'never',
    });
    textToken = textLink.token;

    const expiredLink = await createDropLink({
      workspaceId,
      itemId: textItemRes.item.id,
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'v2:expired-meta',
      encryptedBody: 'v2:expired-body',
      blobKey: null,
      ownsBlob: false,
      sizeBytes: 0,
      chunkCount: 0,
      expiry: '24h',
      nowMs: Date.now() - 25 * 60 * 60 * 1000,
    });
    expiredToken = expiredLink.token;

    const revokedLink = await createDropLink({
      workspaceId,
      itemId: textItemRes.item.id,
      kind: 'text',
      formatVersion: 0,
      encryptedMeta: 'v2:revoked-meta',
      encryptedBody: 'v2:revoked-body',
      blobKey: null,
      ownsBlob: false,
      sizeBytes: 0,
      chunkCount: 0,
      expiry: 'never',
    });
    revokedToken = revokedLink.token;
    await revokeDropLink(workspaceId, revokedLink.id);

    const revocableLink = await createDropLink({
      workspaceId,
      itemId: fileItemRes.item.id,
      kind: 'file',
      formatVersion: 2,
      encryptedMeta: 'v2:revocable-file-meta',
      encryptedBody: null,
      blobKey,
      ownsBlob: false,
      sizeBytes: 16,
      chunkCount: 1,
      expiry: '7d',
    });
    revocableToken = revocableLink.token;
    revocableId = revocableLink.id;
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

  it('returns 200 public payload without internal fields and includes security headers', async () => {
    const res = await handleGetPublicDrop(fileToken);
    assert.equal(res.status, 200);
    assertPublicSecurityHeaders(res);

    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.token, fileToken);
    assert.equal(body.kind, 'file');
    assert.equal(body.formatVersion, 2);
    assert.equal(body.encryptedMeta, 'v2:drop-file-meta');
    assert.equal(body.encryptedBody, null);
    assert.equal(body.sizeBytes, 16);
    assert.equal(body.chunkCount, 1);
    assert.equal(typeof body.expiresAt, 'string');
    assert.equal(body.downloadCount, 0);

    assert.equal('workspace_id' in body, false);
    assert.equal('item_id' in body, false);
    assert.equal('blob_key' in body, false);
    assert.equal('owns_blob' in body, false);
  });

  it('returns 410 for expired or revoked tokens and 404 for unknown or malformed tokens', async () => {
    const expiredRes = await handleGetPublicDrop(expiredToken);
    assert.equal(expiredRes.status, 410);
    assertPublicSecurityHeaders(expiredRes);
    const expiredBody = (await expiredRes.json()) as { reason?: string };
    assert.equal(expiredBody.reason, 'expired');

    const revokedRes = await handleGetPublicDrop(revokedToken);
    assert.equal(revokedRes.status, 410);
    assertPublicSecurityHeaders(revokedRes);
    const revokedBody = (await revokedRes.json()) as { reason?: string };
    assert.equal(revokedBody.reason, 'revoked');

    const unknownRes = await handleGetPublicDrop('unknown_valid_token_123456');
    assert.equal(unknownRes.status, 404);
    assertPublicSecurityHeaders(unknownRes);

    for (const badToken of ['short', '../escape-attempt-12345', 'spaces in token 123456']) {
      const badRes = await handleGetPublicDrop(badToken);
      assert.equal(badRes.status, 404);
      assertPublicSecurityHeaders(badRes);
    }
  });

  it('issues local downloadUrl and increments download_count unless refresh=true', async () => {
    const firstRes = await handleGetPublicDropDownloadUrl(fileToken);
    assert.equal(firstRes.status, 200);
    assertPublicSecurityHeaders(firstRes);
    const firstBody = (await firstRes.json()) as { downloadUrl?: string; mode?: string };
    assert.equal(firstBody.mode, 'local');
    assert.equal(firstBody.downloadUrl, `/api/drop/${encodeURIComponent(fileToken)}/blob`);

    const afterFirstResolve = await handleGetPublicDrop(fileToken);
    assert.equal(afterFirstResolve.status, 200);
    const afterFirstBody = (await afterFirstResolve.json()) as { downloadCount?: number };
    assert.equal(afterFirstBody.downloadCount, 1);

    const refreshRes = await handleGetPublicDropDownloadUrl(fileToken, { refresh: true });
    assert.equal(refreshRes.status, 200);
    assertPublicSecurityHeaders(refreshRes);
    const refreshBody = (await refreshRes.json()) as { downloadUrl?: string; mode?: string };
    assert.equal(refreshBody.mode, 'local');
    assert.equal(refreshBody.downloadUrl, `/api/drop/${encodeURIComponent(fileToken)}/blob`);

    const afterRefreshResolve = await handleGetPublicDrop(fileToken);
    assert.equal(afterRefreshResolve.status, 200);
    const afterRefreshBody = (await afterRefreshResolve.json()) as { downloadCount?: number };
    assert.equal(afterRefreshBody.downloadCount, 1);
  });

  it('returns 404 for download-url on text-only drop link (blob_key: null)', async () => {
    const res = await handleGetPublicDropDownloadUrl(textToken);
    assert.equal(res.status, 404);
    assertPublicSecurityHeaders(res);
  });

  it('serves 200 full bytes, 206 range bytes, 416 invalid range, and 410 after revocation for local blob', async () => {
    const fullReq = new Request(`https://uselyga.test/api/drop/${revocableToken}/blob`);
    const fullRes = await handleGetPublicDropLocalBlob(fullReq, revocableToken);
    assert.equal(fullRes.status, 200);
    assertPublicSecurityHeaders(fullRes);
    assert.equal(fullRes.headers.get('content-type'), 'application/octet-stream');
    assert.equal(fullRes.headers.get('content-disposition'), 'attachment');
    assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(fullRes.headers.get('x-content-type-options'), 'nosniff');
    const fullBytes = new Uint8Array(await fullRes.arrayBuffer());
    assert.deepEqual(fullBytes, sampleBlobBytes);

    const rangeReq = new Request(`https://uselyga.test/api/drop/${revocableToken}/blob`, {
      headers: { range: 'bytes=4-9' },
    });
    const rangeRes = await handleGetPublicDropLocalBlob(rangeReq, revocableToken);
    assert.equal(rangeRes.status, 206);
    assertPublicSecurityHeaders(rangeRes);
    assert.equal(rangeRes.headers.get('content-type'), 'application/octet-stream');
    assert.equal(rangeRes.headers.get('content-range'), 'bytes 4-9/16');
    assert.equal(rangeRes.headers.get('content-length'), '6');
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(rangeRes.headers.get('x-content-type-options'), 'nosniff');
    const rangeBytes = new Uint8Array(await rangeRes.arrayBuffer());
    assert.deepEqual(rangeBytes, sampleBlobBytes.slice(4, 10));

    const badRangeReq = new Request(`https://uselyga.test/api/drop/${revocableToken}/blob`, {
      headers: { range: 'bytes=invalid' },
    });
    const badRangeRes = await handleGetPublicDropLocalBlob(badRangeReq, revocableToken);
    assert.equal(badRangeRes.status, 416);
    assertPublicSecurityHeaders(badRangeRes);

    const oobRangeReq = new Request(`https://uselyga.test/api/drop/${revocableToken}/blob`, {
      headers: { range: 'bytes=16-20' },
    });
    const oobRangeRes = await handleGetPublicDropLocalBlob(oobRangeReq, revocableToken);
    assert.equal(oobRangeRes.status, 416);
    assertPublicSecurityHeaders(oobRangeRes);

    await revokeDropLink(workspaceId, revocableId);
    const revokedBlobRes = await handleGetPublicDropLocalBlob(fullReq, revocableToken);
    assert.equal(revokedBlobRes.status, 410);
    assertPublicSecurityHeaders(revokedBlobRes);
    const revokedBody = (await revokedBlobRes.json()) as { reason?: string };
    assert.equal(revokedBody.reason, 'revoked');
  });

  it('enforces burn-after-download cap, blocks pre-download preview, supports signed chunk grant, and returns 410 limit_reached', async () => {
    const burnBlobKey = makeWorkspaceBlobKey(workspaceId);
    const burnBytes = new Uint8Array([55, 66, 77, 88, 99]);
    await saveLocalBlob(burnBlobKey, burnBytes);

    const createdItem = await addFeedItem({
      workspaceId,
      deviceId,
      kind: 'file',
      encryptedMeta: 'v2:m',
      encryptedBody: null,
      blobKey: burnBlobKey,
      sizeBytes: burnBytes.byteLength,
      chunkCount: 2,
    });
    assert.equal(createdItem.ok, true);
    if (!createdItem.ok) throw new Error('Seed burn item failed');

    const burnLink = await createDropLink({
      workspaceId,
      itemId: createdItem.item.id,
      token: 'tok_burn_public_123456',
      kind: 'file',
      formatVersion: 2,
      encryptedMeta: 'v2:burn-meta',
      passcodeWrappedKey: 'v1:c2FsdDEyMzQ1Njc4OTA:aXYxMjM0NTY3ODkw:Y2lwaGVy',
      blobKey: burnBlobKey,
      ownsBlob: false,
      sizeBytes: burnBytes.byteLength,
      chunkCount: 2,
      maxDownloads: 1,
      expiry: '7d',
    });

    // Public GET exposes metadata flags without exposing passcodeWrappedKey plaintext
    const getRes = await handleGetPublicDrop(burnLink.token);
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      hasPasscode?: boolean;
      passcodeWrappedKey?: string;
      maxDownloads?: number;
      downloadCount?: number;
    };
    assert.equal(getBody.hasPasscode, true);
    assert.equal(getBody.passcodeWrappedKey, 'v1:c2FsdDEyMzQ1Njc4OTA:aXYxMjM0NTY3ODkw:Y2lwaGVy');
    assert.equal(getBody.maxDownloads, 1);
    assert.equal(getBody.downloadCount, 0);

    // Pre-download preview blocked on limited links
    const previewRes = await handleGetPublicDropDownloadUrl(burnLink.token, {
      purpose: 'preview',
    });
    assert.equal(previewRes.status, 403);

    // Direct /blob without grant blocked on limited links
    const directBlobRes = await handleGetPublicDropLocalBlob(
      new Request(`https://uselyga.test/api/drop/${burnLink.token}/blob`),
      burnLink.token
    );
    assert.equal(directBlobRes.status, 410);

    // First download succeeds, increments count 0 -> 1, and issues grant
    const dl1Res = await handleGetPublicDropDownloadUrl(burnLink.token, { purpose: 'download' });
    assert.equal(dl1Res.status, 200);
    const dl1Body = (await dl1Res.json()) as {
      downloadUrl: string;
      grant?: string;
      downloadCount?: number;
    };
    assert.equal(dl1Body.downloadCount, 1);
    assert.ok(dl1Body.grant);
    assert.ok(dl1Body.downloadUrl.includes('grant='));

    // Mid-stream refresh WITH grant still works without consuming another quota unit
    const refreshWithGrantRes = await handleGetPublicDropDownloadUrl(burnLink.token, {
      refresh: true,
      grant: dl1Body.grant,
    });
    assert.equal(refreshWithGrantRes.status, 200);

    // Reading local blob WITH grant works cleanly
    const grantedBlobRes = await handleGetPublicDropLocalBlob(
      new Request(`https://uselyga.test${dl1Body.downloadUrl}`),
      burnLink.token
    );
    assert.equal(grantedBlobRes.status, 200);
    assert.deepEqual(new Uint8Array(await grantedBlobRes.arrayBuffer()), burnBytes);

    // Subsequent download or refresh WITHOUT grant gets 410 limit_reached
    const dl2Res = await handleGetPublicDropDownloadUrl(burnLink.token, { purpose: 'download' });
    assert.equal(dl2Res.status, 410);
    const dl2Body = (await dl2Res.json()) as { reason?: string };
    assert.equal(dl2Body.reason, 'limit_reached');

    const getAfterBurn = await handleGetPublicDrop(burnLink.token);
    assert.equal(getAfterBurn.status, 410);
    assert.equal(((await getAfterBurn.json()) as { reason?: string }).reason, 'limit_reached');
  });

  it('serves album GET metadata, itemIndex download URLs, local blobs, and shares one ZIP grant on max_downloads=1 albums', async () => {
    const albBlob0 = `drop_${workspaceId}_tok_album_public_1234_0`;
    const albBlob1 = makeWorkspaceBlobKey(workspaceId);
    const bytes0 = new Uint8Array([10, 20, 30]);
    const bytes1 = new Uint8Array([40, 50, 60, 70]);
    await Promise.all([saveLocalBlob(albBlob0, bytes0), saveLocalBlob(albBlob1, bytes1)]);

    const it0 = await addFeedItem({
      workspaceId,
      deviceId,
      kind: 'media',
      encryptedMeta: 'm0',
      encryptedBody: null,
      blobKey: albBlob0,
      sizeBytes: 3,
      chunkCount: 1,
    });
    const it1 = await addFeedItem({
      workspaceId,
      deviceId,
      kind: 'media',
      encryptedMeta: 'm1',
      encryptedBody: null,
      blobKey: albBlob1,
      sizeBytes: 4,
      chunkCount: 1,
    });
    assert.equal(it0.ok && it1.ok, true);
    if (!it0.ok || !it1.ok) throw new Error('Seed album items failed');

    const albumLink = await createDropLink({
      workspaceId,
      itemId: null,
      token: 'tok_album_public_1234',
      kind: 'album',
      formatVersion: 2,
      encryptedMeta: 'v2:alb-meta',
      albumManifest: 'v2:alb-manifest',
      ownsBlob: false,
      sizeBytes: 7,
      chunkCount: 0,
      itemCount: 2,
      maxDownloads: 1,
      items: [
        {
          itemId: it0.item.id,
          position: 0,
          blobKey: albBlob0,
          ownsBlob: true,
          formatVersion: 1,
          chunkCount: 1,
          sizeBytes: 3,
        },
        {
          itemId: it1.item.id,
          position: 1,
          blobKey: albBlob1,
          ownsBlob: false,
          formatVersion: 2,
          chunkCount: 1,
          sizeBytes: 4,
        },
      ],
      expiry: '7d',
    });

    const pubRes = await handleGetPublicDrop(albumLink.token);
    assert.equal(pubRes.status, 200);
    const pubBody = (await pubRes.json()) as {
      isAlbum?: boolean;
      itemCount?: number;
      albumManifest?: string;
      items?: Array<{ index: number; hasBlob: boolean; blob_key?: unknown }>;
    };
    assert.equal(pubBody.isAlbum, true);
    assert.equal(pubBody.itemCount, 2);
    assert.equal(pubBody.albumManifest, 'v2:alb-manifest');
    assert.equal(pubBody.items?.length, 2);
    assert.equal('blob_key' in (pubBody.items?.[0] ?? {}), false);

    // Item 0 consumes 1 download and gets ZIP grant; Item 1 reuses that grant with refresh=true
    const d0Res = await handleGetPublicDropDownloadUrl(albumLink.token, { itemIndex: 0 });
    assert.equal(d0Res.status, 200);
    const d0Body = (await d0Res.json()) as { downloadUrl: string; grant?: string };
    assert.ok(d0Body.grant);

    const d1Res = await handleGetPublicDropDownloadUrl(albumLink.token, {
      itemIndex: 1,
      refresh: true,
      grant: d0Body.grant,
    });
    assert.equal(d1Res.status, 200);
    const d1Body = (await d1Res.json()) as { downloadUrl: string };

    const b0Res = await handleGetPublicDropLocalBlob(
      new Request(`https://uselyga.test${d0Body.downloadUrl}`),
      albumLink.token
    );
    const b1Res = await handleGetPublicDropLocalBlob(
      new Request(`https://uselyga.test${d1Body.downloadUrl}`),
      albumLink.token
    );
    assert.equal(b0Res.status, 200);
    assert.equal(b1Res.status, 200);
    assert.deepEqual(new Uint8Array(await b0Res.arrayBuffer()), bytes0);
    assert.deepEqual(new Uint8Array(await b1Res.arrayBuffer()), bytes1);

    // Out-of-bounds itemIndex returns 404
    const oobRes = await handleGetPublicDropDownloadUrl(albumLink.token, {
      itemIndex: 5,
      refresh: true,
      grant: d0Body.grant,
    });
    assert.equal(oobRes.status, 404);
  });

  it('rejects forged/cross-token grants, invalid itemIndex, and enforces maxDownloads=2 + blocks preview', async () => {
    const capBlobKey = makeWorkspaceBlobKey(workspaceId);
    await saveLocalBlob(capBlobKey, new Uint8Array([10, 20, 30]));
    const capItem = await addFeedItem({
      workspaceId,
      deviceId,
      kind: 'file',
      encryptedMeta: 'v2:cap',
      encryptedBody: null,
      blobKey: capBlobKey,
      sizeBytes: 3,
      chunkCount: 2,
    });
    assert.equal(capItem.ok, true);
    if (!capItem.ok) throw new Error('Seed cap item failed');

    const capLink = await createDropLink({
      workspaceId,
      itemId: capItem.item.id,
      token: 'tok_cap2_public_123456',
      kind: 'file',
      formatVersion: 2,
      encryptedMeta: 'v2:cap-meta',
      blobKey: capBlobKey,
      ownsBlob: false,
      sizeBytes: 3,
      chunkCount: 2,
      maxDownloads: 2,
      expiry: '7d',
    });

    // Forged grant rejected on preview; valid preview blocked prior to download
    const forgedPreview = await handleGetPublicDropDownloadUrl(capLink.token, {
      purpose: 'preview',
      grant: 'forged.invalid-grant',
    });
    assert.equal(forgedPreview.status, 403);

    const previewBlocked = await handleGetPublicDropDownloadUrl(capLink.token, {
      purpose: 'preview',
    });
    assert.equal(previewBlocked.status, 403);

    // Non-integer / negative itemIndex rejected with 400
    const negIdx = await handleGetPublicDropDownloadUrl(capLink.token, { itemIndex: -1 });
    assert.equal(negIdx.status, 400);

    // Download 1 and 2 succeed; preview stays blocked after download 1
    const dl1 = await handleGetPublicDropDownloadUrl(capLink.token, { purpose: 'download' });
    assert.equal(dl1.status, 200);
    assert.equal(((await dl1.json()) as { downloadCount?: number }).downloadCount, 1);

    const previewMid = await handleGetPublicDropDownloadUrl(capLink.token, {
      purpose: 'preview',
    });
    assert.equal(previewMid.status, 403);

    const dl2 = await handleGetPublicDropDownloadUrl(capLink.token, { purpose: 'download' });
    assert.equal(dl2.status, 200);
    const dl2Body = (await dl2.json()) as { downloadCount?: number; grant?: string };
    assert.equal(dl2Body.downloadCount, 2);
    assert.ok(dl2Body.grant);

    // 3rd fresh download fails with 410 limit_reached, forged grant also fails with 410,
    // while genuine grant continues chunk refresh cleanly
    const dl3 = await handleGetPublicDropDownloadUrl(capLink.token, { purpose: 'download' });
    assert.equal(dl3.status, 410);
    assert.equal(((await dl3.json()) as { reason?: string }).reason, 'limit_reached');

    const forgedAfterExhausted = await handleGetPublicDropDownloadUrl(capLink.token, {
      refresh: true,
      grant: 'forged.invalid-grant',
    });
    assert.equal(forgedAfterExhausted.status, 410);

    const validRefreshAfterExhausted = await handleGetPublicDropDownloadUrl(capLink.token, {
      refresh: true,
      grant: dl2Body.grant,
    });
    assert.equal(validRefreshAfterExhausted.status, 200);
  });
});
