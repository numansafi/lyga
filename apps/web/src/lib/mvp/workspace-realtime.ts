import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { FeedItemRecord } from './constants.ts';

export const MAX_BROADCAST_ITEM_BYTES = 32_768;
export const REALTIME_CONNECTED_POLL_MS = 300_000;
export const REALTIME_DISCONNECTED_POLL_MS = 20_000;
const MAX_BROADCAST_DELETE_IDS = 200;
const VALID_FEED_ITEM_KINDS = new Set(['text', 'link', 'code', 'media', 'file']);

export type WorkspaceRealtimeStatus = 'connecting' | 'connected' | 'disconnected' | 'unavailable';

export type WorkspaceBroadcastInput =
  | { op: 'refresh' }
  | { op: 'approval' }
  | { op: 'drop_links' }
  | { op: 'delete'; ids: string[] }
  | { op: 'upsert'; item: FeedItemRecord };

export type WorkspaceBroadcastEvent = { ts: number } & WorkspaceBroadcastInput;

export interface WorkspaceRealtimeHandle {
  isSubscribed: () => boolean;
  notify: (event?: WorkspaceBroadcastInput) => void;
  cleanup: () => void;
}

interface SubscribeWorkspaceRealtimeOptions {
  supabase: SupabaseClient | null;
  workspaceId: string;
  onRefresh: (event?: WorkspaceBroadcastEvent) => void;
  onPollIntervalChange: (ms: number) => void;
  onSubscribed?: () => void;
  onStatusChange?: (status: WorkspaceRealtimeStatus) => void;
}

function isValidFeedItemRecord(value: unknown): value is FeedItemRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.workspace_id === 'string' &&
    record.workspace_id.length > 0 &&
    typeof record.kind === 'string' &&
    VALID_FEED_ITEM_KINDS.has(record.kind) &&
    typeof record.encrypted_meta === 'string' &&
    record.encrypted_meta.length > 0 &&
    (record.encrypted_body === null ||
      record.encrypted_body === undefined ||
      typeof record.encrypted_body === 'string') &&
    typeof record.created_at === 'string' &&
    record.created_at.length > 0
  );
}

/**
 * Normalizes outbound broadcast payloads and degrades oversized or empty deltas
 * to a lightweight `refresh` ping.
 */
export function buildWorkspaceBroadcastPayload(
  input?: WorkspaceBroadcastInput
): WorkspaceBroadcastEvent {
  const ts = Date.now();
  if (!input || input.op === 'refresh') {
    return { ts, op: 'refresh' };
  }
  if (input.op === 'approval') {
    return { ts, op: 'approval' };
  }
  if (input.op === 'drop_links') {
    return { ts, op: 'drop_links' };
  }
  if (input.op === 'delete') {
    const ids = input.ids.filter((id) => typeof id === 'string' && id.length > 0);
    if (ids.length === 0 || ids.length > MAX_BROADCAST_DELETE_IDS) {
      return { ts, op: 'refresh' };
    }
    return { ts, op: 'delete', ids };
  }
  if (input.op === 'upsert') {
    if (!isValidFeedItemRecord(input.item)) {
      return { ts, op: 'refresh' };
    }
    try {
      if (JSON.stringify(input.item).length > MAX_BROADCAST_ITEM_BYTES) {
        return { ts, op: 'refresh' };
      }
    } catch {
      return { ts, op: 'refresh' };
    }
    return { ts, op: 'upsert', item: input.item };
  }
  return { ts, op: 'refresh' };
}

/**
 * Parses incoming Supabase broadcast envelopes into typed workspace events,
 * degrading malformed or unrecognized payloads safely to `{ op: 'refresh' }`.
 */
export function parseWorkspaceBroadcastEvent(raw: unknown): WorkspaceBroadcastEvent {
  const fallbackTs = Date.now();
  if (!raw || typeof raw !== 'object') {
    return { ts: fallbackTs, op: 'refresh' };
  }
  const envelope = raw as Record<string, unknown>;
  const payload =
    envelope.payload && typeof envelope.payload === 'object'
      ? (envelope.payload as Record<string, unknown>)
      : envelope;
  const ts = typeof payload.ts === 'number' && Number.isFinite(payload.ts) ? payload.ts : fallbackTs;

  if (payload.op === 'approval') {
    return { ts, op: 'approval' };
  }
  if (payload.op === 'drop_links') {
    return { ts, op: 'drop_links' };
  }

  if (payload.op === 'delete' && Array.isArray(payload.ids)) {
    const ids = payload.ids.filter(
      (id): id is string => typeof id === 'string' && id.length > 0
    );
    if (ids.length > 0 && ids.length <= MAX_BROADCAST_DELETE_IDS) {
      return { ts, op: 'delete', ids };
    }
    return { ts, op: 'refresh' };
  }

  if (payload.op === 'upsert' && isValidFeedItemRecord(payload.item)) {
    return { ts, op: 'upsert', item: payload.item };
  }

  return { ts, op: 'refresh' };
}

/**
 * Subscribe to workspace broadcast updates with safe fallback when WebSockets are
 * blocked (e.g., Safari SecurityError / Lockdown Mode / restricted CSP).
 */
export function subscribeWorkspaceRealtime({
  supabase,
  workspaceId,
  onRefresh,
  onPollIntervalChange,
  onSubscribed,
  onStatusChange,
}: SubscribeWorkspaceRealtimeOptions): WorkspaceRealtimeHandle {
  let disposed = false;
  let subscribed = false;
  let hadDisconnect = false;
  let channel: RealtimeChannel | null = null;

  if (!supabase) {
    onStatusChange?.('unavailable');
    onPollIntervalChange(REALTIME_DISCONNECTED_POLL_MS);
  } else {
    onStatusChange?.('connecting');
    let candidate: RealtimeChannel | null = null;
    try {
      candidate = supabase
        .channel(`ws:${workspaceId}`, {
          config: { broadcast: { self: false } },
        })
        .on('broadcast', { event: 'refresh' }, (msg) => {
          if (!disposed) {
            onRefresh(parseWorkspaceBroadcastEvent(msg));
          }
        });

      candidate.subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          onStatusChange?.('connected');
          onPollIntervalChange(REALTIME_CONNECTED_POLL_MS);
          onSubscribed?.();
          if (hadDisconnect) {
            hadDisconnect = false;
            onRefresh({ ts: Date.now(), op: 'refresh' });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscribed = false;
          hadDisconnect = true;
          onStatusChange?.('disconnected');
          onPollIntervalChange(REALTIME_DISCONNECTED_POLL_MS);
        }
      });

      channel = candidate;
    } catch {
      subscribed = false;
      hadDisconnect = true;
      channel = null;
      if (candidate) {
        void Promise.resolve(supabase.removeChannel(candidate)).catch(() => undefined);
      }
      onStatusChange?.('disconnected');
      onPollIntervalChange(REALTIME_DISCONNECTED_POLL_MS);
    }
  }

  return {
    isSubscribed: () => subscribed,
    notify: (event?: WorkspaceBroadcastInput) => {
      if (disposed || !channel || !subscribed) return;
      try {
        void Promise.resolve(
          channel.send({
            type: 'broadcast',
            event: 'refresh',
            payload: buildWorkspaceBroadcastPayload(event),
          })
        ).catch(() => undefined);
      } catch {
        // Realtime unavailable; peers refresh via polling fallback
      }
    },
    cleanup: () => {
      disposed = true;
      subscribed = false;
      const toRemove = channel;
      channel = null;
      if (supabase && toRemove) {
        void Promise.resolve(supabase.removeChannel(toRemove)).catch(() => undefined);
      }
    },
  };
}
