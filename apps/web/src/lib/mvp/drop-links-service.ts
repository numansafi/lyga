import { NextResponse } from 'next/server.js';
import { mapStoreError, type SessionPayload } from './api-context.ts';
import { deleteBlob, deleteBlobsBatch } from './blob-store.ts';
import {
  MAX_DROP_CUSTOM_SECONDS,
  MIN_DROP_CUSTOM_SECONDS,
  type DropLinkExpiry,
  type DropLinkExpiryInput,
} from './constants.ts';
import {
  countActiveWorkspaceDropLinks,
  createDropLink,
  listWorkspaceDropLinks,
  revokeDropLinkWithBlobs,
  updateDropLinkExpiry,
  type DropLinkItemCreateInput,
} from './drop-link-store.ts';
import {
  evaluateDropExpiryPolicy,
  evaluateDropPolicy,
  isProRequiredPolicyReason,
  MAX_DROP_ALBUM_ITEMS,
  type DropPolicyFailureReason,
} from './drop-policy.ts';
import {
  getWorkspaceQuotaSummary,
  getWorkspaceState,
  verifyWorkspaceDevice,
} from './workspace-store.ts';

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const;
const DROP_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,64}$/;
const VALID_EXPIRIES = new Set<DropLinkExpiry>(['1h', '24h', '7d', 'never']);
const VALID_TEXT_KINDS = new Set(['text', 'link', 'code']);
const PASSCODE_WRAPPED_REGEX = /^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/;
const MAX_DOWNLOAD_CAP = 10_000;

export function parseDropExpiryInput(payload: {
  expiry?: unknown;
  customSeconds?: unknown;
}): DropLinkExpiryInput | null {
  if (typeof payload.expiry !== 'string') return null;
  if (VALID_EXPIRIES.has(payload.expiry as DropLinkExpiry)) {
    return payload.expiry as DropLinkExpiry;
  }
  if (
    payload.expiry === 'custom' &&
    typeof payload.customSeconds === 'number' &&
    Number.isInteger(payload.customSeconds) &&
    payload.customSeconds >= MIN_DROP_CUSTOM_SECONDS &&
    payload.customSeconds <= MAX_DROP_CUSTOM_SECONDS
  ) {
    return { customSeconds: payload.customSeconds };
  }
  return null;
}

function parseMaxDownloadsInput(raw: unknown): { ok: true; value: number | null } | { ok: false } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= MAX_DOWNLOAD_CAP) {
    return { ok: true, value: raw };
  }
  return { ok: false };
}

function parsePasscodeWrappedKey(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw === 'string' && raw.length <= 512 && PASSCODE_WRAPPED_REGEX.test(raw)) {
    return { ok: true, value: raw };
  }
  return { ok: false };
}

function jsonNoStore(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: PRIVATE_NO_STORE });
}

function proRequiredResponse(proReason?: string, message?: string): NextResponse {
  return jsonNoStore(
    {
      error: message ?? 'Upgrade to Lyga Pro to create encrypted share links.',
      code: 'pro_required',
      ...(proReason ? { proReason } : {}),
    },
    403
  );
}

function mapPolicyFailure(reason: DropPolicyFailureReason, message: string): NextResponse {
  if (isProRequiredPolicyReason(reason)) {
    return proRequiredResponse(reason, message);
  }
  const status = reason === 'pro_active_limit' ? 429 : 400;
  return jsonNoStore({ error: message, reason }, status);
}

export async function handleListDropLinks(session: SessionPayload): Promise<NextResponse> {
  const authorized = await verifyWorkspaceDevice(session.workspaceId, session.deviceId);
  if (!authorized) {
    return mapStoreError('unauthorized');
  }

  const dropLinks = await listWorkspaceDropLinks(session.workspaceId);
  return jsonNoStore({ dropLinks }, 200);
}

interface AlbumItemPayloadInput {
  itemId?: unknown;
  formatVersion?: unknown;
  dropBlobKey?: unknown;
}

interface CreateDropSharedContext {
  session: SessionPayload;
  plan: 'free' | 'pro';
  activeDropLinkCount: number;
  itemById: ReadonlyMap<string, Awaited<ReturnType<typeof getWorkspaceState>> extends infer T
    ? T extends { items: Array<infer I> }
      ? I
      : never
    : never>;
  expiry: DropLinkExpiryInput;
  maxDownloads: number | null;
  passcodeWrappedKey: string | null;
  encryptedMeta: string;
}

