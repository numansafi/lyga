import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import type { FeedItemRecord } from './constants.ts';
import {
  buildWorkspaceBroadcastPayload,
  MAX_BROADCAST_ITEM_BYTES,
  parseWorkspaceBroadcastEvent,
  REALTIME_CONNECTED_POLL_MS,
  REALTIME_DISCONNECTED_POLL_MS,
  subscribeWorkspaceRealtime,
  type WorkspaceBroadcastEvent,
  type WorkspaceRealtimeStatus,
} from './workspace-realtime.ts';

function makeItem(overrides: Partial<FeedItemRecord> = {}): FeedItemRecord {
  return {
    id: 'item-1',
    workspace_id: 'ws-1',
    kind: 'text',
    encrypted_meta: 'enc-meta',
    encrypted_body: 'enc-body',
    blob_key: null,
    size_bytes: 0,
    chunk_count: 0,
    expires_at: null,
    created_at: '2026-12-06T12:00:00.000Z',
    ...overrides,
  };
}

describe('mvp workspace-realtime', () => {
  it('falls back to disconnected polling instead of throwing when Safari blocks WebSocket construction', async () => {
    const prevWebSocket = globalThis.WebSocket;
    const pollIntervals: number[] = [];
    const statuses: WorkspaceRealtimeStatus[] = [];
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
        onStatusChange: (status) => {
          statuses.push(status);
        },
      });

      assert.equal(handle.isSubscribed(), false);
      assert.deepEqual(pollIntervals, [REALTIME_DISCONNECTED_POLL_MS]);
      assert.deepEqual(statuses, ['connecting', 'disconnected']);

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
    assert.deepEqual(pollIntervals, [REALTIME_CONNECTED_POLL_MS]);

    broadcastCb?.();
    assert.equal(refreshCount, 1);

    handle.notify();
    assert.equal(sendCalls, 1);

    handle.cleanup();
    assert.equal(removedChannel, fakeChannel);
    assert.equal(handle.isSubscribed(), false);
    // Late CLOSED during removeChannel must NOT push disconnected poll interval
    assert.deepEqual(pollIntervals, [REALTIME_CONNECTED_POLL_MS]);

    // Late broadcast after cleanup must NOT trigger refresh
    broadcastCb?.();
    assert.equal(refreshCount, 1);
  });

  it('builds and parses delete/upsert deltas and degrades oversized or malformed payloads to refresh', () => {
    const approvalPayload = buildWorkspaceBroadcastPayload({ op: 'approval' });
    assert.equal(approvalPayload.op, 'approval');
    assert.deepEqual(parseWorkspaceBroadcastEvent({ payload: approvalPayload }), approvalPayload);

    const dropLinksPayload = buildWorkspaceBroadcastPayload({ op: 'drop_links' });
    assert.equal(dropLinksPayload.op, 'drop_links');
    assert.deepEqual(parseWorkspaceBroadcastEvent({ payload: dropLinksPayload }), dropLinksPayload);

    const deletePayload = buildWorkspaceBroadcastPayload({
      op: 'delete',
      ids: ['id-1', 'id-2'],
    });
    assert.equal(deletePayload.op, 'delete');
    assert.deepEqual(parseWorkspaceBroadcastEvent({ payload: deletePayload }), deletePayload);

    const smallItem = makeItem({ id: 'id-small' });
    const upsertPayload = buildWorkspaceBroadcastPayload({ op: 'upsert', item: smallItem });
    assert.equal(upsertPayload.op, 'upsert');
    assert.deepEqual(parseWorkspaceBroadcastEvent({ payload: upsertPayload }), upsertPayload);

    const largeItem = makeItem({
      id: 'id-large',
      encrypted_body: 'x'.repeat(MAX_BROADCAST_ITEM_BYTES + 100),
    });
    const downgraded = buildWorkspaceBroadcastPayload({ op: 'upsert', item: largeItem });
    assert.equal(downgraded.op, 'refresh');

    const emptyDelete = buildWorkspaceBroadcastPayload({ op: 'delete', ids: [] });
    assert.equal(emptyDelete.op, 'refresh');

    const oversizedDelete = buildWorkspaceBroadcastPayload({
      op: 'delete',
      ids: Array.from({ length: 201 }, (_, i) => `id-${i}`),
    });
    assert.equal(oversizedDelete.op, 'refresh');

    assert.equal(parseWorkspaceBroadcastEvent(null).op, 'refresh');
    assert.equal(parseWorkspaceBroadcastEvent({ payload: { op: 'delete', ids: [] } }).op, 'refresh');
    assert.equal(
      parseWorkspaceBroadcastEvent({
        payload: { op: 'delete', ids: Array.from({ length: 201 }, (_, i) => `id-${i}`) },
      }).op,
      'refresh'
    );
    assert.equal(
      parseWorkspaceBroadcastEvent({ payload: { op: 'upsert', item: { id: 'missing-fields' } } }).op,
      'refresh'
    );
    assert.equal(
      parseWorkspaceBroadcastEvent({
        payload: {
          op: 'upsert',
          item: makeItem({ kind: 'invalid' as FeedItemRecord['kind'] }),
        },
      }).op,
      'refresh'
    );
    assert.equal(
      parseWorkspaceBroadcastEvent({
        payload: {
          op: 'upsert',
          item: { ...makeItem(), encrypted_body: 123 },
        },
      }).op,
      'refresh'
    );
  });

  it('triggers immediate refresh catch-up when Realtime reconnects after a disconnect', () => {
    let statusCb: ((status: string) => void) | undefined;
    let broadcastCb: ((msg: unknown) => void) | undefined;
    const pollIntervals: number[] = [];
    const events: Array<WorkspaceBroadcastEvent | undefined> = [];
    const sentPayloads: unknown[] = [];

    const fakeChannel = {
      on: (_type: string, _filter: unknown, cb: (msg: unknown) => void) => {
        broadcastCb = cb;
        return fakeChannel;
      },
      subscribe: (cb: (status: string) => void) => {
        statusCb = cb;
        return fakeChannel;
      },
      send: async (msg: unknown) => {
        sentPayloads.push(msg);
        return 'ok';
      },
    };

    const fakeSupabase = {
      channel: () => fakeChannel,
      removeChannel: async () => 'ok',
    };

    const handle = subscribeWorkspaceRealtime({
      supabase: fakeSupabase as never,
      workspaceId: 'ws-reconnect-test',
      onRefresh: (ev) => {
        events.push(ev);
      },
      onPollIntervalChange: (ms) => {
        pollIntervals.push(ms);
      },
    });

    // Initial subscribe should not force an extra catch-up refresh
    statusCb?.('SUBSCRIBED');
    assert.equal(events.length, 0);
    assert.deepEqual(pollIntervals, [REALTIME_CONNECTED_POLL_MS]);

    // Disconnect tightens poll interval
    statusCb?.('CHANNEL_ERROR');
    assert.equal(handle.isSubscribed(), false);
    assert.deepEqual(pollIntervals, [REALTIME_CONNECTED_POLL_MS, REALTIME_DISCONNECTED_POLL_MS]);

    // Reconnect restores connected polling AND triggers immediate catch-up refresh
    statusCb?.('SUBSCRIBED');
    assert.equal(handle.isSubscribed(), true);
    assert.deepEqual(pollIntervals, [
      REALTIME_CONNECTED_POLL_MS,
      REALTIME_DISCONNECTED_POLL_MS,
      REALTIME_CONNECTED_POLL_MS,
    ]);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.op, 'refresh');

    // Typed delete broadcast passes through parsed delta
    broadcastCb?.({ payload: { ts: 1234, op: 'delete', ids: ['a', 'b'] } });
    assert.equal(events.length, 2);
    assert.deepEqual(events[1], { ts: 1234, op: 'delete', ids: ['a', 'b'] });

    // Outbound typed notify sends structured delete and upsert payloads
    handle.notify({ op: 'delete', ids: ['z'] });
    handle.notify({ op: 'upsert', item: makeItem({ id: 'u-1' }) });
    assert.equal(sentPayloads.length, 2);
    const sentDelete = sentPayloads[0] as { payload?: { op?: string; ids?: string[] } };
    assert.equal(sentDelete.payload?.op, 'delete');
    assert.deepEqual(sentDelete.payload?.ids, ['z']);
    const sentUpsert = sentPayloads[1] as { payload?: { op?: string; item?: { id?: string } } };
    assert.equal(sentUpsert.payload?.op, 'upsert');
    assert.equal(sentUpsert.payload?.item?.id, 'u-1');

    handle.cleanup();
  });

  it('invokes onSubscribed when channel reaches SUBSCRIBED so newly paired devices can notify peers', () => {
    let statusCb: ((status: string) => void) | undefined;
    let subscribedCount = 0;

    const fakeChannel = {
      on: () => fakeChannel,
      subscribe: (cb: (status: string) => void) => {
        statusCb = cb;
        return fakeChannel;
      },
      send: async () => 'ok',
    };

    const fakeSupabase = {
      channel: () => fakeChannel,
      removeChannel: async () => 'ok',
    };

    const handle = subscribeWorkspaceRealtime({
      supabase: fakeSupabase as never,
      workspaceId: 'ws-pair-notify',
      onRefresh: () => {},
      onPollIntervalChange: () => {},
      onSubscribed: () => {
        subscribedCount += 1;
      },
    });

    assert.equal(subscribedCount, 0);
    statusCb?.('SUBSCRIBED');
    assert.equal(subscribedCount, 1);

    handle.cleanup();
  });

  it('reports unavailable status and sets disconnected poll interval when Supabase browser client is null', () => {
    const statuses: WorkspaceRealtimeStatus[] = [];
    const pollIntervals: number[] = [];
    const handle = subscribeWorkspaceRealtime({
      supabase: null,
      workspaceId: 'ws-local-mode',
      onRefresh: () => {},
      onPollIntervalChange: (ms) => {
        pollIntervals.push(ms);
      },
      onStatusChange: (status) => {
        statuses.push(status);
      },
    });
    assert.equal(handle.isSubscribed(), false);
    assert.deepEqual(statuses, ['unavailable']);
    assert.deepEqual(pollIntervals, [REALTIME_DISCONNECTED_POLL_MS]);
    handle.cleanup();
  });
});
