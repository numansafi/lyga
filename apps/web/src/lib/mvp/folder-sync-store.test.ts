import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  resolveUniqueFileName,
  sanitizeDiskFileName,
} from './folder-sync-store.ts';

describe('folder-sync-store', () => {
  describe('sanitizeDiskFileName', () => {
    it('preserves clean filenames and unicode characters', () => {
      assert.equal(sanitizeDiskFileName('IMG_4821.MOV'), 'IMG_4821.MOV');
      assert.equal(sanitizeDiskFileName('café-résumé.pdf'), 'café-résumé.pdf');
    });

    it('strips path traversal, forbidden Windows/macOS chars, and control chars', () => {
      assert.equal(sanitizeDiskFileName('../../evil.exe'), 'evil.exe');
      assert.equal(sanitizeDiskFileName('C:\\Users\\test\\doc:1*?.txt'), 'doc_1__.txt');
      assert.equal(sanitizeDiskFileName('a<b>c"d|e\u0001f.png'), 'a_b_c_d_e_f.png');
    });

    it('prefixes Windows reserved device names with an underscore', () => {
      assert.equal(sanitizeDiskFileName('CON'), '_CON');
      assert.equal(sanitizeDiskFileName('con.txt'), '_con.txt');
      assert.equal(sanitizeDiskFileName('NUL.json'), '_NUL.json');
      assert.equal(sanitizeDiskFileName('COM1.log'), '_COM1.log');
      assert.equal(sanitizeDiskFileName('lpt9'), '_lpt9');
    });

    it('strips trailing dots/spaces and falls back for empty or dot-only names', () => {
      assert.equal(sanitizeDiskFileName('report.pdf. . '), 'report.pdf');
      assert.equal(sanitizeDiskFileName(''), 'lyga-file');
      assert.equal(sanitizeDiskFileName('...'), 'lyga-file');
      assert.equal(sanitizeDiskFileName('   '), 'lyga-file');
    });

    it('caps filename length at 180 chars while preserving extension', () => {
      const longBase = 'a'.repeat(220);
      const result = sanitizeDiskFileName(`${longBase}.mov`);
      assert.ok(result.length <= 180, `Expected <= 180 chars, got ${result.length}`);
      assert.ok(result.endsWith('.mov'));
    });
  });

  describe('resolveUniqueFileName', () => {
    it('returns desired name when no collision exists', () => {
      const existing = new Set(['other.jpg']);
      assert.equal(resolveUniqueFileName('photo.jpg', existing), 'photo.jpg');
    });

    it('appends incrementing counter before extension on collision (case-insensitive)', () => {
      const existing = new Set(['photo.jpg', 'photo (2).jpg']);
      assert.equal(resolveUniqueFileName('Photo.JPG', existing), 'Photo (3).JPG');
    });

    it('handles extensionless filenames on collision', () => {
      const existing = new Set(['README', 'README (2)']);
      assert.equal(resolveUniqueFileName('README', existing), 'README (3)');
    });
  });
});
