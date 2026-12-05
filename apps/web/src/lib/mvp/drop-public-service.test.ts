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
});
