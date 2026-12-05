import {
  isHeicItem,
  toJpegFileName,
  type DecryptedFeedItem,
} from './feed-selectors.ts';
import type {
  FolderSyncAdapter,
  FolderWriteResult,
  WritableStreamTarget,
} from './folder-sync-store.ts';

const MAX_SAVED_IDS = 500;

export interface FolderAutoSaveState {
  status: 'idle' | 'saving' | 'error';
  activeItemId: string | null;
  activeFileName: string | null;
  progressPct: number;
  queuedCount: number;
  error: string | null;
  errorReason: Extract<FolderWriteResult, { ok: false }>['reason'] | null;
}

export interface FolderAutoSaveControllerDeps {
  adapter: FolderSyncAdapter;
  currentDeviceId: string;
  plan: 'free' | 'pro';
  initialSavedIds: readonly string[];
  persistSavedIds: (ids: readonly string[]) => Promise<void>;
  streamV2ToWritable: (
    item: DecryptedFeedItem,
    writable: WritableStreamTarget,
    onProgress: (pct: number) => void,
    signal: AbortSignal
  ) => Promise<void>;
  fetchPlainBlob: (item: DecryptedFeedItem, signal: AbortSignal) => Promise<Blob | null>;
  convertHeicToJpeg: (blob: Blob) => Promise<Blob>;
  onStateChange?: (state: FolderAutoSaveState) => void;
  onItemSaved?: (
    item: DecryptedFeedItem,
    savedFileName: string,
    meta: { mode: 'auto' | 'manual'; quietToast?: boolean }
  ) => void;
}

interface QueuedSaveJob {
  item: DecryptedFeedItem;
  mode: 'auto' | 'manual';
  quietToast?: boolean;
  resolve?: (ok: boolean) => void;
}

export interface FolderAutoSaveController {
  enqueueItems: (items: readonly DecryptedFeedItem[]) => Promise<void>;
  enqueueManual: (
    items: readonly DecryptedFeedItem[],
    options?: { quietToast?: boolean }
  ) => Promise<number>;
  setPlan: (plan: 'free' | 'pro') => void;
  cancelCurrent: () => void;
  markSaved: (itemId: string) => Promise<void>;
  getState: () => FolderAutoSaveState;
}

