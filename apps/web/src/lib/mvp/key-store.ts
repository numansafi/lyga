import { clearDeviceIdentityStorage } from './device-label.ts';

const DB_NAME = 'lyga_e2ee_keys';
const STORE_NAME = 'workspace_keys';
const SHARED_MODE_KEY = 'lyga_shared_device';
const SESSION_KEY_PREFIX = 'lyga_e2ee_key:';
const memoryFallback = new Map<string, string>();
let sharedModeMemory = false;

export function setSharedDeviceMode(enabled: boolean): void {
  sharedModeMemory = enabled;
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (enabled) {
      sessionStorage.setItem(SHARED_MODE_KEY, '1');
    } else {
      sessionStorage.removeItem(SHARED_MODE_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function isSharedDeviceMode(): boolean {
  if (sharedModeMemory) return true;
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(SHARED_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveWorkspaceKey(workspaceId: string, wmk: string): Promise<void> {
  memoryFallback.set(workspaceId, wmk);
  if (isSharedDeviceMode()) {
    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(`${SESSION_KEY_PREFIX}${workspaceId}`, wmk);
      } catch {
        // memoryFallback holds key for this tab
      }
    }
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(wmk, workspaceId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // memoryFallback already holds the key for this session
  }
}

export async function getWorkspaceKey(workspaceId: string): Promise<string | null> {
  const cached = memoryFallback.get(workspaceId);
  if (cached) return cached;
  if (isSharedDeviceMode()) {
    if (typeof sessionStorage !== 'undefined') {
      try {
        const val = sessionStorage.getItem(`${SESSION_KEY_PREFIX}${workspaceId}`);
        if (val) {
          memoryFallback.set(workspaceId, val);
          return val;
        }
      } catch {
        return null;
      }
    }
    return null;
  }
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(workspaceId);
      req.onsuccess = () => {
        db.close();
        const val = typeof req.result === 'string' ? req.result : null;
        if (val) memoryFallback.set(workspaceId, val);
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteWorkspaceKey(workspaceId: string): Promise<void> {
  memoryFallback.delete(workspaceId);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${workspaceId}`);
    } catch {
      // ignore
    }
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(workspaceId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore if IndexedDB is unavailable
  }
}

const DROP_KEY_PREFIX = 'drop:';
const META_DEVICE_ID_KEY = 'meta:device_id';
const META_BROWSER_ID_KEY = 'meta:browser_id';

export async function saveLocalDropKey(token: string, keyBase64Url: string): Promise<void> {
  return saveWorkspaceKey(`${DROP_KEY_PREFIX}${token}`, keyBase64Url);
}

export async function getLocalDropKey(token: string): Promise<string | null> {
  return getWorkspaceKey(`${DROP_KEY_PREFIX}${token}`);
}

export async function deleteLocalDropKey(token: string): Promise<void> {
  return deleteWorkspaceKey(`${DROP_KEY_PREFIX}${token}`);
}

/**
 * Mirror device & browser identity into IndexedDB (same store as E2EE keys)
 * so Safari `localStorage` eviction doesn't create duplicate devices on re-pair.
 */
export async function saveDeviceIdentityBackup(
  deviceId?: string | null,
  browserInstanceId?: string | null
): Promise<void> {
  if (isSharedDeviceMode()) return;
  const tasks: Promise<void>[] = [];
  const cleanDeviceId = deviceId?.trim();
  const cleanBrowserId = browserInstanceId?.trim();
  if (cleanDeviceId) tasks.push(saveWorkspaceKey(META_DEVICE_ID_KEY, cleanDeviceId));
  if (cleanBrowserId) tasks.push(saveWorkspaceKey(META_BROWSER_ID_KEY, cleanBrowserId));
  if (tasks.length > 0) await Promise.all(tasks);
}

export async function getDeviceIdentityBackup(): Promise<{
  deviceId: string | null;
  browserInstanceId: string | null;
}> {
  if (isSharedDeviceMode()) {
    return { deviceId: null, browserInstanceId: null };
  }
  const [deviceId, browserInstanceId] = await Promise.all([
    getWorkspaceKey(META_DEVICE_ID_KEY),
    getWorkspaceKey(META_BROWSER_ID_KEY),
  ]);
  return { deviceId, browserInstanceId };
}

export async function clearSharedDeviceSessionState(): Promise<void> {
  const wasShared = isSharedDeviceMode();
  if (!wasShared) return;

  const sessionWorkspaceIds: string[] = [];
  if (typeof sessionStorage !== 'undefined') {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_KEY_PREFIX)) {
          sessionWorkspaceIds.push(k.slice(SESSION_KEY_PREFIX.length));
          sessionStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage restrictions
    }
  }

  for (const wsId of sessionWorkspaceIds) {
    await deleteWorkspaceKey(wsId);
  }
  await Promise.all([
    deleteWorkspaceKey(META_DEVICE_ID_KEY),
    deleteWorkspaceKey(META_BROWSER_ID_KEY),
  ]);
  memoryFallback.clear();
  setSharedDeviceMode(false);

  clearDeviceIdentityStorage();

  if (typeof localStorage !== 'undefined') {
    try {
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith('lyga:pinned:')) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage restrictions
    }
  }
}
