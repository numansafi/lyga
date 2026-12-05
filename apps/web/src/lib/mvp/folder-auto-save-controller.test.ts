import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createFolderAutoSaveController,
  type FolderAutoSaveState,
} from './folder-auto-save-controller.ts';
import type {
  FolderSyncAdapter,
  FolderSyncConfig,
  FolderWriteResult,
  WritableStreamTarget,
} from './folder-sync-store.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';

function makeItem(overrides: {
  id: string;
  createdAt?: string;
  senderDeviceId?: string;
  fileName?: string;
  mimeType?: string;
  kind?: 'media' | 'file' | 'text' | 'link';
  formatVersion?: 1 | 2;
  blobKey?: string | null;
}): DecryptedFeedItem {
  return {
    raw: {
      id: overrides.id,
      workspace_id: 'ws_1',
      kind: overrides.kind ?? 'file',
      encrypted_meta: 'enc',
      encrypted_body: null,
      blob_key: overrides.blobKey === null ? null : (overrides.blobKey ?? `blob_${overrides.id}`),
      size_bytes: 1024,
      chunk_count: 1,
      created_at: overrides.createdAt ?? '2026-12-05T12:05:00.000Z',
      expires_at: null,
    },
    meta: {
      title: overrides.fileName ?? `${overrides.id}.bin`,
      fileName: overrides.fileName ?? `${overrides.id}.bin`,
      mimeType: overrides.mimeType ?? 'application/octet-stream',
      sizeBytes: 1024,
      senderDeviceId: overrides.senderDeviceId ?? 'dev_iphone',
      formatVersion: overrides.formatVersion ?? 2,
      totalChunks: 1,
    },
    bodyText: null,
  };
}

function createFakeAdapter(initial?: Partial<FolderSyncConfig>): {
  adapter: FolderSyncAdapter;
  writes: Array<{ fileName: string; bytes: Uint8Array }>;
  setNextWriteFailure: (failure: FolderWriteResult) => void;
  config: FolderSyncConfig;
} {
  const config: FolderSyncConfig = {
    folderName: initial?.folderName ?? 'Lyga Drops',
    autoSaveIncoming: initial?.autoSaveIncoming ?? true,
    autoConvertHeicToJpg: initial?.autoConvertHeicToJpg ?? false,
    permission: initial?.permission ?? 'granted',
    enabledAtIso: initial?.enabledAtIso ?? '2026-12-05T12:00:00.000Z',
  };
  const writes: Array<{ fileName: string; bytes: Uint8Array }> = [];
  let nextFailure: FolderWriteResult | null = null;

  const adapter: FolderSyncAdapter = {
    pickFolder: async () => ({ ok: true, folderName: config.folderName }),
    getStatus: async () => ({ ...config }),
    requestPermission: async () => {
      config.permission = 'granted';
      return 'granted';
    },
    updatePreferences: async (prefs) => {
      if (prefs.autoSaveIncoming !== undefined) config.autoSaveIncoming = prefs.autoSaveIncoming;
      if (prefs.autoConvertHeicToJpg !== undefined) {
        config.autoConvertHeicToJpg = prefs.autoConvertHeicToJpg;
      }
      if (prefs.enabledAtIso !== undefined) config.enabledAtIso = prefs.enabledAtIso;
    },
    disconnectFolder: async () => undefined,
    writeStreamToFolder: async (desiredFileName, writerFn) => {
      if (nextFailure) {
        const fail = nextFailure;
        nextFailure = null;
        return fail;
      }
      const chunks: Uint8Array[] = [];
      const target: WritableStreamTarget = {
        write: async (data) => {
          if (data instanceof Uint8Array) {
            chunks.push(data);
          } else if (data instanceof ArrayBuffer) {
            chunks.push(new Uint8Array(data));
          } else {
            chunks.push(new Uint8Array(await data.arrayBuffer()));
          }
        },
        close: async () => undefined,
        abort: async () => {
          chunks.length = 0;
        },
      };
      await writerFn(target);
      const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      writes.push({ fileName: desiredFileName, bytes: merged });
      return { ok: true, savedFileName: desiredFileName };
    },
  };

  return {
    adapter,
    writes,
    setNextWriteFailure: (f) => {
      nextFailure = f;
    },
    config,
  };
}

