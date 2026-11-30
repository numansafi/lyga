import { describe, it } from 'node:test';
import { publishWorkspaceEvent, subscribeWorkspaceEvents } from './events.ts';

// SSE transport removed — publishWorkspaceEvent is now a no-op.
// subscribeWorkspaceEvents API is preserved for the future; verify it at least
// registers and unregisters without throwing.
describe('mvp events pub/sub', () => {
  it('subscribeWorkspaceEvents registers and cleans up without throwing', () => {
    const unsub = subscribeWorkspaceEvents('ws-a', () => {});
    // publishWorkspaceEvent is a no-op — calling it must not throw
    publishWorkspaceEvent('ws-a');
    publishWorkspaceEvent('ws-b');
    unsub();
    // calling unsub twice must not throw
    unsub();
  });
});
