'use client';

import type { DropLinkExpiry, DropLinkSummary } from './constants.ts';
import { workspaceFetch } from './client-auth.ts';
import { deriveFileKeyBytes, encryptFileChunked, toBase64Url } from './crypto.ts';
import {
  buildDropLinkUrl,
  decryptDropMeta,
  encryptAlbumManifest,
  encryptDropBody,
  encryptDropMeta,
  generateDropKey,
  generateDropUrlSecret,
  importRawAesKey,
  wrapDropKeyWithPasscode,
  type DropAlbumItemManifest,
  type DropAlbumManifest,
  type DropLinkMeta,
} from './drop-crypto.ts';
import type { DropPolicyFailureReason } from './drop-policy.ts';
import {
  formatExpiryRemaining,
  isSafeImageThumbDataUrl,
  type DecryptedFeedItem,
} from './feed-selectors.ts';
import { getLocalDropKey, saveLocalDropKey } from './key-store.ts';
import { fetchDecryptedPlainBlob, mapWithConcurrency } from './workspace-blobs.ts';

export type CreateDropLinkResult =
  | { ok: true; dropLink: DropLinkSummary; shareUrl: string; keyBase64Url: string }
  | { ok: false; code?: 'pro_required'; proReason?: DropPolicyFailureReason; error: string };

const ALBUM_UPLOAD_CONCURRENCY = 3;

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
): Promise<{ ok: false; code?: 'pro_required'; proReason?: DropPolicyFailureReason; error: string }> {
  const err = (await res.json().catch(() => null)) as {
    error?: string;
    code?: string;
    proReason?: DropPolicyFailureReason;
  } | null;
  if (err?.code === 'pro_required') {
    return {
      ok: false,
      code: 'pro_required',
      ...(err.proReason ? { proReason: err.proReason } : {}),
      error: err.error ?? 'Upgrade to Lyga Pro to share encrypted Drop Links.',
    };
  }
  return { ok: false, error: err?.error ?? fallbackMessage };
}

async function postDropLink(
  payload: Record<string, unknown>
): Promise<
  | { ok: true; dropLink: DropLinkSummary }
  | { ok: false; code?: 'pro_required'; proReason?: DropPolicyFailureReason; error: string }
