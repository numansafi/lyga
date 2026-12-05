import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createJsonFileStore } from '../local-json-store.ts';
import { getSupabaseAdmin } from '../supabase-admin.ts';
import type {
  DropLinkExpiry,
  DropLinkExpiryInput,
  DropLinkRecord,
  DropLinkSummary,
  FeedItemKind,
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
  'id, workspace_id, item_id, token, kind, format_version, encrypted_meta, encrypted_body, blob_key, owns_blob, size_bytes, chunk_count, download_count, expires_at, revoked_at, created_at';

const DROP_LINK_SUMMARY_COLUMNS =
  'id, item_id, token, kind, format_version, encrypted_meta, size_bytes, download_count, expires_at, created_at';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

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

function mapDropLinkRow(row: Record<string, unknown>): DropLinkRecord {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    item_id: String(row.item_id),
    token: String(row.token),
    kind: row.kind as FeedItemKind,
    format_version: Number(row.format_version) as 0 | 1 | 2,
    encrypted_meta: String(row.encrypted_meta),
    encrypted_body: row.encrypted_body == null ? null : String(row.encrypted_body),
    blob_key: row.blob_key == null ? null : String(row.blob_key),
    owns_blob: Boolean(row.owns_blob),
    size_bytes: Number(row.size_bytes ?? 0),
    chunk_count: Number(row.chunk_count ?? 0),
    download_count: Number(row.download_count ?? 0),
    expires_at: row.expires_at == null ? null : String(row.expires_at),
    revoked_at: row.revoked_at == null ? null : String(row.revoked_at),
    created_at: String(row.created_at),
  };
}

function toDropLinkSummary(record: {
  id: string;
  item_id: string;
  token: string;
  kind: FeedItemKind;
  format_version: number;
  encrypted_meta: string;
  size_bytes: number;
  download_count: number;
  expires_at: string | null;
  created_at: string;
}): DropLinkSummary {
  return {
    id: record.id,
    itemId: record.item_id,
    token: record.token,
    kind: record.kind,
    formatVersion: Number(record.format_version) as 0 | 1 | 2,
    encryptedMeta: record.encrypted_meta,
    sizeBytes: Number(record.size_bytes ?? 0),
    downloadCount: Number(record.download_count ?? 0),
    expiresAt: record.expires_at,
    createdAt: record.created_at,
  };
}

function isLinkExpired(expiresAt: string | null, nowMs: number): boolean {
  return expiresAt !== null && new Date(expiresAt).getTime() <= nowMs;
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
  itemId: string;
  token?: string;
  kind: FeedItemKind;
  formatVersion: 0 | 1 | 2;
  encryptedMeta: string;
  encryptedBody?: string | null;
  blobKey?: string | null;
  ownsBlob: boolean;
  sizeBytes: number;
  chunkCount: number;
  expiry: DropLinkExpiryInput;
  nowMs?: number;
}): Promise<DropLinkSummary> {
  const nowMs = input.nowMs ?? Date.now();
  const record: DropLinkRecord = {
    id: randomUUID(),
    workspace_id: input.workspaceId,
    item_id: input.itemId,
    token: input.token?.trim() || randomBytes(16).toString('base64url'),
    kind: input.kind,
    format_version: input.formatVersion,
    encrypted_meta: input.encryptedMeta,
    encrypted_body: input.encryptedBody ?? null,
    blob_key: input.blobKey ?? null,
    owns_blob: input.ownsBlob,
    size_bytes: input.sizeBytes,
    chunk_count: input.chunkCount,
    download_count: 0,
    expires_at: computeDropExpiresAt(input.expiry, nowMs),
    revoked_at: null,
    created_at: new Date(nowMs).toISOString(),
  };

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('drop_links')
      .insert(record)
      .select(DROP_LINK_SUMMARY_COLUMNS)
      .single();
    if (error) {
      throw new Error(`Failed to create drop link: ${error.message}`);
    }
    return toDropLinkSummary(data as Parameters<typeof toDropLinkSummary>[0]);
  }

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
    return (data ?? []).map((row) =>
      toDropLinkSummary(row as Parameters<typeof toDropLinkSummary>[0])
    );
  }

  const [data, activeItemIds] = await Promise.all([
    dropLinksStore.read(),
    getLocalActiveItemIdsForWorkspace(workspaceId),
  ]);

  const active = data.links.filter(
    (link) =>
      link.workspace_id === workspaceId &&
      link.revoked_at === null &&
      !isLinkExpired(link.expires_at, nowMs) &&
      (!activeItemIds || activeItemIds.has(link.item_id))
  );

  return [...active]
    .reverse()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(toDropLinkSummary);
}

