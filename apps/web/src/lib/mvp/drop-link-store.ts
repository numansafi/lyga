import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createJsonFileStore } from '../local-json-store.ts';
import { getSupabaseAdmin } from '../supabase-admin.ts';
import type {
  DropLinkExpiryInput,
  DropLinkItemRecord,
  DropLinkKind,
  DropLinkRecord,
  DropLinkSummary,
} from './constants.ts';

interface LocalDropLinksData {
  links: DropLinkRecord[];
}

interface LocalMvpCascadeView {
  workspaces?: Array<{ id: string }>;
  items?: Array<{ id: string; workspace_id: string }>;
}

const dropLinksStore = createJsonFileStore<LocalDropLinksData>({
  filename: 'drop-links.json',
  envDirVar: 'LYGA_MVP_DIR',
  defaultValue: () => ({ links: [] }),
});

const mvpCascadeStore = createJsonFileStore<LocalMvpCascadeView>({
  filename: 'mvp.json',
  envDirVar: 'LYGA_MVP_DIR',
  defaultValue: () => ({}),
});

const DROP_LINK_COLUMNS =
  'id, workspace_id, item_id, token, kind, format_version, encrypted_meta, encrypted_body, blob_key, owns_blob, size_bytes, chunk_count, download_count, max_downloads, passcode_wrapped_key, album_manifest, item_count, expires_at, revoked_at, created_at';

const DROP_LINK_SUMMARY_COLUMNS =
  'id, item_id, token, kind, format_version, encrypted_meta, size_bytes, download_count, max_downloads, passcode_wrapped_key, item_count, expires_at, created_at';

const DROP_LINK_ITEM_COLUMNS =
  'drop_link_id, item_id, position, blob_key, owns_blob, format_version, chunk_count, size_bytes';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface DropLinkItemCreateInput {
  itemId: string;
  position: number;
  blobKey: string | null;
  ownsBlob: boolean;
  formatVersion: 0 | 1 | 2;
  chunkCount: number;
  sizeBytes: number;
}

export function computeDropExpiresAt(
  expiry: DropLinkExpiryInput,
  nowMs = Date.now()
): string | null {
  if (typeof expiry === 'object' && expiry !== null) {
    return new Date(nowMs + Math.round(expiry.customSeconds) * 1000).toISOString();
  }
  if (expiry === '1h') return new Date(nowMs + HOUR_MS).toISOString();
  if (expiry === '24h') return new Date(nowMs + DAY_MS).toISOString();
  if (expiry === '7d') return new Date(nowMs + 7 * DAY_MS).toISOString();
  return null;
}

function mapDropLinkItemRow(row: Record<string, unknown>): DropLinkItemRecord {
  return {
    drop_link_id: String(row.drop_link_id),
    item_id: String(row.item_id),
    position: Number(row.position ?? 0),
    blob_key: row.blob_key == null ? null : String(row.blob_key),
    owns_blob: Boolean(row.owns_blob),
    format_version: Number(row.format_version ?? 1) as 0 | 1 | 2,
    chunk_count: Number(row.chunk_count ?? 0),
    size_bytes: Number(row.size_bytes ?? 0),
  };
}

function mapDropLinkRow(
  row: Record<string, unknown>,
  items?: DropLinkItemRecord[]
): DropLinkRecord {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    item_id: row.item_id == null ? null : String(row.item_id),
    token: String(row.token),
    kind: row.kind as DropLinkKind,
    format_version: Number(row.format_version) as 0 | 1 | 2,
    encrypted_meta: String(row.encrypted_meta),
    encrypted_body: row.encrypted_body == null ? null : String(row.encrypted_body),
    blob_key: row.blob_key == null ? null : String(row.blob_key),
    owns_blob: Boolean(row.owns_blob),
    size_bytes: Number(row.size_bytes ?? 0),
    chunk_count: Number(row.chunk_count ?? 0),
    download_count: Number(row.download_count ?? 0),
    max_downloads: row.max_downloads == null ? null : Number(row.max_downloads),
    passcode_wrapped_key:
      row.passcode_wrapped_key == null ? null : String(row.passcode_wrapped_key),
    album_manifest: row.album_manifest == null ? null : String(row.album_manifest),
    item_count: Number(row.item_count ?? 1),
    ...(items ? { items } : {}),
    expires_at: row.expires_at == null ? null : String(row.expires_at),
    revoked_at: row.revoked_at == null ? null : String(row.revoked_at),
    created_at: String(row.created_at),
  };
}