async function createAlbumDropLinkRecord(
  ctx: CreateDropSharedContext,
  payload: { items: unknown[]; token?: unknown; albumManifest?: unknown }
): Promise<NextResponse> {
  if (
    payload.items.length < 2 ||
    typeof payload.token !== 'string' ||
    !DROP_TOKEN_REGEX.test(payload.token) ||
    typeof payload.albumManifest !== 'string' ||
    !payload.albumManifest.startsWith('v2:')
  ) {
    if (ctx.plan !== 'pro' && payload.items.length >= 2) {
      return proRequiredResponse(
        'free_album',
        'Upgrade to Pro to share multi-file albums in one encrypted share link.'
      );
    }
    return jsonNoStore({ error: 'Invalid drop album payload.' }, 400);
  }

  if (payload.items.length > MAX_DROP_ALBUM_ITEMS) {
    const overRes = evaluateDropPolicy({
      plan: ctx.plan,
      activeDropLinkCount: ctx.activeDropLinkCount,
      itemCount: payload.items.length,
      totalSizeBytes: 0,
      expiry: ctx.expiry,
      maxDownloads: ctx.maxDownloads,
      hasPasscode: Boolean(ctx.passcodeWrappedKey),
    });
    if (!overRes.allowed) {
      return mapPolicyFailure(overRes.reason, overRes.message);
    }
    return jsonNoStore({ error: `Maximum ${MAX_DROP_ALBUM_ITEMS} items per album.` }, 400);
  }

  const token = payload.token;
  const seenIds = new Set<string>();
  const resolvedItems: Array<{
    wsItem: CreateDropSharedContext['itemById'] extends ReadonlyMap<string, infer V> ? V : never;
    formatVersion: 0 | 2;
  }> = [];

  for (const rawEntry of payload.items) {
    if (typeof rawEntry !== 'object' || rawEntry === null) {
      return jsonNoStore({ error: 'Invalid album item entry.' }, 400);
    }
    const entry = rawEntry as AlbumItemPayloadInput;
    if (
      typeof entry.itemId !== 'string' ||
      !entry.itemId.trim() ||
      (entry.formatVersion !== 0 && entry.formatVersion !== 2)
    ) {
      return jsonNoStore({ error: 'Invalid album item entry.' }, 400);
    }
    const cleanItemId = entry.itemId.trim();
    if (seenIds.has(cleanItemId)) {
      return jsonNoStore({ error: 'Duplicate item in album.' }, 400);
    }
    seenIds.add(cleanItemId);

    const wsItem = ctx.itemById.get(cleanItemId);
    if (!wsItem) {
      return jsonNoStore({ error: 'Album item not found.' }, 404);
    }

    resolvedItems.push({
      wsItem,
      formatVersion: entry.formatVersion,
    });
  }

  const totalSizeBytes = resolvedItems.reduce(
    (sum, entry) =>
      sum +
      (entry.wsItem.kind === 'media' || entry.wsItem.kind === 'file'
        ? Math.max(0, Number(entry.wsItem.size_bytes ?? 0))
        : 0),
    0
  );

  const policy = evaluateDropPolicy({
    plan: ctx.plan,
    activeDropLinkCount: ctx.activeDropLinkCount,
    itemCount: resolvedItems.length,
    totalSizeBytes,
    expiry: ctx.expiry,
    maxDownloads: ctx.maxDownloads,
    hasPasscode: Boolean(ctx.passcodeWrappedKey),
  });
  if (!policy.allowed) {
    return mapPolicyFailure(policy.reason, policy.message);
  }

  const albumItemInputs: DropLinkItemCreateInput[] = [];
  for (let idx = 0; idx < resolvedItems.length; idx += 1) {
    const { wsItem, formatVersion } = resolvedItems[idx];
    if (formatVersion === 2) {
      if (!wsItem.blob_key) {
        return jsonNoStore({ error: 'Album item does not have a file blob.' }, 400);
      }
      albumItemInputs.push({
        itemId: wsItem.id,
        position: idx,
        blobKey: wsItem.blob_key,
        ownsBlob: false,
        formatVersion: 2,
        chunkCount: wsItem.chunk_count,
        sizeBytes: wsItem.size_bytes,
      });
    } else {
      if (!VALID_TEXT_KINDS.has(wsItem.kind)) {
        return jsonNoStore({ error: 'Invalid text album item.' }, 400);
      }
      albumItemInputs.push({
        itemId: wsItem.id,
        position: idx,
        blobKey: null,
        ownsBlob: false,
        formatVersion: 0,
        chunkCount: 0,
        sizeBytes: 0,
      });
    }
  }

  const overallFormatVersion: 0 | 2 = albumItemInputs.some((i) => i.formatVersion === 2) ? 2 : 0;

  const dropLink = await createDropLink({
    workspaceId: ctx.session.workspaceId,
    itemId: null,
    items: albumItemInputs,
    token,
    kind: 'album',
    formatVersion: overallFormatVersion,
    encryptedMeta: ctx.encryptedMeta,
    encryptedBody: null,
    blobKey: null,
    ownsBlob: false,
    sizeBytes: totalSizeBytes,
    chunkCount: 0,
    maxDownloads: ctx.maxDownloads,
    passcodeWrappedKey: ctx.passcodeWrappedKey,
    albumManifest: payload.albumManifest,
    itemCount: albumItemInputs.length,
    expiry: ctx.expiry,
  });

  return jsonNoStore({ dropLink }, 201);
}

