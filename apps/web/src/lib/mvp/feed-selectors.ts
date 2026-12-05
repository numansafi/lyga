import {
  DEVICE_PEER_COLORS,
  FREE_MAX_STORAGE_BYTES,
  resolveDeviceColorSlot,
  type FeedItemKind,
  type FeedItemRecord,
} from './constants.ts';
import type { DecryptedItemMeta } from './crypto.ts';

export type TabFilter = 'all' | FeedItemKind;
export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | null;
export type SortMode = 'newest' | 'oldest' | 'largest';

export interface DecryptedFeedItem {
  raw: FeedItemRecord;
  meta: DecryptedItemMeta;
  bodyText: string | null;
}

export interface DeviceOption {
  id: string;
  label: string;
  dotColor: string;
  count: number;
}

export interface LinkPreviewInfo {
  safeHref: string;
  hostname: string;
  pathLabel: string;
  faviconUrl: string;
  youtubeThumbUrl: string | null;
  youtubeEmbedUrl: string | null;
}

export const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'avif', 'heic', 'heif']);
export const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'm4v']);
export const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus', 'weba']);
const TEXT_EXTS = new Set([
  'txt',
  'md',
  'json',
  'csv',
  'log',
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'css',
  'html',
  'yml',
  'yaml',
  'xml',
]);

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes <= 0) return '0 B';
  return '< 1 KB';
}

export function formatStorageBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 100 * 1024 ** 2) return `${Math.max(0.1, bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes <= 0) return '0 MB';
  const mb = bytes / 1024 ** 2;
  if (mb < 0.1) return '< 0.1 MB';
  return `${mb.toFixed(1)} MB`;
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function getDateGroupLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDay) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getFileExtension(fileName?: string): string {
  const match = (fileName ?? '').toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  return match?.[1] ?? 'file';
}

export function splitFileNameParts(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0 && dot < fileName.length - 1 && fileName.length - dot <= 12) {
    return {
      stem: fileName.slice(0, dot),
      ext: fileName.slice(dot),
    };
  }
  return { stem: fileName, ext: '' };
}

export function formatBubbleFileName(fileName: string, maxChars = 64): string {
  if (fileName.length <= maxChars) return fileName;
  const { stem, ext } = splitFileNameParts(fileName);
  const keepStem = Math.max(12, maxChars - ext.length - 1);
  return `${stem.slice(0, keepStem).trimEnd()}…${ext}`;
}

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;
const MAX_MEDIA_PREVIEW_BYTES = 100 * 1024 * 1024;

export function getPreviewSizeLimit(kind: PreviewKind): number | null {
  if (!kind) return null;
  return kind === 'text' ? MAX_TEXT_PREVIEW_BYTES : MAX_MEDIA_PREVIEW_BYTES;
}

export function getPreviewKind(item: DecryptedFeedItem): PreviewKind {
  const mime = (item.meta.mimeType ?? '').toLowerCase();
  const ext = getFileExtension(item.meta.fileName || item.meta.title);
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  if (mime.startsWith('audio/') || AUDIO_EXTS.has(ext)) return 'audio';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.startsWith('text/') || mime === 'application/json' || TEXT_EXTS.has(ext)) return 'text';
  return null;
}

const ACTIVE_CONTENT_MIMES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/xml',
  'application/xml',
]);
const ACTIVE_CONTENT_EXTS = new Set(['html', 'htm', 'xhtml', 'svg', 'xml']);

function normalizeMimeType(rawMime?: string | null): string {
  return (rawMime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isSafeExternalOpenMime(rawMime?: string | null, fileName?: string | null): boolean {
  const mime = normalizeMimeType(rawMime);
  if (mime && ACTIVE_CONTENT_MIMES.has(mime)) return false;
  if (fileName) {
    const ext = getFileExtension(fileName);
    if (ACTIVE_CONTENT_EXTS.has(ext)) return false;
  }
  return true;
}

export function sanitizePreviewBlobMime(pKind: PreviewKind, rawMime?: string | null): string {
  const mime = normalizeMimeType(rawMime);
  if (pKind === 'text') return 'text/plain';
  if (pKind === 'pdf') return 'application/pdf';
  if (!mime || ACTIVE_CONTENT_MIMES.has(mime)) return 'application/octet-stream';
  return mime;
}

function isSafeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function getLinkPreviewInfo(rawUrl: string): LinkPreviewInfo | null {
  try {
    const safeHref = isSafeHttpUrl(rawUrl);
    if (!safeHref) return null;
    const parsed = new URL(safeHref);
    const hostname = parsed.hostname.replace(/^www\./, '');
    const pathPart = `${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`;
    const pathLabel = pathPart ? (pathPart.length > 52 ? `${pathPart.slice(0, 52)}…` : pathPart) : hostname;
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;

    let ytId: string | null = null;
    if (hostname === 'youtu.be') {
      ytId = parsed.pathname.slice(1).split('/')[0] || null;
    } else if (hostname === 'youtube.com' || hostname === 'm.youtube.com') {
      if (parsed.pathname.startsWith('/shorts/')) {
        ytId = parsed.pathname.split('/')[2] || null;
      } else {
        ytId = parsed.searchParams.get('v');
      }
    }
    const validYt = ytId && /^[a-zA-Z0-9_-]{6,20}$/.test(ytId) ? ytId : null;
    const youtubeThumbUrl = validYt ? `https://i.ytimg.com/vi/${validYt}/hqdefault.jpg` : null;
    const youtubeEmbedUrl = validYt
      ? `https://www.youtube-nocookie.com/embed/${validYt}?autoplay=1`
      : null;

    return { safeHref, hostname, pathLabel, faviconUrl, youtubeThumbUrl, youtubeEmbedUrl };
  } catch {
    return null;
  }
}