function toDropLinkSummary(
  record: {
    id: string;
    item_id: string | null;
    token: string;
    kind: DropLinkKind;
    format_version: number;
    encrypted_meta: string;
    size_bytes: number;
    download_count: number;
    max_downloads?: number | null;
    passcode_wrapped_key?: string | null;
    item_count?: number;
    items?: DropLinkItemRecord[];
    expires_at: string | null;
    created_at: string;
  },
  overrideItemIds?: string[]
): DropLinkSummary {
  const derivedItemIds =
    overrideItemIds ??
    (Array.isArray(record.items) && record.items.length > 0
      ? [...record.items].sort((a, b) => a.position - b.position).map((it) => it.item_id)
      : record.item_id
        ? [record.item_id]
        : []);
  const itemCount =
    overrideItemIds && overrideItemIds.length > 0
      ? overrideItemIds.length
      : Number(record.item_count ?? (derivedItemIds.length || 1));
  return {
    id: record.id,
    itemId: record.item_id,
    ...(derivedItemIds.length > 0 ? { itemIds: derivedItemIds } : {}),
    token: record.token,
    kind: record.kind,
    formatVersion: Number(record.format_version) as 0 | 1 | 2,
    encryptedMeta: record.encrypted_meta,
    sizeBytes: Number(record.size_bytes ?? 0),
    downloadCount: Number(record.download_count ?? 0),
    maxDownloads: record.max_downloads == null ? null : Number(record.max_downloads),
    hasPasscode: Boolean(record.passcode_wrapped_key),
    itemCount,
    expiresAt: record.expires_at,
    createdAt: record.created_at,
  };
}

function isLinkExpired(expiresAt: string | null, nowMs: number): boolean {
  return expiresAt !== null && new Date(expiresAt).getTime() <= nowMs;
}

function isDownloadLimitReached(
  downloadCount: number,
  maxDownloads: number | null | undefined
): boolean {
  return maxDownloads != null && downloadCount >= maxDownloads;
}

async function getLocalActiveItemIdsForWorkspace(
  workspaceId: string
): Promise<Set<string> | null> {
  const mvp = await mvpCascadeStore.read();
  if (!Array.isArray(mvp.workspaces)) {
    return null;
  }
  if (!mvp.workspaces.some((ws) => ws.id === workspaceId)) {
    return new Set<string>();
  }
  const items = Array.isArray(mvp.items) ? mvp.items : [];
  return new Set(
    items.filter((item) => item.workspace_id === workspaceId).map((item) => item.id)
  );
}

