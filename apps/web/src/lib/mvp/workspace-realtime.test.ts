import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { subscribeWorkspaceRealtime } from './workspace-realtime.ts';

describe('mvp workspace-realtime', () => {
  it('falls back to 4000ms polling instead of throwing when Safari blocks WebSocket construction', async () => {
    const prevWebSocket = globalThis.WebSocket;
    const pollIntervals: number[] = [];
    let refreshCount = 0;

    globalThis.WebSocket = class BlockedWebSocket {
      constructor() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      }
    } as unknown as typeof WebSocket;

    const supabase = createClient('https://example.supabase.co', 'test-anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    try {
      const handle = subscribeWorkspaceRealtime({
        supabase,
        workspaceId: 'ws-safari-test',
        onRefresh: () => {
          refreshCount += 1;
        },
        onPollIntervalChange: (ms) => {
          pollIntervals.push(ms);
        },
      });

      assert.equal(handle.isSubscribed(), false);
      assert.deepEqual(pollIntervals, [4000]);

      // Calling notify/cleanup when Realtime failed to connect must also be safe
      assert.doesNotThrow(() => handle.notify());
      assert.doesNotThrow(() => handle.cleanup());
      assert.equal(refreshCount, 0);
    } finally {
      await supabase.realtime.disconnect().catch(() => undefined);
      globalThis.WebSocket = prevWebSocket;
    }
  });

  it('ignores late CLOSED status emitted during cleanup so polling is not re-armed', () => {
    let statusCb: ((status: string) => void) | undefined;
    let broadcastCb: (() => void) | undefined;
    const pollIntervals: number[] = [];
    let refreshCount = 0;
    let sendCalls = 0;
    let removedChannel: unknown = null;

    const fakeChannel = {
      on: (_type: string, _filter: unknown, cb: () => void) => {
        broadcastCb = cb;
        return fakeChannel;
      },
      subscribe: (cb: (status: string) => void) => {
        statusCb = cb;
        return fakeChannel;
      },
      send: async () => {
        sendCalls += 1;
        return 'ok';
      },
    };

    const fakeSupabase = {
      channel: () => fakeChannel,
      removeChannel: async (ch: unknown) => {
        removedChannel = ch;
        statusCb?.('CLOSED');
        return 'ok';
      },
    };

    const handle = subscribeWorkspaceRealtime({
      supabase: fakeSupabase as never,
      workspaceId: 'ws-cleanup-test',
      onRefresh: () => {
        refreshCount += 1;
      },
      onPollIntervalChange: (ms) => {
        pollIntervals.push(ms);
      },
    });

    statusCb?.('SUBSCRIBED');
    assert.equal(handle.isSubscribed(), true);
    assert.deepEqual(pollIntervals, [60000]);

    broadcastCb?.();
    assert.equal(refreshCount, 1);

    handle.notify();
    assert.equal(sendCalls, 1);

    handle.cleanup();
    assert.equal(removedChannel, fakeChannel);
    assert.equal(handle.isSubscribed(), false);
    // Late CLOSED during removeChannel must NOT push 4000ms
    assert.deepEqual(pollIntervals, [60000]);

    // Late broadcast after cleanup must NOT trigger refresh
    broadcastCb?.();
    assert.equal(refreshCount, 1);
  });
});