export function createFolderAutoSaveController(
  deps: FolderAutoSaveControllerDeps
): FolderAutoSaveController {
  let currentPlan = deps.plan;
  const savedIdsList: string[] = deps.initialSavedIds.slice(-MAX_SAVED_IDS);
  const savedIdsSet = new Set<string>(savedIdsList);
  const queue: QueuedSaveJob[] = [];
  const queuedAutoIds = new Set<string>();
  let inFlightAutoId: string | null = null;

  let processingPromise: Promise<void> | null = null;
  let activeAbortController: AbortController | null = null;

  let state: FolderAutoSaveState = {
    status: 'idle',
    activeItemId: null,
    activeFileName: null,
    progressPct: 0,
    queuedCount: 0,
    error: null,
    errorReason: null,
  };

  const emit = (patch: Partial<FolderAutoSaveState>) => {
    state = { ...state, ...patch };
    deps.onStateChange?.(state);
  };

  const recordSavedId = async (itemId: string) => {
    if (savedIdsSet.has(itemId)) return;
    savedIdsSet.add(itemId);
    savedIdsList.push(itemId);
    while (savedIdsList.length > MAX_SAVED_IDS) {
      const removed = savedIdsList.shift();
      if (removed) savedIdsSet.delete(removed);
    }
    await deps.persistSavedIds(savedIdsList);
  };

  const settlePendingManualJobs = (ok: boolean) => {
    while (queue.length > 0) {
      const dropped = queue.shift();
      if (dropped?.mode === 'auto') {
        queuedAutoIds.delete(dropped.item.raw.id);
      }
      dropped?.resolve?.(ok);
    }
    queuedAutoIds.clear();
  };

  const processJob = async (
    job: QueuedSaveJob,
    autoConvertHeicToJpg: boolean
  ): Promise<'ok' | 'stop' | 'skip'> => {
    const { item, mode, quietToast } = job;
    const rawName = item.meta.fileName || item.meta.title || `lyga-${item.raw.id.slice(0, 8)}`;
    const shouldConvertHeic = autoConvertHeicToJpg && isHeicItem(item);
    const targetFileName = shouldConvertHeic ? toJpegFileName(rawName) : rawName;

    const controller = new AbortController();
    activeAbortController = controller;
    emit({
      status: 'saving',
      activeItemId: item.raw.id,
      activeFileName: targetFileName,
      progressPct: 0,
      queuedCount: queue.length,
      error: null,
      errorReason: null,
    });

    const result = await deps.adapter.writeStreamToFolder(targetFileName, async (writable) => {
      if (!shouldConvertHeic && item.meta.formatVersion === 2) {
        await deps.streamV2ToWritable(
          item,
          writable,
          (pct) => {
            emit({ progressPct: pct });
          },
          controller.signal
        );
        return;
      }

      const plainBlob = await deps.fetchPlainBlob(item, controller.signal);
      if (!plainBlob) {
        throw new Error('Unable to decrypt file.');
      }
      const outputBlob = shouldConvertHeic ? await deps.convertHeicToJpeg(plainBlob) : plainBlob;
      emit({ progressPct: 85 });
      await writable.write(outputBlob);
      await writable.close();
      emit({ progressPct: 100 });
    });

    activeAbortController = null;

    if (result.ok) {
      await recordSavedId(item.raw.id);
      deps.onItemSaved?.(item, result.savedFileName, { mode, quietToast });
      job.resolve?.(true);
      return 'ok';
    }

    job.resolve?.(false);

    if (
      result.reason === 'not_found' ||
      result.reason === 'quota_exceeded' ||
      result.reason === 'permission_required'
    ) {
      await deps.adapter.updatePreferences({ autoSaveIncoming: false }).catch(() => undefined);
      settlePendingManualJobs(false);
      emit({
        status: 'error',
        activeItemId: null,
        activeFileName: null,
        progressPct: 0,
        queuedCount: 0,
        error: result.error,
        errorReason: result.reason,
      });
      return 'stop';
    }

    if (result.reason === 'aborted') {
      return 'skip';
    }

    emit({
      status: 'error',
      activeItemId: null,
      activeFileName: null,
      progressPct: 0,
      queuedCount: queue.length,
      error: result.error,
      errorReason: result.reason,
    });
    return 'skip';
  };

  const drainQueue = async () => {
    try {
      while (queue.length > 0) {
        if (currentPlan !== 'pro') {
          settlePendingManualJobs(false);
          break;
        }
        const status = await deps.adapter.getStatus();
        if (!status || status.permission !== 'granted') {
          settlePendingManualJobs(false);
          break;
        }

        const nextJob = queue.shift();
        if (!nextJob) break;

        if (nextJob.mode === 'auto') {
          queuedAutoIds.delete(nextJob.item.raw.id);
          if (!status.autoSaveIncoming || savedIdsSet.has(nextJob.item.raw.id)) {
            continue;
          }
          inFlightAutoId = nextJob.item.raw.id;
        }

        const outcome = await processJob(nextJob, status.autoConvertHeicToJpg);
        inFlightAutoId = null;

        if (outcome === 'stop') {
          return;
        }
      }
      if (state.status !== 'error') {
        emit({
          status: 'idle',
          activeItemId: null,
          activeFileName: null,
          progressPct: 0,
          queuedCount: 0,
        });
      }
    } finally {
      inFlightAutoId = null;
      processingPromise = null;
    }
  };

  return {
    async enqueueItems(items) {
      if (currentPlan !== 'pro') return;
      const status = await deps.adapter.getStatus();
      if (!status || !status.autoSaveIncoming || status.permission !== 'granted') {
        return;
      }

      const enabledAtMs = status.enabledAtIso ? Date.parse(status.enabledAtIso) : Number.NaN;
      if (!Number.isFinite(enabledAtMs)) {
        return;
      }

      for (const item of items) {
        if (!item.raw.blob_key) continue;
        if (item.raw.kind !== 'file' && item.raw.kind !== 'media') continue;
        if (item.meta.senderDeviceId === deps.currentDeviceId) continue;
        const createdMs = Date.parse(item.raw.created_at);
        if (!Number.isFinite(createdMs) || createdMs < enabledAtMs) continue;
        if (
          savedIdsSet.has(item.raw.id) ||
          queuedAutoIds.has(item.raw.id) ||
          inFlightAutoId === item.raw.id
        ) {
          continue;
        }

        queue.push({ item, mode: 'auto' });
        queuedAutoIds.add(item.raw.id);
      }

      if (queue.length === 0) return;

      emit({ queuedCount: queue.length });
      if (!processingPromise) {
        processingPromise = drainQueue();
      }
      await processingPromise;
    },

    async enqueueManual(items, options) {
      if (currentPlan !== 'pro') return 0;
      const status = await deps.adapter.getStatus();
      if (!status || status.permission !== 'granted') {
        return 0;
      }

      const fileItems = items.filter((it) => Boolean(it.raw.blob_key));
      if (fileItems.length === 0) return 0;

      const promises = fileItems.map(
        (item) =>
          new Promise<boolean>((resolve) => {
            queue.push({
              item,
              mode: 'manual',
              quietToast: options?.quietToast,
              resolve,
            });
          })
      );

      emit({ queuedCount: queue.length });
      if (!processingPromise) {
        processingPromise = drainQueue();
      }

      const results = await Promise.all(promises);
      return results.filter(Boolean).length;
    },

    setPlan(plan) {
      currentPlan = plan;
      if (plan !== 'pro') {
        settlePendingManualJobs(false);
        activeAbortController?.abort();
      }
    },

    cancelCurrent() {
      settlePendingManualJobs(false);
      activeAbortController?.abort();
      emit({
        status: 'idle',
        activeItemId: null,
        activeFileName: null,
        progressPct: 0,
        queuedCount: 0,
      });
    },

    async markSaved(itemId) {
      await recordSavedId(itemId);
    },

    getState() {
      return state;
    },
  };
}
