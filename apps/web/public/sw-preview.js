/* Lyga E2EE Service Worker for HTTP Range video streaming (format-v2 chunks). */

const PLAIN_CHUNK_BYTES = 16 * 1024 * 1024;
const WIRE_OVERHEAD_BYTES = 4 + 12 + 16;
const WIRE_CHUNK_BYTES = PLAIN_CHUNK_BYTES + WIRE_OVERHEAD_BYTES;
const OPEN_END_WINDOW_BYTES = 2 * 1024 * 1024;
const MAX_RANGE_WINDOW_BYTES = 8 * 1024 * 1024;
const MAX_CACHED_CHUNKS = 2;
const URL_TTL_MS = 4 * 60 * 1000;
const SW_DOWNLOAD_ENDPOINT_RE =
  /^\/api\/(?:mvp\/download-url\?id=[A-Za-z0-9_-]+|drop\/[A-Za-z0-9_-]{16,64}\/download-url(?:\?(?:(?:itemIndex=\d+|purpose=(?:preview|download)|refresh=1|grant=[A-Za-z0-9._-]+)(?:&(?:itemIndex=\d+|purpose=(?:preview|download)|refresh=1|grant=[A-Za-z0-9._-]+))*)?)?)$/;

function isAllowedSwDownloadEndpoint(endpoint) {
  return typeof endpoint === 'string' && SW_DOWNLOAD_ENDPOINT_RE.test(endpoint);
}

/** @type {Map<string, { itemId: string; totalPlainBytes: number; totalChunks: number; mimeType: string; disposition: string; fileName: string; fileKey: CryptoKey; downloadUrlEndpoint: string; downloadUrl: string | null; urlFetchedAt: number }>} */
const streams = new Map();

/** @type {Map<string, Uint8Array>} */
const chunkCache = new Map();

/** @type {Map<string, Promise<Uint8Array>>} */
const inFlightChunks = new Map();

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function evictStreamChunks(itemId) {
  const prefix = `${itemId}:`;
  for (const key of chunkCache.keys()) {
    if (key.startsWith(prefix)) {
      chunkCache.delete(key);
    }
  }
}

function cacheChunk(key, plain) {
  if (chunkCache.has(key)) {
    chunkCache.delete(key);
  }
  chunkCache.set(key, plain);
  while (chunkCache.size > MAX_CACHED_CHUNKS) {
    const oldestKey = chunkCache.keys().next().value;
    if (oldestKey === undefined) break;
    chunkCache.delete(oldestKey);
  }
}

function sanitizeAttachmentName(rawName) {
  const cleaned = String(rawName || '')
    .replace(/[\r\n"\\]/g, '_')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 180);
  return cleaned || 'lyga-download';
}

function resolveStreamMimeType(rawMime, disposition) {
  const normalized = typeof rawMime === 'string' ? rawMime.split(';')[0].trim().toLowerCase() : '';
  if (disposition === 'attachment') {
    if (
      !normalized ||
      normalized === 'text/html' ||
      normalized === 'application/xhtml+xml' ||
      normalized === 'image/svg+xml' ||
      normalized.includes('xml')
    ) {
      return 'application/octet-stream';
    }
    return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(normalized)
      ? normalized
      : 'application/octet-stream';
  }
  return /^video\/[a-z0-9.+-]+$/i.test(normalized) ? normalized : 'video/mp4';
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'REGISTER_STREAM' && data.itemId && data.fileKey) {
    const rawEndpoint = data.downloadUrlEndpoint;
    if (rawEndpoint !== undefined && rawEndpoint !== null && !isAllowedSwDownloadEndpoint(rawEndpoint)) {
      if (event.ports && event.ports[0]) {
        event.ports[0].postMessage({ ok: false });
      }
      return;
    }
    const downloadUrlEndpoint =
      typeof rawEndpoint === 'string'
        ? rawEndpoint
        : `/api/mvp/download-url?id=${encodeURIComponent(data.itemId)}`;
    const existing = streams.get(data.itemId);
    if (existing) {
      evictStreamChunks(data.itemId);
    }
    const keepCachedUrl = Boolean(
      existing &&
      downloadUrlEndpoint.startsWith('/api/drop/') &&
      existing.downloadUrlEndpoint === downloadUrlEndpoint &&
      existing.downloadUrl &&
      Date.now() - existing.urlFetchedAt < URL_TTL_MS
    );
    const disposition = data.disposition === 'attachment' ? 'attachment' : 'inline';
    const safeMime = resolveStreamMimeType(data.mimeType, disposition);
    streams.set(data.itemId, {
      itemId: data.itemId,
      totalPlainBytes: Number(data.totalPlainBytes) || 0,
      totalChunks: Math.max(1, Number(data.totalChunks) || 1),
      mimeType: safeMime,
      disposition,
      fileName: sanitizeAttachmentName(data.fileName),
      fileKey: data.fileKey,
      downloadUrlEndpoint,
      downloadUrl: keepCachedUrl ? existing.downloadUrl : null,
      urlFetchedAt: keepCachedUrl ? existing.urlFetchedAt : 0,
    });
  } else if (data.type === 'UNREGISTER_STREAM' && data.itemId) {
    streams.delete(data.itemId);
    evictStreamChunks(data.itemId);
  } else if (data.type === 'CLEAR_STREAMS') {
    streams.clear();
    chunkCache.clear();
  }

  if (event.ports && event.ports[0]) {
    event.ports[0].postMessage({ ok: true });
  }
});

