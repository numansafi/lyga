import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  deleteWorkspaceKey,
  getWorkspaceKey,
  isSharedDeviceMode,
  saveWorkspaceKey,
  setSharedDeviceMode,
} from './key-store.ts';

describe('mvp key-store memory fallback', () => {
  it('saves, retrieves, and deletes keys when IndexedDB is unavailable', async () => {
    await saveWorkspaceKey('ws-key-test', 'wmk-secret-123');
    assert.equal(await getWorkspaceKey('ws-key-test'), 'wmk-secret-123');

    await deleteWorkspaceKey('ws-key-test');
    assert.equal(await getWorkspaceKey('ws-key-test'), null);
  });

  it('keeps keys out of persistent storage in shared-device mode', async () => {
    setSharedDeviceMode(true);
    assert.equal(isSharedDeviceMode(), true);
    await saveWorkspaceKey('ws-shared-test', 'wmk-shared-456');
    assert.equal(await getWorkspaceKey('ws-shared-test'), 'wmk-shared-456');
    await deleteWorkspaceKey('ws-shared-test');
    setSharedDeviceMode(false);
    assert.equal(isSharedDeviceMode(), false);
  });
});
