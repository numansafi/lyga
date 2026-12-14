import { randomBytes, randomUUID } from 'node:crypto';
import {
  FREE_MAX_DEVICES,
  FREE_MAX_STORAGE_BYTES,
  getWorkspaceLimits,
  type DeviceRecord,
  type FeedItemKind,
  type FeedItemRecord,
  type PlanName,
  type WorkspaceRecord,
} from './constants.ts';
import { PLANS } from '../pricingplan.ts';

export const MAX_CONCURRENT_MULTIPART_UPLOADS = 3;
export const RESERVATION_TTL_MS = 24 * 60 * 60 * 1000;

export interface WorkspaceWrappedKeyRow {
  wrappedWmk: string;
  salt: string;
  iv: string;
  iterations: number;
  kind: 'password' | 'passphrase';
  fingerprint: string;
}

export function generatePairCode(): string {
  return randomBytes(16).toString('hex').toUpperCase();
}

export function runBackground(
  task: () => Promise<void>,
  schedule?: (fn: () => Promise<void>) => void
): void {
  if (schedule) {
    schedule(task);
  } else {
    void task().catch(() => undefined);
  }
}

export function isExpired(item: FeedItemRecord, nowMs: number): boolean {
  return Boolean(item.expires_at && new Date(item.expires_at).getTime() <= nowMs);
}