export async function revokeDropLink(
  workspaceId: string,
  dropLinkId: string
): Promise<{ ok: true; ownedBlobKey: string | null } | { ok: false; reason: 'not_found' }> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from('drop_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', dropLinkId)
      .eq('workspace_id', workspaceId)
      .is('revoked_at', null)
      .select('owns_blob, blob_key')
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to revoke drop link: ${error.message}`);
    }
    if (!data) {
      return { ok: false, reason: 'not_found' };
    }
    return {
      ok: true,
      ownedBlobKey: data.owns_blob ? ((data.blob_key as string | null) ?? null) : null,
    };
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
    return {
      ok: true,
      ownedBlobKey: target.owns_blob ? target.blob_key : null,
    } as const;
  });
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
    return {
      ok: true,
      dropLink: toDropLinkSummary(data as Parameters<typeof toDropLinkSummary>[0]),
    };
  }

  return dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const target = data.links.find(
      (link) =>
        link.id === dropLinkId &&
        link.workspace_id === workspaceId &&
        link.revoked_at === null &&
        !isLinkExpired(link.expires_at, nowMs)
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
  nowMs = Date.now()
): Promise<
  { ok: true; record: DropLinkRecord } | { ok: false; reason: 'not_found' | 'expired' | 'revoked' }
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
    const record = mapDropLinkRow(data as Record<string, unknown>);
    if (record.revoked_at !== null) {
      return { ok: false, reason: 'revoked' };
    }
    if (isLinkExpired(record.expires_at, nowMs)) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: true, record };
  }

  const data = await dropLinksStore.read();
  const record = data.links.find((link) => link.token === token);
  if (!record) {
    return { ok: false, reason: 'not_found' };
  }
  const activeItemIds = await getLocalActiveItemIdsForWorkspace(record.workspace_id);
  if (activeItemIds && !activeItemIds.has(record.item_id)) {
    return { ok: false, reason: 'not_found' };
  }
  if (record.revoked_at !== null) {
    return { ok: false, reason: 'revoked' };
  }
  if (isLinkExpired(record.expires_at, nowMs)) {
    return { ok: false, reason: 'expired' };
  }
  return { ok: true, record };
}

export async function incrementDropDownloadCount(dropLinkId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.rpc('increment_drop_download_count', {
      p_drop_id: dropLinkId,
    });
    if (error) {
      throw new Error(`Failed to increment drop download count: ${error.message}`);
    }
    return;
  }

  await dropLinksStore.withLock(async () => {
    const data = await dropLinksStore.read();
    const target = data.links.find((link) => link.id === dropLinkId);
    if (!target) return;
    target.download_count += 1;
    await dropLinksStore.write(data);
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
    for (const link of data.links) {
      if (link.workspace_id === workspaceId && idSet.has(link.item_id)) {
        if (link.owns_blob && link.blob_key) {
          ownedBlobKeys.push(link.blob_key);
        }
      } else {
        remaining.push(link);
      }
    }
    if (remaining.length !== data.links.length) {
      data.links = remaining;
      await dropLinksStore.write(data);
    }
    return ownedBlobKeys;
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
      } else {
        remaining.push(link);
      }
    }
    if (remaining.length !== data.links.length) {
      data.links = remaining;
      await dropLinksStore.write(data);
    }
    return ownedBlobKeys;
  });
}

export async function collectOwnedDropBlobKeysForSupabase(
  supabase: SupabaseClient,
  workspaceId: string,
  itemIds?: readonly string[]
): Promise<string[]> {
  let query = supabase
    .from('drop_links')
    .select('blob_key')
    .eq('workspace_id', workspaceId)
    .eq('owns_blob', true);
  if (itemIds !== undefined) {
    const ids = Array.from(new Set(itemIds.map((id) => id.trim()).filter(Boolean)));
    if (ids.length === 0) return [];
    query = query.in('item_id', ids);
  }
  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to collect owned drop blobs: ${error.message}`);
  }
  return (data ?? [])
    .map((row) => (row as { blob_key?: string | null }).blob_key)
    .filter((k): k is string => Boolean(k));
}
