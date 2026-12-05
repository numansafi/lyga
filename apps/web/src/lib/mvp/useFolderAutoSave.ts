'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import {
  createFolderAutoSaveController,
  type FolderAutoSaveController,
  type FolderAutoSaveState,
} from '@/lib/mvp/folder-auto-save-controller';
import {
  clearFolderSyncStorage,
  createBrowserFolderSyncAdapter,
  isFolderSyncSupported,
  loadSavedItemIds,
  saveSavedItemIds,
  type FolderSyncConfig,
} from '@/lib/mvp/folder-sync-store';
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';
import {
  convertHeicBlobToJpeg,
  fetchDecryptedPlainBlob,
} from '@/lib/mvp/workspace-blobs';

const IDLE_STATE: FolderAutoSaveState = {
  status: 'idle',
  activeItemId: null,
  activeFileName: null,
  progressPct: 0,
  queuedCount: 0,
  error: null,
  errorReason: null,
};

export interface UseFolderAutoSaveOptions {
  workspaceId: string;
  deviceId: string;
  plan: 'free' | 'pro';
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  items: readonly DecryptedFeedItem[];
  onRequirePro: (context: UpgradeContext) => void;
  onStatusToast?: (msg: string) => void;
}

export interface FolderSyncApi {
  supported: boolean;
  config: FolderSyncConfig | null;
  autoSaveState: FolderAutoSaveState;
  pickFolder: () => Promise<void>;
  reconnectFolder: () => Promise<void>;
  disconnectFolder: () => Promise<void>;
  setAutoSaveIncoming: (enabled: boolean) => Promise<void>;
  setAutoConvertHeicToJpg: (enabled: boolean) => Promise<void>;
  cancelActiveSave: () => void;
  saveItemToFolder: (item: DecryptedFeedItem) => Promise<boolean>;
  saveItemsToFolder: (items: readonly DecryptedFeedItem[]) => Promise<void>;
}

