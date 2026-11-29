'use client';

import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { FeedItemRecord, WorkspaceRecord } from '@/lib/mvp/constants';
import {
  decryptString,
  generateWorkspaceKey,
  importWorkspaceHkdfKey,
  importWorkspaceKey,
  type DecryptedItemMeta,
} from '@/lib/mvp/crypto';
import { detectDeviceName, getOrCreateBrowserInstanceId } from '@/lib/mvp/device-label';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import { getWorkspaceKey, saveWorkspaceKey } from '@/lib/mvp/key-store';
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
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  decryptedCacheRef: MutableRefObject<Map<string, DecryptedFeedItem>>;
}

export function useWorkspaceSync({
  router,
  workspaceId,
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
  setErrorMsg,
  decryptedCacheRef,
}: UseWorkspaceSyncArgs) {
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const queuedLoadRef = useRef<Promise<void> | null>(null);
  const realtimeChannelRef = useRef<RealtimeChannel | null>(null);
  const realtimeSubscribedRef = useRef(false);

  const decryptItems = useCallback(
    async (rawItems: FeedItemRecord[], key: CryptoKey): Promise<DecryptedFeedItem[]> => {
      const cache = decryptedCacheRef.current;
      return Promise.all(
        rawItems.map(async (raw) => {
          const cached = cache.get(raw.id);
          if (
            cached &&
            cached.raw.encrypted_meta === raw.encrypted_meta &&
            cached.raw.encrypted_body === raw.encrypted_body
          ) {
            return { ...cached, raw };
          }
          try {
            const [metaJson, bodyText] = await Promise.all([
              decryptString(key, raw.encrypted_meta),
              raw.encrypted_body ? decryptString(key, raw.encrypted_body) : Promise.resolve(null),
            ]);
            const meta = JSON.parse(metaJson) as DecryptedItemMeta;
            const decrypted: DecryptedFeedItem = { raw, meta, bodyText };
            cache.set(raw.id, decrypted);
            return decrypted;
          } catch {
            return {
              raw,
              meta: { title: 'Encrypted item (key unavailable on this browser)' },
              bodyText: null,
            };
          }
        })
      );
    },
    [decryptedCacheRef]
  );

  const loadWorkspace = useCallback(async () => {
    const runSingleLoad = () => {
      const task = (async () => {
        try {
          let knownDeviceId = '';
          try {
            knownDeviceId = window.localStorage.getItem('lyga_last_device_id')?.trim() ?? '';
          } catch {
            knownDeviceId = '';
          }
          const clientId = getOrCreateBrowserInstanceId();
          const wsParams = new URLSearchParams();
          if (knownDeviceId) wsParams.set('deviceId', knownDeviceId);
          if (clientId) wsParams.set('clientId', clientId);
          const wsQuery = wsParams.toString();
          const wsUrl = wsQuery ? `/api/mvp/workspace?${wsQuery}` : '/api/mvp/workspace';
          const res = await fetch(wsUrl, { cache: 'no-store' });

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
          if (err?.code === 'AUTH_REQUIRED') {
            router.replace('/login');
            return;
          }
          setWorkspace(null);
          await getSupabaseBrowser()?.auth.signOut().catch(() => undefined);
          router.replace('/login?disconnected=1');
          return;
        } else {
          setErrorMsg('Unable to load workspace.');
        }
        return;
      }
      setDeviceLimitState(null);
      const data = (await res.json()) as {
        workspace: WorkspaceRecord;
        devices: WorkspaceDeviceSummary[];
        items: FeedItemRecord[];
        usedBytes: number;
        userEmail?: string;
        deviceId: string;
      };

      setWorkspace(data.workspace);
      setUserEmail(data.userEmail ?? null);
      setDeviceId(data.deviceId);
      try {
        window.localStorage.setItem('lyga_last_device_id', data.deviceId);
      } catch {
        // ignore storage restriction
      }
      setDevices(data.devices);
      const serverSelf = data.devices.find((d) => d.id === data.deviceId);
      setMyDeviceName(serverSelf?.label?.trim() || detectDeviceName());
      setDeviceCount(data.devices.length);
      setUsedBytes(data.usedBytes);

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
              meta: { title: 'Encrypted item (key unavailable on this browser)' },
              bodyText: null,
            }))
          );
          return;
        }
        wmk = generateWorkspaceKey();
        await saveWorkspaceKey(data.workspace.id, wmk);
      }

      setMissingKey(false);
      const [imported, importedHkdf] = await Promise.all([
        importWorkspaceKey(wmk),
        importWorkspaceHkdfKey(wmk),
      ]);
      setCryptoKey(imported);
      setHkdfKey(importedHkdf);

      const url = `${window.location.origin}/pair?code=${encodeURIComponent(data.workspace.pair_code)}#wmk=${wmk}`;
      setPairUrl(url);

      const decrypted = await decryptItems(data.items, imported);
      setItems(decrypted);
        } catch {
          setErrorMsg('Unable to load workspace. Refresh to try again.');
        } finally {
          inFlightLoadRef.current = null;
        }
      })();
      inFlightLoadRef.current = task;
      return task;
    };

    if (inFlightLoadRef.current) {
      if (!queuedLoadRef.current) {
        queuedLoadRef.current = inFlightLoadRef.current
          .catch(() => undefined)
          .then(() => {
            queuedLoadRef.current = null;
            return runSingleLoad();
          });
      }
      return queuedLoadRef.current;
    }

    return runSingleLoad();
  }, [
    decryptItems,
    router,
    setCryptoKey,
    setDeviceCount,
    setDeviceId,
    setDeviceLimitState,
    setDevices,
    setErrorMsg,
    setHkdfKey,
    setItems,
    setMissingKey,
    setMyDeviceName,
    setPairUrl,
    setUsedBytes,
    setUserEmail,
    setWorkspace,
  ]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!workspaceId) return;
    let pollMs = 12000;
    let pollTimer: number | null = null;
    let lastRefreshAt = 0;

    const refreshIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefreshAt < 400) return;
      lastRefreshAt = now;
      void loadWorkspace();
    };

    const setPollInterval = (nextMs: number) => {
      if (pollTimer !== null && pollMs === nextMs) return;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      pollMs = nextMs;
      pollTimer = window.setInterval(refreshIfVisible, pollMs);
    };

    // Keep a lightweight 12s poll when SSE is open, or 15s when Supabase Realtime is active
    setPollInterval(12000);

    const supabase = getSupabaseBrowser();
    let rtChannel: RealtimeChannel | null = null;
    if (supabase) {
      rtChannel = supabase
        .channel(`ws:${workspaceId}`, {
          config: { broadcast: { self: false } },
        })
        .on('broadcast', { event: 'refresh' }, () => {
          void loadWorkspace();
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            realtimeSubscribedRef.current = true;
            setPollInterval(15000);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            realtimeSubscribedRef.current = false;
            setPollInterval(4000);
          }
        });
      realtimeChannelRef.current = rtChannel;
    }

    const es = new EventSource('/api/mvp/events');
    es.addEventListener('ready', () => {
      if (!realtimeSubscribedRef.current) setPollInterval(12000);
    });
    es.addEventListener('refresh', () => {
      if (!realtimeSubscribedRef.current) setPollInterval(12000);
      void loadWorkspace();
    });
    es.onerror = () => {
      if (!realtimeSubscribedRef.current) setPollInterval(4000);
    };

    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('focus', refreshIfVisible);
    window.addEventListener('online', refreshIfVisible);

    return () => {
      realtimeSubscribedRef.current = false;
      realtimeChannelRef.current = null;
      if (supabase && rtChannel) {
        void supabase.removeChannel(rtChannel);
      }
      es.close();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('focus', refreshIfVisible);
      window.removeEventListener('online', refreshIfVisible);
    };
  }, [workspaceId, loadWorkspace]);

  const notifyPeers = useCallback(() => {
    const ch = realtimeChannelRef.current;
    if (!ch || !realtimeSubscribedRef.current) return;
    void ch.send({
      type: 'broadcast',
      event: 'refresh',
      payload: { ts: Date.now() },
    });
  }, []);

  return { loadWorkspace, notifyPeers };
}