export async function createDropLink(input: {
  workspaceId: string;
  itemId: string | null;
  items?: readonly DropLinkItemCreateInput[];
  token?: string;
  kind: DropLinkKind;
  formatVersion: 0 | 1 | 2;
  encryptedMeta: string;
  encryptedBody?: string | null;
  blobKey?: string | null;
  ownsBlob: boolean;
  sizeBytes: number;
  chunkCount: number;
  maxDownloads?: number | null;
  passcodeWrappedKey?: string | null;
  albumManifest?: string | null;
  itemCount?: number;
  expiry: DropLinkExpiryInput;
  nowMs?: number;
}): Promise<DropLinkSummary> {
  const nowMs = input.nowMs ?? Date.now();
  const id = randomUUID();
  const token = input.token?.trim() || randomBytes(16).toString('base64url');
  const maxDownloads = input.maxDownloads ?? null;
  const passcodeWrappedKey = input.passcodeWrappedKey ?? null;
  const albumManifest = input.albumManifest ?? null;
  const albumItems: DropLinkItemRecord[] = (input.items ?? []).map((it) => ({
    drop_link_id: id,
    item_id: it.itemId,
    position: it.position,
    blob_key: it.blobKey,
    owns_blob: it.ownsBlob,
    format_version: it.formatVersion,
    chunk_count: it.chunkCount,
    size_bytes: it.sizeBytes,
  }));
  const itemCount = input.itemCount ?? (albumItems.length > 0 ? albumItems.length : 1);

  const dbRow = {
    id,
    workspace_id: input.workspaceId,
    item_id: input.itemId,
    token,
    kind: input.kind,
    format_version: input.formatVersion,
    encrypted_meta: input.encryptedMeta,
    encrypted_body: input.encryptedBody ?? null,
    blob_key: input.blobKey ?? null,
    owns_blob: input.ownsBlob,
    size_bytes: input.sizeBytes,
    chunk_count: input.chunkCount,
    download_count: 0,
    max_downloads: maxDownloads,
    passcode_wrapped_key: passcodeWrappedKey,
    album_manifest: albumManifest,
    item_count: itemCount,
    expires_at: computeDropExpiresAt(input.expiry, nowMs),
    revoked_at: null,
    created_at: new Date(nowMs).toISOString(),
  };

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('drop_links')
      .insert(dbRow)
      .select(DROP_LINK_SUMMARY_COLUMNS)
      .single();
    if (error) {
      throw new Error(`Failed to create drop link: ${error.message}`);
    }
    if (albumItems.length > 0) {
      const { error: itemsErr } = await supabase.from('drop_link_items').insert(albumItems);
      if (itemsErr) {
        await supabase.from('drop_links').delete().eq('id', id);
        throw new Error(`Failed to create drop link items: ${itemsErr.message}`);
      }
    }
    const itemIds = albumItems.map((it) => it.item_id);
    return toDropLinkSummary(
      data as Parameters<typeof toDropLinkSummary>[0],
      itemIds.length > 0 ? itemIds : undefined
    );
  }

  const record: DropLinkRecord = {
    ...dbRow,
    ...(albumItems.length > 0 ? { items: albumItems } : {}),
  };

  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    if (data.links.some((link) => link.token === record.token)) {
      throw new Error('Failed to create drop link: duplicate token');
    }
    data.links.push(record);
    await dropLinksStore.write(data);
    return toDropLinkSummary(record);
  });
}

