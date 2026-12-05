'use client';

import { isSharedDeviceMode } from './key-store.ts';

const DB_NAME = 'lyga-folder-sync';
const DB_VERSION = 1;
const CONFIG_STORE = 'folder_configs';
const SAVED_IDS_STORE = 'saved_item_ids';
const MAX_DISK_FILENAME_LENGTH = 180;
const MAX_PERSISTED_SAVED_IDS = 500;

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// eslint-disable-next-line no-control-regex
const FORBIDDEN_FILENAME_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

export interface WritableStreamTarget {
  write: (data: Uint8Array | Blob | ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

export interface FileSystemDirectoryHandleLike {
  name: string;
  queryPermission: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
  requestPermission: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'prompt' | 'denied'>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<WritableStreamTarget>;
  }>;
}

export interface FolderSyncConfig {
  folderName: string;
  autoSaveIncoming: boolean;
  autoConvertHeicToJpg: boolean;
  permission: 'granted' | 'prompt' | 'denied';
  enabledAtIso: string | null;
}

export type FolderWriteResult =
  | {
      ok: true;
      savedFileName: string;
    }
  | {
      ok: false;
      reason: 'permission_required' | 'not_found' | 'quota_exceeded' | 'aborted' | 'error';
      error: string;
    };

export interface FolderSyncAdapter {
  pickFolder(): Promise<
    { ok: true; folderName: string } | { ok: false; cancelled?: boolean; error?: string }
  >;
  getStatus(): Promise<FolderSyncConfig | null>;
  requestPermission(): Promise<'granted' | 'denied'>;
  updatePreferences(prefs: {
    autoSaveIncoming?: boolean;
    autoConvertHeicToJpg?: boolean;
    enabledAtIso?: string | null;
  }): Promise<void>;
  disconnectFolder(): Promise<void>;
  writeStreamToFolder(
    desiredFileName: string,
    writerFn: (writable: WritableStreamTarget) => Promise<void>
  ): Promise<FolderWriteResult>;
}

interface StoredFolderRecord {
  handle: FileSystemDirectoryHandleLike;
  folderName: string;
  autoSaveIncoming: boolean;
  autoConvertHeicToJpg: boolean;
  enabledAtIso: string | null;
}

export function isFolderSyncSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
    'function'
  );
}

/**
 * Sanitizes a user-supplied filename for safe cross-platform disk writes (Windows/macOS/Linux).
 */
export function sanitizeDiskFileName(rawName: string): string {
  const trimmedPath = rawName.replace(/[\\/]+$/, '');
  const segments = trimmedPath.split(/[\\/]/);
  const baseRaw = segments[segments.length - 1] ?? '';

  let sanitized = baseRaw
    .replace(FORBIDDEN_FILENAME_CHARS_RE, '_')
    .trim()
    .replace(/[. ]+$/, '');

  if (!sanitized || sanitized === '.' || sanitized === '..') {
    return 'lyga-file';
  }

  const firstDot = sanitized.indexOf('.');
  const firstStem = firstDot === -1 ? sanitized : sanitized.slice(0, firstDot);
  if (WINDOWS_RESERVED_NAME_RE.test(firstStem)) {
    sanitized = `_${sanitized}`;
  }

  if (sanitized.length > MAX_DISK_FILENAME_LENGTH) {
    const lastDot = sanitized.lastIndexOf('.');
    if (lastDot > 0 && sanitized.length - lastDot <= 24) {
      const ext = sanitized.slice(lastDot);
      const maxStem = Math.max(1, MAX_DISK_FILENAME_LENGTH - ext.length);
      sanitized = `${sanitized.slice(0, maxStem).replace(/[. ]+$/, '')}${ext}`;
    } else {
      sanitized = sanitized.slice(0, MAX_DISK_FILENAME_LENGTH).replace(/[. ]+$/, '');
    }
  }

  return sanitized || 'lyga-file';
}

/**
 * Returns a non-colliding filename by appending ` (2)`, ` (3)`, ... before the extension.
 */
