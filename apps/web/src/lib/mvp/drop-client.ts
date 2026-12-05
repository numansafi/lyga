'use client';

import type { DropLinkExpiry, DropLinkSummary } from './constants.ts';
import { workspaceFetch } from './client-auth.ts';
import { deriveFileKeyBytes, encryptFileChunked, toBase64Url } from './crypto.ts';
import {
  buildDropLinkUrl,
  encryptDropBody,
  encryptDropMeta,
  generateDropKey,
  importRawAesKey,
  type DropLinkMeta,
} from './drop-crypto.ts';
import { formatExpiryRemaining, type DecryptedFeedItem } from './feed-selectors.ts';
import { getLocalDropKey, saveLocalDropKey } from './key-store.ts';
import { fetchDecryptedPlainBlob } from './workspace-blobs.ts';

export type CreateDropLinkResult =
  | { ok: true; dropLink: DropLinkSummary; shareUrl: string; keyBase64Url: string }
  | { ok: false; code?: 'pro_required'; error: string };

function generateDropToken(): string {
  const raw = new Uint8Array(16);
  crypto.getRandomValues(raw);
  return toBase64Url(raw);
}

function getClientOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : '';
}

async function mapApiErrorResponse(
  res: Response,
  fallbackMessage: string
): Promise<{ ok: false; code?: 'pro_required'; error: string }> {
  const err = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  if (err?.code === 'pro_required') {
    return {
      ok: false,
      code: 'pro_required',
      error: err.error ?? 'Upgrade to Lyga Pro to share encrypted Drop Links.',
    };
  }
  return { ok: false, error: err?.error ?? fallbackMessage };
}

async function postDropLink(
  payload: Record<string, unknown>
): Promise<{ ok: true; dropLink: DropLinkSummary } | { ok: false; code?: 'pro_required'; error: string }> {
  const res = await workspaceFetch('/api/mvp/drop-links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    return mapApiErrorResponse(res, 'Unable to create drop link.');
  }
  const data = (await res.json()) as { dropLink: DropLinkSummary };
  return { ok: true, dropLink: data.dropLink };
}

export async function createDropLinkForItem(params: {
  item: DecryptedFeedItem;
  cryptoKey: CryptoKey;
  hkdfKey: CryptoKey | null;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
  onProgress?: (pct: number) => void;
}): Promise<CreateDropLinkResult> {
  const { item, cryptoKey, hkdfKey, expiry, customSeconds, onProgress } = params;
  const expiryPayload =
    expiry === 'custom' ? { expiry: 'custom', customSeconds } : { expiry };

  if (item.meta.formatVersion === 2 && item.raw.blob_key) {
    if (!hkdfKey) {
      return { ok: false, error: 'Workspace decryption key is unavailable.' };
    }
    const keyBase64Url = toBase64Url(await deriveFileKeyBytes(hkdfKey, item.raw.blob_key));
    const dropKey = await importRawAesKey(keyBase64Url);
    const token = generateDropToken();
    const totalChunks = item.meta.totalChunks ?? item.raw.chunk_count;
    const dropMeta: DropLinkMeta = {
      title: item.meta.title,
      ...(item.meta.fileName ? { fileName: item.meta.fileName } : {}),
      ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
      sizeBytes: item.meta.sizeBytes ?? item.raw.size_bytes,
      formatVersion: 2,
      totalChunks,
    };
    const encryptedMeta = await encryptDropMeta(dropKey, dropMeta, token);
    const created = await postDropLink({
      itemId: item.raw.id,
      token,
      ...expiryPayload,
      formatVersion: 2,
      encryptedMeta,
    });
    if (!created.ok) return created;
    return {
      ok: true,
      dropLink: created.dropLink,
      shareUrl: buildDropLinkUrl(getClientOrigin(), created.dropLink.token, keyBase64Url),
      keyBase64Url,
    };
  }

  if (item.raw.blob_key && item.meta.formatVersion !== 2) {
    const plainBlob = await fetchDecryptedPlainBlob(cryptoKey, item, hkdfKey);
    if (!plainBlob) {
      return { ok: false, error: 'Unable to decrypt file for sharing.' };
    }

    const keyBase64Url = generateDropKey();
    const dropKey = await importRawAesKey(keyBase64Url);
    const fileName = item.meta.fileName || item.meta.title || 'drop.bin';
    const mimeType = item.meta.mimeType || plainBlob.type || 'application/octet-stream';
    const file = new File([plainBlob], fileName, { type: mimeType });
    const { blob: encryptedBlob, chunkCount } = await encryptFileChunked(dropKey, file, onProgress);

    const prepRes = await workspaceFetch('/api/mvp/drop-links/upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sizeBytes: file.size }),
    });
    if (!prepRes.ok) {
      return mapApiErrorResponse(prepRes, 'Unable to prepare drop upload.');
    }

    const { token, blobKey, uploadUrl } = (await prepRes.json()) as {
      token: string;
      blobKey: string;
      uploadUrl: string;
    };

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: encryptedBlob,
    });
    if (!putRes.ok) {
      return { ok: false, error: 'Unable to upload encrypted drop file.' };
    }

    const dropMeta: DropLinkMeta = {
      title: item.meta.title,
      ...(item.meta.fileName ? { fileName: item.meta.fileName } : {}),
      ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
      sizeBytes: file.size,
      formatVersion: 1,
      totalChunks: chunkCount,
    };
    const encryptedMeta = await encryptDropMeta(dropKey, dropMeta, token);
    const created = await postDropLink({
      itemId: item.raw.id,
      token,
      ...expiryPayload,
      formatVersion: 1,
      encryptedMeta,
      dropBlobKey: blobKey,
    });
    if (!created.ok) return created;

    await saveLocalDropKey(created.dropLink.token, keyBase64Url);
    return {
      ok: true,
      dropLink: created.dropLink,
      shareUrl: buildDropLinkUrl(getClientOrigin(), created.dropLink.token, keyBase64Url),
      keyBase64Url,
    };
  }

  const keyBase64Url = generateDropKey();
  const dropKey = await importRawAesKey(keyBase64Url);
  const token = generateDropToken();
  const dropMeta: DropLinkMeta = {
    title: item.meta.title,
    ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
    sizeBytes: item.meta.sizeBytes ?? item.raw.size_bytes,
    formatVersion: 0,
  };
  const body = item.bodyText ?? item.meta.title ?? '';
  const [encryptedMeta, encryptedBody] = await Promise.all([
    encryptDropMeta(dropKey, dropMeta, token),
    encryptDropBody(dropKey, body, token),
  ]);

  const created = await postDropLink({
    itemId: item.raw.id,
    token,
    ...expiryPayload,
    formatVersion: 0,
    encryptedMeta,
    encryptedBody,
  });
  if (!created.ok) return created;

  await saveLocalDropKey(created.dropLink.token, keyBase64Url);
  return {
    ok: true,
    dropLink: created.dropLink,
    shareUrl: buildDropLinkUrl(getClientOrigin(), created.dropLink.token, keyBase64Url),
    keyBase64Url,
  };
}

