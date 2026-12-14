'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { getAppOrigin } from '@/lib/hosts';
import type { FeedItemRecord, WorkspaceRecord } from '@/lib/mvp/constants';
import {
  buildItemFieldAad,
  decryptString,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
  type DecryptedItemMeta,
} from '@/lib/mvp/crypto';
import {
  buildDeviceAttachParams,
  detectDeviceName,
  getOrCreateBrowserInstanceId,
  setStoredDeviceId,
} from '@/lib/mvp/device-label';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import {
  clearSharedDeviceSessionState,
  getWorkspaceKey,
  saveDeviceIdentityBackup,
  saveWorkspaceKey,
  setSharedDeviceMode,
} from '@/lib/mvp/key-store';
import { clearVideoStreams } from '@/lib/mvp/sw-preview-client';
import {
  subscribeWorkspaceRealtime,
  type WorkspaceBroadcastEvent,
  type WorkspaceBroadcastInput,
  type WorkspaceRealtimeHandle,
  type WorkspaceRealtimeStatus,
} from '@/lib/mvp/workspace-realtime';
import type { InitialWorkspacePayload } from '@/lib/mvp/workspace-snapshot';
import {
  applyRemoteDeleteIds,
  applyRemoteUpsertItem,
  clearWorkspaceSyncError,
  shouldCommitBackgroundSync,
  shouldSurfaceWorkspaceSyncError,
  WORKSPACE_HTTP_ERROR_MESSAGE,
  WORKSPACE_LOAD_ERROR_MESSAGE,
} from '@/lib/mvp/workspace-sync-policy';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

export interface WorkspaceDeviceSummary {
  id: string;
  label: string;
  color_slot?: number | null;
  last_seen_at?: string;
}

export interface DeviceLimitState {
  maxDevices: number;
  devices: WorkspaceDeviceSummary[];
}

interface UseWorkspaceSyncArgs {
  router: AppRouterInstance;
  workspaceId: string | undefined;
  initialPayload?: InitialWorkspacePayload | null;
  setWorkspace: Dispatch<SetStateAction<WorkspaceRecord | null>>;
  setUserEmail: Dispatch<SetStateAction<string | null>>;
  setDeviceId: Dispatch<SetStateAction<string | null>>;
  setDevices: Dispatch<SetStateAction<WorkspaceDeviceSummary[]>>;
  setDeviceLimitState: Dispatch<SetStateAction<DeviceLimitState | null>>;
  setMyDeviceName: Dispatch<SetStateAction<string>>;
  setDeviceCount: Dispatch<SetStateAction<number>>;
  setUsedBytes: Dispatch<SetStateAction<number>>;
  setMissingKey: Dispatch<SetStateAction<boolean>>;
  setCryptoKey: Dispatch<SetStateAction<CryptoKey | null>>;
  setHkdfKey: Dispatch<SetStateAction<CryptoKey | null>>;
  setPairUrl: Dispatch<SetStateAction<string>>;
  setItems: Dispatch<SetStateAction<DecryptedFeedItem[]>>;
  setIsDecrypting?: Dispatch<SetStateAction<boolean>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  decryptedCacheRef: MutableRefObject<Map<string, DecryptedFeedItem>>;
  pendingDeleteRef?: MutableRefObject<{ id: string } | null>;
  inFlightDeleteIdsRef?: MutableRefObject<Set<string>>;
  onWorkspaceHydrated?: () => void;
}

