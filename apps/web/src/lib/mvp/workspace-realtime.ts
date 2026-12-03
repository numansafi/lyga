import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

export interface WorkspaceRealtimeHandle {
  isSubscribed: () => boolean;
  notify: () => void;
  cleanup: () => void;
}

interface SubscribeWorkspaceRealtimeOptions {
  supabase: SupabaseClient | null;
  workspaceId: string;
  onRefresh: () => void;
  onPollIntervalChange: (ms: number) => void;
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
}: SubscribeWorkspaceRealtimeOptions): WorkspaceRealtimeHandle {
  let disposed = false;
  let subscribed = false;
  let channel: RealtimeChannel | null = null;

  if (supabase) {
    let candidate: RealtimeChannel | null = null;
    try {
      candidate = supabase
        .channel(`ws:${workspaceId}`, {
          config: { broadcast: { self: false } },
        })
        .on('broadcast', { event: 'refresh' }, () => {
          if (!disposed) onRefresh();
        });

      candidate.subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          onPollIntervalChange(60000);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscribed = false;
          onPollIntervalChange(4000);
        }
      });

      channel = candidate;
    } catch {
      subscribed = false;
      channel = null;
      if (candidate) {
        void Promise.resolve(supabase.removeChannel(candidate)).catch(() => undefined);
      }
      onPollIntervalChange(4000);
    }
  }

  return {
    isSubscribed: () => subscribed,
    notify: () => {
      if (disposed || !channel || !subscribed) return;
      try {
        void Promise.resolve(
          channel.send({
            type: 'broadcast',
            event: 'refresh',
            payload: { ts: Date.now() },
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
