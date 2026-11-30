// SSE transport removed — Supabase Realtime + poll cover all push needs.
// publishWorkspaceEvent is kept as a no-op so server-side call sites need no changes.
// subscribeWorkspaceEvents is kept so the events.test.ts contract still compiles.

type Listener = (event: { type: 'refresh'; workspaceId: string; ts: number }) => void;

const listeners = new Map<string, Set<Listener>>();

/** @deprecated SSE removed. Subscribe via Supabase Realtime instead. */
export function subscribeWorkspaceEvents(workspaceId: string, listener: Listener): () => void {
  let set = listeners.get(workspaceId);
  if (!set) {
    set = new Set();
    listeners.set(workspaceId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listeners.delete(workspaceId);
    }
  };
}

/** No-op: previously triggered SSE push; now a no-op since SSE was removed. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function publishWorkspaceEvent(_workspaceId: string): void {
  // intentional no-op
}