describe('folder-auto-save-controller', () => {
  it('skips self-device items, historical items, non-file items, and duplicate IDs', async () => {
    const { adapter, writes } = createFakeAdapter({
      enabledAtIso: '2026-12-05T12:00:00.000Z',
    });

    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'pro',
      initialSavedIds: ['already_saved'],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async (item, writable) => {
        await writable.write(new TextEncoder().encode(`data:${item.raw.id}`));
        await writable.close();
      },
      fetchPlainBlob: async (item) => new Blob([`blob:${item.raw.id}`]),
      convertHeicToJpeg: async (blob) => blob,
    });

    await controller.enqueueItems([
      makeItem({ id: 'self_item', senderDeviceId: 'dev_pc' }),
      makeItem({ id: 'old_item', createdAt: '2026-12-05T11:59:59.000Z' }),
      makeItem({ id: 'already_saved' }),
      makeItem({ id: 'note_item', kind: 'text', blobKey: null }),
      makeItem({ id: 'peer_new', fileName: 'IMG_4821.MOV' }),
    ]);

    assert.equal(writes.length, 1);
    assert.equal(writes[0].fileName, 'IMG_4821.MOV');
    assert.equal(new TextDecoder().decode(writes[0].bytes), 'data:peer_new');
  });

  it('enforces FIFO concurrency=1 ordering across multiple incoming items', async () => {
    const { adapter, writes } = createFakeAdapter();
    const order: string[] = [];
    let activeCount = 0;
    let maxActive = 0;

    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'pro',
      initialSavedIds: [],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async (item, writable) => {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        order.push(`start:${item.raw.id}`);
        await new Promise((r) => setTimeout(r, 10));
        await writable.write(new TextEncoder().encode(item.raw.id));
        await writable.close();
        order.push(`end:${item.raw.id}`);
        activeCount -= 1;
      },
      fetchPlainBlob: async () => new Blob([]),
      convertHeicToJpeg: async (b) => b,
    });

    await controller.enqueueItems([
      makeItem({ id: 'item_1', fileName: '1.mov' }),
      makeItem({ id: 'item_2', fileName: '2.mov' }),
    ]);

    assert.equal(maxActive, 1);
    assert.deepEqual(order, ['start:item_1', 'end:item_1', 'start:item_2', 'end:item_2']);
    assert.deepEqual(
      writes.map((w) => w.fileName),
      ['1.mov', '2.mov']
    );
  });

  it('pauses auto-save when plan is not pro', async () => {
    const { adapter, writes } = createFakeAdapter();
    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'free',
      initialSavedIds: [],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async (_item, writable) => {
        await writable.write(new Uint8Array([1]));
        await writable.close();
      },
      fetchPlainBlob: async () => new Blob([new Uint8Array([1])]),
      convertHeicToJpeg: async (b) => b,
    });

    await controller.enqueueItems([makeItem({ id: 'free_1', fileName: 'a.mov' })]);
    assert.equal(writes.length, 0);
  });

  it('converts HEIC photos to JPG when autoConvertHeicToJpg is enabled', async () => {
    const { adapter, writes } = createFakeAdapter({ autoConvertHeicToJpg: true });
    let converted = false;

    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'pro',
      initialSavedIds: [],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async () => {
        throw new Error('Should not stream raw HEIC directly when converting to JPG');
      },
      fetchPlainBlob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/heic' }),
      convertHeicToJpeg: async () => {
        converted = true;
        return new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' });
      },
    });

    await controller.enqueueItems([
      makeItem({ id: 'heic_1', fileName: 'IMG_1001.HEIC', mimeType: 'image/heic', kind: 'media' }),
    ]);

    assert.equal(converted, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].fileName, 'IMG_1001.jpg');
    assert.deepEqual(Array.from(writes[0].bytes), [9, 8, 7]);
  });

  it('pauses auto-save and surfaces error on NotFoundError or QuotaExceededError', async () => {
    const { adapter, setNextWriteFailure, config } = createFakeAdapter();
    const states: FolderAutoSaveState[] = [];

    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'pro',
      initialSavedIds: [],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async (_item, writable) => {
        await writable.close();
      },
      fetchPlainBlob: async () => new Blob([]),
      convertHeicToJpeg: async (b) => b,
      onStateChange: (s) => states.push(s),
    });

    setNextWriteFailure({
      ok: false,
      reason: 'not_found',
      error: 'Folder no longer exists — pick a new folder.',
    });

    await controller.enqueueItems([makeItem({ id: 'missing_dir_1', fileName: 'video.mov' })]);

    assert.equal(config.autoSaveIncoming, false);
    const lastState = states[states.length - 1];
    assert.equal(lastState?.status, 'error');
    assert.match(lastState?.error ?? '', /Folder no longer exists/);
  });

  it('does not duplicate-write an in-flight item when enqueueItems is re-triggered, and serializes manual saves', async () => {
    const { adapter, writes } = createFakeAdapter();
    let activeCount = 0;
    let maxActive = 0;
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      // resolved inside streamV2ToWritable
      void resolve;
    });
    let notifyFirstStarted!: () => void;
    const firstStartedSignal = new Promise<void>((r) => {
      notifyFirstStarted = r;
    });
    void firstStarted;

    const controller = createFolderAutoSaveController({
      adapter,
      currentDeviceId: 'dev_pc',
      plan: 'pro',
      initialSavedIds: [],
      persistSavedIds: async () => undefined,
      streamV2ToWritable: async (item, writable) => {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        if (item.raw.id === 'inflight_1') {
          notifyFirstStarted();
          await new Promise<void>((r) => {
            releaseFirst = r;
          });
        }
        await writable.write(new TextEncoder().encode(item.raw.id));
        await writable.close();
        activeCount -= 1;
      },
      fetchPlainBlob: async () => new Blob([]),
      convertHeicToJpeg: async (b) => b,
    });

    const pAuto1 = controller.enqueueItems([makeItem({ id: 'inflight_1', fileName: 'a.mov' })]);
    await firstStartedSignal;

    // Re-calling enqueueItems with the same in-flight item + queueing a manual save for a self item
    const pAuto2 = controller.enqueueItems([makeItem({ id: 'inflight_1', fileName: 'a.mov' })]);
    const pManual = controller.enqueueManual([
      makeItem({ id: 'manual_self', senderDeviceId: 'dev_pc', fileName: 'b.mov' }),
    ]);

    releaseFirst();
    await Promise.all([pAuto1, pAuto2, pManual]);

    assert.equal(maxActive, 1);
    assert.deepEqual(
      writes.map((w) => w.fileName),
      ['a.mov', 'b.mov']
    );
  });
});
