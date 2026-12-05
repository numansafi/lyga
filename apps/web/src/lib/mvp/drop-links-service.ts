import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server.js';
import { mapStoreError, type SessionPayload } from './api-context.ts';
import {
  assertSafeBlobKey,
  createUploadUrl,
  deleteBlob,
  getBlobByteLength,
  saveLocalBlob,
} from './blob-store.ts';
import {
  computeSinglePartEncryptedBytes,
  MAX_DROP_CUSTOM_SECONDS,
  MIN_DROP_CUSTOM_SECONDS,
  MULTIPART_THRESHOLD_BYTES,
  type DropLinkExpiry,
  type DropLinkExpiryInput,
} from './constants.ts';
import {
  createDropLink,
  listWorkspaceDropLinks,
  revokeDropLink,
  updateDropLinkExpiry,
} from './drop-link-store.ts';
import {
  getWorkspaceQuotaSummary,
  getWorkspaceState,
  verifyWorkspaceDevice,
} from './workspace-store.ts';

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const;
const DROP_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,64}$/;
const VALID_EXPIRIES = new Set<DropLinkExpiry>(['1h', '24h', '7d', 'never']);
const VALID_TEXT_KINDS = new Set(['text', 'link', 'code']);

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

export const MAX_DROP_UPLOAD_WIRE_BYTES = computeSinglePartEncryptedBytes(MULTIPART_THRESHOLD_BYTES);

function jsonNoStore(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: PRIVATE_NO_STORE });
}

function proRequiredResponse(): NextResponse {
  return jsonNoStore(
    { error: 'Upgrade to Lyga Pro to share encrypted Drop Links.', code: 'pro_required' },
    403
  );
}

