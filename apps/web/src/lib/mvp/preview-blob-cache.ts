import { isSharedDeviceMode } from './key-store.ts';

export const PREVIEW_CACHE_DB_NAME = 'lyga_preview_cache';
export const PREVIEW_CACHE_DB_VERSION = 2;
export const PREVIEW_CACHE_STORE_NAME = 'entries';
export const PREVIEW_CACHE_META_STORE_NAME = 'meta';
export const MAX_PREVIEW_ENTRY_BYTES = 15 * 1024 * 1024;
export const MAX_PREVIEW_CACHE_TOTAL_BYTES = 75 * 1024 * 1024;
export const MAX_PREVIEW_CACHE_ENTRIES = 50;

export interface CachedPreviewRecord {
  blobKey: string;
  workspaceId: string;
  mimeType: string;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  byteLength: number;
  lastAccessedAt: number;
}

export type CachedPreviewMeta = Pick<
  CachedPreviewRecord,
  'blobKey' | 'workspaceId' | 'byteLength' | 'lastAccessedAt'
>;

export interface PreviewBlobStorage {
  get: (blobKey: string) => Promise<CachedPreviewRecord | null>;
  listMeta: () => Promise<CachedPreviewMeta[]>;
  put: (record: CachedPreviewRecord) => Promise<void>;
  touch: (blobKey: string, lastAccessedAt: number) => Promise<void>;
  delete: (blobKey: string) => Promise<void>;
  clearWorkspace: (workspaceId?: string) => Promise<void>;
}

export interface PreviewBlobCacheOptions {
  storage?: PreviewBlobStorage;
  maxEntryBytes?: number;
  maxTotalBytes?: number;
  maxEntries?: number;
  isSharedMode?: () => boolean;
  nowFn?: () => number;
}

const enc = new TextEncoder();

function buildPreviewCacheAad(workspaceId: string, blobKey: string): ArrayBuffer {
  const bytes = enc.encode(`lyga:preview-cache:${workspaceId}:${blobKey}`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function openPreviewCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PREVIEW_CACHE_DB_NAME, PREVIEW_CACHE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PREVIEW_CACHE_STORE_NAME)) {
          const store = db.createObjectStore(PREVIEW_CACHE_STORE_NAME, { keyPath: 'blobKey' });
          store.createIndex('workspaceId', 'workspaceId', { unique: false });
        }
        if (!db.objectStoreNames.contains(PREVIEW_CACHE_META_STORE_NAME)) {
          const metaStore = db.createObjectStore(PREVIEW_CACHE_META_STORE_NAME, {
            keyPath: 'blobKey',
          });
          metaStore.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
          metaStore.createIndex('workspaceId', 'workspaceId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function withPreviewDb<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  fallback: T,
  run: (tx: IDBTransaction, resolve: (value: T) => void) => void
): Promise<T> {
  const db = await openPreviewCacheDb();
  if (!db) return fallback;
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const tx = db.transaction(storeNames, mode);
      tx.oncomplete = () => {
        db.close();
        finish(fallback);
      };
      tx.onerror = () => {
        db.close();
        finish(fallback);
      };
      tx.onabort = () => {
        db.close();
        finish(fallback);
      };
      run(tx, finish);
    } catch {
      db.close();
      finish(fallback);
    }
  });
}

function createIndexedDbStorage(): PreviewBlobStorage {
  return {
    get(blobKey) {
      return withPreviewDb<CachedPreviewRecord | null>(
        PREVIEW_CACHE_STORE_NAME,
        'readonly',
        null,
        (tx, finish) => {
          const req = tx.objectStore(PREVIEW_CACHE_STORE_NAME).get(blobKey);
          req.onsuccess = () => finish((req.result as CachedPreviewRecord | undefined) ?? null);
          req.onerror = () => finish(null);
        }
      );
    },

    listMeta() {
      return withPreviewDb<CachedPreviewMeta[]>(
        PREVIEW_CACHE_META_STORE_NAME,
        'readonly',
        [],
        (tx, finish) => {
          const req = tx.objectStore(PREVIEW_CACHE_META_STORE_NAME).getAll();
          req.onsuccess = () => finish((req.result as CachedPreviewMeta[] | undefined) ?? []);
          req.onerror = () => finish([]);
        }
      );
    },

    put(record) {
      const meta: CachedPreviewMeta = {
        blobKey: record.blobKey,
        workspaceId: record.workspaceId,
        byteLength: record.byteLength,
        lastAccessedAt: record.lastAccessedAt,
      };
      return withPreviewDb<void>(
        [PREVIEW_CACHE_STORE_NAME, PREVIEW_CACHE_META_STORE_NAME],
        'readwrite',
        undefined,
        (tx) => {
          tx.objectStore(PREVIEW_CACHE_STORE_NAME).put(record);
          tx.objectStore(PREVIEW_CACHE_META_STORE_NAME).put(meta);
        }
      );
    },

    touch(blobKey, lastAccessedAt) {
      return withPreviewDb<void>(
        PREVIEW_CACHE_META_STORE_NAME,
        'readwrite',
        undefined,
        (tx) => {
          const metaStore = tx.objectStore(PREVIEW_CACHE_META_STORE_NAME);
          const req = metaStore.get(blobKey);
          req.onsuccess = () => {
            const existing = req.result as CachedPreviewMeta | undefined;
            if (existing) {
              metaStore.put({ ...existing, lastAccessedAt });
            }
          };
        }
      );
    },

    delete(blobKey) {
      return withPreviewDb<void>(
        [PREVIEW_CACHE_STORE_NAME, PREVIEW_CACHE_META_STORE_NAME],
        'readwrite',
        undefined,
        (tx) => {
          tx.objectStore(PREVIEW_CACHE_STORE_NAME).delete(blobKey);
          tx.objectStore(PREVIEW_CACHE_META_STORE_NAME).delete(blobKey);
        }
      );
    },

    clearWorkspace(workspaceId) {
      return withPreviewDb<void>(
        [PREVIEW_CACHE_STORE_NAME, PREVIEW_CACHE_META_STORE_NAME],
        'readwrite',
        undefined,
        (tx) => {
          const entryStore = tx.objectStore(PREVIEW_CACHE_STORE_NAME);
          const metaStore = tx.objectStore(PREVIEW_CACHE_META_STORE_NAME);
          if (!workspaceId) {
            entryStore.clear();
            metaStore.clear();
            return;
          }
          for (const store of [entryStore, metaStore]) {
            const idx = store.index('workspaceId');
            const req = idx.openKeyCursor(IDBKeyRange.only(workspaceId));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return;
              store.delete(cursor.primaryKey);
              cursor.continue();
            };
          }
        }
      );
    },
  };
}