async function createSingleDropLinkRecord(
  ctx: CreateDropSharedContext,
  payload: {
    itemId?: unknown;
    token?: unknown;
    formatVersion?: unknown;
    encryptedBody?: unknown;
  }
): Promise<NextResponse> {
  if (
    typeof payload.itemId !== 'string' ||
    !payload.itemId.trim() ||
    (payload.formatVersion !== 0 && payload.formatVersion !== 2)
  ) {
    return jsonNoStore({ error: 'Invalid drop link payload.' }, 400);
  }

  const itemId = payload.itemId.trim();
  const formatVersion = payload.formatVersion;
  const item = ctx.itemById.get(itemId);
  if (!item) {
    const fallbackPolicy = evaluateDropPolicy({
      plan: ctx.plan,
      activeDropLinkCount: ctx.activeDropLinkCount,
      itemCount: 1,
      totalSizeBytes: 0,
      expiry: ctx.expiry,
      maxDownloads: ctx.maxDownloads,
      hasPasscode: Boolean(ctx.passcodeWrappedKey),
    });
    if (!fallbackPolicy.allowed && isProRequiredPolicyReason(fallbackPolicy.reason)) {
      return mapPolicyFailure(fallbackPolicy.reason, fallbackPolicy.message);
    }
    return jsonNoStore({ error: 'Item not found.' }, 404);
  }

  const policySizeBytes =
    item.kind === 'media' || item.kind === 'file' ? Math.max(0, Number(item.size_bytes ?? 0)) : 0;
  const policy = evaluateDropPolicy({
    plan: ctx.plan,
    activeDropLinkCount: ctx.activeDropLinkCount,
    itemCount: 1,
    totalSizeBytes: policySizeBytes,
    expiry: ctx.expiry,
    maxDownloads: ctx.maxDownloads,
    hasPasscode: Boolean(ctx.passcodeWrappedKey),
  });
  if (!policy.allowed) {
    return mapPolicyFailure(policy.reason, policy.message);
  }

  let token = typeof payload.token === 'string' ? payload.token : undefined;
  let blobKey: string | null = null;
  let ownsBlob = false;
  let encryptedBody: string | null = null;
  let sizeBytes = 0;
  let chunkCount = 0;

  if (formatVersion === 2) {
    if (!item.blob_key) {
      return jsonNoStore({ error: 'Item does not have a file blob.' }, 400);
    }
    blobKey = item.blob_key;
    sizeBytes = item.size_bytes;
    chunkCount = item.chunk_count;
  } else {
    if (
      !VALID_TEXT_KINDS.has(item.kind) ||
      typeof payload.encryptedBody !== 'string' ||
      payload.encryptedBody.length === 0
    ) {
      return jsonNoStore({ error: 'Invalid text drop link payload.' }, 400);
    }
    encryptedBody = payload.encryptedBody;
  }

  const dropLink = await createDropLink({
    workspaceId: ctx.session.workspaceId,
    itemId: item.id,
    token,
    kind: item.kind,
    formatVersion,
    encryptedMeta: ctx.encryptedMeta,
    encryptedBody,
    blobKey,
    ownsBlob,
    sizeBytes,
    chunkCount,
    maxDownloads: ctx.maxDownloads,
    passcodeWrappedKey: ctx.passcodeWrappedKey,
    itemCount: 1,
    expiry: ctx.expiry,
  });

  return jsonNoStore({ dropLink }, 201);
}

