import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseAllowedPairQrUrl, replacePairUrlCode } from './qr-scan-url.ts';

describe('parseAllowedPairQrUrl', () => {
  const origin = 'https://lyga.app';

  it('accepts valid same-origin /pair URLs with code and #wmk', () => {
    const raw = 'https://lyga.app/pair?code=123456#wmk=abc_def-123';
    assert.equal(
      parseAllowedPairQrUrl(raw, origin),
      '/pair?code=123456#wmk=abc_def-123'
    );
  });

  it('rejects cross-origin, wrong-path, or incomplete QR payloads', () => {
    assert.equal(parseAllowedPairQrUrl('https://evil.com/pair?code=123#wmk=abc', origin), null);
    assert.equal(parseAllowedPairQrUrl('https://lyga.app/login?code=123#wmk=abc', origin), null);
    assert.equal(parseAllowedPairQrUrl('https://lyga.app/pair?code=123', origin), null);
    assert.equal(parseAllowedPairQrUrl('https://lyga.app/pair#wmk=abc', origin), null);
    assert.equal(parseAllowedPairQrUrl('javascript:alert(1)', origin), null);
    assert.equal(parseAllowedPairQrUrl('https://lyga.app/pair?code=%20#wmk=abc', origin), null);
    assert.equal(parseAllowedPairQrUrl('not-a-url', origin), null);
  });

  it('preserves extra hash params alongside #wmk', () => {
    assert.equal(
      parseAllowedPairQrUrl('https://lyga.app/pair?code=123#wmk=abc&v=1', origin),
      '/pair?code=123#wmk=abc&v=1'
    );
  });
});

describe('replacePairUrlCode', () => {
  it('updates the code query param while preserving origin, path, and #wmk fragment', () => {
    assert.equal(
      replacePairUrlCode('https://app.uselyga.com/pair?code=OLDCODE#wmk=secret_123', 'NEWCODE'),
      'https://app.uselyga.com/pair?code=NEWCODE#wmk=secret_123'
    );
  });

  it('returns empty string when pairUrl is empty or nextPairCode is blank', () => {
    assert.equal(replacePairUrlCode('', 'NEWCODE'), '');
    assert.equal(
      replacePairUrlCode('https://app.uselyga.com/pair?code=OLDCODE#wmk=secret_123', '  '),
      'https://app.uselyga.com/pair?code=OLDCODE#wmk=secret_123'
    );
  });
});
