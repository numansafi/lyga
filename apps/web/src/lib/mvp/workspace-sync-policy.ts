export const WORKSPACE_LOAD_ERROR_MESSAGE = 'Unable to load workspace. Refresh to try again.';
export const WORKSPACE_HTTP_ERROR_MESSAGE = 'Unable to load workspace.';
export const BACKGROUND_SYNC_FAILURE_THRESHOLD = 3;

export interface WorkspaceSyncErrorContext {
  hasLoadedWorkspace: boolean;
  isBackground: boolean;
  consecutiveFailures: number;
  error?: unknown;
}

/**
 * Decides whether a workspace sync failure should surface a blocking error toast.
 * Suppresses transient background sync failures (e.g., iOS Safari aborting fetch
 * when dismissing a native download/share sheet) once the workspace is loaded.
 */
export function shouldSurfaceWorkspaceSyncError({
  hasLoadedWorkspace,
  isBackground,
  consecutiveFailures,
  error,
}: WorkspaceSyncErrorContext): boolean {
  if (!hasLoadedWorkspace || !isBackground) {
    return true;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }
  return consecutiveFailures >= BACKGROUND_SYNC_FAILURE_THRESHOLD;
}

/**
 * Clears any previous workspace-load error on a successful sync without
 * overwriting unrelated action errors (e.g., clipboard or decryption failures).
 */
export function clearWorkspaceSyncError(prev: string | null): string | null {
  if (prev === WORKSPACE_LOAD_ERROR_MESSAGE || prev === WORKSPACE_HTTP_ERROR_MESSAGE) {
    return null;
  }
  return prev;
}

export interface BackgroundSyncCommitContext {
  isBackground: boolean;
  syncStartedEpoch: number;
  currentMutationEpoch: number;
}

/**
 * Prevents an older background poll from overwriting optimistic local mutations
 * (e.g. a newly sent message or edit) that occurred while the poll was in flight.
 */
export function shouldCommitBackgroundSync({
  isBackground,
  syncStartedEpoch,
  currentMutationEpoch,
}: BackgroundSyncCommitContext): boolean {
  if (!isBackground) return true;
  return syncStartedEpoch === currentMutationEpoch;
}