function sanitizeWorkspaceSegment(workspaceId: string): string {
  return workspaceId.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeDropBlobKey(workspaceId: string, token: string): string {
  return `drop_${sanitizeWorkspaceSegment(workspaceId)}_${token}`;
}

export function isWorkspaceDropBlobKey(blobKey: string, workspaceId: string): boolean {
  const cleanWs = sanitizeWorkspaceSegment(workspaceId);
  if (!cleanWs) return false;
  return blobKey.startsWith(`drop_${cleanWs}_`);
}

export async function handleListDropLinks(session: SessionPayload): Promise<NextResponse> {
  const authorized = await verifyWorkspaceDevice(session.workspaceId, session.deviceId);
  if (!authorized) {
    return mapStoreError('unauthorized');
  }

  const dropLinks = await listWorkspaceDropLinks(session.workspaceId);
  return jsonNoStore({ dropLinks }, 200);
}

export async function handlePrepareDropUpload(
  session: SessionPayload,
  body: unknown
): Promise<NextResponse> {
  const quota = await getWorkspaceQuotaSummary(session.workspaceId, session.deviceId);
  if (!quota.ok) {
    return mapStoreError('unauthorized');
  }
  if (quota.workspace.plan !== 'pro') {
    return proRequiredResponse();
  }

  const rawSize =
    typeof body === 'object' && body !== null
      ? (body as { sizeBytes?: unknown }).sizeBytes
      : undefined;
  if (
    typeof rawSize !== 'number' ||
    !Number.isInteger(rawSize) ||
    rawSize <= 0 ||
    rawSize > MULTIPART_THRESHOLD_BYTES
  ) {
    return jsonNoStore({ error: 'Valid sizeBytes up to 16 MiB is required.' }, 400);
  }

  const token = randomBytes(16).toString('base64url');
  const blobKey = makeDropBlobKey(session.workspaceId, token);
  const target = await createUploadUrl(blobKey, computeSinglePartEncryptedBytes(rawSize));
  const uploadUrl =
    target.mode === 'local'
      ? `/api/mvp/drop-links/upload-url?blobKey=${encodeURIComponent(blobKey)}`
      : target.url;

  return jsonNoStore({ token, blobKey, uploadUrl, mode: target.mode }, 200);
}

export async function handlePutLocalDropBlob(
  session: SessionPayload,
  blobKey: string | null,
  bytes: Uint8Array
): Promise<NextResponse> {
  const quota = await getWorkspaceQuotaSummary(session.workspaceId, session.deviceId);
  if (!quota.ok) {
    return mapStoreError('unauthorized');
  }
  if (quota.workspace.plan !== 'pro') {
    return proRequiredResponse();
  }

  if (typeof blobKey !== 'string' || !blobKey) {
    return jsonNoStore({ error: 'Invalid blob key.' }, 400);
  }
  try {
    assertSafeBlobKey(blobKey);
  } catch {
    return jsonNoStore({ error: 'Invalid blob key.' }, 400);
  }
  if (!isWorkspaceDropBlobKey(blobKey, session.workspaceId)) {
    return jsonNoStore({ error: 'Forbidden blob key.' }, 403);
  }

  if (bytes.byteLength <= 0) {
    return jsonNoStore({ error: 'Empty upload body.' }, 400);
  }
  if (bytes.byteLength > MAX_DROP_UPLOAD_WIRE_BYTES) {
    return jsonNoStore({ error: 'Drop upload exceeds size limit.' }, 413);
  }

  await saveLocalBlob(blobKey, bytes);
  return jsonNoStore({ ok: true }, 200);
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
    token?: unknown;
    expiry?: unknown;
    customSeconds?: unknown;
    formatVersion?: unknown;
    encryptedMeta?: unknown;
    encryptedBody?: unknown;
    dropBlobKey?: unknown;
  };

  const parsedExpiry = parseDropExpiryInput(payload);
  if (
    typeof payload.itemId !== 'string' ||
    !payload.itemId.trim() ||
    !parsedExpiry ||
    (payload.formatVersion !== 0 && payload.formatVersion !== 1 && payload.formatVersion !== 2) ||
    typeof payload.encryptedMeta !== 'string' ||
    !payload.encryptedMeta
  ) {
    return jsonNoStore({ error: 'Invalid drop link payload.' }, 400);
  }

  const itemId = payload.itemId.trim();
  const expiry = parsedExpiry;
  const formatVersion = payload.formatVersion;
  const encryptedMeta = payload.encryptedMeta;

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
  if (state.workspace.plan !== 'pro') {
    return proRequiredResponse();
  }

  const item = state.items.find((it) => it.id === itemId);
  if (!item) {
    return jsonNoStore({ error: 'Item not found.' }, 404);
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
    ownsBlob = false;
    encryptedBody = null;
    sizeBytes = item.size_bytes;
    chunkCount = item.chunk_count;
  } else if (formatVersion === 1) {
    if (
      typeof payload.token !== 'string' ||
      !DROP_TOKEN_REGEX.test(payload.token) ||
      payload.dropBlobKey !== makeDropBlobKey(session.workspaceId, payload.token)
    ) {
      return jsonNoStore({ error: 'Invalid drop blob key.' }, 400);
    }
    const dropBlobKey = payload.dropBlobKey;
    const blobLen = await getBlobByteLength(dropBlobKey);
    if (blobLen === null) {
      return jsonNoStore({ error: 'Drop upload not found.' }, 400);
    }
    token = payload.token;
    blobKey = dropBlobKey;
    ownsBlob = true;
    encryptedBody = null;
    sizeBytes = item.size_bytes;
    chunkCount = 1;
  } else {
    if (
      !VALID_TEXT_KINDS.has(item.kind) ||
      typeof payload.encryptedBody !== 'string' ||
      payload.encryptedBody.length === 0
    ) {
      return jsonNoStore({ error: 'Invalid text drop link payload.' }, 400);
    }
    blobKey = null;
    ownsBlob = false;
    encryptedBody = payload.encryptedBody;
    sizeBytes = 0;
    chunkCount = 0;
  }

  const dropLink = await createDropLink({
    workspaceId: session.workspaceId,
    itemId: item.id,
    token,
    kind: item.kind,
    formatVersion,
    encryptedMeta,
    encryptedBody,
    blobKey,
    ownsBlob,
    sizeBytes,
    chunkCount,
    expiry,
  });

  return jsonNoStore({ dropLink }, 201);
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

  const res = await revokeDropLink(session.workspaceId, cleanId);
  if (!res.ok) {
    return jsonNoStore({ error: 'Drop link not found.' }, 404);
  }

  if (res.ownedBlobKey) {
    const ownedBlobKey = res.ownedBlobKey;
    if (scheduleCleanup) {
      scheduleCleanup(() => deleteBlob(ownedBlobKey).catch(() => undefined));
    } else {
      await deleteBlob(ownedBlobKey).catch(() => undefined);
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
  if (quota.workspace.plan !== 'pro') {
    return proRequiredResponse();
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

  const res = await updateDropLinkExpiry(session.workspaceId, cleanId, parsedExpiry);
  if (!res.ok) {
    return jsonNoStore({ error: 'Drop link not found.' }, 404);
  }

  return jsonNoStore({ dropLink: res.dropLink }, 200);
}
