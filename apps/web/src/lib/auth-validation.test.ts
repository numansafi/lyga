import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validatePasswordStrength } from './auth-validation.ts';

describe('validatePasswordStrength', () => {
  it('rejects passwords shorter than 8 characters', () => {
    for (const short of ['', 'Ab1!', 'Lyga26!']) {
      assert.equal(
        validatePasswordStrength(short),
        'Password must be at least 8 characters.',
        `Expected length rejection for ${JSON.stringify(short)}`
      );
    }
  });

  it('rejects passwords missing uppercase, lowercase, a number, or a symbol', () => {
    const missingClass = [
      'lyga2026!', // missing uppercase
      'LYGA2026!', // missing lowercase
      'LygaPass!', // missing digit
      'Lyga2026a', // missing symbol
    ];
    for (const weak of missingClass) {
      assert.equal(
        validatePasswordStrength(weak),
        'Include uppercase, lowercase, a number, and a symbol.',
        `Expected character-class rejection for ${JSON.stringify(weak)}`
      );
    }
  });

  it('returns null for valid strong passwords', () => {
    for (const strong of ['Lyga2026!', 'aB3$efgh', 'P@ssw0rd_Longer99']) {
      assert.equal(validatePasswordStrength(strong), null);
    }
  });
});
