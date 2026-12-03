import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearWorkspaceSyncError,
  shouldCommitBackgroundSync,
  shouldSurfaceWorkspaceSyncError,
  WORKSPACE_HTTP_ERROR_MESSAGE,
  WORKSPACE_LOAD_ERROR_MESSAGE,
} from './workspace-sync-policy.ts';

describe('mvp workspace-sync-policy', () => {
  it('always surfaces errors before the workspace has loaded', () => {
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: false,
        isBackground: false,
        consecutiveFailures: 1,
        error: new TypeError('Load failed'),
      }),
      true
    );
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: false,
        isBackground: true,
        consecutiveFailures: 1,
        error: new TypeError('Load failed'),
      }),
      true
    );
  });

  it('always surfaces errors for explicit non-background reloads', () => {
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: true,
        isBackground: false,
        consecutiveFailures: 1,
        error: new TypeError('Load failed'),
      }),
      true
    );
  });

  it('suppresses transient background sync failures after workspace is loaded (e.g. iOS Safari download sheet dismiss)', () => {
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: true,
        isBackground: true,
        consecutiveFailures: 1,
        error: new TypeError('Load failed'),
      }),
      false
    );
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: true,
        isBackground: true,
        consecutiveFailures: 2,
        error: new TypeError('Load failed'),
      }),
      false
    );
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: true,
        isBackground: true,
        consecutiveFailures: 3,
        error: new TypeError('Load failed'),
      }),
      true
    );
  });

  it('never surfaces AbortError on background sync even after repeated aborts', () => {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    assert.equal(
      shouldSurfaceWorkspaceSyncError({
        hasLoadedWorkspace: true,
        isBackground: true,
        consecutiveFailures: 5,
        error: abortErr,
      }),
      false
    );
  });

  it('clears only workspace-load errors on successful sync without clobbering unrelated errors', () => {
    assert.equal(clearWorkspaceSyncError(WORKSPACE_LOAD_ERROR_MESSAGE), null);
    assert.equal(clearWorkspaceSyncError(WORKSPACE_HTTP_ERROR_MESSAGE), null);
    assert.equal(
      clearWorkspaceSyncError('Failed to decrypt downloaded file.'),
      'Failed to decrypt downloaded file.'
    );
    assert.equal(clearWorkspaceSyncError(null), null);
  });

  it('rejects stale background sync when a local mutation happened while fetch was in flight', () => {
    assert.equal(
      shouldCommitBackgroundSync({
        isBackground: true,
        syncStartedEpoch: 3,
        currentMutationEpoch: 4,
      }),
      false
    );
    assert.equal(
      shouldCommitBackgroundSync({
        isBackground: true,
        syncStartedEpoch: 4,
        currentMutationEpoch: 4,
      }),
      true
    );
    assert.equal(
      shouldCommitBackgroundSync({
        isBackground: false,
        syncStartedEpoch: 3,
        currentMutationEpoch: 4,
      }),
      true
    );
  });
});