> {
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

async function resolveShareFactor(params: {
  dropKeyB64: string;
  passcode?: string | null;
  token: string;
}): Promise<{ fragmentKey: string; passcodeWrappedKey: string | null }> {
  const cleanPasscode = params.passcode?.trim() ?? '';
  if (!cleanPasscode) {
    return { fragmentKey: params.dropKeyB64, passcodeWrappedKey: null };
  }
  const urlSecret = generateDropUrlSecret();
  const passcodeWrappedKey = await wrapDropKeyWithPasscode(
    params.dropKeyB64,
    urlSecret,
    cleanPasscode,
    params.token
  );
  return { fragmentKey: urlSecret, passcodeWrappedKey };
}

export async function createDropLinkForItem(params: {
  item: DecryptedFeedItem;
  cryptoKey: CryptoKey;
  hkdfKey: CryptoKey | null;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
  maxDownloads?: number | null;
  passcode?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<CreateDropLinkResult> {
  const { item, cryptoKey, hkdfKey, expiry, customSeconds, maxDownloads, passcode, onProgress } =
    params;
  const expiryPayload =
    expiry === 'custom' ? { expiry: 'custom', customSeconds } : { expiry };
  const capPayload = maxDownloads != null ? { maxDownloads } : {};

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
    const [encryptedMeta, shareFactor] = await Promise.all([
      encryptDropMeta(dropKey, dropMeta, token),
      resolveShareFactor({ dropKeyB64: keyBase64Url, passcode, token }),
    ]);

    const created = await postDropLink({
      itemId: item.raw.id,
      token,
      ...expiryPayload,
      ...capPayload,
      ...(shareFactor.passcodeWrappedKey
        ? { passcodeWrappedKey: shareFactor.passcodeWrappedKey }
        : {}),
      formatVersion: 2,
      encryptedMeta,
    });
    if (!created.ok) return created;

    if (shareFactor.passcodeWrappedKey) {
      await saveLocalDropKey(created.dropLink.token, shareFactor.fragmentKey);
    }

    return {
      ok: true,
      dropLink: created.dropLink,
      shareUrl: buildDropLinkUrl(
        getClientOrigin(),
        created.dropLink.token,
        shareFactor.fragmentKey
      ),
      keyBase64Url: shareFactor.fragmentKey,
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
    const [encryptedMeta, shareFactor] = await Promise.all([
      encryptDropMeta(dropKey, dropMeta, token),
      resolveShareFactor({ dropKeyB64: keyBase64Url, passcode, token }),
    ]);

    const created = await postDropLink({
      itemId: item.raw.id,
      token,
      ...expiryPayload,
      ...capPayload,
      ...(shareFactor.passcodeWrappedKey
        ? { passcodeWrappedKey: shareFactor.passcodeWrappedKey }
        : {}),
      formatVersion: 1,
      encryptedMeta,
      dropBlobKey: blobKey,
    });
    if (!created.ok) return created;

    await saveLocalDropKey(created.dropLink.token, shareFactor.fragmentKey);
    return {
      ok: true,
      dropLink: created.dropLink,
      shareUrl: buildDropLinkUrl(
        getClientOrigin(),
        created.dropLink.token,
        shareFactor.fragmentKey
      ),
      keyBase64Url: shareFactor.fragmentKey,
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
  const [encryptedMeta, encryptedBody, shareFactor] = await Promise.all([
    encryptDropMeta(dropKey, dropMeta, token),
    encryptDropBody(dropKey, body, token),
    resolveShareFactor({ dropKeyB64: keyBase64Url, passcode, token }),
  ]);

  const created = await postDropLink({
    itemId: item.raw.id,
    token,
    ...expiryPayload,
    ...capPayload,
    ...(shareFactor.passcodeWrappedKey
      ? { passcodeWrappedKey: shareFactor.passcodeWrappedKey }
      : {}),
    formatVersion: 0,
    encryptedMeta,
    encryptedBody,
  });
  if (!created.ok) return created;

  await saveLocalDropKey(created.dropLink.token, shareFactor.fragmentKey);
  return {
    ok: true,
    dropLink: created.dropLink,
    shareUrl: buildDropLinkUrl(
      getClientOrigin(),
      created.dropLink.token,
      shareFactor.fragmentKey
    ),
    keyBase64Url: shareFactor.fragmentKey,
  };
}

export async function createAlbumDropLink(params: {
  items: readonly DecryptedFeedItem[];
  title: string;
  cryptoKey: CryptoKey;
  hkdfKey: CryptoKey | null;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
  maxDownloads?: number | null;
  passcode?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<CreateDropLinkResult> {
  const { items, title, cryptoKey, hkdfKey, expiry, customSeconds, maxDownloads, passcode, onProgress } =
    params;

  if (items.length < 2) {
    return { ok: false, error: 'Select at least 2 items to create an album Drop Link.' };
  }

  const expiryPayload =
    expiry === 'custom' ? { expiry: 'custom', customSeconds } : { expiry };
  const token = generateDropToken();
  const albumKeyB64 = generateDropKey();
  const albumKey = await importRawAesKey(albumKeyB64);

  const v1Indices = items
    .map((it, idx) => (it.raw.blob_key && it.meta.formatVersion !== 2 ? idx : -1))
    .filter((idx) => idx >= 0);
  let completedV1 = 0;

  if (v1Indices.length > 0) {
    onProgress?.(5);
  }

  let preparedEntries: Array<{
    manifestEntry: DropAlbumItemManifest;
    apiEntry: { itemId: string; formatVersion: 0 | 1 | 2; dropBlobKey?: string };
  }>;
  try {
    preparedEntries = await mapWithConcurrency(
      items,
      ALBUM_UPLOAD_CONCURRENCY,
      async (item, idx) => {
      const thumbDataUrl = isSafeImageThumbDataUrl(item.meta.thumbDataUrl)
        ? item.meta.thumbDataUrl
        : undefined;

      if (item.meta.formatVersion === 2 && item.raw.blob_key) {
        if (!hkdfKey) {
          throw new Error('Workspace decryption key is unavailable.');
        }
        const fileKeyB64 = toBase64Url(await deriveFileKeyBytes(hkdfKey, item.raw.blob_key));
        const sizeBytes = item.meta.sizeBytes ?? item.raw.size_bytes;
        const totalChunks = item.meta.totalChunks ?? item.raw.chunk_count;
        return {
          manifestEntry: {
            index: idx,
            itemId: item.raw.id,
            kind: item.raw.kind,
            formatVersion: 2,
            title: item.meta.title,
            ...(item.meta.fileName ? { fileName: item.meta.fileName } : {}),
            ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
            sizeBytes,
            totalChunks,
            fileKeyB64,
            ...(thumbDataUrl ? { thumbDataUrl } : {}),
          },
          apiEntry: {
            itemId: item.raw.id,
            formatVersion: 2,
          },
        };
      }

      if (item.raw.blob_key && item.meta.formatVersion !== 2) {
        const plainBlob = await fetchDecryptedPlainBlob(cryptoKey, item, hkdfKey);
        if (!plainBlob) {
          throw new Error(`Unable to decrypt "${item.meta.fileName || item.meta.title}".`);
        }

        const itemKeyB64 = generateDropKey();
        const itemKey = await importRawAesKey(itemKeyB64);
        const fileName = item.meta.fileName || item.meta.title || `file-${idx + 1}.bin`;
        const mimeType = item.meta.mimeType || plainBlob.type || 'application/octet-stream';
        const file = new File([plainBlob], fileName, { type: mimeType });
        const { blob: encryptedBlob, chunkCount } = await encryptFileChunked(itemKey, file);

        const prepRes = await workspaceFetch('/api/mvp/drop-links/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sizeBytes: file.size,
            token,
            itemIndex: idx,
          }),
        });
        if (!prepRes.ok) {
          const err = await mapApiErrorResponse(prepRes, 'Unable to prepare album upload.');
          const wrapped = new Error(err.error) as Error & {
            code?: 'pro_required';
            proReason?: DropPolicyFailureReason;
          };
          wrapped.code = err.code;
          wrapped.proReason = err.proReason;
          throw wrapped;
        }
        const prepJson = (await prepRes.json()) as { blobKey: string; uploadUrl: string };
        const putRes = await fetch(prepJson.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: encryptedBlob,
        });
        if (!putRes.ok) {
          throw new Error(`Unable to upload "${fileName}".`);
        }

        completedV1 += 1;
        onProgress?.(Math.min(95, Math.round((completedV1 / Math.max(1, v1Indices.length)) * 90)));

        return {
          manifestEntry: {
            index: idx,
            itemId: item.raw.id,
            kind: item.raw.kind,
            formatVersion: 1,
            title: item.meta.title,
            ...(item.meta.fileName ? { fileName: item.meta.fileName } : {}),
            ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
            sizeBytes: file.size,
            totalChunks: chunkCount,
            fileKeyB64: itemKeyB64,
            ...(thumbDataUrl ? { thumbDataUrl } : {}),
          },
          apiEntry: {
            itemId: item.raw.id,
            formatVersion: 1,
            dropBlobKey: prepJson.blobKey,
          },
        };
      }

      return {
        manifestEntry: {
          index: idx,
          itemId: item.raw.id,
          kind: item.raw.kind,
          formatVersion: 0,
          title: item.meta.title,
          ...(item.meta.mimeType ? { mimeType: item.meta.mimeType } : {}),
          sizeBytes: 0,
          bodyText: item.bodyText ?? item.meta.title ?? '',
        },
        apiEntry: {
          itemId: item.raw.id,
          formatVersion: 0,
        },
      };
    }
    );
  } catch (err) {
    const typed = err as Error & {
      code?: 'pro_required';
      proReason?: DropPolicyFailureReason;
    };
    return {
      ok: false,
      ...(typed.code ? { code: typed.code } : {}),
      ...(typed.proReason ? { proReason: typed.proReason } : {}),
      error: typed.message || 'Unable to prepare album items.',
    };
  }

  const manifest: DropAlbumManifest = {
    version: 1,
    title: title.trim() || `${items.length} items`,
    items: preparedEntries.map((p) => p.manifestEntry),
  };
  const totalSizeBytes = manifest.items.reduce((sum, it) => sum + Number(it.sizeBytes || 0), 0);
  const albumMeta: DropLinkMeta = {
    title: manifest.title,
    sizeBytes: totalSizeBytes,
    formatVersion: preparedEntries.some((p) => p.apiEntry.formatVersion === 2)
      ? 2
      : preparedEntries.some((p) => p.apiEntry.formatVersion === 1)
        ? 1
        : 0,
    itemCount: manifest.items.length,
  };

  const [encryptedMeta, albumManifest, shareFactor] = await Promise.all([
    encryptDropMeta(albumKey, albumMeta, token),
    encryptAlbumManifest(albumKey, manifest, token),
    resolveShareFactor({ dropKeyB64: albumKeyB64, passcode, token }),
  ]);

  const created = await postDropLink({
    token,
    ...expiryPayload,
    ...(maxDownloads != null ? { maxDownloads } : {}),
    ...(shareFactor.passcodeWrappedKey
      ? { passcodeWrappedKey: shareFactor.passcodeWrappedKey }
      : {}),
    encryptedMeta,
    albumManifest,
    items: preparedEntries.map((p) => p.apiEntry),
  });
  if (!created.ok) return created;

  onProgress?.(100);
  await saveLocalDropKey(created.dropLink.token, shareFactor.fragmentKey);
  return {
    ok: true,
    dropLink: created.dropLink,
    shareUrl: buildDropLinkUrl(
      getClientOrigin(),
      created.dropLink.token,
      shareFactor.fragmentKey
    ),
    keyBase64Url: shareFactor.fragmentKey,
  };
}

export async function updateDropLinkExpiryForItem(params: {
  dropLinkId: string;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
}): Promise<
  | { ok: true; dropLink: DropLinkSummary }
  | { ok: false; code?: 'pro_required'; proReason?: DropPolicyFailureReason; error: string }
> {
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
  if (
    !dropLink.hasPasscode &&
    dropLink.kind !== 'album' &&
    dropLink.formatVersion === 2 &&
    item?.raw.blob_key &&
    hkdfKey
  ) {
    const keyBase64Url = toBase64Url(await deriveFileKeyBytes(hkdfKey, item.raw.blob_key));
    return buildDropLinkUrl(getClientOrigin(), dropLink.token, keyBase64Url);
  }
  const localKey = await getLocalDropKey(dropLink.token);
  return localKey ? buildDropLinkUrl(getClientOrigin(), dropLink.token, localKey) : null;
}

export async function resolveDropLinkSummaryTitle(
  dropLink: DropLinkSummary,
  itemById: ReadonlyMap<string, DecryptedFeedItem>
): Promise<string> {
  if (dropLink.itemId && itemById.has(dropLink.itemId)) {
    return getDropLinkItemTitle(itemById.get(dropLink.itemId));
  }
  if ((dropLink.itemCount ?? 1) > 1 || dropLink.kind === 'album') {
    if (!dropLink.hasPasscode) {
      try {
        const keyStr = await getLocalDropKey(dropLink.token);
        if (keyStr) {
          const key = await importRawAesKey(keyStr);
          const meta = await decryptDropMeta(key, dropLink.encryptedMeta, dropLink.token);
          if (meta.title) return meta.title;
        }
      } catch {
        // Fallback to non-sensitive item count label
      }
    }
    const count = dropLink.itemCount ?? dropLink.itemIds?.length ?? 2;
    return `Album · ${count} items`;
  }
  return 'Encrypted item';
}

export function getDropLinkDisplayTitle(
  dropLink: DropLinkSummary,
  itemById: ReadonlyMap<string, DecryptedFeedItem>,
  resolvedTitles?: ReadonlyMap<string, string>
): string {
  const cached = resolvedTitles?.get(dropLink.id);
  if (cached) return cached;
  if (dropLink.itemId && itemById.has(dropLink.itemId)) {
    return getDropLinkItemTitle(itemById.get(dropLink.itemId));
  }
  if ((dropLink.itemCount ?? 1) > 1 || dropLink.kind === 'album') {
    const count = dropLink.itemCount ?? dropLink.itemIds?.length ?? 2;
    return `Album · ${count} items`;
  }
  return 'Encrypted item';
}

export function formatDropLinkExpiry(
  expiresAt: string | null,
  nowMs = Date.now()
): { label: string; urgent: boolean } {
  if (!expiresAt) return { label: "Doesn't expire", urgent: false };
  return formatExpiryRemaining(expiresAt, nowMs);
}

export function formatDropDownloadCount(count: number, maxDownloads?: number | null): string {
  if (maxDownloads === 1) {
    return count > 0 ? 'Burned (1/1)' : 'Burn after 1';
  }
  if (maxDownloads != null && maxDownloads > 1) {
    return `${count}/${maxDownloads} downloads`;
  }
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
  const next: DropLinkSummary[] = [];
  for (const dl of dropLinks) {
    if (dl.kind === 'album' || dl.itemId === null) {
      const remaining = (dl.itemIds ?? []).filter((id) => !idSet.has(id));
      if (remaining.length > 0) {
        next.push({
          ...dl,
          itemIds: remaining,
          itemCount: remaining.length,
        });
      }
      continue;
    }
    if (!idSet.has(dl.itemId)) {
      next.push(dl);
    }
  }
  return next;
}
