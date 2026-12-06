import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildQrSvgModel } from './mvp/qr-svg.ts';
import { decryptTryDropFragment, encryptTryDropPayload } from './try-drop-crypto.ts';

describe('try-drop-crypto', () => {
  it('round-trips note and file payloads cleanly', async () => {
    const noteEncrypted = await encryptTryDropPayload({
      kind: 'note',
      title: 'Send this note to my phone — encrypted right in the browser.',
      meta: 'AES-256-GCM · Zero servers',
    });

    assert.equal(noteEncrypted.truncated, false);
    assert.match(noteEncrypted.fragment, /^k=.+&iv=.+&c=.+$/);
    assert.equal(noteEncrypted.keyPreview.length, 6);
    assert.ok(noteEncrypted.cipherHex.endsWith('…'));

    const noteDecrypted = await decryptTryDropFragment(`#${noteEncrypted.fragment}`);
    assert.deepEqual(noteDecrypted, {
      kind: 'note',
      title: 'Send this note to my phone — encrypted right in the browser.',
      meta: 'AES-256-GCM · Zero servers',
    });

    const fileEncrypted = await encryptTryDropPayload({
      kind: 'file',
      title: 'IMG_4092.MOV',
      meta: '1.4 GB · 3840×2160 · 60fps',
    });
    const fileDecrypted = await decryptTryDropFragment(fileEncrypted.fragment);
    assert.deepEqual(fileDecrypted, {
      kind: 'file',
      title: 'IMG_4092.MOV',
      meta: '1.4 GB · 3840×2160 · 60fps',
    });
  });

  it('truncates oversized titles cleanly and still builds a valid QR SVG model', async () => {
    const longTitle = 'A'.repeat(210);
    const encrypted = await encryptTryDropPayload({
      kind: 'note',
      title: longTitle,
      meta: 'B'.repeat(80),
    });

    assert.equal(encrypted.truncated, true);
    const decrypted = await decryptTryDropFragment(`#${encrypted.fragment}`);
    assert.ok(decrypted);
    assert.equal(decrypted.title.length, 160);
    assert.equal(decrypted.meta?.length, 64);

    const qrModel = buildQrSvgModel(`https://uselyga.com/try#${encrypted.fragment}`);
    assert.ok(qrModel);
    assert.ok(qrModel.primaryPath.length > 0);
  });

  it('returns null for missing, tampered, wrong-key-length, or malformed fragments', async () => {
    assert.equal(await decryptTryDropFragment(''), null);
    assert.equal(await decryptTryDropFragment('#k=abc&iv=def'), null);
    assert.equal(await decryptTryDropFragment('#k=short&iv=short&c=short'), null);

    const encrypted = await encryptTryDropPayload({
      kind: 'note',
      title: 'Verify tamper protection',
    });
    const params = new URLSearchParams(encrypted.fragment);
    const cipher = params.get('c') ?? '';
    const flippedChar = cipher.startsWith('A') ? 'B' : 'A';
    params.set('c', `${flippedChar}${cipher.slice(1)}`);
    assert.equal(await decryptTryDropFragment(`#${params.toString()}`), null);
  });
});
