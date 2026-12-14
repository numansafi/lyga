import {
  getWorkspaceRepository,
  type AddFeedItemInput,
  type AddFeedItemResult,
  type ItemBlobKeyResult,
  type ItemBlobKeysBatchResult,
  type PairDeviceResult,
  type RemoveDeviceResult,
  type RenameDeviceResult,
  type ReplaceDeviceResult,
  type ReserveUploadResult,
  type ResolveUserWorkspaceResult,
  type SetWorkspacePlanInput,
  type UpdateFeedItemInput,
  type WorkspaceQuotaSummary,
  type WorkspaceStateSnapshot,
} from './adapters/workspace-repository.ts';
import type { DeviceRecord, FeedItemRecord, WorkspaceRecord } from './constants.ts';
import type { WorkspaceWrappedKeyRow } from './workspace-domain.ts';

export type { ResolveUserWorkspaceResult, WorkspaceWrappedKeyRow };

export async function createWorkspaceWithDevice(
  deviceLabel = 'Browser',
  userId?: string,
  clientInstanceId?: string
): Promise<{ workspace: WorkspaceRecord; device: DeviceRecord }> {
  return getWorkspaceRepository().createWorkspaceWithDevice(
    deviceLabel,
    userId,
    clientInstanceId
  );
}

export async function resolveOrAttachUserWorkspace(
  userId: string,
  deviceLabel = 'Desktop Browser',
  existingDeviceId?: string,
  clientInstanceId?: string | readonly string[]
): Promise<ResolveUserWorkspaceResult> {
  return getWorkspaceRepository().resolveOrAttachUserWorkspace(
    userId,
    deviceLabel,
    existingDeviceId,
    clientInstanceId
  );
}

export async function replaceWorkspaceDeviceForUser(
  userId: string,
  replaceDeviceId: string,
  deviceLabel = 'Desktop Browser',
  clientInstanceId?: string | readonly string[]
): Promise<ReplaceDeviceResult> {
  return getWorkspaceRepository().replaceWorkspaceDeviceForUser(
    userId,
    replaceDeviceId,
    deviceLabel,
    clientInstanceId
  );
}

export async function getWorkspaceState(
  workspaceId: string,
  deviceId: string,
  scheduleCleanup?: (fn: () => Promise<void>) => void
): Promise<WorkspaceStateSnapshot | null> {
  return getWorkspaceRepository().getWorkspaceState(workspaceId, deviceId, scheduleCleanup);
}

export async function verifyWorkspaceDevice(
  workspaceId: string,
  deviceId: string
): Promise<boolean> {
  return getWorkspaceRepository().verifyWorkspaceDevice(workspaceId, deviceId);
}

export async function getItemBlobKeyForDevice(
  workspaceId: string,
  deviceId: string,
  itemId: string
): Promise<ItemBlobKeyResult> {
  return getWorkspaceRepository().getItemBlobKeyForDevice(workspaceId, deviceId, itemId);
}

export async function getItemBlobKeysForDevice(
  workspaceId: string,
  deviceId: string,
  itemIds: readonly string[]
): Promise<ItemBlobKeysBatchResult> {
  return getWorkspaceRepository().getItemBlobKeysForDevice(workspaceId, deviceId, itemIds);
}

export async function getWorkspaceQuotaSummary(
  workspaceId: string,
  deviceId: string
): Promise<WorkspaceQuotaSummary> {
  return getWorkspaceRepository().getWorkspaceQuotaSummary(workspaceId, deviceId);
}

export async function pairDeviceByCode(
  pairCode: string,
  deviceLabel = 'Phone Browser',
  existingDeviceId?: string | readonly string[],
  clientInstanceId?: string | readonly string[]
): Promise<PairDeviceResult> {
  return getWorkspaceRepository().pairDeviceByCode(
    pairCode,
    deviceLabel,
    existingDeviceId,
    clientInstanceId
  );
}

export async function addFeedItem(input: AddFeedItemInput): Promise<AddFeedItemResult> {
  return getWorkspaceRepository().addFeedItem(input);
}

export async function removeFeedItem(
  workspaceId: string,
  deviceId: string,
  itemId: string
): Promise<boolean> {
  return getWorkspaceRepository().removeFeedItem(workspaceId, deviceId, itemId);
}

export async function removeFeedItemsBatch(
  workspaceId: string,
  deviceId: string,
  itemIds: readonly string[]
): Promise<number> {
  return getWorkspaceRepository().removeFeedItemsBatch(workspaceId, deviceId, itemIds);
}