export async function handleCreateDropLink(
  session: SessionPayload,
  body: unknown
): Promise<NextResponse> {
  if (typeof body !== 'object' || body === null) {
    return jsonNoStore({ error: 'Invalid drop link payload.' }, 400);
  }

  const payload = body as {
    itemId?: unknown;
    items?: unknown;
    token?: unknown;
    expiry?: unknown;
    customSeconds?: unknown;
    formatVersion?: unknown;
    encryptedMeta?: unknown;
    encryptedBody?: unknown;
    dropBlobKey?: unknown;
    maxDownloads?: unknown;
    passcodeWrappedKey?: unknown;
    albumManifest?: unknown;
  };

  const parsedExpiry = parseDropExpiryInput(payload);
  const parsedMaxDl = parseMaxDownloadsInput(payload.maxDownloads);
  const parsedPasscode = parsePasscodeWrappedKey(payload.passcodeWrappedKey);
  if (
    !parsedExpiry ||
    !parsedMaxDl.ok ||
    !parsedPasscode.ok ||
    typeof payload.encryptedMeta !== 'string' ||
    !payload.encryptedMeta
  ) {
    return jsonNoStore({ error: 'Invalid drop link payload.' }, 400);
  }

  if (
    payload.token !== undefined &&
    (typeof payload.token !== 'string' || !DROP_TOKEN_REGEX.test(payload.token))
  ) {
    return jsonNoStore({ error: 'Invalid drop token.' }, 400);
  }

  const state = await getWorkspaceState(session.workspaceId, session.deviceId);
  if (!state) {
    return mapStoreError('unauthorized');
  }

  const ctx: CreateDropSharedContext = {
    session,
    plan: state.workspace.plan === 'pro' ? 'pro' : 'free',
    activeDropLinkCount: await countActiveWorkspaceDropLinks(session.workspaceId),
    itemById: new Map(state.items.map((it) => [it.id, it])),
    expiry: parsedExpiry,
    maxDownloads: parsedMaxDl.value,
    passcodeWrappedKey: parsedPasscode.value,
    encryptedMeta: payload.encryptedMeta,
  };

  if (Array.isArray(payload.items)) {
    return createAlbumDropLinkRecord(ctx, {
      items: payload.items,
      token: payload.token,
      albumManifest: payload.albumManifest,
    });
  }

  return createSingleDropLinkRecord(ctx, payload);
}

export async function handleRevokeDropLink(
  session: SessionPayload,
  dropLinkId: string,
  scheduleCleanup?: (fn: () => Promise<void>) => void
): Promise<NextResponse> {
  const authorized = await verifyWorkspaceDevice(session.workspaceId, session.deviceId);
  if (!authorized) {
    return mapStoreError('unauthorized');
  }

  const cleanId = dropLinkId.trim();
  if (!cleanId) {
    return jsonNoStore({ error: 'Drop link ID is required.' }, 400);
  }

  const res = await revokeDropLinkWithBlobs(session.workspaceId, cleanId);
  if (!res.ok) {
    return jsonNoStore({ error: 'Drop link not found.' }, 404);
  }

  if (res.ownedBlobKeys.length > 0) {
    const keys = res.ownedBlobKeys;
    const runDelete = () =>
      (keys.length === 1 ? deleteBlob(keys[0]) : deleteBlobsBatch(keys)).catch(() => undefined);
    if (scheduleCleanup) {
      scheduleCleanup(runDelete);
    } else {
      await runDelete();
    }
  }

  return jsonNoStore({ ok: true }, 200);
}

export async function handleUpdateDropLink(
  session: SessionPayload,
  dropLinkId: string,
  body: unknown
): Promise<NextResponse> {
  const quota = await getWorkspaceQuotaSummary(session.workspaceId, session.deviceId);
  if (!quota.ok) {
    return mapStoreError('unauthorized');
  }

  const cleanId = dropLinkId.trim();
  if (!cleanId) {
    return jsonNoStore({ error: 'Drop link ID is required.' }, 400);
  }

  if (typeof body !== 'object' || body === null) {
    return jsonNoStore({ error: 'Invalid drop link expiry payload.' }, 400);
  }
  const parsedExpiry = parseDropExpiryInput(body as { expiry?: unknown; customSeconds?: unknown });
  if (!parsedExpiry) {
    return jsonNoStore({ error: 'Invalid drop link expiry.' }, 400);
  }

  const policy = evaluateDropExpiryPolicy(
    quota.workspace.plan === 'pro' ? 'pro' : 'free',
    parsedExpiry
  );
  if (!policy.allowed) {
    return mapPolicyFailure(policy.reason, policy.message);
  }

  const res = await updateDropLinkExpiry(session.workspaceId, cleanId, parsedExpiry);
  if (!res.ok) {
    return jsonNoStore({ error: 'Drop link not found.' }, 404);
  }

  return jsonNoStore({ dropLink: res.dropLink }, 200);
}
