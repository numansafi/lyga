import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateWorkspaceKey, importWorkspaceKey } from './crypto.ts';
import {
  createPreviewBlobCache,
  type CachedPreviewRecord,
  type PreviewBlobStorage,
} from './preview-blob-cache.ts';

function createMemoryStorage(): {
  map: Map<string, CachedPreviewRecord>;
  storage: PreviewBlobStorage;
} {
  const map = new Map<string, CachedPreviewRecord>();
  const storage: PreviewBlobStorage = {
    async get(blobKey) {
      return map.get(blobKey) ?? null;
    },
    async listMeta() {
      return Array.from(map.values()).map((r) => ({
        blobKey: r.blobKey,
        workspaceId: r.workspaceId,
        byteLength: r.byteLength,
        lastAccessedAt: r.lastAccessedAt,
      }));
    },
    async put(record) {
      map.set(record.blobKey, record);
    },
    async touch(blobKey, lastAccessedAt) {
      const existing = map.get(blobKey);
      if (existing) {
        map.set(blobKey, { ...existing, lastAccessedAt });
      }
    },
    async delete(blobKey) {
      map.delete(blobKey);
    },
    async clearWorkspace(workspaceId) {
      if (!workspaceId) {
        map.clear();
        return;
      }
      for (const [k, v] of map.entries()) {
        if (v.workspaceId === workspaceId) {
          map.delete(k);
        }
      }
    },
  };
  return { map, storage };
}

describe('preview-blob-cache encrypted cache', () => {
  it('encrypts preview blobs at rest and rejects decryption with wrong workspace key', async () => {
    const { map, storage } = createMemoryStorage();
    const keyA = await importWorkspaceKey(generateWorkspaceKey());
    const keyB = await importWorkspaceKey(generateWorkspaceKey());
    const cache = createPreviewBlobCache({ storage, isSharedMode: () => false });

    const secretBytes = new TextEncoder().encode('SECRET-JPEG-PAYLOAD-BYTES');
    await cache.put('ws-1', 'ws_1_img1', new Blob([secretBytes], { type: 'image/jpeg' }), keyA);

    const stored = map.get('ws_1_img1');
    assert.ok(stored);
    const storedText = new TextDecoder().decode(new Uint8Array(stored.ciphertext));
    assert.equal(storedText.includes('SECRET-JPEG-PAYLOAD-BYTES'), false);

    const hit = await cache.get('ws-1', 'ws_1_img1', keyA);
    assert.ok(hit);
    assert.equal(hit.type, 'image/jpeg');
    assert.equal(await hit.text(), 'SECRET-JPEG-PAYLOAD-BYTES');

    // Cross-workspace or wrong key fails cleanly and evicts corrupt/mismatched entry
    assert.equal(await cache.get('ws-2', 'ws_1_img1', keyA), null);
    assert.equal(await cache.get('ws-1', 'ws_1_img1', keyB), null);
    assert.equal(map.has('ws_1_img1'), false);
  });

  it('bypasses all reads and writes in shared-device mode', async () => {
    const { map, storage } = createMemoryStorage();
    const key = await importWorkspaceKey(generateWorkspaceKey());
    let shared = true;
    const cache = createPreviewBlobCache({ storage, isSharedMode: () => shared });

    await cache.put('ws-1', 'ws_1_shared', new Blob(['hello'], { type: 'image/jpeg' }), key);
    assert.equal(map.size, 0);

    shared = false;
    await cache.put('ws-1', 'ws_1_shared', new Blob(['hello'], { type: 'image/jpeg' }), key);
    assert.equal(map.size, 1);

    shared = true;
    assert.equal(await cache.get('ws-1', 'ws_1_shared', key), null);
  });

  it('enforces maxEntryBytes, maxTotalBytes, maxEntries LRU eviction, and remove/clear', async () => {
    const { map, storage } = createMemoryStorage();
    const key = await importWorkspaceKey(generateWorkspaceKey());
    let tick = 1000;
    const cache = createPreviewBlobCache({
      storage,
      isSharedMode: () => false,
      maxEntryBytes: 64,
      maxTotalBytes: 120,
      maxEntries: 2,
      nowFn: () => ++tick,
    });

    // Oversized entry (> 64 bytes) is skipped
    await cache.put(
      'ws-1',
      'ws_1_too_big',
      new Blob([new Uint8Array(80)], { type: 'image/jpeg' }),
      key
    );
    assert.equal(map.size, 0);

    await cache.put('ws-1', 'k1', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key);
    await cache.put('ws-1', 'k2', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key);
    assert.equal(map.size, 2);

    // Adding k3 with maxEntries=2 evicts oldest k1
    await cache.put('ws-1', 'k3', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key);
    assert.equal(map.has('k1'), false);
    assert.equal(map.has('k2'), true);
    assert.equal(map.has('k3'), true);

    await cache.put('ws-2', 'k4', new Blob([new Uint8Array(10)], { type: 'image/jpeg' }), key);
    await cache.remove('k2');
    assert.equal(map.has('k2'), false);

    await cache.clear('ws-1');
    assert.equal(map.has('k3'), false);
    // ws-2 stays intact until cleared
    const k4 = await cache.get('ws-2', 'k4', key);
    assert.ok(k4);
  });

  it('enforces maxTotalBytes eviction and serializes concurrent puts at cache bounds', async () => {
    const { map, storage } = createMemoryStorage();
    const key = await importWorkspaceKey(generateWorkspaceKey());
    let tick = 2000;
    // Plaintext 20 bytes + 16-byte GCM tag = 36 bytes ciphertext per entry.
    // maxTotalBytes = 80 holds at most 2 entries (72 bytes), 3rd must evict oldest.
    const cache = createPreviewBlobCache({
      storage,
      isSharedMode: () => false,
      maxEntryBytes: 64,
      maxTotalBytes: 80,
      maxEntries: 10,
      nowFn: () => ++tick,
    });

    await Promise.all([
      cache.put('ws-1', 'c1', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key),
      cache.put('ws-1', 'c2', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key),
      cache.put('ws-1', 'c3', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key),
      cache.put('ws-1', 'c4', new Blob([new Uint8Array(20)], { type: 'image/jpeg' }), key),
    ]);

    const totalStoredBytes = Array.from(map.values()).reduce((sum, r) => sum + r.byteLength, 0);
    assert.equal(map.size, 2);
    assert.equal(totalStoredBytes <= 80, true);
  });
});