export function useWorkspaceSync({
  router,
  workspaceId,
  initialPayload = null,
  setWorkspace,
  setUserEmail,
  setDeviceId,
  setDevices,
  setDeviceLimitState,
  setMyDeviceName,
  setDeviceCount,
  setUsedBytes,
  setMissingKey,
  setCryptoKey,
  setHkdfKey,
  setPairUrl,
  setItems,
  setIsDecrypting,
  setErrorMsg,
  decryptedCacheRef,
  pendingDeleteRef,
  inFlightDeleteIdsRef,
  onWorkspaceHydrated,
}: UseWorkspaceSyncArgs) {
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const queuedLoadRef = useRef<Promise<void> | null>(null);
  const queuedIsBackgroundRef = useRef(true);
  const realtimeHandleRef = useRef<WorkspaceRealtimeHandle | null>(null);
  const workspaceIdRef = useRef(workspaceId);
  workspaceIdRef.current = workspaceId;
  const onWorkspaceHydratedRef = useRef(onWorkspaceHydrated);
  onWorkspaceHydratedRef.current = onWorkspaceHydrated;
  const consecutiveBackgroundFailuresRef = useRef(0);
  const lastEtagRef = useRef<string | null>(null);
  const mutationEpochRef = useRef(0);
  const markLocalMutation = useCallback(() => {
    mutationEpochRef.current += 1;
  }, []);
  const importedKeysRef = useRef<{
    wmk: string;
    cryptoKey: CryptoKey;
    hkdfKey: CryptoKey;
  } | null>(null);
  const didInitMountRef = useRef(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<WorkspaceRealtimeStatus>('connecting');
  const [approvalSignal, setApprovalSignal] = useState(0);
  const syncIndicatorTimerRef = useRef<number | null>(null);
  const activeIndicatorLoadsRef = useRef(0);

  const decryptItems = useCallback(
    async (rawItems: FeedItemRecord[], key: CryptoKey): Promise<DecryptedFeedItem[]> => {
      const cache = decryptedCacheRef.current;
      return Promise.all(
        rawItems.map(async (raw) => {
          const cached = cache.get(raw.id);
          if (
            cached &&
            cached.raw.encrypted_meta === raw.encrypted_meta &&
            cached.raw.encrypted_body === raw.encrypted_body &&
            cached.raw.kind === raw.kind &&
            cached.raw.size_bytes === raw.size_bytes &&
            cached.raw.expires_at === raw.expires_at
          ) {
            return cached;
          }
          try {
            const [metaJson, bodyText] = await Promise.all([
              decryptString(
                key,
                raw.encrypted_meta,
                buildItemFieldAad(raw.workspace_id, 'meta')
              ),
              raw.encrypted_body
                ? decryptString(
                    key,
                    raw.encrypted_body,
                    buildItemFieldAad(raw.workspace_id, 'body')
                  )
                : Promise.resolve(null),
            ]);
            const meta = JSON.parse(metaJson) as DecryptedItemMeta;
            const decrypted: DecryptedFeedItem = { raw, meta, bodyText };
            cache.set(raw.id, decrypted);
            return decrypted;
          } catch {
            return {
              raw,
              meta: { title: 'Encrypted item (key unavailable on this device)' },
              bodyText: null,
            };
          }
        })
      );
    },
    [decryptedCacheRef]
  );

  const hydrateWorkspaceData = useCallback(
    async (data: InitialWorkspacePayload, options?: { showDecryptSkeleton?: boolean }) => {
      if (options?.showDecryptSkeleton && data.items.length > 0) {
        setIsDecrypting?.(true);
      }
      try {
        setWorkspace(data.workspace);
        setUserEmail(data.userEmail ?? null);
        setDeviceId(data.deviceId);
        setStoredDeviceId(data.deviceId);
        setDevices(data.devices);
        const serverSelf = data.devices.find((d) => d.id === data.deviceId);
        setMyDeviceName(serverSelf?.label?.trim() || detectDeviceName());
        setDeviceCount(data.devices.length);
        setUsedBytes(data.usedBytes);

        if (typeof data.isSharedDevice === 'boolean') {
          setSharedDeviceMode(data.isSharedDevice);
        }
        if (!data.isSharedDevice) {
          void saveDeviceIdentityBackup(data.deviceId, getOrCreateBrowserInstanceId());
        }

        let wmk = await getWorkspaceKey(data.workspace.id);
        if (!wmk) {
          if (data.items.length > 0 || data.devices.length > 1 || data.workspace.hasWrappedKey) {
            setMissingKey(true);
            setCryptoKey(null);
            setHkdfKey(null);
            setPairUrl('');
            setItems(
              data.items.map((raw) => ({
                raw,
                meta: { title: 'Encrypted item (key unavailable on this device)' },
                bodyText: null,
              }))
            );
            consecutiveBackgroundFailuresRef.current = 0;
            setErrorMsg(clearWorkspaceSyncError);
            return;
          }
          wmk = generateWorkspaceKey();
          await saveWorkspaceKey(data.workspace.id, wmk);
        }

        setMissingKey(false);
        let imported: CryptoKey;
        let importedHkdf: CryptoKey;
        if (importedKeysRef.current?.wmk === wmk) {
          imported = importedKeysRef.current.cryptoKey;
          importedHkdf = importedKeysRef.current.hkdfKey;
        } else {
          [imported, importedHkdf] = await Promise.all([
            importWorkspaceKey(wmk),
            importWorkspaceHkdfKey(wmk),
          ]);
          importedKeysRef.current = { wmk, cryptoKey: imported, hkdfKey: importedHkdf };
        }
        setCryptoKey(imported);
        setHkdfKey(importedHkdf);

        const pairOrigin = getAppOrigin(window.location.host, window.location.protocol);
        const url = `${pairOrigin}/pair?code=${encodeURIComponent(data.workspace.pair_code)}#wmk=${wmk}`;
        setPairUrl(url);

        const decrypted = await decryptItems(data.items, imported);
        const pendingId = pendingDeleteRef?.current?.id;
        const inFlightDeletes = inFlightDeleteIdsRef?.current;
        setItems(
          pendingId || (inFlightDeletes && inFlightDeletes.size > 0)
            ? decrypted.filter((it) => it.raw.id !== pendingId && !inFlightDeletes?.has(it.raw.id))
            : decrypted
        );
        consecutiveBackgroundFailuresRef.current = 0;
        setErrorMsg(clearWorkspaceSyncError);
        onWorkspaceHydratedRef.current?.();
      } finally {
        setIsDecrypting?.(false);
      }
    },
    [
      decryptItems,
      inFlightDeleteIdsRef,
      pendingDeleteRef,
      setCryptoKey,
      setDeviceCount,
      setDeviceId,
      setDevices,
      setErrorMsg,
      setHkdfKey,
      setIsDecrypting,
      setItems,
      setMissingKey,
      setMyDeviceName,
      setPairUrl,
      setUsedBytes,
      setUserEmail,
      setWorkspace,
    ]
  );

  const loadWorkspace = useCallback(
    async (options?: { background?: boolean; showSyncIndicator?: boolean }) => {
      const isBackground = Boolean(options?.background);
      const showSyncIndicator = Boolean(options?.showSyncIndicator);

      if (showSyncIndicator) {
        activeIndicatorLoadsRef.current += 1;
        if (syncIndicatorTimerRef.current === null) {
          syncIndicatorTimerRef.current = window.setTimeout(() => {
            syncIndicatorTimerRef.current = null;
            if (activeIndicatorLoadsRef.current > 0) {
              setIsSyncing(true);
            }
          }, 200);
        }
      }

      const runSingleLoad = (background: boolean) => {
        const task = (async () => {
          try {
            const startedEpoch = mutationEpochRef.current;
            const wsQuery = buildDeviceAttachParams().toString();
            const wsUrl = wsQuery ? `/api/mvp/workspace?${wsQuery}` : '/api/mvp/workspace';
            const res = await fetch(wsUrl, {
              cache: 'no-store',
              ...(background && lastEtagRef.current
                ? { headers: { 'If-None-Match': lastEtagRef.current } }
                : {}),
            });

            if (res.status === 304) {
              consecutiveBackgroundFailuresRef.current = 0;
              return;
            }

            if (!res.ok) {
              if (res.status === 403) {
                const err = (await res.json().catch(() => null)) as {
                  code?: string;
                  maxDevices?: number;
                  devices?: WorkspaceDeviceSummary[];
                } | null;
                if (err?.code === 'DEVICE_LIMIT' && Array.isArray(err.devices)) {
                  setDeviceLimitState({
                    maxDevices: err.maxDevices ?? 2,
                    devices: err.devices,
                  });
                  return;
                }
              }
              if (res.status === 401) {
                const err = (await res.json().catch(() => null)) as { code?: string } | null;
                setWorkspace(null);
                await clearVideoStreams().catch(() => undefined);
                await clearSharedDeviceSessionState().catch(() => undefined);
                if (err?.code === 'AUTH_REQUIRED') {
                  router.replace('/login');
                  return;
                }
                await getSupabaseBrowser()?.auth.signOut().catch(() => undefined);
                router.replace('/login?disconnected=1');
                return;
              } else {
                const hasLoadedWorkspace = Boolean(workspaceIdRef.current);
                if (background && hasLoadedWorkspace) {
                  consecutiveBackgroundFailuresRef.current += 1;
                }
                if (
                  shouldSurfaceWorkspaceSyncError({
                    hasLoadedWorkspace,
                    isBackground: background,
                    consecutiveFailures: consecutiveBackgroundFailuresRef.current,
                  })
                ) {
                  setErrorMsg(WORKSPACE_HTTP_ERROR_MESSAGE);
                }
              }
              return;
            }
            setDeviceLimitState(null);
            const nextEtag = res.headers.get('etag');
            const data = (await res.json()) as InitialWorkspacePayload;
            if (
              !shouldCommitBackgroundSync({
                isBackground: background,
                syncStartedEpoch: startedEpoch,
                currentMutationEpoch: mutationEpochRef.current,
              })
            ) {
              return;
            }
            if (nextEtag) {
              lastEtagRef.current = nextEtag;
            }
            await hydrateWorkspaceData(data, { showDecryptSkeleton: !workspaceIdRef.current });
          } catch (err) {
            const hasLoadedWorkspace = Boolean(workspaceIdRef.current);
            if (background && hasLoadedWorkspace) {
              consecutiveBackgroundFailuresRef.current += 1;
            }
            if (
              shouldSurfaceWorkspaceSyncError({
                hasLoadedWorkspace,
                isBackground: background,
                consecutiveFailures: consecutiveBackgroundFailuresRef.current,
                error: err,
              })
            ) {
              setErrorMsg(WORKSPACE_LOAD_ERROR_MESSAGE);
            }
          } finally {
            inFlightLoadRef.current = null;
          }
        })();
        inFlightLoadRef.current = task;
        return task;
      };

      try {
        if (inFlightLoadRef.current) {
          if (!queuedLoadRef.current) {
            queuedIsBackgroundRef.current = isBackground;
            queuedLoadRef.current = inFlightLoadRef.current
              .catch(() => undefined)
              .then(() => {
                queuedLoadRef.current = null;
                return runSingleLoad(queuedIsBackgroundRef.current);
              });
          } else {
            queuedIsBackgroundRef.current = queuedIsBackgroundRef.current && isBackground;
          }
          return await queuedLoadRef.current;
        }

        return await runSingleLoad(isBackground);
      } finally {
        if (showSyncIndicator) {
          activeIndicatorLoadsRef.current = Math.max(0, activeIndicatorLoadsRef.current - 1);
          if (activeIndicatorLoadsRef.current === 0) {
            if (syncIndicatorTimerRef.current !== null) {
              window.clearTimeout(syncIndicatorTimerRef.current);
              syncIndicatorTimerRef.current = null;
            }
            setIsSyncing(false);
          }
        }
      }
    },
    [
      hydrateWorkspaceData,
      router,
      setDeviceLimitState,
      setErrorMsg,
      setWorkspace,
    ]
  );

  useEffect(() => {
    if (didInitMountRef.current) return;
    didInitMountRef.current = true;
    if (initialPayload) {
      void hydrateWorkspaceData(initialPayload, { showDecryptSkeleton: true }).catch(() => {
        setErrorMsg(WORKSPACE_LOAD_ERROR_MESSAGE);
      });
      return;
    }
    void loadWorkspace();
  }, [hydrateWorkspaceData, initialPayload, loadWorkspace, setErrorMsg]);

  useEffect(() => {
    if (!workspaceId) return;
    let disposed = false;
    let pollMs = 30000;
    let pollTimer: number | null = null;
    let lastRefreshAt = 0;

    const refreshIfVisible = (showSyncIndicator = false, minCooldownMs = 400) => {
      if (disposed || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefreshAt < minCooldownMs) return;
      lastRefreshAt = now;
      void loadWorkspace({ background: true, showSyncIndicator });
    };

    const handleWakeRefresh = () => {
      const subscribed = realtimeHandleRef.current?.isSubscribed() ?? false;
      refreshIfVisible(true, subscribed ? 30_000 : 5_000);
    };

    const handleWindowFocus = () => {
      if (realtimeHandleRef.current?.isSubscribed()) return;
      refreshIfVisible(false, 1_000);
    };

    const handlePollRefresh = () => {
      refreshIfVisible(false, 400);
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted || document.visibilityState === 'visible') {
        const subscribed = realtimeHandleRef.current?.isSubscribed() ?? false;
        refreshIfVisible(true, subscribed ? 30_000 : 5_000);
      }
    };

    const setPollInterval = (nextMs: number) => {
      if (disposed) return;
      if (pollTimer !== null && pollMs === nextMs) return;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      pollMs = nextMs;
      pollTimer = window.setInterval(handlePollRefresh, pollMs);
    };

    const handleRealtimeEvent = async (event?: WorkspaceBroadcastEvent) => {
      if (disposed) return;
      if (event?.op === 'approval') {
        setApprovalSignal((n) => n + 1);
        return;
      }
      if (event?.op === 'drop_links') {
        onWorkspaceHydratedRef.current?.();
        return;
      }
      if (event?.op === 'delete' && event.ids.length > 0) {
        mutationEpochRef.current += 1;
        for (const id of event.ids) {
          decryptedCacheRef.current.delete(id);
        }
        setItems((curr) => applyRemoteDeleteIds(curr, event.ids));
        void loadWorkspace({ background: true });
        return;
      }
      if (event?.op === 'upsert' && event.item) {
        const activeWorkspaceId = workspaceIdRef.current;
        const key = importedKeysRef.current?.cryptoKey;
        if (activeWorkspaceId && key && event.item.workspace_id === activeWorkspaceId) {
          const [decrypted] = await decryptItems([event.item], key);
          if (!disposed && decrypted) {
            mutationEpochRef.current += 1;
            const pendingId = pendingDeleteRef?.current?.id;
            const inFlightDeletes = inFlightDeleteIdsRef?.current;
            if (decrypted.raw.id !== pendingId && !inFlightDeletes?.has(decrypted.raw.id)) {
              setItems((curr) => applyRemoteUpsertItem(curr, decrypted, activeWorkspaceId));
            }
          }
        }
        if (!disposed) {
          void loadWorkspace({ background: true });
        }
        return;
      }
      void loadWorkspace({ background: true });
    };

    // 30s initial poll fallback; relaxes to 5 min once Supabase Realtime is SUBSCRIBED,
    // or tightens to 20s if Realtime fails / WebSocket is unavailable
    setPollInterval(30000);

    const realtimeHandle = subscribeWorkspaceRealtime({
      supabase: getSupabaseBrowser(),
      workspaceId,
      onRefresh: (event) => {
        void handleRealtimeEvent(event);
      },
      onPollIntervalChange: setPollInterval,
      onStatusChange: (status) => {
        if (!disposed) {
          setRealtimeStatus(status);
        }
      },
      onSubscribed: () => {
        try {
          if (window.sessionStorage.getItem('lyga:notify-peer-paired') === workspaceId) {
            window.sessionStorage.removeItem('lyga:notify-peer-paired');
            realtimeHandle.notify({ op: 'refresh' });
          }
        } catch {
          // Ignore storage restrictions
        }
      },
    });
    realtimeHandleRef.current = realtimeHandle;

    document.addEventListener('visibilitychange', handleWakeRefresh);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('online', handleWakeRefresh);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      disposed = true;
      realtimeHandleRef.current = null;
      realtimeHandle.cleanup();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      if (syncIndicatorTimerRef.current !== null) {
        window.clearTimeout(syncIndicatorTimerRef.current);
        syncIndicatorTimerRef.current = null;
      }
      activeIndicatorLoadsRef.current = 0;
      setIsSyncing(false);
      document.removeEventListener('visibilitychange', handleWakeRefresh);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('online', handleWakeRefresh);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [
    workspaceId,
    loadWorkspace,
    decryptItems,
    decryptedCacheRef,
    pendingDeleteRef,
    inFlightDeleteIdsRef,
    setItems,
  ]);

  const notifyPeers = useCallback((event?: WorkspaceBroadcastInput) => {
    realtimeHandleRef.current?.notify(event);
  }, []);

  return { loadWorkspace, notifyPeers, markLocalMutation, isSyncing, realtimeStatus, approvalSignal };
}
