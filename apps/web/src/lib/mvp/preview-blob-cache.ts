import { isSharedDeviceMode } from './key-store.ts';

export const PREVIEW_CACHE_DB_NAME = 'lyga_preview_cache';
export const PREVIEW_CACHE_STORE_NAME = 'entries';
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

export interface PreviewBlobStorage {
  get: (blobKey: string) => Promise<CachedPreviewRecord | null>;
  listMeta: () => Promise<Array<Pick<CachedPreviewRecord, 'blobKey' | 'workspaceId' | 'byteLength' | 'lastAccessedAt'>>>;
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
      const req = indexedDB.open(PREVIEW_CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PREVIEW_CACHE_STORE_NAME)) {
          const store = db.createObjectStore(PREVIEW_CACHE_STORE_NAME, { keyPath: 'blobKey' });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
          store.createIndex('workspaceId', 'workspaceId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function createIndexedDbStorage(): PreviewBlobStorage {
  return {
    async get(blobKey) {
      const db = await openPreviewCacheDb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readonly');
          const req = tx.objectStore(PREVIEW_CACHE_STORE_NAME).get(blobKey);
          req.onsuccess = () => resolve((req.result as CachedPreviewRecord | undefined) ?? null);
          req.onerror = () => resolve(null);
          tx.oncomplete = () => db.close();
          tx.onerror = () => db.close();
          tx.onabort = () => db.close();
        } catch {
          db.close();
          resolve(null);
        }
      });
    },

    async listMeta() {
      const db = await openPreviewCacheDb();
      if (!db) return [];
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readonly');
          const store = tx.objectStore(PREVIEW_CACHE_STORE_NAME);
          const entries: Array<
            Pick<CachedPreviewRecord, 'blobKey' | 'workspaceId' | 'byteLength' | 'lastAccessedAt'>
          > = [];
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) {
              resolve(entries);
              return;
            }
            const val = cursor.value as CachedPreviewRecord;
            entries.push({
              blobKey: val.blobKey,
              workspaceId: val.workspaceId,
              byteLength: val.byteLength,
              lastAccessedAt: val.lastAccessedAt,
            });
            cursor.continue();
          };
          req.onerror = () => resolve([]);
          tx.oncomplete = () => db.close();
          tx.onerror = () => db.close();
          tx.onabort = () => db.close();
        } catch {
          db.close();
          resolve([]);
        }
      });
    },

    async put(record) {
      const db = await openPreviewCacheDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite');
          tx.objectStore(PREVIEW_CACHE_STORE_NAME).put(record);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      });
    },

    async touch(blobKey, lastAccessedAt) {
      const db = await openPreviewCacheDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite');
          const store = tx.objectStore(PREVIEW_CACHE_STORE_NAME);
          const req = store.get(blobKey);
          req.onsuccess = () => {
            const existing = req.result as CachedPreviewRecord | undefined;
            if (existing) {
              store.put({ ...existing, lastAccessedAt });
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      });
    },

    async delete(blobKey) {
      const db = await openPreviewCacheDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite');
          tx.objectStore(PREVIEW_CACHE_STORE_NAME).delete(blobKey);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      });
    },

    async clearWorkspace(workspaceId) {
      const db = await openPreviewCacheDb();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite');
          const store = tx.objectStore(PREVIEW_CACHE_STORE_NAME);
          if (!workspaceId) {
            store.clear();
          } else {
            const idx = store.index('workspaceId');
            const req = idx.openKeyCursor(IDBKeyRange.only(workspaceId));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return;
              store.delete(cursor.primaryKey);
              cursor.continue();
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      });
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
      await storage.delete(blobKey).catch(() => undefined);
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

      const existing = await storage.listMeta();
      const others = existing
        .filter((entry) => entry.blobKey !== blobKey)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

      let totalBytes = others.reduce((sum, entry) => sum + entry.byteLength, 0);
      let count = others.length;

      for (const victim of others) {
        if (totalBytes + byteLength <= maxTotalBytes && count < maxEntries) {
          break;
        }
        await storage.delete(victim.blobKey);
        totalBytes -= victim.byteLength;
        count -= 1;
      }

      await storage.put({
        blobKey,
        workspaceId,
        mimeType: blob.type || 'application/octet-stream',
        iv,
        ciphertext,
        byteLength,
        lastAccessedAt: nowFn(),
      });
    } catch {
      // Silently ignore quota or private-browsing storage failures
    }
  }

  async function remove(blobKey: string): Promise<void> {
    if (!blobKey) return;
    try {
      await storage.delete(blobKey);
    } catch {
      // Ignore storage cleanup errors
    }
  }

  async function clear(workspaceId?: string): Promise<void> {
    try {
      await storage.clearWorkspace(workspaceId);
    } catch {
      // Ignore storage cleanup errors
    }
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