function pickFreeColorSlot(devices: DeviceRecord[], preferred?: number | null): number {
  if (typeof preferred === 'number' && Number.isInteger(preferred) && preferred >= 0 && preferred <= 3) {
    return preferred;
  }
  const used = new Set(devices.map((d) => d.color_slot).filter((s): s is number => typeof s === 'number'));
  for (let slot = 0; slot < 4; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return devices.length % 4;
}

/** Auto-number duplicate device labels (e.g., `iPhone · Safari` -> `iPhone · Safari (2)`). */
function deduplicateDeviceLabel(
  baseLabel: string,
  existingDevices: ReadonlyArray<{ label: string }>
): string {
  const clean = baseLabel.trim().slice(0, 40) || 'Browser';
  const taken = new Set(existingDevices.map((d) => d.label.trim().toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let n = 2; n < 100; n += 1) {
    const suffix = ` (${n})`;
    const candidate = `${clean.slice(0, 40 - suffix.length)}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return clean;
}

export function normalizeClientIds(raw?: string | readonly string[]): string[] {
  const list = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  for (const item of list) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (trimmed) seen.add(trimmed);
  }
  return [...seen];
}

export function findMatchingDevice(
  devices: readonly DeviceRecord[],
  reuseId: string | readonly string[] | undefined,
  clientIds: readonly string[]
): DeviceRecord | undefined {
  for (const candidateId of normalizeClientIds(reuseId)) {
    const byId = devices.find((d) => d.id === candidateId);
    if (byId) return byId;
  }
  for (const cid of clientIds) {
    const byClient = devices.find((d) => d.client_instance_id === cid);
    if (byClient) return byClient;
  }
  return undefined;
}

/**
 * Determine whether a matched device should adopt the caller's primary `clientId`:
 * true when backfilling a legacy `null` `client_instance_id`, or refreshing a stale
 * ID after matching explicitly via `reuseId`, provided no other device owns `clientId`.
 */
export function resolveMatchedDeviceClientIdUpdate(
  matched: DeviceRecord,
  devices: readonly DeviceRecord[],
  reuseId: string | readonly string[] | undefined,
  clientId: string | undefined
): string | undefined {
  if (!clientId || matched.client_instance_id === clientId) return undefined;
  const matchedByReuseId = normalizeClientIds(reuseId).includes(matched.id);
  if (matched.client_instance_id && !matchedByReuseId) return undefined;
  if (devices.some((d) => d.id !== matched.id && d.client_instance_id === clientId)) {
    return undefined;
  }
  return clientId;
}

export function buildNewWorkspace(userId?: string, nowIso = new Date().toISOString()): WorkspaceRecord {
  return {
    id: randomUUID(),
    ...(userId ? { user_id: userId } : {}),
    pair_code: generatePairCode(),
    max_devices: FREE_MAX_DEVICES,
    storage_limit_bytes: FREE_MAX_STORAGE_BYTES,
    created_at: nowIso,
  };
}

export function buildNewDevice(input: {
  workspaceId: string;
  label: string;
  existingDevices: DeviceRecord[];
  clientInstanceId?: string;
  preferredColorSlot?: number | null;
  nowIso?: string;
}): DeviceRecord {
  const now = input.nowIso ?? new Date().toISOString();
  return {
    id: randomUUID(),
    workspace_id: input.workspaceId,
    label: deduplicateDeviceLabel(input.label, input.existingDevices),
    ...(input.clientInstanceId ? { client_instance_id: input.clientInstanceId } : {}),
    color_slot: pickFreeColorSlot(input.existingDevices, input.preferredColorSlot),
    created_at: now,
    last_seen_at: now,
  };
}

export function checkQuotaAndBuildItem(input: {
  workspace: WorkspaceRecord;
  usedBytes: number;
  kind: FeedItemKind;
  encryptedMeta: string;
  encryptedBody: string | null;
  blobKey: string | null;
  sizeBytes: number;
  chunkCount: number;
  now?: Date;
}): { ok: true; item: FeedItemRecord } | { ok: false; reason: 'file_too_large' | 'storage_full' } {
  const now = input.now ?? new Date();
  const isFileLike = input.kind === 'media' || input.kind === 'file';
  const limits = getWorkspaceLimits(input.workspace);
  if (input.sizeBytes > limits.maxFileBytes) {
    return { ok: false, reason: 'file_too_large' };
  }
  if (input.usedBytes + input.sizeBytes > input.workspace.storage_limit_bytes) {
    return { ok: false, reason: 'storage_full' };
  }

  const expiresAt =
    isFileLike && limits.expiryDays !== null
      ? new Date(now.getTime() + limits.expiryDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  return {
    ok: true,
    item: {
      id: randomUUID(),
      workspace_id: input.workspace.id,
      kind: input.kind,
      encrypted_meta: input.encryptedMeta,
      encrypted_body: input.encryptedBody,
      blob_key: input.blobKey,
      size_bytes: input.sizeBytes,
      chunk_count: input.chunkCount,
      expires_at: expiresAt,
      created_at: now.toISOString(),
    },
  };
}

export function buildPlanPatch(input: {
  plan: PlanName;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
}): Partial<WorkspaceRecord> {
  const tier = input.plan === 'pro' ? PLANS.pro : PLANS.free;
  return {
    plan: input.plan,
    max_devices: tier.maxDevices,
    storage_limit_bytes: tier.maxStorageBytes,
    ...(input.stripeCustomerId !== undefined
      ? { stripe_customer_id: input.stripeCustomerId }
      : {}),
    ...(input.stripeSubscriptionId !== undefined
      ? { stripe_subscription_id: input.stripeSubscriptionId }
      : {}),
    ...(input.subscriptionStatus !== undefined
      ? { subscription_status: input.subscriptionStatus }
      : {}),
    ...(input.currentPeriodEnd !== undefined
      ? { current_period_end: input.currentPeriodEnd }
      : {}),
  };
}

export function buildWrappedKeyPatch(input: WorkspaceWrappedKeyRow): Partial<WorkspaceRecord> {
  return {
    wrapped_wmk: input.wrappedWmk,
    wmk_salt: input.salt,
    wmk_iv: input.iv,
    wmk_kdf_iterations: input.iterations,
    wmk_wrap_kind: input.kind,
    wmk_fingerprint: input.fingerprint,
  };
}

export function parseWrappedKeyRow(row: Partial<WorkspaceRecord> | null | undefined): WorkspaceWrappedKeyRow | null {
  if (!row?.wrapped_wmk || !row.wmk_salt || !row.wmk_iv || !row.wmk_kdf_iterations) {
    return null;
  }
  return {
    wrappedWmk: row.wrapped_wmk,
    salt: row.wmk_salt,
    iv: row.wmk_iv,
    iterations: row.wmk_kdf_iterations,
    kind: row.wmk_wrap_kind === 'passphrase' ? 'passphrase' : 'password',
    fingerprint: row.wmk_fingerprint ?? '',
  };
}