export function resolveUniqueFileName(
  desiredName: string,
  existingNames: ReadonlySet<string>
): string {
  const lowerExisting = new Set<string>();
  for (const name of existingNames) {
    lowerExisting.add(name.toLowerCase());
  }

  if (!lowerExisting.has(desiredName.toLowerCase())) {
    return desiredName;
  }

  const lastDot = desiredName.lastIndexOf('.');
  const stem = lastDot > 0 ? desiredName.slice(0, lastDot) : desiredName;
  const ext = lastDot > 0 ? desiredName.slice(lastDot) : '';

  let counter = 2;
  while (counter < 10_000) {
    const candidate = `${stem} (${counter})${ext}`;
    if (!lowerExisting.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter += 1;
  }
  return `${stem} (${Date.now()})${ext}`;
}

function openFolderDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CONFIG_STORE)) {
        db.createObjectStore(CONFIG_STORE);
      }
      if (!db.objectStoreNames.contains(SAVED_IDS_STORE)) {
        db.createObjectStore(SAVED_IDS_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open folder sync DB'));
  });
}

async function readIdbValue<T>(storeName: string, key: string): Promise<T | null> {
  if (isSharedDeviceMode()) return null;
  try {
    const db = await openFolderDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T | undefined) ?? null);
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

async function writeIdbValue<T>(storeName: string, key: string, value: T): Promise<void> {
  if (isSharedDeviceMode()) return;
  try {
    const db = await openFolderDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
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
    // Ignore storage quota or restricted IDB errors
  }
}

async function deleteIdbValue(storeName: string, key: string): Promise<void> {
  try {
    const db = await openFolderDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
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
    // Ignore IDB errors
  }
}

export async function loadSavedItemIds(workspaceId: string): Promise<string[]> {
  const stored = await readIdbValue<string[]>(SAVED_IDS_STORE, workspaceId);
  return Array.isArray(stored) ? stored.slice(-MAX_PERSISTED_SAVED_IDS) : [];
}

export async function saveSavedItemIds(workspaceId: string, ids: readonly string[]): Promise<void> {
  const bounded = ids.slice(-MAX_PERSISTED_SAVED_IDS);
  await writeIdbValue(SAVED_IDS_STORE, workspaceId, bounded);
}

export async function clearFolderSyncStorage(workspaceId: string): Promise<void> {
  await Promise.all([
    deleteIdbValue(CONFIG_STORE, workspaceId),
    deleteIdbValue(SAVED_IDS_STORE, workspaceId),
  ]);
}

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err && typeof err.name === 'string') {
    return err.name;
  }
  return '';
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

async function fileExistsInDirectory(
  dirHandle: FileSystemDirectoryHandleLike,
  fileName: string
): Promise<boolean> {
  try {
    await dirHandle.getFileHandle(fileName, { create: false });
    return true;
  } catch (err) {
    if (getErrorName(err) === 'NotFoundError') {
      return false;
    }
    throw err;
  }
}

async function pickUniqueHandle(
  dirHandle: FileSystemDirectoryHandleLike,
  desiredName: string
): Promise<{
  fileName: string;
  fileHandle: { createWritable: () => Promise<WritableStreamTarget> };
}> {
  const safeBase = sanitizeDiskFileName(desiredName);
  const existing = new Set<string>();
  let candidate = safeBase;

  for (let attempt = 0; attempt < 250; attempt++) {
    const exists = await fileExistsInDirectory(dirHandle, candidate);
    if (!exists) {
      const fileHandle = await dirHandle.getFileHandle(candidate, { create: true });
      return { fileName: candidate, fileHandle };
    }
    existing.add(candidate);
    candidate = resolveUniqueFileName(safeBase, existing);
  }

  const fallback = resolveUniqueFileName(safeBase, existing);
  const fileHandle = await dirHandle.getFileHandle(fallback, { create: true });
  return { fileName: fallback, fileHandle };
}

