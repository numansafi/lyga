import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWorkspaceThemeBackground,
  getWorkspaceThemeLabel,
  nextWorkspaceTheme,
  parseWorkspaceTheme,
} from './workspace-theme.ts';

test('parseWorkspaceTheme defaults to dark for unknown or empty values', () => {
  assert.equal(parseWorkspaceTheme(null), 'dark');
  assert.equal(parseWorkspaceTheme(undefined), 'dark');
  assert.equal(parseWorkspaceTheme(''), 'dark');
  assert.equal(parseWorkspaceTheme('sepia'), 'dark');
  assert.equal(parseWorkspaceTheme('light'), 'light');
  assert.equal(parseWorkspaceTheme('dark'), 'dark');
});

test('nextWorkspaceTheme toggles cleanly between dark and light', () => {
  assert.equal(nextWorkspaceTheme('dark'), 'light');
  assert.equal(nextWorkspaceTheme('light'), 'dark');
});

test('getWorkspaceThemeBackground and getWorkspaceThemeLabel return exact theme values', () => {
  assert.equal(getWorkspaceThemeBackground('dark'), '#0a0f0e');
  assert.equal(getWorkspaceThemeBackground('light'), '#f2f6f5');
  assert.equal(getWorkspaceThemeLabel('dark'), 'Mineral Dark');
  assert.equal(getWorkspaceThemeLabel('light'), 'Daylight Spruce');
});
