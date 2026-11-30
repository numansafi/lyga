// SSE transport removed — Supabase Realtime + poll cover all push needs.
// publishWorkspaceEvent is kept as a no-op so server-side call sites need no changes.

/** No-op: previously triggered SSE push; now a no-op since SSE was removed. */
export function publishWorkspaceEvent(_workspaceId: string): void {
  // intentional no-op
}
