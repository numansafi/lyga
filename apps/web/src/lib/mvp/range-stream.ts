export interface ParsedByteRange {
  start: number;
  end: number;
}

export interface ChunkSlicePlan {
  chunkIndex: number;
  sliceStart: number;
  sliceEnd: number;
}

const DEFAULT_OPEN_END_WINDOW_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_RANGE_WINDOW_BYTES = 8 * 1024 * 1024;

/**
 * Parses an HTTP `Range: bytes=...` header into an inclusive `[start, end]` range
 * clamped to `totalBytes` and `maxWindowBytes`. Returns `null` when invalid/unsatisfiable.
 */
export function parseHttpByteRange(
  rangeHeader: string | null,
  totalBytes: number,
  openEndWindowBytes = DEFAULT_OPEN_END_WINDOW_BYTES,
  maxWindowBytes = DEFAULT_MAX_RANGE_WINDOW_BYTES
): ParsedByteRange | null {
  if (totalBytes <= 0) return null;
  if (!rangeHeader) {
    return {
      start: 0,
      end: Math.min(totalBytes - 1, openEndWindowBytes - 1),
    };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  if (!rawStart) {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    const start = Math.max(0, totalBytes - suffixLen);
    return {
      start,
      end: Math.min(totalBytes - 1, start + maxWindowBytes - 1),
    };
  }

  const start = Number(rawStart);
  if (!Number.isFinite(start) || start < 0 || start >= totalBytes) {
    return null;
  }

  if (!rawEnd) {
    return {
      start,
      end: Math.min(totalBytes - 1, start + openEndWindowBytes - 1),
    };
  }

  const requestedEnd = Number(rawEnd);
  if (!Number.isFinite(requestedEnd) || requestedEnd < start) {
    return null;
  }
  return {
    start,
    end: Math.min(totalBytes - 1, requestedEnd, start + maxWindowBytes - 1),
  };
}

/**
 * Maps an inclusive plaintext byte range `[start, end]` onto fixed-size plaintext chunks
 * and returns the per-chunk slice offsets `[sliceStart, sliceEnd)` needed to assemble the body.
 */
export function planChunkSlices(
  start: number,
  end: number,
  chunkPlainBytes: number
): ChunkSlicePlan[] {
  const firstChunk = Math.floor(start / chunkPlainBytes);
  const lastChunk = Math.floor(end / chunkPlainBytes);
  const plans: ChunkSlicePlan[] = [];

  for (let chunkIndex = firstChunk; chunkIndex <= lastChunk; chunkIndex++) {
    const chunkOrigin = chunkIndex * chunkPlainBytes;
    const sliceStart = Math.max(0, start - chunkOrigin);
    const sliceEnd = Math.min(chunkPlainBytes, end - chunkOrigin + 1);
    plans.push({ chunkIndex, sliceStart, sliceEnd });
  }
  return plans;
}
