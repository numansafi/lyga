import { NextResponse } from 'next/server.js';
import { createDownloadUrl, readLocalBlob, readLocalBlobRange } from './blob-store.ts';
import type { DropLinkPublicPayload, DropLinkRecord } from './constants.ts';
import { getPublicDropLink, incrementDropDownloadCount } from './drop-link-store.ts';

export const VALID_DROP_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export const PUBLIC_DROP_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

export function publicDropJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: PUBLIC_DROP_HEADERS });
}

async function resolveActiveDropRecord(
  token: string,
  nowMs?: number
): Promise<{ ok: true; record: DropLinkRecord } | { ok: false; response: NextResponse }> {
  if (!VALID_DROP_TOKEN_RE.test(token)) {
    return { ok: false, response: publicDropJson({ error: 'Link not found.' }, 404) };
  }

  const res = await getPublicDropLink(token, nowMs);
  if (!res.ok) {
    if (res.reason === 'not_found') {
      return { ok: false, response: publicDropJson({ error: 'Link not found.' }, 404) };
    }
    return {
      ok: false,
      response: publicDropJson(
        { error: 'This link has expired or been revoked.', reason: res.reason },
        410
      ),
    };
  }

  return { ok: true, record: res.record };
}

export async function handleGetPublicDrop(
  token: string,
  nowMs?: number
): Promise<NextResponse> {
  const resolved = await resolveActiveDropRecord(token, nowMs);
  if (!resolved.ok) {
    return resolved.response;
  }

  const { record } = resolved;
  const payload: DropLinkPublicPayload = {
    token: record.token,
    kind: record.kind,
    formatVersion: record.format_version,
    encryptedMeta: record.encrypted_meta,
    encryptedBody: record.encrypted_body,
    sizeBytes: record.size_bytes,
    chunkCount: record.chunk_count,
    expiresAt: record.expires_at,
    downloadCount: record.download_count,
  };

  return publicDropJson(payload, 200);
}

export async function handleGetPublicDropDownloadUrl(
  token: string,
  options?: { refresh?: boolean; nowMs?: number }
): Promise<NextResponse> {
  const resolved = await resolveActiveDropRecord(token, options?.nowMs);
  if (!resolved.ok) {
    return resolved.response;
  }

  const { record } = resolved;
  if (!record.blob_key) {
    return publicDropJson({ error: 'No downloadable file for this link.' }, 404);
  }

  const target = await createDownloadUrl(record.blob_key);
  if (options?.refresh !== true) {
    await incrementDropDownloadCount(record.id);
  }

  const downloadUrl =
    target.mode === 'local' ? `/api/drop/${encodeURIComponent(token)}/blob` : target.url;

  return publicDropJson({ downloadUrl, mode: target.mode }, 200);
}

export async function handleGetPublicDropLocalBlob(
  req: Request,
  token: string,
  nowMs?: number
): Promise<NextResponse> {
  const resolved = await resolveActiveDropRecord(token, nowMs);
  if (!resolved.ok) {
    return resolved.response;
  }

  const { record } = resolved;
  if (!record.blob_key) {
    return publicDropJson({ error: 'No downloadable file for this link.' }, 404);
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return publicDropJson({ error: 'Invalid Range header.' }, 416);
    }

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : undefined;
    if (!Number.isSafeInteger(start) || (end !== undefined && (!Number.isSafeInteger(end) || end < start))) {
      return publicDropJson({ error: 'Invalid Range header.' }, 416);
    }

    const range = await readLocalBlobRange(record.blob_key, start, end);
    if (!range) {
      return publicDropJson({ error: 'Not found.' }, 404);
    }

    if (start >= range.totalSize) {
      return NextResponse.json(
        { error: 'Requested range not satisfiable.' },
        {
          status: 416,
          headers: {
            ...PUBLIC_DROP_HEADERS,
            'Content-Range': `bytes */${range.totalSize}`,
          },
        }
      );
    }

    return new NextResponse(new Uint8Array(range.chunk), {
      status: 206,
      headers: {
        ...PUBLIC_DROP_HEADERS,
        'Content-Type': 'application/octet-stream',
        'Content-Range': `bytes ${range.start}-${range.end}/${range.totalSize}`,
        'Content-Length': String(range.chunk.byteLength),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const data = await readLocalBlob(record.blob_key);
  if (!data) {
    return publicDropJson({ error: 'Not found.' }, 404);
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      ...PUBLIC_DROP_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
