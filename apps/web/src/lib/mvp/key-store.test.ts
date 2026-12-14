import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearSharedDeviceSessionState,
  deleteLocalDropKey,
  deleteWorkspaceKey,
  getDeviceIdentityBackup,
  getLocalDropKey,
  getWorkspaceKey,
  isSharedDeviceMode,
  saveDeviceIdentityBackup,
  saveLocalDropKey,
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

  it('saves, retrieves, and deletes local drop keys under drop: prefix without colliding with workspace keys', async () => {
    await saveWorkspaceKey('token_1234567890abcdef', 'wmk-ws-key');
    await saveLocalDropKey('token_1234567890abcdef', 'drop-secret-xyz');

    assert.equal(await getWorkspaceKey('token_1234567890abcdef'), 'wmk-ws-key');
    assert.equal(await getLocalDropKey('token_1234567890abcdef'), 'drop-secret-xyz');
    assert.equal(await getWorkspaceKey('drop:token_1234567890abcdef'), 'drop-secret-xyz');

    await deleteLocalDropKey('token_1234567890abcdef');
    assert.equal(await getLocalDropKey('token_1234567890abcdef'), null);
    assert.equal(await getWorkspaceKey('token_1234567890abcdef'), 'wmk-ws-key');

    await deleteWorkspaceKey('token_1234567890abcdef');
  });

  it('mirrors device identity in personal mode, bypasses in shared mode, and wipes on clearSharedDeviceSessionState()', async () => {
    setSharedDeviceMode(false);
    await saveDeviceIdentityBackup('dev-backup-1', 'browser_backup_id_1234');
    assert.deepEqual(await getDeviceIdentityBackup(), {
      deviceId: 'dev-backup-1',
      browserInstanceId: 'browser_backup_id_1234',
    });

    setSharedDeviceMode(true);
    assert.deepEqual(await getDeviceIdentityBackup(), {
      deviceId: null,
      browserInstanceId: null,
    });
    await saveDeviceIdentityBackup('dev-shared-ignored', 'browser_shared_ignored');

    await clearSharedDeviceSessionState();
    assert.equal(isSharedDeviceMode(), false);
    assert.deepEqual(await getDeviceIdentityBackup(), {
      deviceId: null,
      browserInstanceId: null,
    });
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

  it('clears sessionStorage, memory fallback, device identity, and pins in clearSharedDeviceSessionState()', async () => {
    const prevSessionDesc = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const prevLocalDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const makeMapStorage = () => {
      const store = new Map<string, string>();
      return {
        store,
        api: {
          get length() {
            return store.size;
          },
          key: (index: number) => Array.from(store.keys())[index] ?? null,
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
          clear: () => {
            store.clear();
          },
        },
      };
    };

    const session = makeMapStorage();
    const local = makeMapStorage();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      writable: true,
      value: session.api,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: local.api,
    });

    try {
      // No-op when not in shared-device mode
      setSharedDeviceMode(false);
      local.api.setItem('lyga_browser_id', 'browser_keep_personal_01');
      await clearSharedDeviceSessionState();
      assert.equal(local.store.get('lyga_browser_id'), 'browser_keep_personal_01');

      // Shared mode wipes keys, identity, prefs, and pins cleanly
      setSharedDeviceMode(true);
      await saveWorkspaceKey('ws-clear-1', 'wmk-clear-secret');
      local.api.setItem('lyga_last_device_id', 'dev-clear-1');
      local.api.setItem('lyga_external_link_previews', '1');
      local.api.setItem('lyga:pinned:ws-clear-1', '["item-1"]');

      await clearSharedDeviceSessionState();

      assert.equal(isSharedDeviceMode(), false);
      assert.equal(session.store.size, 0);
      assert.equal(await getWorkspaceKey('ws-clear-1'), null);
      assert.equal(local.store.has('lyga_browser_id'), false);
      assert.equal(local.store.has('lyga_last_device_id'), false);
      assert.equal(local.store.has('lyga_external_link_previews'), false);
      assert.equal(local.store.has('lyga:pinned:ws-clear-1'), false);
    } finally {
      if (prevSessionDesc) {
        Object.defineProperty(globalThis, 'sessionStorage', prevSessionDesc);
      } else {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      }
      if (prevLocalDesc) {
        Object.defineProperty(globalThis, 'localStorage', prevLocalDesc);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});