function parseHttpByteRange(rangeHeader, totalBytes) {
  if (totalBytes <= 0) return null;
  if (!rangeHeader) {
    return {
      start: 0,
      end: Math.min(totalBytes - 1, OPEN_END_WINDOW_BYTES - 1),
    };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const rawStart = match[1];
  const rawEnd = match[2];
  if (!rawStart && !rawEnd) return null;

  if (!rawStart) {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    const start = Math.max(0, totalBytes - suffixLen);
    return { start, end: Math.min(totalBytes - 1, start + MAX_RANGE_WINDOW_BYTES - 1) };
  }

  const start = Number(rawStart);
  if (!Number.isFinite(start) || start < 0 || start >= totalBytes) return null;

  if (!rawEnd) {
    return {
      start,
      end: Math.min(totalBytes - 1, start + OPEN_END_WINDOW_BYTES - 1),
    };
  }

  const requestedEnd = Number(rawEnd);
  if (!Number.isFinite(requestedEnd) || requestedEnd < start) return null;
  return { start, end: Math.min(totalBytes - 1, requestedEnd, start + MAX_RANGE_WINDOW_BYTES - 1) };
}

async function getDownloadUrl(stream, forceRefresh = false) {
  if (!forceRefresh && stream.downloadUrl && Date.now() - stream.urlFetchedAt < URL_TTL_MS) {
    return stream.downloadUrl;
  }
  const baseEndpoint =
    stream.downloadUrlEndpoint || `/api/mvp/download-url?id=${encodeURIComponent(stream.itemId)}`;
  const isDropEndpoint = baseEndpoint.startsWith('/api/drop/');
  let requestUrl = baseEndpoint;
  if (isDropEndpoint) {
    const urlObj = new URL(baseEndpoint, self.location.origin);
    if (forceRefresh || stream.urlFetchedAt > 0) {
      urlObj.searchParams.set('refresh', '1');
    }
    if (stream.grant && !urlObj.searchParams.has('grant')) {
      urlObj.searchParams.set('grant', stream.grant);
    }
    requestUrl = `${urlObj.pathname}${urlObj.search}`;
  }
  const res = await fetch(requestUrl, {
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(`Failed to resolve download URL (${res.status})`);
  }
  const payload = await res.json();
  if (!payload || typeof payload.downloadUrl !== 'string') {
    throw new Error('Missing downloadUrl');
  }
  if (typeof payload.grant === 'string') {
    stream.grant = payload.grant;
  }
  stream.downloadUrl = payload.downloadUrl;
  stream.urlFetchedAt = Date.now();
  return stream.downloadUrl;
}

async function decryptFrameV2(fileKey, frameBytes, chunkIndex, totalChunks) {
  if (frameBytes.byteLength < WIRE_OVERHEAD_BYTES) {
    throw new Error('Corrupt or truncated encrypted frame.');
  }
  const frameLen = new DataView(
    frameBytes.buffer,
    frameBytes.byteOffset,
    frameBytes.byteLength
  ).getUint32(0, false);
  if (frameLen < 28 || 4 + frameLen !== frameBytes.byteLength) {
    throw new Error('Corrupt encrypted frame length.');
  }
  const iv = frameBytes.subarray(4, 16);
  const cipher = frameBytes.subarray(16);
  const aad = new TextEncoder().encode(`v2:${chunkIndex}:${totalChunks}`);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    fileKey,
    cipher
  );
  return new Uint8Array(plainBuf);
}

async function getDecryptedChunk(stream, chunkIndex) {
  const cacheKey = `${stream.itemId}:${chunkIndex}`;
  const cached = chunkCache.get(cacheKey);
  if (cached) {
    chunkCache.delete(cacheKey);
    chunkCache.set(cacheKey, cached);
    return cached;
  }

  const existingTask = inFlightChunks.get(cacheKey);
  if (existingTask) return existingTask;

  const task = (async () => {
    try {
      const start = chunkIndex * WIRE_CHUNK_BYTES;
      const end = (chunkIndex + 1) * WIRE_CHUNK_BYTES - 1;
      let downloadUrl = await getDownloadUrl(stream, false);
      let res = await fetch(downloadUrl, {
        headers: { Range: `bytes=${start}-${end}` },
      });
      if (res.status === 401 || res.status === 403) {
        downloadUrl = await getDownloadUrl(stream, true);
        res = await fetch(downloadUrl, {
          headers: { Range: `bytes=${start}-${end}` },
        });
      }
      if (res.status !== 206 && !(res.status === 200 && stream.totalChunks === 1)) {
        throw new Error(`Chunk fetch failed (${res.status})`);
      }
      const frameBytes = new Uint8Array(await res.arrayBuffer());
      const plain = await decryptFrameV2(
        stream.fileKey,
        frameBytes,
        chunkIndex,
        stream.totalChunks
      );
      if (streams.has(stream.itemId)) {
        cacheChunk(cacheKey, plain);
      }
      return plain;
    } finally {
      inFlightChunks.delete(cacheKey);
    }
  })();

  inFlightChunks.set(cacheKey, task);
  return task;
}

async function handleStreamRequest(request, rawItemId, isDownloadQuery) {
  let itemId;
  try {
    itemId = decodeURIComponent(rawItemId);
  } catch {
    return new Response('Invalid stream identifier.', { status: 400 });
  }
  const stream = streams.get(itemId);
  if (!stream) {
    return new Response('Stream not found or closed.', { status: 404 });
  }

  const isAttachment = isDownloadQuery || stream.disposition === 'attachment';
  const attachmentHeader = isAttachment
    ? { 'Content-Disposition': `attachment; filename="${stream.fileName || 'lyga-download'}"` }
    : {};

  const rangeHeader = request.headers.get('Range');
  if (!rangeHeader) {
    if (stream.totalPlainBytes <= 0) {
      return new Response(new Uint8Array(0), {
        status: 200,
        headers: {
          'Content-Type': stream.mimeType,
          'Content-Length': '0',
          'Accept-Ranges': 'bytes',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          ...attachmentHeader,
        },
      });
    }
    let nextChunkIndex = 0;
    const bodyStream = new ReadableStream({
      async pull(controller) {
        try {
          if (nextChunkIndex >= stream.totalChunks) {
            controller.close();
            return;
          }
          const plainChunk = await getDecryptedChunk(stream, nextChunkIndex);
          nextChunkIndex += 1;
          controller.enqueue(plainChunk);
          if (nextChunkIndex >= stream.totalChunks) {
            controller.close();
          }
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(bodyStream, {
      status: 200,
      headers: {
        'Content-Type': stream.mimeType,
        'Content-Length': String(stream.totalPlainBytes),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        ...attachmentHeader,
      },
    });
  }

  const range = parseHttpByteRange(rangeHeader, stream.totalPlainBytes);
  if (!range) {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${stream.totalPlainBytes}`,
      },
    });
  }

  const firstChunk = Math.floor(range.start / PLAIN_CHUNK_BYTES);
  const lastChunk = Math.floor(range.end / PLAIN_CHUNK_BYTES);
  const totalLen = range.end - range.start + 1;
  const out = new Uint8Array(totalLen);

  let offset = 0;
  for (let chunkIndex = firstChunk; chunkIndex <= lastChunk; chunkIndex++) {
    const plainChunk = await getDecryptedChunk(stream, chunkIndex);
    const chunkOrigin = chunkIndex * PLAIN_CHUNK_BYTES;
    const sliceStart = Math.max(0, range.start - chunkOrigin);
    const sliceEnd = Math.min(plainChunk.byteLength, range.end - chunkOrigin + 1);
    if (sliceEnd > sliceStart) {
      const slice = plainChunk.subarray(sliceStart, sliceEnd);
      out.set(slice, offset);
      offset += slice.byteLength;
    }
  }

  if (offset === 0) {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${stream.totalPlainBytes}`,
      },
    });
  }

  return new Response(out.subarray(0, offset), {
    status: 206,
    headers: {
      'Content-Type': stream.mimeType,
      'Content-Length': String(offset),
      'Content-Range': `bytes ${range.start}-${range.start + offset - 1}/${stream.totalPlainBytes}`,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...attachmentHeader,
    },
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith('/sw-preview/')
  ) {
    return;
  }
  const rawItemId = url.pathname.slice('/sw-preview/'.length);
  const isDownloadQuery = url.searchParams.get('download') === '1';
  event.respondWith(
    handleStreamRequest(event.request, rawItemId, isDownloadQuery).catch(
      () => new Response('Unable to stream decrypted preview.', { status: 500 })
    )
  );
});
