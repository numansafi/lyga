import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptFileFrameV2,
  deriveFileKey,
  deriveFileKeyBytes,
  encryptFileFrameV2,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  toBase64Url,
} from './crypto.ts';
import {
  buildDropLinkUrl,
  decryptDropBody,
  decryptDropMeta,
  encryptDropBody,
  encryptDropMeta,
  generateDropKey,
  importRawAesKey,
  parseDropKeyFromHash,
} from './drop-crypto.ts';

test('v2 derived fileKey bytes decrypt existing v2 frames without exposing wmk', async () => {
  const wmk = generateWorkspaceKey();
  const hkdf = await importWorkspaceHkdfKey(wmk);
  const blobKey = 'ws_test_12345';
  const internalKey = await deriveFileKey(hkdf, blobKey);
  const plain = new TextEncoder().encode('4k-video-frame-payload');
  const frame = await encryptFileFrameV2(internalKey, plain, 0, 1);

  const exportedBytes = await deriveFileKeyBytes(hkdf, blobKey);
  assert.equal(exportedBytes.byteLength, 32);
  const dropKeyStr = toBase64Url(exportedBytes);
  assert.notEqual(dropKeyStr, wmk);

  const recipientKey = await importRawAesKey(dropKeyStr);
  const decrypted = await decryptFileFrameV2(recipientKey, frame, 0, 1);
  assert.deepEqual(decrypted, plain);
});

test('drop metadata & body round-trip and reject cross-token AAD tampering', async () => {
  const keyStr = generateDropKey();
  const key = await importRawAesKey(keyStr);
  const meta = {
    title: 'Client Edit.mov',
    fileName: 'Client Edit.mov',
    mimeType: 'video/quicktime',
    sizeBytes: 1_500_000_000,
    formatVersion: 2 as const,
    totalChunks: 90,
  };
  const encMeta = await encryptDropMeta(key, meta, 'tok_a');
  const decMeta = await decryptDropMeta(key, encMeta, 'tok_a');
  assert.deepEqual(decMeta, meta);

  await assert.rejects(() => decryptDropMeta(key, encMeta, 'tok_b'));

  const encBody = await encryptDropBody(key, 'console.log("hi")', 'tok_a');
  assert.equal(await decryptDropBody(key, encBody, 'tok_a'), 'console.log("hi")');
  await assert.rejects(() => decryptDropBody(key, encBody, 'tok_b'));
});

test('buildDropLinkUrl and parseDropKeyFromHash handle valid and malformed hashes', () => {
  const keyStr = generateDropKey();
  const url = buildDropLinkUrl('https://uselyga.com', 'abc123', keyStr);
  assert.equal(url, `https://uselyga.com/drop/abc123#key=${keyStr}`);
  assert.equal(parseDropKeyFromHash(`#key=${keyStr}`), keyStr);
  assert.equal(parseDropKeyFromHash(`#foo=1&key=${keyStr}&bar=2`), keyStr);
  assert.equal(parseDropKeyFromHash(''), null);
  assert.equal(parseDropKeyFromHash('#key=short'), null);
  assert.equal(parseDropKeyFromHash('#key=!!!invalid!!!'), null);
  assert.equal(parseDropKeyFromHash('#other=123'), null);
});

test('rejects cross-field swap, v2-prefix downgrade, and invalid key lengths', async () => {
  const keyStr = generateDropKey();
  const key = await importRawAesKey(keyStr);
  const encMeta = await encryptDropMeta(
    key,
    { title: 'Note', formatVersion: 0 },
    'tok_swap'
  );
  const encBody = await encryptDropBody(key, 'secret body', 'tok_swap');

  await assert.rejects(() => decryptDropBody(key, encMeta, 'tok_swap'));
  await assert.rejects(() => decryptDropMeta(key, encBody, 'tok_swap'));
  await assert.rejects(() => decryptDropMeta(key, encMeta.slice(3), 'tok_swap'));
  await assert.rejects(() => decryptDropBody(key, encBody.slice(3), 'tok_swap'));
  await assert.rejects(() => importRawAesKey('c2hvcnQ'));
});
