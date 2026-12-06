import { PLANS } from '../pricingplan.ts';

export const FREE_MAX_FILE_BYTES = PLANS.free.maxFileBytes;
export const FREE_MAX_STORAGE_BYTES = PLANS.free.maxStorageBytes;
export const FREE_MAX_DEVICES = PLANS.free.maxDevices;
export const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB chunks (format v1)
export const MULTIPART_PART_PLAIN_BYTES = 16 * 1024 * 1024; // 16 MiB per frame/part (format v2)
export const MULTIPART_FRAME_OVERHEAD_BYTES = 4 + 12 + 16; // 4B len + 12B IV + 16B GCM tag
export const MULTIPART_PART_WIRE_BYTES = MULTIPART_PART_PLAIN_BYTES + MULTIPART_FRAME_OVERHEAD_BYTES;
export const MULTIPART_THRESHOLD_BYTES = MULTIPART_PART_PLAIN_BYTES;

/** Exact wire byte length produced by `encryptFileChunked` for a given plaintext size. */
export function computeSinglePartEncryptedBytes(plainBytes: number): number {
  const chunks = Math.max(1, Math.ceil(plainBytes / CHUNK_SIZE_BYTES));
  return plainBytes + chunks * MULTIPART_FRAME_OVERHEAD_BYTES;
}

/** Exact wire byte length produced by `encryptFileFrameV2` for a 1-based multipart part. */
export function computeMultipartPartEncryptedBytes(
  totalPlainBytes: number,
  partNumber: number
): number {
  const start = (partNumber - 1) * MULTIPART_PART_PLAIN_BYTES;
  const end = Math.min(totalPlainBytes, start + MULTIPART_PART_PLAIN_BYTES);
  return Math.max(0, end - start) + MULTIPART_FRAME_OVERHEAD_BYTES;
}

export type FeedItemKind = 'text' | 'link' | 'code' | 'media' | 'file';
export type PlanName = 'free' | 'pro';

export interface WorkspaceRecord {
  id: string;
  user_id?: string | null;
  pair_code: string;
  plan?: PlanName;
  max_devices: number;
  storage_limit_bytes: number;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
  subscription_status?: string | null;
  current_period_end?: string | null;
  wrapped_wmk?: string | null;
  wmk_salt?: string | null;
  wmk_iv?: string | null;
  wmk_kdf_iterations?: number | null;
  wmk_wrap_kind?: 'password' | 'passphrase' | null;
  wmk_fingerprint?: string | null;
  hasWrappedKey?: boolean;
  wmkWrapKind?: 'password' | 'passphrase' | null;
  created_at: string;
}

export function getWorkspaceLimits(
  workspace?: Pick<WorkspaceRecord, 'plan' | 'storage_limit_bytes' | 'max_devices'> | null
) {
  const isPro = workspace?.plan === 'pro';
  const tier = isPro ? PLANS.pro : PLANS.free;
  return {
    plan: (isPro ? 'pro' : 'free') as PlanName,
    maxFileBytes: tier.maxFileBytes,
    maxStorageBytes: workspace?.storage_limit_bytes ?? tier.maxStorageBytes,
    maxDevices: workspace?.max_devices ?? tier.maxDevices,
    expiryDays: tier.expiryDays,
  };
}

export const DEVICE_PEER_COLORS = ['#7dd3fc', '#c4b5fd', '#fcd34d', '#fda4af'] as const;

export function resolveDeviceColorSlot(
  colorSlot: number | null | undefined,
  fallbackKey: string
): 0 | 1 | 2 | 3 {
  if (typeof colorSlot === 'number' && Number.isInteger(colorSlot) && colorSlot >= 0 && colorSlot <= 3) {
    return colorSlot as 0 | 1 | 2 | 3;
  }
  let hash = 0;
  for (let i = 0; i < fallbackKey.length; i += 1) {
    hash = (hash * 31 + fallbackKey.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 4) as 0 | 1 | 2 | 3;
}

export interface DeviceRecord {
  id: string;
  workspace_id: string;
  label: string;
  client_instance_id?: string | null;
  color_slot?: number | null;
  created_at: string;
  last_seen_at: string;
}

export interface FeedItemRecord {
  id: string;
  workspace_id: string;
  kind: FeedItemKind;
  encrypted_meta: string;
  encrypted_body: string | null;
  blob_key: string | null;
  size_bytes: number;
  chunk_count: number;
  expires_at: string | null;
  created_at: string;
}

export type DropLinkExpiry = '1h' | '24h' | '7d' | 'never';

export type DropLinkExpiryInput = DropLinkExpiry | { customSeconds: number };

export type DropLinkKind = FeedItemKind | 'album';

export const MIN_DROP_CUSTOM_SECONDS = 60;
export const MAX_DROP_CUSTOM_SECONDS = 365 * 24 * 60 * 60;

export interface DropLinkItemRecord {
  drop_link_id: string;
  item_id: string;
  position: number;
  blob_key: string | null;
  owns_blob: boolean;
  format_version: 0 | 1 | 2;
  chunk_count: number;
  size_bytes: number;
}

export interface DropLinkItemPublicInfo {
  index: number;
  formatVersion: 0 | 1 | 2;
  sizeBytes: number;
  chunkCount: number;
  hasBlob: boolean;
}

export interface DropLinkRecord {
  id: string;
  workspace_id: string;
  item_id: string | null;
  token: string;
  kind: DropLinkKind;
  format_version: 0 | 1 | 2;
  encrypted_meta: string;
  encrypted_body: string | null;
  blob_key: string | null;
  owns_blob: boolean;
  size_bytes: number;
  chunk_count: number;
  download_count: number;
  max_downloads?: number | null;
  passcode_wrapped_key?: string | null;
  album_manifest?: string | null;
  item_count?: number;
  items?: DropLinkItemRecord[];
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface DropLinkSummary {
  id: string;
  itemId: string | null;
  itemIds?: string[];
  token: string;
  kind: DropLinkKind;
  formatVersion: 0 | 1 | 2;
  encryptedMeta: string;
  sizeBytes: number;
  downloadCount: number;
  maxDownloads?: number | null;
  hasPasscode?: boolean;
  itemCount?: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface DropLinkPublicPayload {
  token: string;
  kind: DropLinkKind;
  formatVersion: 0 | 1 | 2;
  encryptedMeta: string;
  encryptedBody: string | null;
  sizeBytes: number;
  chunkCount: number;
  expiresAt: string | null;
  downloadCount: number;
  maxDownloads: number | null;
  hasPasscode: boolean;
  passcodeWrappedKey: string | null;
  itemCount: number;
  isAlbum: boolean;
  albumManifest: string | null;
  items?: DropLinkItemPublicInfo[];
}