export async function listWorkspaceDropLinks(
  workspaceId: string,
  nowMs = Date.now()
): Promise<DropLinkSummary[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const nowIso = new Date(nowMs).toISOString();
    const { data, error } = await supabase
      .from('drop_links')
      .select(DROP_LINK_SUMMARY_COLUMNS)
      .eq('workspace_id', workspaceId)
      .is('revoked_at', null)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('created_at', { ascending: false });
    if (error) {
      throw new Error(`Failed to list drop links: ${error.message}`);
    }

    const activeRows = (data ?? [])
      .map((row) => row as Parameters<typeof toDropLinkSummary>[0])
      .filter((row) => !isDownloadLimitReached(Number(row.download_count ?? 0), row.max_downloads));

    const albumIds = activeRows
      .filter((r) => r.kind === 'album' || r.item_id == null || Number(r.item_count ?? 1) > 1)
      .map((r) => r.id);

    const albumItemMap = new Map<string, string[]>();
    if (albumIds.length > 0) {
      const { data: itemRows, error: itemErr } = await supabase
        .from('drop_link_items')
        .select('drop_link_id, item_id, position')
        .in('drop_link_id', albumIds)
        .order('position', { ascending: true });
      if (itemErr) {
        throw new Error(`Failed to load drop album items: ${itemErr.message}`);
      }
      for (const r of (itemRows ?? []) as Array<{ drop_link_id: string; item_id: string }>) {
        const list = albumItemMap.get(r.drop_link_id) ?? [];
        list.push(r.item_id);
        albumItemMap.set(r.drop_link_id, list);
      }
    }

    return activeRows
      .filter((row) => {
        if (row.item_id != null && row.kind !== 'album') return true;
        return (albumItemMap.get(row.id)?.length ?? 0) > 0;
      })
      .map((row) => toDropLinkSummary(row, albumItemMap.get(row.id)));
  }

  const [data, activeItemIds] = await Promise.all([
    dropLinksStore.read(),
    getLocalActiveItemIdsForWorkspace(workspaceId),
  ]);

  const active = data.links
    .filter((link) => {
      if (link.workspace_id !== workspaceId || link.revoked_at !== null) return false;
      if (isLinkExpired(link.expires_at, nowMs)) return false;
      if (isDownloadLimitReached(link.download_count, link.max_downloads)) return false;
      if (!activeItemIds) return true;
      if (link.kind === 'album' || link.item_id === null) {
        const items = link.items ?? [];
        return items.some((it) => activeItemIds.has(it.item_id));
      }
      return activeItemIds.has(link.item_id);
    })
    .map((link) => {
      if ((link.kind === 'album' || link.item_id === null) && activeItemIds && link.items) {
        const survivingIds = [...link.items]
          .sort((a, b) => a.position - b.position)
          .filter((it) => activeItemIds.has(it.item_id))
          .map((it) => it.item_id);
        return { link, survivingIds };
      }
      return { link, survivingIds: undefined };
    });

  return [...active]
    .reverse()
    .sort(
      (a, b) => new Date(b.link.created_at).getTime() - new Date(a.link.created_at).getTime()
    )
    .map(({ link, survivingIds }) => toDropLinkSummary(link, survivingIds));
}

export async function countActiveWorkspaceDropLinks(
  workspaceId: string,
  nowMs = Date.now()
): Promise<number> {
  const active = await listWorkspaceDropLinks(workspaceId, nowMs);
  return active.length;
}

export async function revokeDropLinkWithBlobs(
  workspaceId: string,
  dropLinkId: string
): Promise<{ ok: true; ownedBlobKeys: string[] } | { ok: false; reason: 'not_found' }> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('drop_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', dropLinkId)
      .eq('workspace_id', workspaceId)
      .is('revoked_at', null)
      .select('owns_blob, blob_key, item_id, kind')
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to revoke drop link: ${error.message}`);
    }
    if (!data) {
      return { ok: false, reason: 'not_found' };
    }
    const keys: string[] = [];
    if (data.owns_blob && data.blob_key) {
      keys.push(String(data.blob_key));
    }
    if (data.kind === 'album' || data.item_id == null) {
      const { data: albumRows } = await supabase
        .from('drop_link_items')
        .select('blob_key')
        .eq('drop_link_id', dropLinkId)
        .eq('owns_blob', true);
      for (const row of (albumRows ?? []) as Array<{ blob_key?: string | null }>) {
        if (row.blob_key) keys.push(row.blob_key);
      }
    }
    return { ok: true, ownedBlobKeys: Array.from(new Set(keys)) };
  }

  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const target = data.links.find(
      (link) =>
        link.id === dropLinkId && link.workspace_id === workspaceId && link.revoked_at === null
    );
    if (!target) {
      return { ok: false, reason: 'not_found' } as const;
    }
    target.revoked_at = new Date().toISOString();
    await dropLinksStore.write(data);

    const keys: string[] = [];
    if (target.owns_blob && target.blob_key) {
      keys.push(target.blob_key);
    }
    for (const item of target.items ?? []) {
      if (item.owns_blob && item.blob_key) {
        keys.push(item.blob_key);
      }
    }
    return { ok: true, ownedBlobKeys: Array.from(new Set(keys)) } as const;
  });
}

export async function revokeDropLink(
  workspaceId: string,
  dropLinkId: string
): Promise<{ ok: true; ownedBlobKey: string | null } | { ok: false; reason: 'not_found' }> {
  const res = await revokeDropLinkWithBlobs(workspaceId, dropLinkId);
  if (!res.ok) return res;
  return { ok: true, ownedBlobKey: res.ownedBlobKeys[0] ?? null };
}

export async function updateDropLinkExpiry(
  workspaceId: string,
  dropLinkId: string,
  expiry: DropLinkExpiryInput,
  nowMs = Date.now()
): Promise<{ ok: true; dropLink: DropLinkSummary } | { ok: false; reason: 'not_found' }> {
  const nextExpiresAt = computeDropExpiresAt(expiry, nowMs);
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const nowIso = new Date(nowMs).toISOString();
    const { data, error } = await supabase
      .from('drop_links')
      .update({ expires_at: nextExpiresAt })
      .eq('id', dropLinkId)
      .eq('workspace_id', workspaceId)
      .is('revoked_at', null)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .select(DROP_LINK_SUMMARY_COLUMNS)
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to update drop link expiry: ${error.message}`);
    }
    if (!data) {
      return { ok: false, reason: 'not_found' };
    }
    const row = data as Parameters<typeof toDropLinkSummary>[0];
    if (isDownloadLimitReached(Number(row.download_count ?? 0), row.max_downloads)) {
      return { ok: false, reason: 'not_found' };
    }
    return {
      ok: true,
      dropLink: toDropLinkSummary(row),
    };
  }

  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const target = data.links.find(
      (link) =>
        link.id === dropLinkId &&
        link.workspace_id === workspaceId &&
        link.revoked_at === null &&
        !isLinkExpired(link.expires_at, nowMs) &&
        !isDownloadLimitReached(link.download_count, link.max_downloads)
    );
    if (!target) {
      return { ok: false, reason: 'not_found' } as const;
    }
    target.expires_at = nextExpiresAt;
    await dropLinksStore.write(data);
    return {
      ok: true,
      dropLink: toDropLinkSummary(target),
    } as const;
  });
}