type FeedKindInput = Pick<FeedItemRecord, 'kind'> | { raw: Pick<FeedItemRecord, 'kind'> };
type VaultBreakdownInput =
  | Pick<FeedItemRecord, 'kind' | 'size_bytes'>
  | { raw: Pick<FeedItemRecord, 'kind' | 'size_bytes'> };

export function countFeedKinds(items: readonly FeedKindInput[]): Record<FeedItemKind, number> {
  const map: Record<FeedItemKind, number> = {
    media: 0,
    link: 0,
    code: 0,
    file: 0,
    text: 0,
  };
  for (const it of items) {
    const raw = 'raw' in it ? it.raw : it;
    map[raw.kind] += 1;
  }
  return map;
}

export function orderDevicesCurrentFirst<T extends { id: string }>(
  devices: readonly T[],
  currentDeviceId: string | null
): T[] {
  if (!currentDeviceId || devices.length <= 1) {
    return [...devices];
  }
  const idx = devices.findIndex((dev) => dev.id === currentDeviceId);
  if (idx <= 0) {
    return [...devices];
  }
  return [devices[idx], ...devices.slice(0, idx), ...devices.slice(idx + 1)];
}

export function buildDeviceOptions(
  devices: Array<{ id: string; label: string; color_slot?: number | null }>,
  items: DecryptedFeedItem[],
  deviceId: string | null,
  myDeviceName: string
): DeviceOption[] {
  const countsByDevice = new Map<string, number>();
  for (const it of items) {
    const sid = it.meta.senderDeviceId ?? deviceId ?? '';
    if (sid) countsByDevice.set(sid, (countsByDevice.get(sid) ?? 0) + 1);
  }

  const opts: DeviceOption[] = [];
  if (deviceId) {
    opts.push({
      id: deviceId,
      label: myDeviceName,
      dotColor: '#2dd4bf',
      count: countsByDevice.get(deviceId) ?? 0,
    });
  }
  const seen = new Set<string>(deviceId ? [deviceId] : []);

  for (const dev of devices) {
    if (!seen.has(dev.id)) {
      seen.add(dev.id);
      const slot = resolveDeviceColorSlot(dev.color_slot, dev.id);
      opts.push({
        id: dev.id,
        label: dev.label,
        dotColor: DEVICE_PEER_COLORS[slot],
        count: countsByDevice.get(dev.id) ?? 0,
      });
    }
  }

  for (const it of items) {
    const sid = it.meta.senderDeviceId;
    if (sid && !seen.has(sid)) {
      seen.add(sid);
      const slot = resolveDeviceColorSlot(null, it.meta.senderLabel || sid);
      opts.push({
        id: sid,
        label: it.meta.senderLabel || 'Paired device',
        dotColor: DEVICE_PEER_COLORS[slot],
        count: countsByDevice.get(sid) ?? 0,
      });
    }
  }

  const labelCounts = new Map<string, number>();
  return opts.map((opt) => {
    const key = opt.label.trim().toLowerCase();
    const seenCount = (labelCounts.get(key) ?? 0) + 1;
    labelCounts.set(key, seenCount);
    return seenCount === 1 ? opt : { ...opt, label: `${opt.label} (${seenCount})` };
  });
}