export function useFolderAutoSave({
  workspaceId,
  deviceId,
  plan,
  cryptoKey,
  hkdfKey,
  items,
  onRequirePro,
  onStatusToast,
}: UseFolderAutoSaveOptions): FolderSyncApi {
  const [supported, setSupported] = useState(false);
  const [config, setConfig] = useState<FolderSyncConfig | null>(null);
  const [autoSaveState, setAutoSaveState] = useState<FolderAutoSaveState>(IDLE_STATE);

  const cryptoKeyRef = useRef(cryptoKey);
  const hkdfKeyRef = useRef(hkdfKey);
  const toastRef = useRef(onStatusToast);
  const planRef = useRef(plan);
  const configRef = useRef(config);

  cryptoKeyRef.current = cryptoKey;
  hkdfKeyRef.current = hkdfKey;
  toastRef.current = onStatusToast;
  planRef.current = plan;
  configRef.current = config;

  const adapter = useMemo(
    () => (workspaceId ? createBrowserFolderSyncAdapter(workspaceId) : null),
    [workspaceId]
  );

  const controllerRef = useRef<FolderAutoSaveController | null>(null);

  useEffect(() => {
    setSupported(isFolderSyncSupported());
  }, []);

  const refreshConfig = useCallback(async () => {
    if (!adapter) {
      setConfig(null);
      return null;
    }
    const next = await adapter.getStatus();
    setConfig(next);
    return next;
  }, [adapter]);

  useEffect(() => {
    if (!supported || !adapter || !workspaceId) {
      controllerRef.current = null;
      return;
    }

    let cancelled = false;
    void (async () => {
      const [status, savedIds] = await Promise.all([
        adapter.getStatus(),
        loadSavedItemIds(workspaceId),
      ]);
      if (cancelled) return;
      setConfig(status);

      const ctrl = createFolderAutoSaveController({
        adapter,
        currentDeviceId: deviceId,
        plan: planRef.current,
        initialSavedIds: savedIds,
        persistSavedIds: (ids) => saveSavedItemIds(workspaceId, ids),
        streamV2ToWritable: async (item, writable, onProgress, signal) => {
          const activeHkdf = hkdfKeyRef.current;
          if (!activeHkdf) throw new Error('Missing workspace key.');
          await downloadV2Streamed(activeHkdf, item, {
            writableStream: writable,
            onProgress,
            signal,
          });
        },
        fetchPlainBlob: async (item, signal) => {
          const activeCrypto = cryptoKeyRef.current;
          if (!activeCrypto) return null;
          return fetchDecryptedPlainBlob(activeCrypto, item, hkdfKeyRef.current, { signal });
        },
        convertHeicToJpeg: (blob) => convertHeicBlobToJpeg(blob),
        onStateChange: (next) => {
          if (!cancelled) {
            setAutoSaveState(next);
            if (next.status === 'error' && next.error) {
              toastRef.current?.(next.error);
              void refreshConfig();
            }
          }
        },
        onItemSaved: (_item, savedFileName, meta) => {
          if (meta.quietToast) return;
          if (meta.mode === 'auto') {
            toastRef.current?.(`Auto-saved ${savedFileName}`);
          } else {
            const folderName = configRef.current?.folderName ?? 'folder';
            toastRef.current?.(`Saved ${savedFileName} to ${folderName}`);
          }
        },
      });
      controllerRef.current = ctrl;
    })();

    return () => {
      cancelled = true;
      controllerRef.current?.cancelCurrent();
      controllerRef.current = null;
    };
  }, [supported, adapter, workspaceId, deviceId, refreshConfig]);

  useEffect(() => {
    controllerRef.current?.setPlan(plan);
  }, [plan]);

  useEffect(() => {
    if (!supported || plan !== 'pro') return;
    if (!config?.autoSaveIncoming || config.permission !== 'granted') return;
    const ctrl = controllerRef.current;
    if (!ctrl || items.length === 0) return;
    void ctrl.enqueueItems(items);
  }, [supported, plan, config?.autoSaveIncoming, config?.permission, items]);

  const pickFolder = useCallback(async () => {
    if (planRef.current !== 'pro') {
      onRequirePro({ reason: 'folder_sync' });
      return;
    }
    if (!adapter) return;
    const res = await adapter.pickFolder();
    if (!res.ok) {
      if (!res.cancelled && res.error) {
        onStatusToast?.(res.error);
      }
      return;
    }
    const updated = await refreshConfig();
    if (updated) {
      setAutoSaveState(IDLE_STATE);
      onStatusToast?.(`Connected folder: ${res.folderName}`);
    }
  }, [adapter, onRequirePro, onStatusToast, refreshConfig]);

  const reconnectFolder = useCallback(async () => {
    if (planRef.current !== 'pro') {
      onRequirePro({ reason: 'folder_sync' });
      return;
    }
    if (!adapter) return;
    const result = await adapter.requestPermission();
    await refreshConfig();
    if (result === 'granted') {
      setAutoSaveState(IDLE_STATE);
      onStatusToast?.('Folder reconnected.');
    } else {
      onStatusToast?.('Folder write permission was not granted.');
    }
  }, [adapter, onRequirePro, onStatusToast, refreshConfig]);

  const disconnectFolder = useCallback(async () => {
    controllerRef.current?.cancelCurrent();
    if (adapter) {
      await adapter.disconnectFolder();
    }
    if (workspaceId) {
      await clearFolderSyncStorage(workspaceId);
    }
    setConfig(null);
    setAutoSaveState(IDLE_STATE);
  }, [adapter, workspaceId]);

  const setAutoSaveIncoming = useCallback(
    async (enabled: boolean) => {
      if (planRef.current !== 'pro') {
        onRequirePro({ reason: 'folder_sync' });
        return;
      }
      if (!adapter) return;
      const enabledAtIso = enabled ? new Date().toISOString() : null;
      setConfig((prev) => (prev ? { ...prev, autoSaveIncoming: enabled, enabledAtIso } : prev));
      await adapter.updatePreferences({
        autoSaveIncoming: enabled,
        enabledAtIso,
      });
      await refreshConfig();
    },
    [adapter, onRequirePro, refreshConfig]
  );

  const setAutoConvertHeicToJpg = useCallback(
    async (enabled: boolean) => {
      if (planRef.current !== 'pro') {
        onRequirePro({ reason: 'folder_sync' });
        return;
      }
      if (!adapter) return;
      setConfig((prev) => (prev ? { ...prev, autoConvertHeicToJpg: enabled } : prev));
      await adapter.updatePreferences({ autoConvertHeicToJpg: enabled });
      await refreshConfig();
    },
    [adapter, onRequirePro, refreshConfig]
  );

  const cancelActiveSave = useCallback(() => {
    controllerRef.current?.cancelCurrent();
  }, []);

  const saveItemToFolder = useCallback(
    async (item: DecryptedFeedItem): Promise<boolean> => {
      if (planRef.current !== 'pro') {
        onRequirePro({ reason: 'folder_sync' });
        return false;
      }
      if (!configRef.current || configRef.current.permission !== 'granted') {
        onStatusToast?.('Reconnect your folder first.');
        return false;
      }
      const ctrl = controllerRef.current;
      if (!ctrl) return false;
      const count = await ctrl.enqueueManual([item], { quietToast: false });
      return count > 0;
    },
    [onRequirePro, onStatusToast]
  );

  const saveItemsToFolder = useCallback(
    async (selectedItems: readonly DecryptedFeedItem[]) => {
      if (planRef.current !== 'pro') {
        onRequirePro({ reason: 'folder_sync' });
        return;
      }
      const activeConfig = configRef.current;
      if (!activeConfig || activeConfig.permission !== 'granted') {
        onStatusToast?.('Reconnect your folder first.');
        return;
      }
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      const savedCount = await ctrl.enqueueManual(selectedItems, { quietToast: true });
      if (savedCount > 0) {
        onStatusToast?.(
          `Saved ${savedCount} file${savedCount === 1 ? '' : 's'} to ${activeConfig.folderName}`
        );
      }
    },
    [onRequirePro, onStatusToast]
  );

  return useMemo<FolderSyncApi>(
    () => ({
      supported,
      config,
      autoSaveState,
      pickFolder,
      reconnectFolder,
      disconnectFolder,
      setAutoSaveIncoming,
      setAutoConvertHeicToJpg,
      cancelActiveSave,
      saveItemToFolder,
      saveItemsToFolder,
    }),
    [
      supported,
      config,
      autoSaveState,
      pickFolder,
      reconnectFolder,
      disconnectFolder,
      setAutoSaveIncoming,
      setAutoConvertHeicToJpg,
      cancelActiveSave,
      saveItemToFolder,
      saveItemsToFolder,
    ]
  );
}