export async function updateFeedItem(input: UpdateFeedItemInput): Promise<FeedItemRecord | null> {
  return getWorkspaceRepository().updateFeedItem(input);
}

export async function removeWorkspaceDevice(
  workspaceId: string,
  requesterDeviceId: string,
  targetDeviceId: string,
  options?: { allowLastDevice?: boolean }
): Promise<RemoveDeviceResult> {
  return getWorkspaceRepository().removeWorkspaceDevice(
    workspaceId,
    requesterDeviceId,
    targetDeviceId,
    options
  );
}

export async function renameWorkspaceDevice(
  workspaceId: string,
  requesterDeviceId: string,
  targetDeviceId: string,
  rawLabel: string
): Promise<RenameDeviceResult> {
  const label = rawLabel.trim().slice(0, 32);
  if (!label) return { ok: false, reason: 'invalid' };
  return getWorkspaceRepository().renameWorkspaceDevice(
    workspaceId,
    requesterDeviceId,
    targetDeviceId,
    label
  );
}

/** Delete all items and blobs in a workspace while keeping the workspace and paired devices. */
export async function clearWorkspaceFeed(
  workspaceId: string,
  deviceId: string
): Promise<boolean> {
  return getWorkspaceRepository().clearWorkspaceFeed(workspaceId, deviceId);
}

/** Permanently delete a workspace, all its items/blobs/devices, and optionally the Supabase Auth user. */
export async function deleteWorkspaceAndAccount(
  workspaceId: string,
  deviceId: string,
  userId?: string | null
): Promise<boolean> {
  return getWorkspaceRepository().deleteWorkspaceAndAccount(workspaceId, deviceId, userId);
}

export async function reserveUploadQuota(
  workspaceId: string,
  deviceId: string,
  blobKey: string,
  uploadId: string,
  sizeBytes: number,
  totalParts: number
): Promise<ReserveUploadResult> {
  if (sizeBytes <= 0) {
    return { ok: false, reason: 'file_too_large' };
  }
  return getWorkspaceRepository().reserveUploadQuota(
    workspaceId,
    deviceId,
    blobKey,
    uploadId,
    sizeBytes,
    totalParts
  );
}

export async function verifyUploadSession(
  workspaceId: string,
  blobKey: string,
  uploadId: string
): Promise<{ ok: true; totalParts: number; sizeBytes: number } | { ok: false }> {
  return getWorkspaceRepository().verifyUploadSession(workspaceId, blobKey, uploadId);
}

export async function releaseUploadQuota(
  workspaceId: string,
  blobKey: string
): Promise<void> {
  return getWorkspaceRepository().releaseUploadQuota(workspaceId, blobKey);
}

export async function setWorkspacePlan(
  workspaceId: string,
  input: SetWorkspacePlanInput
): Promise<boolean> {
  return getWorkspaceRepository().setWorkspacePlan(workspaceId, input);
}

export async function findWorkspaceByStripeCustomerId(
  customerId: string
): Promise<WorkspaceRecord | null> {
  return getWorkspaceRepository().findWorkspaceByStripeCustomerId(customerId);
}

export async function getWorkspaceWrappedKey(
  workspaceId: string
): Promise<WorkspaceWrappedKeyRow | null> {
  return getWorkspaceRepository().getWorkspaceWrappedKey(workspaceId);
}

export async function getWorkspaceOwnerUserId(
  workspaceId: string
): Promise<string | null | undefined> {
  return getWorkspaceRepository().getWorkspaceOwnerUserId(workspaceId);
}

export async function saveWorkspaceWrappedKey(
  workspaceId: string,
  input: WorkspaceWrappedKeyRow,
  options?: { allowRotate?: boolean }
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'fingerprint_mismatch' }> {
  return getWorkspaceRepository().saveWorkspaceWrappedKey(workspaceId, input, options);
}

/**
 * Permanently clear all encrypted workspace items/blobs and replace the wrapped master key
 * when the user has lost all recovery methods and chooses to start fresh.
 */
export async function resetWorkspaceKeyAndFeed(
  workspaceId: string,
  deviceId: string,
  input: WorkspaceWrappedKeyRow
): Promise<boolean> {
  const cleared = await clearWorkspaceFeed(workspaceId, deviceId);
  if (!cleared) return false;
  const saved = await saveWorkspaceWrappedKey(workspaceId, input, { allowRotate: true });
  return saved.ok;
}
