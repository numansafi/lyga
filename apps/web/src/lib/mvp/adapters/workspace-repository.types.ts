import type {
  DeviceRecord,
  FeedItemKind,
  FeedItemRecord,
  PlanName,
  WorkspaceRecord,
} from '../constants.ts';
import type { WorkspaceWrappedKeyRow } from '../workspace-domain.ts';

export interface WorkspaceStateSnapshot {
  workspace: WorkspaceRecord;
  devices: DeviceRecord[];
  items: FeedItemRecord[];
  usedBytes: number;
}

export type ResolveUserWorkspaceResult =
  | ({
      ok: true;
      deviceId: string;
      clientInstanceId?: string;
    } & WorkspaceStateSnapshot)
  | {
      ok: false;
      reason: 'device_limit';
      workspace: WorkspaceRecord;
      devices: DeviceRecord[];
    };

export type ReplaceDeviceResult =
  | {
      ok: true;
      workspace: WorkspaceRecord;
      devices: DeviceRecord[];
      deviceId: string;
      clientInstanceId?: string;
    }
  | { ok: false; reason: 'not_found' };

export type PairDeviceResult =
  | { ok: true; workspace: WorkspaceRecord; device: DeviceRecord }
  | { ok: false; reason: 'not_found' | 'device_limit' };

export type AddFeedItemInput = {
  workspaceId: string;
  deviceId: string;
  kind: FeedItemKind;
  encryptedMeta: string;
  encryptedBody: string | null;
  blobKey: string | null;
  sizeBytes: number;
  chunkCount: number;
};

export type AddFeedItemResult =
  | { ok: true; item: FeedItemRecord }
  | { ok: false; reason: 'unauthorized' | 'file_too_large' | 'storage_full' };

export type UpdateFeedItemInput = {
  workspaceId: string;
  deviceId: string;
  itemId: string;
  kind: FeedItemKind;
  encryptedMeta: string;
  encryptedBody: string | null;
};

export type RemoveDeviceResult =
  | { ok: true; pairCode?: string }
  | { ok: false; reason: 'unauthorized' | 'not_found' | 'last_device' };

export type RenameDeviceResult =
  | { ok: true; label: string }
  | { ok: false; reason: 'unauthorized' | 'not_found' | 'invalid' };

export type ReserveUploadResult =
  | { ok: true }
  | { ok: false; reason: 'unauthorized' | 'file_too_large' | 'storage_full' | 'too_many_uploads' };

export type WorkspaceQuotaSummary =
  | {
      ok: true;
      workspace: Pick<WorkspaceRecord, 'id' | 'plan' | 'storage_limit_bytes' | 'max_devices'>;
      usedBytes: number;
    }
  | { ok: false; reason: 'unauthorized' };

export type ItemBlobKeyResult =
  | { ok: true; blobKey: string }
  | { ok: false; reason: 'unauthorized' | 'not_found' };

export type ItemBlobKeysBatchResult =
  | { ok: true; blobKeys: Record<string, string> }
  | { ok: false; reason: 'unauthorized' };

export interface SetWorkspacePlanInput {
  plan: PlanName;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
}

export interface WorkspaceRepository {
  createWorkspaceWithDevice(
    deviceLabel: string,
    userId?: string,
    clientInstanceId?: string
  ): Promise<{ workspace: WorkspaceRecord; device: DeviceRecord }>;
  resolveOrAttachUserWorkspace(
    userId: string,
    deviceLabel: string,
    existingDeviceId?: string,
    clientInstanceId?: string | readonly string[]
  ): Promise<ResolveUserWorkspaceResult>;
  replaceWorkspaceDeviceForUser(
    userId: string,
    replaceDeviceId: string,
    deviceLabel: string,
    clientInstanceId?: string | readonly string[]
  ): Promise<ReplaceDeviceResult>;
  getWorkspaceState(
    workspaceId: string,
    deviceId: string,
    scheduleCleanup?: (fn: () => Promise<void>) => void
  ): Promise<WorkspaceStateSnapshot | null>;
  verifyWorkspaceDevice(workspaceId: string, deviceId: string): Promise<boolean>;
  getItemBlobKeyForDevice(
    workspaceId: string,
    deviceId: string,
    itemId: string
  ): Promise<ItemBlobKeyResult>;
  getItemBlobKeysForDevice(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<ItemBlobKeysBatchResult>;
  getWorkspaceQuotaSummary(workspaceId: string, deviceId: string): Promise<WorkspaceQuotaSummary>;
  pairDeviceByCode(
    pairCode: string,
    deviceLabel: string,
    existingDeviceId?: string | readonly string[],
    clientInstanceId?: string | readonly string[]
  ): Promise<PairDeviceResult>;
  addFeedItem(input: AddFeedItemInput): Promise<AddFeedItemResult>;
  removeFeedItem(workspaceId: string, deviceId: string, itemId: string): Promise<boolean>;
  removeFeedItemsBatch(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<number>;
  updateFeedItem(input: UpdateFeedItemInput): Promise<FeedItemRecord | null>;
  removeWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    options?: { allowLastDevice?: boolean }
  ): Promise<RemoveDeviceResult>;
  renameWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    label: string
  ): Promise<RenameDeviceResult>;
  clearWorkspaceFeed(workspaceId: string, deviceId: string): Promise<boolean>;
  deleteWorkspaceAndAccount(
    workspaceId: string,
    deviceId: string,
    userId?: string | null
  ): Promise<boolean>;
  reserveUploadQuota(
    workspaceId: string,
    deviceId: string,
    blobKey: string,
    uploadId: string,
    sizeBytes: number,
    totalParts: number
  ): Promise<ReserveUploadResult>;
  verifyUploadSession(
    workspaceId: string,
    blobKey: string,
    uploadId: string
  ): Promise<{ ok: true; totalParts: number; sizeBytes: number } | { ok: false }>;
  releaseUploadQuota(workspaceId: string, blobKey: string): Promise<void>;
  setWorkspacePlan(workspaceId: string, input: SetWorkspacePlanInput): Promise<boolean>;
  findWorkspaceByStripeCustomerId(customerId: string): Promise<WorkspaceRecord | null>;
  getWorkspaceWrappedKey(workspaceId: string): Promise<WorkspaceWrappedKeyRow | null>;
  getWorkspaceOwnerUserId(workspaceId: string): Promise<string | null | undefined>;
  saveWorkspaceWrappedKey(
    workspaceId: string,
    input: WorkspaceWrappedKeyRow,
    options?: { allowRotate?: boolean }
  ): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'fingerprint_mismatch' }>;
}