export async function getPublicDropLink(
  token: string,
  nowMs = Date.now(),
  options?: { ignoreDownloadLimit?: boolean }
): Promise<
  | { ok: true; record: DropLinkRecord }
  | { ok: false; reason: 'not_found' | 'expired' | 'revoked' | 'limit_reached' }
> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('drop_links')
      .select(DROP_LINK_COLUMNS)
      .eq('token', token)
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to load drop link: ${error.message}`);
    }
    if (!data) {
      return { ok: false, reason: 'not_found' };
    }
    let items: DropLinkItemRecord[] | undefined;
    const isAlbumRow = data.kind === 'album' || data.item_id == null;
    if (isAlbumRow) {
      const { data: itemRows, error: itemErr } = await supabase
        .from('drop_link_items')
        .select(DROP_LINK_ITEM_COLUMNS)
        .eq('drop_link_id', String(data.id))
        .order('position', { ascending: true });
      if (itemErr) {
        throw new Error(`Failed to load drop album items: ${itemErr.message}`);
      }
      items = (itemRows ?? []).map((r) => mapDropLinkItemRow(r as Record<string, unknown>));
      if (items.length === 0) {
        return { ok: false, reason: 'not_found' };
      }
    }
    const record = mapDropLinkRow(data as Record<string, unknown>, items);
    if (record.revoked_at !== null) {
      return { ok: false, reason: 'revoked' };
    }
    if (isLinkExpired(record.expires_at, nowMs)) {
      return { ok: false, reason: 'expired' };
    }
    if (
      !options?.ignoreDownloadLimit &&
      isDownloadLimitReached(record.download_count, record.max_downloads)
    ) {
      return { ok: false, reason: 'limit_reached' };
    }
    return { ok: true, record };
  }

  const data = await dropLinksStore.read();
  const record = data.links.find((link) => link.token === token);
  if (!record) {
    return { ok: false, reason: 'not_found' };
  }
  const activeItemIds = await getLocalActiveItemIdsForWorkspace(record.workspace_id);
  let resolvedRecord = record;
  if (record.kind === 'album' || record.item_id === null) {
    const sorted = [...(record.items ?? [])].sort((a, b) => a.position - b.position);
    const surviving = activeItemIds ? sorted.filter((it) => activeItemIds.has(it.item_id)) : sorted;
    if (surviving.length === 0) {
      return { ok: false, reason: 'not_found' };
    }
    resolvedRecord = { ...record, items: surviving };
  } else if (activeItemIds && !activeItemIds.has(record.item_id)) {
    return { ok: false, reason: 'not_found' };
  }

  if (resolvedRecord.revoked_at !== null) {
    return { ok: false, reason: 'revoked' };
  }
  if (isLinkExpired(resolvedRecord.expires_at, nowMs)) {
    return { ok: false, reason: 'expired' };
  }
  if (
    !options?.ignoreDownloadLimit &&
    isDownloadLimitReached(resolvedRecord.download_count, resolvedRecord.max_downloads)
  ) {
    return { ok: false, reason: 'limit_reached' };
  }
  return { ok: true, record: resolvedRecord };
}

export async function consumeDropDownload(
  dropLinkId: string,
  nowMs = Date.now()
): Promise<
  | { ok: true; newCount: number; maxDownloads: number | null }
  | { ok: false; reason: 'not_found' | 'expired' | 'revoked' | 'limit_reached' }
> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase.rpc('consume_drop_download', {
      p_drop_id: dropLinkId,
    });
    if (error) {
      throw new Error(`Failed to consume drop download: ${error.message}`);
    }
    const row = Array.isArray(data) ? data[0] : data;
    const allowed = Boolean((row as { allowed?: unknown } | null)?.allowed);
    if (allowed) {
      const r = row as { new_count?: unknown; max_downloads?: unknown };
      return {
        ok: true,
        newCount: Number(r.new_count ?? 1),
        maxDownloads: r.max_downloads == null ? null : Number(r.max_downloads),
      };
    }

    const { data: stateRow } = await supabase
      .from('drop_links')
      .select('revoked_at, expires_at, download_count, max_downloads')
      .eq('id', dropLinkId)
      .maybeSingle();
    if (!stateRow) return { ok: false, reason: 'not_found' };
    if (stateRow.revoked_at !== null) return { ok: false, reason: 'revoked' };
    if (isLinkExpired(stateRow.expires_at as string | null, nowMs)) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: false, reason: 'limit_reached' };
  }

  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const target = data.links.find((link) => link.id === dropLinkId);
    if (!target) {
      return { ok: false, reason: 'not_found' } as const;
    }
    if (target.revoked_at !== null) {
      return { ok: false, reason: 'revoked' } as const;
    }
    if (isLinkExpired(target.expires_at, nowMs)) {
      return { ok: false, reason: 'expired' } as const;
    }
    if (isDownloadLimitReached(target.download_count, target.max_downloads)) {
      return { ok: false, reason: 'limit_reached' } as const;
    }
    target.download_count += 1;
    await dropLinksStore.write(data);
    return {
      ok: true,
      newCount: target.download_count,
      maxDownloads: target.max_downloads ?? null,
    } as const;
  });
}

export async function cleanupLocalDropLinksForItems(
  workspaceId: string,
  itemIds: readonly string[]
): Promise<string[]> {
  const idSet = new Set(itemIds.map((id) => id.trim()).filter(Boolean));
  if (idSet.size === 0) return [];
  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const ownedBlobKeys: string[] = [];
    const remaining: DropLinkRecord[] = [];
    let mutated = false;

    for (const link of data.links) {
      if (link.workspace_id !== workspaceId) {
        remaining.push(link);
        continue;
      }
      if (link.kind === 'album' || link.item_id === null) {
        const items = link.items ?? [];
        const keptItems: DropLinkItemRecord[] = [];
        for (const it of items) {
          if (idSet.has(it.item_id)) {
            mutated = true;
            if (it.owns_blob && it.blob_key) {
              ownedBlobKeys.push(it.blob_key);
            }
          } else {
            keptItems.push(it);
          }
        }
        if (keptItems.length > 0) {
          if (keptItems.length !== items.length) {
            remaining.push({
              ...link,
              items: keptItems,
              item_count: keptItems.length,
            });
          } else {
            remaining.push(link);
          }
        } else {
          mutated = true;
          if (link.owns_blob && link.blob_key) {
            ownedBlobKeys.push(link.blob_key);
          }
        }
        continue;
      }

      if (idSet.has(link.item_id)) {
        mutated = true;
        if (link.owns_blob && link.blob_key) {
          ownedBlobKeys.push(link.blob_key);
        }
      } else {
        remaining.push(link);
      }
    }

    if (mutated || remaining.length !== data.links.length) {
      data.links = remaining;
      await dropLinksStore.write(data);
    }
    return Array.from(new Set(ownedBlobKeys));
  });
}

export async function cleanupLocalDropLinksForWorkspace(
  workspaceId: string
): Promise<string[]> {
  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const ownedBlobKeys: string[] = [];
    const remaining: DropLinkRecord[] = [];
    for (const link of data.links) {
      if (link.workspace_id === workspaceId) {
        if (link.owns_blob && link.blob_key) {
          ownedBlobKeys.push(link.blob_key);
        }
        for (const it of link.items ?? []) {
          if (it.owns_blob && it.blob_key) {
            ownedBlobKeys.push(it.blob_key);
          }
        }
      } else {
        remaining.push(link);
      }
    }
    if (remaining.length !== data.links.length) {
      data.links = remaining;
      await dropLinksStore.write(data);
    }
    return Array.from(new Set(ownedBlobKeys));
  });
}

export async function collectOwnedDropBlobKeysForSupabase(
  supabase: SupabaseClient,
  workspaceId: string,
  itemIds?: readonly string[]
): Promise<string[]> {
  const keys = new Set<string>();
  let linkQuery = supabase
    .from('drop_links')
    .select('id, blob_key, owns_blob')
    .eq('workspace_id', workspaceId);

  if (itemIds !== undefined) {
    const ids = Array.from(new Set(itemIds.map((id) => id.trim()).filter(Boolean)));
    if (ids.length === 0) return [];
    const directRes = await linkQuery.eq('owns_blob', true).in('item_id', ids);
    if (directRes.error) {
      throw new Error(`Failed to collect owned drop blobs: ${directRes.error.message}`);
    }
    for (const row of (directRes.data ?? []) as Array<{ blob_key?: string | null }>) {
      if (row.blob_key) keys.add(row.blob_key);
    }
    try {
      const itemRes = await supabase
        .from('drop_link_items')
        .select('blob_key')
        .eq('owns_blob', true)
        .in('item_id', ids);
      if (!itemRes.error) {
        for (const row of (itemRes.data ?? []) as Array<{ blob_key?: string | null }>) {
          if (row.blob_key) keys.add(row.blob_key);
        }
      }
    } catch {
      // Tolerate mocks or pre-migration environments without drop_link_items
    }
    return Array.from(keys);
  }

  const { data, error } = await linkQuery;
  if (error) {
    throw new Error(`Failed to collect owned drop blobs: ${error.message}`);
  }
  const dropLinkIds: string[] = [];
  for (const row of (data ?? []) as Array<{
    id: string;
    blob_key?: string | null;
    owns_blob?: boolean;
  }>) {
    dropLinkIds.push(row.id);
    if (row.owns_blob && row.blob_key) {
      keys.add(row.blob_key);
    }
  }
  if (dropLinkIds.length > 0) {
    try {
      const { data: itemRows, error: itemErr } = await supabase
        .from('drop_link_items')
        .select('blob_key')
        .eq('owns_blob', true)
        .in('drop_link_id', dropLinkIds);
      if (!itemErr) {
        for (const row of (itemRows ?? []) as Array<{ blob_key?: string | null }>) {
          if (row.blob_key) keys.add(row.blob_key);
        }
      }
    } catch {
      // Tolerate mocks or pre-migration environments without drop_link_items
    }
  }
  return Array.from(keys);
}
