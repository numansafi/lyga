import { crc32 } from './crc32.ts';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

export const MAX_ZIP32_BYTES = 0xffffffff;

export function assertZip32SizeLimit(totalBytes: number): void {
  if (!Number.isFinite(totalBytes) || totalBytes > MAX_ZIP32_BYTES || totalBytes < 0) {
    throw new Error('Export exceeds 4 GB ZIP limit. Download large files individually.');
  }
}

export function sanitizeZipSegment(rawSegment: string): string {
  return rawSegment.replace(/\\/g, '_').trim();
}

function uniqueEntryName(rawName: string, seen: Set<string>): string {
  const segments = rawName
    .split('/')
    .map((seg) => sanitizeZipSegment(seg))
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
  const clean = segments.join('/') || 'file';
  if (!seen.has(clean)) {
    seen.add(clean);
    return clean;
  }
  const slash = clean.lastIndexOf('/');
  const dir = slash >= 0 ? clean.slice(0, slash + 1) : '';
  const fileName = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  let n = 2;
  while (seen.has(`${dir}${base} (${n})${ext}`)) {
    n++;
  }
  const candidate = `${dir}${base} (${n})${ext}`;
  seen.add(candidate);
  return candidate;
}

function buildZipParts(
  entries: ZipEntryInput[],
  crcs: number[]
): {
  localParts: Uint8Array[];
  centralParts: Uint8Array[];
  eocd: Uint8Array;
  totalLength: number;
} {
  const encoder = new TextEncoder();
  const seenNames = new Set<string>();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const crc = crcs[idx];
    const safeName = uniqueEntryName(entry.name, seenNames);
    const nameBytes = encoder.encode(safeName);
    const size = entry.data.length;

    const nextOffset = offset + 30 + nameBytes.length + size;
    assertZip32SizeLimit(nextOffset);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, entry.data);
    centralParts.push(centralHeader);
    offset = nextOffset;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  assertZip32SizeLimit(totalLength);

  return { localParts, centralParts, eocd, totalLength };
}

function assembleZipArchive(entries: ZipEntryInput[], crcs: number[]): Uint8Array {
  const { localParts, centralParts, eocd, totalLength } = buildZipParts(entries, crcs);
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

/** Build an uncompressed (STORE) ZIP archive in memory synchronously. */
export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const crcs = entries.map((entry) => crc32(entry.data));
  return assembleZipArchive(entries, crcs);
}

async function computeCrcsInWorker(chunks: Uint8Array[]): Promise<number[]> {
  if (typeof Worker === 'undefined' || chunks.length === 0) {
    return chunks.map((chunk) => crc32(chunk));
  }
  return new Promise((resolve) => {
    let worker: Worker | null = null;
    const finishFallback = () => {
      worker?.terminate();
      resolve(chunks.map((chunk) => crc32(chunk)));
    };
    const timer = setTimeout(finishFallback, 15_000);
    try {
      worker = new Worker(new URL('./crc32.worker.ts', import.meta.url));
      const requestId = 1;
      worker.onmessage = (
        event: MessageEvent<{ id: number; crcs?: number[]; error?: string }>
      ) => {
        if (event.data?.id !== requestId) return;
        clearTimeout(timer);
        worker?.terminate();
        if (Array.isArray(event.data.crcs) && event.data.crcs.length === chunks.length) {
          resolve(event.data.crcs);
        } else {
          resolve(chunks.map((chunk) => crc32(chunk)));
        }
      };
      worker.onerror = () => {
        clearTimeout(timer);
        finishFallback();
      };
      worker.postMessage({ id: requestId, chunks });
    } catch {
      clearTimeout(timer);
      finishFallback();
    }
  });
}

/** Build an uncompressed (STORE) ZIP archive offloading CRC-32 to a Web Worker when available. */
export async function buildZipArchiveAsync(entries: ZipEntryInput[]): Promise<Uint8Array> {
  let estimatedBytes = 22;
  for (const entry of entries) {
    estimatedBytes += 30 + 46 + entry.name.length * 2 + entry.data.length;
  }
  assertZip32SizeLimit(estimatedBytes);

  const crcs = await computeCrcsInWorker(entries.map((e) => e.data));
  return assembleZipArchive(entries, crcs);
}

/** Build an uncompressed (STORE) ZIP Blob directly from part slices to avoid contiguous copy overhead. */
export async function buildZipBlobAsync(entries: ZipEntryInput[]): Promise<Blob> {
  let estimatedBytes = 22;
  for (const entry of entries) {
    estimatedBytes += 30 + 46 + entry.name.length * 2 + entry.data.length;
  }
  assertZip32SizeLimit(estimatedBytes);

  const crcs = await computeCrcsInWorker(entries.map((e) => e.data));
  const { localParts, centralParts, eocd } = buildZipParts(entries, crcs);
  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[], {
    type: 'application/zip',
  });
}