export function createBrowserFolderSyncAdapter(workspaceId: string): FolderSyncAdapter {
  let memoryRecord: StoredFolderRecord | null = null;

  const loadRecord = async (): Promise<StoredFolderRecord | null> => {
    if (memoryRecord) return memoryRecord;
    const stored = await readIdbValue<StoredFolderRecord>(CONFIG_STORE, workspaceId);
    if (stored && stored.handle) {
      memoryRecord = stored;
      return stored;
    }
    return null;
  };

  const persistRecord = async (record: StoredFolderRecord | null): Promise<void> => {
    memoryRecord = record;
    if (!record) {
      await deleteIdbValue(CONFIG_STORE, workspaceId);
      return;
    }
    await writeIdbValue(CONFIG_STORE, workspaceId, record);
  };

  return {
    async pickFolder() {
      if (!isFolderSyncSupported()) {
        return { ok: false, error: 'Folder sync is not supported in this browser.' };
      }
      try {
        const picker = (
          window as unknown as {
            showDirectoryPicker: (opts?: {
              id?: string;
              mode?: 'read' | 'readwrite';
            }) => Promise<FileSystemDirectoryHandleLike>;
          }
        ).showDirectoryPicker;
        const handle = await picker({ id: 'lyga-drops', mode: 'readwrite' });
        const perm = await handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          const req = await handle.requestPermission({ mode: 'readwrite' });
          if (req !== 'granted') {
            return { ok: false, error: 'Folder write permission was not granted.' };
          }
        }
        const prev = await loadRecord();
        const record: StoredFolderRecord = {
          handle,
          folderName: handle.name || 'Selected folder',
          autoSaveIncoming: prev?.autoSaveIncoming ?? false,
          autoConvertHeicToJpg: prev?.autoConvertHeicToJpg ?? false,
          enabledAtIso: prev?.autoSaveIncoming ? (prev.enabledAtIso ?? new Date().toISOString()) : null,
        };
        await persistRecord(record);
        return { ok: true, folderName: record.folderName };
      } catch (err) {
        if (getErrorName(err) === 'AbortError') {
          return { ok: false, cancelled: true };
        }
        return { ok: false, error: getErrorMessage(err) };
      }
    },

    async getStatus() {
      const record = await loadRecord();
      if (!record) return null;
      let permission: 'granted' | 'prompt' | 'denied' = 'prompt';
      try {
        permission = await record.handle.queryPermission({ mode: 'readwrite' });
      } catch {
        permission = 'denied';
      }
      return {
        folderName: record.folderName,
        autoSaveIncoming: record.autoSaveIncoming,
        autoConvertHeicToJpg: record.autoConvertHeicToJpg,
        permission,
        enabledAtIso: record.enabledAtIso,
      };
    },

    async requestPermission() {
      const record = await loadRecord();
      if (!record) return 'denied';
      try {
        const result = await record.handle.requestPermission({ mode: 'readwrite' });
        return result === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    },

    async updatePreferences(prefs) {
      const record = await loadRecord();
      if (!record) return;
      const nextAutoSave = prefs.autoSaveIncoming ?? record.autoSaveIncoming;
      const nextEnabledAt =
        prefs.enabledAtIso !== undefined
          ? prefs.enabledAtIso
          : nextAutoSave
            ? (record.enabledAtIso ?? new Date().toISOString())
            : null;
      await persistRecord({
        ...record,
        autoSaveIncoming: nextAutoSave,
        autoConvertHeicToJpg: prefs.autoConvertHeicToJpg ?? record.autoConvertHeicToJpg,
        enabledAtIso: nextEnabledAt,
      });
    },

    async disconnectFolder() {
      await persistRecord(null);
    },

    async writeStreamToFolder(desiredFileName, writerFn) {
      const record = await loadRecord();
      if (!record) {
        return { ok: false, reason: 'not_found', error: 'No folder connected.' };
      }
      try {
        const perm = await record.handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          return {
            ok: false,
            reason: 'permission_required',
            error: 'Folder permission required.',
          };
        }

        const { fileName, fileHandle } = await pickUniqueHandle(record.handle, desiredFileName);
        const rawWritable = await fileHandle.createWritable();
        let settled = false;
        const guardedWritable: WritableStreamTarget = {
          write: (data) => rawWritable.write(data),
          close: async () => {
            if (settled) return;
            settled = true;
            await rawWritable.close();
          },
          abort: async () => {
            if (settled) return;
            settled = true;
            await rawWritable.abort();
          },
        };

        try {
          await writerFn(guardedWritable);
          if (!settled) {
            await guardedWritable.close();
          }
          return { ok: true, savedFileName: fileName };
        } catch (err) {
          if (!settled) {
            await guardedWritable.abort().catch(() => undefined);
          }
          throw err;
        }
      } catch (err) {
        const name = getErrorName(err);
        if (name === 'NotFoundError') {
          return {
            ok: false,
            reason: 'not_found',
            error: 'Folder no longer exists — pick a new folder.',
          };
        }
        if (name === 'QuotaExceededError') {
          return {
            ok: false,
            reason: 'quota_exceeded',
            error: 'Disk is full. Auto-save paused.',
          };
        }
        if (name === 'AbortError') {
          return { ok: false, reason: 'aborted', error: 'Save cancelled.' };
        }
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          return {
            ok: false,
            reason: 'permission_required',
            error: 'Folder permission required.',
          };
        }
        return {
          ok: false,
          reason: 'error',
          error: getErrorMessage(err) || 'Failed to save to folder.',
        };
      }
    },
  };
}
