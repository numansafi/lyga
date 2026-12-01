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

  it('keeps keys out of persistent storage and uses sessionStorage in shared-device mode', async () => {
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const sessionStore = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: (k: string) => sessionStore.get(k) ?? null,
        setItem: (k: string, v: string) => {
          sessionStore.set(k, v);
        },
        removeItem: (k: string) => {
          sessionStore.delete(k);
        },
      },
    });

    try {
      setSharedDeviceMode(true);
      assert.equal(isSharedDeviceMode(), true);
      assert.equal(sessionStore.get('lyga_shared_device'), '1');

      await saveWorkspaceKey('ws-shared-test', 'wmk-shared-456');
      assert.equal(sessionStore.get('lyga_e2ee_key:ws-shared-test'), 'wmk-shared-456');
      assert.equal(await getWorkspaceKey('ws-shared-test'), 'wmk-shared-456');

      await deleteWorkspaceKey('ws-shared-test');
      assert.equal(sessionStore.has('lyga_e2ee_key:ws-shared-test'), false);
      assert.equal(await getWorkspaceKey('ws-shared-test'), null);

      setSharedDeviceMode(false);
      assert.equal(isSharedDeviceMode(), false);
      assert.equal(sessionStore.has('lyga_shared_device'), false);
    } finally {
      if (prevDesc) {
        Object.defineProperty(globalThis, 'sessionStorage', prevDesc);
      } else {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      }
    }
  });
});
