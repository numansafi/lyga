'use client';

import { getSiteOrigin } from '../hosts.ts';
import type { DropLinkExpiry, DropLinkSummary } from './constants.ts';
import { workspaceFetch } from './client-auth.ts';
import { trackEvent } from '../analytics.ts';
import { deriveFileKeyBytes, toBase64Url } from './crypto.ts';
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
import { mapWithConcurrency } from './workspace-blobs.ts';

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
  return typeof window !== 'undefined' ? getSiteOrigin(window.location.origin) : '';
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
      error: err.error ?? 'Upgrade to Lyga Pro to create encrypted share links.',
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
    return mapApiErrorResponse(res, 'Unable to create share link.');
  }
  const data = (await res.json()) as { dropLink: DropLinkSummary };
  trackEvent('drop_link_created');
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
  hkdfKey: CryptoKey | null;
  expiry: DropLinkExpiry | 'custom';
  customSeconds?: number;
  maxDownloads?: number | null;
  passcode?: string | null;
}): Promise<CreateDropLinkResult> {
  const { item, hkdfKey, expiry, customSeconds, maxDownloads, passcode } = params;
  const expiryPayload =
    expiry === 'custom' ? { expiry: 'custom', customSeconds } : { expiry };
  const capPayload = maxDownloads != null ? { maxDownloads } : {};

  if (item.raw.blob_key) {
    if (item.meta.formatVersion !== 2 || !hkdfKey) {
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
}): Promise<CreateDropLinkResult> {
  const { items, title, hkdfKey, expiry, customSeconds, maxDownloads, passcode } = params;

  if (items.length < 2) {
    return { ok: false, error: 'Select at least 2 items to create an album Drop Link.' };
  }

  const expiryPayload =
    expiry === 'custom' ? { expiry: 'custom', customSeconds } : { expiry };
  const token = generateDropToken();
  const albumKeyB64 = generateDropKey();
  const albumKey = await importRawAesKey(albumKeyB64);

  let preparedEntries: Array<{
    manifestEntry: DropAlbumItemManifest;
    apiEntry: { itemId: string; formatVersion: 0 | 2 };
  }>;
  try {
    preparedEntries = await mapWithConcurrency(
      items,
      ALBUM_UPLOAD_CONCURRENCY,
      async (item, idx) => {
      const thumbDataUrl = isSafeImageThumbDataUrl(item.meta.thumbDataUrl)
        ? item.meta.thumbDataUrl
        : undefined;

      if (item.raw.blob_key) {
        if (item.meta.formatVersion !== 2 || !hkdfKey) {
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
    formatVersion: preparedEntries.some((p) => p.apiEntry.formatVersion === 2) ? 2 : 0,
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
  trackEvent('drop_link_created');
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
