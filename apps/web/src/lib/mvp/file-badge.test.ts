import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveFileBadgeSpec } from './file-badge.ts';

test('resolveFileBadgeSpec maps video, audio, image, and pdf extensions to distinct icons and tones', () => {
  assert.deepEqual(resolveFileBadgeSpec('MP4'), { tone: 'video', icon: 'video', label: 'mp4' });
  assert.deepEqual(resolveFileBadgeSpec('.mov'), { tone: 'video', icon: 'video', label: 'mov' });
  assert.deepEqual(resolveFileBadgeSpec('mkv'), { tone: 'video', icon: 'video', label: 'mkv' });
  assert.deepEqual(resolveFileBadgeSpec('mp3'), { tone: 'audio', icon: 'audio', label: 'mp3' });
  assert.deepEqual(resolveFileBadgeSpec('flac'), { tone: 'audio', icon: 'audio', label: 'flac' });
  assert.deepEqual(resolveFileBadgeSpec('heic'), { tone: 'media', icon: 'image', label: 'heic' });
  assert.deepEqual(resolveFileBadgeSpec('pdf'), { tone: 'pdf', icon: 'doc', label: 'pdf' });
});

test('resolveFileBadgeSpec maps spreadsheets, slides, code, config, design, and packages', () => {
  assert.deepEqual(resolveFileBadgeSpec('xlsx'), { tone: 'sheet', icon: 'sheet', label: 'xlsx' });
  assert.deepEqual(resolveFileBadgeSpec('csv'), { tone: 'sheet', icon: 'sheet', label: 'csv' });
  assert.deepEqual(resolveFileBadgeSpec('pptx'), { tone: 'slides', icon: 'slides', label: 'pptx' });
  assert.deepEqual(resolveFileBadgeSpec('tsx'), { tone: 'code', icon: 'code', label: 'tsx' });
  assert.deepEqual(resolveFileBadgeSpec('json'), { tone: 'code', icon: 'json', label: 'json' });
  assert.deepEqual(resolveFileBadgeSpec('fig'), { tone: 'design', icon: 'design', label: 'fig' });
  assert.deepEqual(resolveFileBadgeSpec('woff2'), { tone: 'design', icon: 'font', label: 'woff' });
  assert.deepEqual(resolveFileBadgeSpec('dmg'), { tone: 'pkg', icon: 'pkg', label: 'dmg' });
  assert.deepEqual(resolveFileBadgeSpec('sqlite'), { tone: 'pkg', icon: 'db', label: 'sqli' });
  assert.deepEqual(resolveFileBadgeSpec('pem'), { tone: 'pkg', icon: 'key', label: 'pem' });
  assert.deepEqual(resolveFileBadgeSpec('zip'), { tone: 'zip', icon: 'archive', label: 'zip' });
  assert.deepEqual(resolveFileBadgeSpec('docx'), { tone: 'doc', icon: 'doc', label: 'docx' });
});

test('resolveFileBadgeSpec falls back cleanly for unknown or empty extensions', () => {
  assert.deepEqual(resolveFileBadgeSpec('bin'), { tone: 'other', icon: 'file', label: 'bin' });
  assert.deepEqual(resolveFileBadgeSpec(''), { tone: 'other', icon: 'file', label: 'file' });
});
