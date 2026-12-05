'use client';

import { decryptFileChunked } from './crypto.ts';
import { getFileExtension, ZIP32_MAX_BYTES, type DecryptedFeedItem } from './feed-selectors.ts';
import { downloadV2Streamed } from './multipart-client.ts';
import { buildZipBlobAsync, sanitizeZipSegment, type ZipEntryInput } from './zip.ts';

const ZIP_FETCH_CONCURRENCY = 3;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function fetchDecryptedPlainBlob(
  cryptoKey: CryptoKey,
  item: DecryptedFeedItem,
  hkdfKey?: CryptoKey | null,
  options?: { resolveDownloadUrl?: (forceRefresh?: boolean) => Promise<string> }
): Promise<Blob | null> {
  if (!item.raw.blob_key) return null;
  if (item.meta.formatVersion === 2 && hkdfKey) {
    const res = await downloadV2Streamed(hkdfKey, item, {
      saveToDisk: false,
      resolveDownloadUrl: options?.resolveDownloadUrl,
    });
    return res.streamedToDisk ? null : res.blob;
  }
  let downloadUrl: string;
  if (options?.resolveDownloadUrl) {
    try {
      downloadUrl = await options.resolveDownloadUrl(false);
    } catch {
      return null;
    }
  } else {
    const urlRes = await fetch(`/api/mvp/download-url?id=${encodeURIComponent(item.raw.id)}`);
    if (!urlRes.ok) return null;
    ({ downloadUrl } = (await urlRes.json()) as { downloadUrl: string });
  }
  const blobRes = await fetch(downloadUrl);
  if (!blobRes.ok) return null;
  const encBuf = await blobRes.arrayBuffer();
  return decryptFileChunked(
    cryptoKey,
    encBuf,
    item.meta.mimeType || 'application/octet-stream'
  );
}

export async function convertHeicIfNeeded(blob: Blob, item: DecryptedFeedItem): Promise<Blob> {
  const ext = getFileExtension(item.meta.fileName || item.meta.title);
  const mime = (item.meta.mimeType ?? '').toLowerCase();
  if (ext !== 'heic' && ext !== 'heif' && mime !== 'image/heic' && mime !== 'image/heif') {
    return blob;
  }
  try {
    const heic2any = (await import('heic2any')).default;
    const converted = await heic2any({
      blob,
      toType: 'image/jpeg',
      quality: 0.9,
    });
    return Array.isArray(converted) ? converted[0] : converted;
  } catch {
    // Fall back to raw blob (works natively on Safari)
    return blob;
  }
}

export async function exportItemsToZip(
  cryptoKey: CryptoKey,
  items: DecryptedFeedItem[],
  hkdfKey?: CryptoKey | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const entries: ZipEntryInput[] = [];
  const notesLines: string[] = [];
  const linksLines: string[] = [];
  const enc = new TextEncoder();

  const fileItems = items.filter((item) => item.raw.kind === 'media' || item.raw.kind === 'file');
  const estimatedFileBytes = fileItems.reduce((sum, item) => sum + Number(item.raw.size_bytes || 0), 0);
  if (estimatedFileBytes > ZIP32_MAX_BYTES) {
    return {
      ok: false,
      error: 'Export exceeds 4 GB ZIP limit. Download large files individually.',
    };
  }

  const fileEntries = await mapWithConcurrency(
    fileItems,
    ZIP_FETCH_CONCURRENCY,
    async (item): Promise<ZipEntryInput | null> => {
      const plainBlob = await fetchDecryptedPlainBlob(cryptoKey, item, hkdfKey);
      if (!plainBlob) return null;
      const buf = new Uint8Array(await plainBlob.arrayBuffer());
      const folder = item.raw.kind === 'media' ? 'Media' : 'Files';
      const rawFileName = item.meta.fileName || item.meta.title || `${item.raw.id}.bin`;
      const sanitized = sanitizeZipSegment(rawFileName.replace(/\//g, '_'));
      const safeFileName =
        sanitized && sanitized !== '.' && sanitized !== '..'
          ? sanitized
          : `${item.raw.id}.bin`;
      return {
        name: `${folder}/${safeFileName}`,
        data: buf,
      };
    }
  );

  for (const entry of fileEntries) {
    if (entry) entries.push(entry);
  }
  for (const item of items) {
    if (item.raw.kind === 'media' || item.raw.kind === 'file') continue;
    const content = item.bodyText ?? item.meta.title;
    if (!content) continue;
    const line = `[${new Date(item.raw.created_at).toISOString()}] (${item.raw.kind})\n${content}\n`;
    if (item.raw.kind === 'link') {
      linksLines.push(line);
    } else {
      notesLines.push(line);
    }
  }

  if (notesLines.length > 0) {
    entries.push({
      name: 'Notes/lyga-notes.txt',
      data: enc.encode(notesLines.join('\n---\n\n')),
    });
  }

  if (linksLines.length > 0) {
    entries.push({
      name: 'Links/lyga-links.txt',
      data: enc.encode(linksLines.join('\n---\n\n')),
    });
  }

  if (entries.length === 0) {
    return { ok: false, error: 'No items could be decrypted for export.' };
  }

  let blob: Blob;
  try {
    blob = await buildZipBlobAsync(entries);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to build ZIP archive.',
    };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lyga-export-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { ok: true };
}