export async function updateDropLinkExpiryForItem(params: {
  dropLinkId: string;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
}): Promise<{ ok: true; dropLink: DropLinkSummary } | { ok: false; code?: 'pro_required'; error: string }> {
  const res = await workspaceFetch(`/api/mvp/drop-links/${encodeURIComponent(params.dropLinkId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      params.expiry === 'custom'
        ? { expiry: 'custom', customSeconds: params.customSeconds }
        : { expiry: params.expiry }
    ),
  });
  if (!res.ok) {
    return mapApiErrorResponse(res, 'Unable to update share link expiry.');
  }
  const data = (await res.json()) as { dropLink: DropLinkSummary };
  return { ok: true, dropLink: data.dropLink };
}

export async function resolveShareUrlForActiveDropLink(params: {
  dropLink: DropLinkSummary;
  item?: DecryptedFeedItem;
  hkdfKey?: CryptoKey | null;
}): Promise<string | null> {
  const { dropLink, item, hkdfKey } = params;
  if (dropLink.formatVersion === 2 && item?.raw.blob_key && hkdfKey) {
    const keyBase64Url = toBase64Url(await deriveFileKeyBytes(hkdfKey, item.raw.blob_key));
    return buildDropLinkUrl(getClientOrigin(), dropLink.token, keyBase64Url);
  }
  const localKey = await getLocalDropKey(dropLink.token);
  return localKey ? buildDropLinkUrl(getClientOrigin(), dropLink.token, localKey) : null;
}

export function formatDropLinkExpiry(
  expiresAt: string | null,
  nowMs = Date.now()
): { label: string; urgent: boolean } {
  if (!expiresAt) return { label: "Doesn't expire", urgent: false };
  return formatExpiryRemaining(expiresAt, nowMs);
}

export function formatDropDownloadCount(count: number): string {
  return `${count} download${count === 1 ? '' : 's'}`;
}

export function getDropLinkItemTitle(item?: Pick<DecryptedFeedItem, 'meta'>): string {
  return item?.meta.fileName || item?.meta.title || 'Encrypted item';
}

export function pruneDropLinksForItems(
  dropLinks: readonly DropLinkSummary[],
  deletedItemIds: ReadonlySet<string> | readonly string[]
): DropLinkSummary[] {
  const idSet = deletedItemIds instanceof Set ? deletedItemIds : new Set(deletedItemIds);
  if (idSet.size === 0) return [...dropLinks];
  return dropLinks.filter((dl) => !idSet.has(dl.itemId));
}