export function createPreviewBlobCache(options: PreviewBlobCacheOptions = {}) {
  const storage = options.storage ?? createIndexedDbStorage();
  const maxEntryBytes = options.maxEntryBytes ?? MAX_PREVIEW_ENTRY_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_PREVIEW_CACHE_TOTAL_BYTES;
  const maxEntries = options.maxEntries ?? MAX_PREVIEW_CACHE_ENTRIES;
  const isShared = options.isSharedMode ?? isSharedDeviceMode;
  const nowFn = options.nowFn ?? Date.now;

  let writeChain: Promise<void> = Promise.resolve();
  function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = writeChain.then(fn, fn);
    writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async function get(
    workspaceId: string,
    blobKey: string,
    cryptoKey: CryptoKey
  ): Promise<Blob | null> {
    if (!workspaceId || !blobKey || isShared()) return null;
    try {
      const record = await storage.get(blobKey);
      if (!record || record.workspaceId !== workspaceId) return null;
      const iv = record.iv instanceof Uint8Array ? record.iv : new Uint8Array(record.iv);
      const plainBuf = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(iv),
          additionalData: buildPreviewCacheAad(workspaceId, blobKey),
        },
        cryptoKey,
        record.ciphertext
      );
      void storage.touch(blobKey, nowFn()).catch(() => undefined);
      return new Blob([plainBuf], { type: record.mimeType || 'application/octet-stream' });
    } catch {
      await remove(blobKey);
      return null;
    }
  }

  async function put(
    workspaceId: string,
    blobKey: string,
    blob: Blob,
    cryptoKey: CryptoKey
  ): Promise<void> {
    if (!workspaceId || !blobKey || isShared()) return;
    if (blob.size <= 0 || blob.size > maxEntryBytes) return;
    let encryptedRecord: CachedPreviewRecord;
    try {
      const plainBuf = await blob.arrayBuffer();
      const iv = new Uint8Array(12);
      crypto.getRandomValues(iv);
      const ciphertext = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(iv),
          additionalData: buildPreviewCacheAad(workspaceId, blobKey),
        },
        cryptoKey,
        plainBuf
      );
      const byteLength = ciphertext.byteLength;
      if (byteLength > maxTotalBytes) return;
      encryptedRecord = {
        blobKey,
        workspaceId,
        mimeType: blob.type || 'application/octet-stream',
        iv,
        ciphertext,
        byteLength,
        lastAccessedAt: nowFn(),
      };
    } catch {
      return;
    }

    await withWriteLock(async () => {
      if (isShared()) return;
      try {
        const existing = await storage.listMeta();
        const others = existing
          .filter((entry) => entry.blobKey !== blobKey)
          .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

        let totalBytes = others.reduce((sum, entry) => sum + entry.byteLength, 0);
        let count = others.length;

        for (const victim of others) {
          if (totalBytes + encryptedRecord.byteLength <= maxTotalBytes && count < maxEntries) {
            break;
          }
          await storage.delete(victim.blobKey);
          totalBytes -= victim.byteLength;
          count -= 1;
        }

        await storage.put({
          ...encryptedRecord,
          lastAccessedAt: nowFn(),
        });
      } catch {
        // Silently ignore quota or private-browsing storage failures
      }
    });
  }

  async function remove(blobKey: string): Promise<void> {
    if (!blobKey) return;
    await withWriteLock(async () => {
      try {
        await storage.delete(blobKey);
      } catch {
        // Ignore storage cleanup errors
      }
    });
  }

  async function clear(workspaceId?: string): Promise<void> {
    await withWriteLock(async () => {
      try {
        await storage.clearWorkspace(workspaceId);
      } catch {
        // Ignore storage cleanup errors
      }
    });
  }

  return { get, put, remove, clear };
}

const defaultPreviewBlobCache = createPreviewBlobCache();

export function getCachedPreviewBlob(
  workspaceId: string,
  blobKey: string,
  cryptoKey: CryptoKey
): Promise<Blob | null> {
  return defaultPreviewBlobCache.get(workspaceId, blobKey, cryptoKey);
}

export function putCachedPreviewBlob(
  workspaceId: string,
  blobKey: string,
  blob: Blob,
  cryptoKey: CryptoKey
): Promise<void> {
  return defaultPreviewBlobCache.put(workspaceId, blobKey, blob, cryptoKey);
}

export function deleteCachedPreviewBlob(blobKey: string): Promise<void> {
  return defaultPreviewBlobCache.remove(blobKey);
}

export function clearWorkspacePreviewCache(workspaceId?: string): Promise<void> {
  return defaultPreviewBlobCache.clear(workspaceId);
}
