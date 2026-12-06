import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyRemoteDeleteIds,
  applyRemoteUpsertItem,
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

  it('applies remote delete IDs without altering order or unrelated items', () => {
    const items = [
      { raw: { id: '3', workspace_id: 'ws-1', created_at: '2026-12-06T12:03:00Z' }, v: 3 },
      { raw: { id: '2', workspace_id: 'ws-1', created_at: '2026-12-06T12:02:00Z' }, v: 2 },
      { raw: { id: '1', workspace_id: 'ws-1', created_at: '2026-12-06T12:01:00Z' }, v: 1 },
    ];

    assert.equal(applyRemoteDeleteIds(items, ['missing']), items);
    assert.deepEqual(
      applyRemoteDeleteIds(items, ['2']).map((it) => it.raw.id),
      ['3', '1']
    );
    assert.deepEqual(
      applyRemoteDeleteIds(items, ['1', '3']).map((it) => it.raw.id),
      ['2']
    );
  });

  it('applies remote upsert deltas (insert, in-place edit, wrong-workspace guard)', () => {
    const items = [
      { raw: { id: '3', workspace_id: 'ws-1', created_at: '2026-12-06T12:03:00Z' }, label: 'three' },
      { raw: { id: '1', workspace_id: 'ws-1', created_at: '2026-12-06T12:01:00Z' }, label: 'one' },
    ];

    // Empty or wrong workspace is ignored
    assert.equal(
      applyRemoteUpsertItem(
        items,
        { raw: { id: '4', workspace_id: 'ws-1', created_at: '2026-12-06T12:04:00Z' }, label: 'empty' },
        ''
      ),
      items
    );
    const wrongWs = applyRemoteUpsertItem(
      items,
      { raw: { id: '4', workspace_id: 'ws-other', created_at: '2026-12-06T12:04:00Z' }, label: 'other' },
      'ws-1'
    );
    assert.equal(wrongWs, items);

    // Insert keeps descending created_at order
    const inserted = applyRemoteUpsertItem(
      items,
      { raw: { id: '2', workspace_id: 'ws-1', created_at: '2026-12-06T12:02:00Z' }, label: 'two' },
      'ws-1'
    );
    assert.deepEqual(
      inserted.map((it) => it.raw.id),
      ['3', '2', '1']
    );

    // In-place edit updates existing item
    const edited = applyRemoteUpsertItem(
      inserted,
      { raw: { id: '2', workspace_id: 'ws-1', created_at: '2026-12-06T12:02:00Z' }, label: 'two-edited' },
      'ws-1'
    );
    assert.equal(edited.find((it) => it.raw.id === '2')?.label, 'two-edited');
    assert.equal(edited.length, 3);
  });
});