export function buildCategoryGroups(params: {
  filter: TabFilter;
  items: DecryptedFeedItem[];
  searchQuery: string;
  sortBy: SortMode;
  deviceFilter: string;
  deviceId: string | null;
  pinnedIds: string[];
}): Array<{ label: string; items: DecryptedFeedItem[] }> {
  const { filter, items, searchQuery, sortBy, deviceFilter, deviceId, pinnedIds } = params;
  if (filter === 'all') return [];
  const q = searchQuery.trim().toLowerCase();
  const effectiveSort =
    sortBy === 'largest' && filter !== 'file' && filter !== 'media' ? 'newest' : sortBy;

  const matching = items.filter((it) => {
    const kindMatches =
      filter === 'text'
        ? it.raw.kind === 'text' || it.raw.kind === 'code'
        : it.raw.kind === filter;
    if (!kindMatches) return false;
    const senderId = it.meta.senderDeviceId ?? deviceId ?? '';
    if (deviceFilter !== 'all' && senderId !== deviceFilter) return false;
    if (q) {
      const hay = `${it.meta.fileName ?? ''} ${it.meta.title ?? ''} ${it.bodyText ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...matching].sort((a, b) => {
    if (effectiveSort === 'largest') return b.raw.size_bytes - a.raw.size_bytes;
    if (effectiveSort === 'oldest') return a.raw.created_at.localeCompare(b.raw.created_at);
    return b.raw.created_at.localeCompare(a.raw.created_at);
  });

  const pinnedSet = new Set(pinnedIds);
  const pinnedItems = sorted.filter((it) => pinnedSet.has(it.raw.id));

  const groups: Array<{ label: string; items: DecryptedFeedItem[] }> = [];
  if (pinnedItems.length > 0) {
    groups.push({ label: 'Pinned', items: pinnedItems });
  }

  if (effectiveSort === 'largest') {
    if (sorted.length > 0) {
      groups.push({ label: 'Largest first', items: sorted });
    }
    return groups;
  }

  for (const it of sorted) {
    const label = getDateGroupLabel(it.raw.created_at);
    const last = groups[groups.length - 1];
    if (last && last.label !== 'Pinned' && last.label === label) {
      last.items.push(it);
    } else {
      groups.push({ label, items: [it] });
    }
  }
  return groups;
}

export function computeVaultBreakdown(
  items: readonly VaultBreakdownInput[],
  maxStorageBytes = FREE_MAX_STORAGE_BYTES
) {
  let mediaBytes = 0;
  let mediaCount = 0;
  let fileBytes = 0;
  let fileCount = 0;
  let linkBytes = 0;
  let linkCount = 0;
  let noteBytes = 0;
  let noteCount = 0;
  for (const item of items) {
    const raw = 'raw' in item ? item.raw : item;
    const size = Number(raw.size_bytes || 0);
    if (raw.kind === 'media') {
      mediaBytes += size;
      mediaCount += 1;
    } else if (raw.kind === 'file') {
      fileBytes += size;
      fileCount += 1;
    } else if (raw.kind === 'link') {
      linkBytes += size;
      linkCount += 1;
    } else {
      noteBytes += size;
      noteCount += 1;
    }
  }
  const denom = maxStorageBytes > 0 ? maxStorageBytes : FREE_MAX_STORAGE_BYTES;
  const pct = (b: number) =>
    b > 0 ? Math.max(2, Math.round((b / denom) * 1000) / 10) : 0;
  return {
    mediaBytes,
    mediaCount,
    mediaPct: pct(mediaBytes),
    fileBytes,
    fileCount,
    filePct: pct(fileBytes),
    linkBytes,
    linkCount,
    linkPct: pct(linkBytes),
    noteBytes,
    noteCount,
    notePct: pct(noteBytes),
  };
}

export function isOwnFeedItem(
  item: DecryptedFeedItem,
  deviceId: string | null,
  myDeviceName: string,
  activeDevices: Array<{ id: string; label: string }>
): boolean {
  const senderId = item.meta.senderDeviceId;
  if (!senderId || senderId === deviceId) return true;
  const isKnownActiveDevice = activeDevices.some((d) => d.id === senderId);
  if (isKnownActiveDevice || !myDeviceName) return false;
  const hasDuplicateMyName = activeDevices.filter((d) => d.label === myDeviceName).length > 1;
  return !hasDuplicateMyName && item.meta.senderLabel === myDeviceName;
}

export function parseTabFilter(raw: string | null | undefined): TabFilter {
  switch (raw) {
    case 'all':
    case 'text':
    case 'link':
    case 'code':
    case 'media':
    case 'file':
      return raw;
    default:
      return 'all';
  }
}

export function formatExpiryRemaining(
  expiresAt: string | null,
  nowMs = Date.now()
): { label: string; urgent: boolean } {
  if (!expiresAt) return { label: 'Never expires', urgent: false };
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (Number.isNaN(diffMs)) return { label: 'Expires soon', urgent: true };
  if (diffMs <= 0) return { label: 'Expiring soon', urgent: true };
  if (diffMs < 3_600_000) return { label: '<1h left', urgent: true };
  if (diffMs < 86_400_000) {
    return { label: `${Math.ceil(diffMs / 3_600_000)}h left`, urgent: true };
  }
  return { label: `${Math.ceil(diffMs / 86_400_000)}d left`, urgent: false };
}

export type ExportZipCategory = 'text' | 'media' | 'link' | 'file';

export const EXPORT_ZIP_CATEGORIES: ReadonlyArray<{
  key: ExportZipCategory;
  label: string;
}> = [
  { key: 'text', label: 'Notes' },
  { key: 'media', label: 'Media' },
  { key: 'link', label: 'Links' },
  { key: 'file', label: 'Files' },
];

export const ZIP32_MAX_BYTES = 0xffffffff;

export function getExportZipCategory(kind: FeedItemKind): ExportZipCategory {
  if (kind === 'media' || kind === 'link' || kind === 'file') return kind;
  return 'text';
}

export function summarizeExportSelection<
  T extends { raw: Pick<FeedItemRecord, 'kind' | 'size_bytes'> }
>(items: readonly T[], selectedCategories: ReadonlySet<ExportZipCategory>) {
  const byCategory: Record<ExportZipCategory, { count: number; bytes: number }> = {
    text: { count: 0, bytes: 0 },
    media: { count: 0, bytes: 0 },
    link: { count: 0, bytes: 0 },
    file: { count: 0, bytes: 0 },
  };
  const selectedItems: T[] = [];
  let estimatedFileBytes = 0;

  for (const item of items) {
    const cat = getExportZipCategory(item.raw.kind);
    const size = Number(item.raw.size_bytes || 0);
    byCategory[cat].count += 1;
    byCategory[cat].bytes += size;
    if (selectedCategories.has(cat)) {
      selectedItems.push(item);
      if (item.raw.kind === 'media' || item.raw.kind === 'file') {
        estimatedFileBytes += size;
      }
    }
  }

  return {
    byCategory,
    selectedItems,
    selectedCount: selectedItems.length,
    estimatedFileBytes,
    exceedsZipLimit: estimatedFileBytes > ZIP32_MAX_BYTES,
  };
}

export interface PreviewMediaMetadata {
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface PreviewDetailCell {
  label: string;
  value: string;
  tone?: 'default' | 'mint' | 'amber';
}

function formatMediaDuration(durationSec?: number): string | null {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const totalSecs = Math.floor(durationSec);
  const mins = Math.floor(totalSecs / 60);
  const secs = String(totalSecs % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function buildPreviewDetailSpecs(params: {
  item: DecryptedFeedItem;
  previewKind: ReturnType<typeof getPreviewKind> | null;
  previewText: string | null;
  mediaMeta: PreviewMediaMetadata | null;
  linkHostname?: string | null;
  nowMs?: number;
}): {
  name: string;
  cells: [PreviewDetailCell, PreviewDetailCell, PreviewDetailCell, PreviewDetailCell];
} {
  const { item, previewKind, previewText, mediaMeta, linkHostname, nowMs } = params;
  const expiry = formatExpiryRemaining(item.raw.expires_at, nowMs);
  const expiresCell: PreviewDetailCell = {
    label: 'Expires',
    value: expiry.label,
    tone: !item.raw.expires_at ? 'mint' : expiry.urgent ? 'amber' : 'default',
  };

  if (item.raw.kind === 'link') {
    return {
      name: item.bodyText || item.meta.title || 'Link',
      cells: [
        { label: 'Domain', value: linkHostname || '—' },
        { label: 'Encrypted', value: 'URL + Meta' },
        { label: 'Type', value: 'External link' },
        expiresCell,
      ],
    };
  }

  const sizeCell: PreviewDetailCell = { label: 'Size', value: formatBytes(item.raw.size_bytes) };
  const typeCell: PreviewDetailCell = { label: 'Type', value: item.meta.mimeType || item.raw.kind };
  const w = mediaMeta?.width;
  const h = mediaMeta?.height;
  const dur = formatMediaDuration(mediaMeta?.durationSec);

  let secondCell: PreviewDetailCell;
  if (previewKind === 'image') {
    const dims = w && h ? `${w} × ${h} · ${((w * h) / 1_000_000).toFixed(1)} MP` : '—';
    secondCell = { label: 'Dimensions', value: dims };
  } else if (previewKind === 'video') {
    const dims = w && h ? `${w} × ${h}` : null;
    secondCell = { label: 'Video', value: [dims, dur].filter(Boolean).join(' · ') || '—' };
  } else if (previewKind === 'audio') {
    secondCell = { label: 'Duration', value: dur ?? '—' };
  } else if (previewKind === 'text') {
    const lengthLabel =
      previewText !== null
        ? `${previewText.split('\n').length} lines · ${previewText.length.toLocaleString()} ch`
        : '—';
    secondCell = { label: 'Length', value: lengthLabel };
  } else {
    secondCell = { label: 'Dimensions', value: '—' };
  }

  return {
    name: item.meta.fileName || item.meta.title || 'File',
    cells: [sizeCell, secondCell, typeCell, expiresCell],
  };
}

/** Returns true when a filename or MIME type represents an Apple HEIC/HEIF image. */
export function isHeicFile(fileName?: string | null, mimeType?: string | null): boolean {
  const ext = getFileExtension(fileName ?? '');
  const mime = (mimeType ?? '').toLowerCase().trim();
  return (
    ext === 'heic' ||
    ext === 'heif' ||
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/heic-sequence' ||
    mime === 'image/heif-sequence'
  );
}

/** Returns true when a file is a previewable raster image (excluding SVG/active content). */
export function isRasterImageFile(fileName?: string | null, mimeType?: string | null): boolean {
  if (!isSafeExternalOpenMime(mimeType, fileName)) return false;
  if (isHeicFile(fileName, mimeType)) return true;
  const mime = normalizeMimeType(mimeType);
  const ext = getFileExtension(fileName ?? '');
  return mime.startsWith('image/') || IMAGE_EXTS.has(ext);
}

/** Returns true when an encrypted feed item has a blob and is a HEIC/HEIF image. */
export function isHeicItem(item: DecryptedFeedItem | null | undefined): boolean {
  if (!item || !item.raw.blob_key) return false;
  return isHeicFile(item.meta.fileName || item.meta.title, item.meta.mimeType);
}

/** Converts a HEIC/HEIF filename to a `.jpg` filename while preserving the stem. */
export function toJpegFileName(rawName?: string | null): string {
  const base = (rawName ?? '').trim();
  if (!base) return 'lyga-photo.jpg';
  if (/\.(heic|heif)$/i.test(base)) {
    return base.replace(/\.(heic|heif)$/i, '.jpg');
  }
  if (/\.jpe?g$/i.test(base)) {
    return base;
  }
  return `${base}.jpg`;
}

/** Ensures unique ZIP entry paths (case-insensitively) when converted files collide with existing names. */
export function deduplicateZipPath(path: string, usedPaths: Set<string>): string {
  const lower = path.toLowerCase();
  if (!usedPaths.has(lower)) {
    usedPaths.add(lower);
    return path;
  }
  const slashIdx = path.lastIndexOf('/');
  const dir = slashIdx >= 0 ? path.slice(0, slashIdx + 1) : '';
  const file = slashIdx >= 0 ? path.slice(slashIdx + 1) : path;
  const dotIdx = file.lastIndexOf('.');
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file;
  const ext = dotIdx > 0 ? file.slice(dotIdx) : '';

  let n = 2;
  while (true) {
    const candidate = `${dir}${stem} (${n})${ext}`;
    if (!usedPaths.has(candidate.toLowerCase())) {
      usedPaths.add(candidate.toLowerCase());
      return candidate;
    }
    n += 1;
  }
}

const MAX_THUMB_DATA_URL_LENGTH = 24_000;

/** Strictly validates an embedded micro-thumbnail data URL (JPEG/WebP base64 only, <= 24 KB). */
export function isSafeImageThumbDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_THUMB_DATA_URL_LENGTH &&
    /^data:image\/(?:jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}
