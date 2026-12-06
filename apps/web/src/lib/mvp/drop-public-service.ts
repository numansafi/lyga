import { NextResponse } from 'next/server.js';
import { createDownloadUrl, readLocalBlob, readLocalBlobRange } from './blob-store.ts';
import type { DropLinkPublicPayload, DropLinkRecord } from './constants.ts';
import { consumeDropDownload, getPublicDropLink } from './drop-link-store.ts';
import { decodeSignedToken, encodeSignedToken } from './session.ts';

export const VALID_DROP_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const GRANT_TTL_MS = 15 * 60 * 1000;

interface DropDownloadGrant {
  token: string;
  dropId: string;
  exp: number;
}

export const PUBLIC_DROP_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

export function publicDropJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: PUBLIC_DROP_HEADERS });
}

function issueDropDownloadGrant(token: string, dropId: string, nowMs: number): string {
  return encodeSignedToken<DropDownloadGrant>('drop_dl_grant', {
    token,
    dropId,
    exp: nowMs + GRANT_TTL_MS,
  });
}

function verifyDropDownloadGrant(
  grant: string | null | undefined,
  token: string,
  nowMs: number,
  dropId?: string
): boolean {
  if (!grant) return false;
  const decoded = decodeSignedToken<Partial<DropDownloadGrant>>('drop_dl_grant', grant);
  if (!decoded || decoded.token !== token || typeof decoded.exp !== 'number') {
    return false;
  }
  if (dropId && decoded.dropId !== dropId) {
    return false;
  }
  return decoded.exp > nowMs;
}

function goneResponse(reason: 'expired' | 'revoked' | 'limit_reached'): NextResponse {
  const message =
    reason === 'limit_reached'
      ? 'This one-time or download-limited link has reached its download limit.'
      : 'This link has expired or been revoked.';
  return publicDropJson({ error: message, reason }, 410);
}

async function resolveActiveDropRecord(
  token: string,
  nowMs?: number,
  ignoreDownloadLimit = false
): Promise<{ ok: true; record: DropLinkRecord } | { ok: false; response: NextResponse }> {
  if (!VALID_DROP_TOKEN_RE.test(token)) {
    return { ok: false, response: publicDropJson({ error: 'Link not found.' }, 404) };
  }

  const res = await getPublicDropLink(token, nowMs, { ignoreDownloadLimit });
  if (!res.ok) {
    if (res.reason === 'not_found') {
      return { ok: false, response: publicDropJson({ error: 'Link not found.' }, 404) };
    }
    return {
      ok: false,
      response: goneResponse(res.reason),
    };
  }

  return { ok: true, record: res.record };
}

function resolveTargetBlobKey(
  record: DropLinkRecord,
  itemIndex?: number
): { ok: true; blobKey: string } | { ok: false; response: NextResponse } {
  const isAlbum = record.kind === 'album' || record.item_id === null;
  if (!isAlbum && itemIndex === undefined) {
    if (!record.blob_key) {
      return { ok: false, response: publicDropJson({ error: 'No downloadable file for this link.' }, 404) };
    }
    return { ok: true, blobKey: record.blob_key };
  }

  if (itemIndex === undefined || !Number.isInteger(itemIndex) || itemIndex < 0) {
    return { ok: false, response: publicDropJson({ error: 'Invalid album itemIndex.' }, 400) };
  }
  const target = record.items?.find((it) => it.position === itemIndex);
  if (!target || !target.blob_key) {
    return { ok: false, response: publicDropJson({ error: 'No downloadable file for this album item.' }, 404) };
  }
  return { ok: true, blobKey: target.blob_key };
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
  const isAlbum = record.kind === 'album' || record.item_id === null;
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
    maxDownloads: record.max_downloads ?? null,
    hasPasscode: Boolean(record.passcode_wrapped_key),
    passcodeWrappedKey: record.passcode_wrapped_key ?? null,
    itemCount: isAlbum && record.items ? record.items.length : (record.item_count ?? 1),
    isAlbum,
    albumManifest: record.album_manifest ?? null,
    ...(isAlbum && record.items
      ? {
          items: record.items.map((it) => ({
            index: it.position,
            formatVersion: it.format_version,
            sizeBytes: it.size_bytes,
            chunkCount: it.chunk_count,
            hasBlob: Boolean(it.blob_key),
          })),
        }
      : {}),
  };

  return publicDropJson(payload, 200);
}

async function buildPublicDownloadResponse(params: {
  token: string;
  blobKey: string;
  itemIndex?: number;
  grant?: string;
  downloadCount: number;
  maxDownloads: number | null;
}): Promise<NextResponse> {
  const target = await createDownloadUrl(params.blobKey);
  const localParams = new URLSearchParams();
  if (params.itemIndex !== undefined) localParams.set('itemIndex', String(params.itemIndex));
  if (params.grant) localParams.set('grant', params.grant);
  const qs = localParams.toString();
  const downloadUrl =
    target.mode === 'local'
      ? `/api/drop/${encodeURIComponent(params.token)}/blob${qs ? `?${qs}` : ''}`
      : target.url;

  return publicDropJson(
    {
      downloadUrl,
      mode: target.mode,
      ...(params.grant ? { grant: params.grant } : {}),
      downloadCount: params.downloadCount,
      maxDownloads: params.maxDownloads,
    },
    200
  );
}

export async function handleGetPublicDropDownloadUrl(
  token: string,
  options?: {
    refresh?: boolean;
    purpose?: 'preview' | 'download';
    itemIndex?: number;
    grant?: string;
    nowMs?: number;
  }
): Promise<NextResponse> {
  const nowMs = options?.nowMs ?? Date.now();
  const hasTokenGrant = verifyDropDownloadGrant(options?.grant, token, nowMs);
  const resolved = await resolveActiveDropRecord(token, nowMs, hasTokenGrant);
  if (!resolved.ok) {
    return resolved.response;
  }

  const { record } = resolved;
  const validGrant = verifyDropDownloadGrant(options?.grant, token, nowMs, record.id);
  const targetBlob = resolveTargetBlobKey(record, options?.itemIndex);
  if (!targetBlob.ok) {
    return targetBlob.response;
  }

  const isLimited = record.max_downloads != null;
  const purpose = options?.purpose ?? 'download';

  if (purpose === 'preview') {
    if (isLimited && !validGrant) {
      return publicDropJson(
        {
          error: 'Preview is disabled prior to download on download-limited links.',
          code: 'preview_requires_download',
        },
        403
      );
    }
    return buildPublicDownloadResponse({
      token,
      blobKey: targetBlob.blobKey,
      itemIndex: options?.itemIndex,
      grant: isLimited && validGrant ? options?.grant : undefined,
      downloadCount: record.download_count,
      maxDownloads: record.max_downloads ?? null,
    });
  }

  let activeGrant: string | undefined = validGrant ? options?.grant : undefined;
  let newDownloadCount = record.download_count;
  const canSkipConsume = options?.refresh === true && (!isLimited || validGrant);

  if (!canSkipConsume) {
    const consumed = await consumeDropDownload(record.id, nowMs);
    if (!consumed.ok) {
      if (consumed.reason === 'not_found') {
        return publicDropJson({ error: 'Link not found.' }, 404);
      }
      return goneResponse(consumed.reason);
    }
    newDownloadCount = consumed.newCount;
    if (isLimited) {
      activeGrant = issueDropDownloadGrant(token, record.id, nowMs);
    }
  }

  return buildPublicDownloadResponse({
    token,
    blobKey: targetBlob.blobKey,
    itemIndex: options?.itemIndex,
    grant: isLimited ? activeGrant : undefined,
    downloadCount: newDownloadCount,
    maxDownloads: record.max_downloads ?? null,
  });
}

export async function handleGetPublicDropLocalBlob(
  req: Request,
  token: string,
  nowMs = Date.now()
): Promise<NextResponse> {
  const url = new URL(req.url);
  const grantParam = url.searchParams.get('grant');
  const rawItemIndex = url.searchParams.get('itemIndex');
  let itemIndex: number | undefined;
  if (rawItemIndex !== null) {
    const parsed = Number(rawItemIndex);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return publicDropJson({ error: 'Invalid album itemIndex.' }, 400);
    }
    itemIndex = parsed;
  }

  const hasTokenGrant = verifyDropDownloadGrant(grantParam, token, nowMs);
  const resolved = await resolveActiveDropRecord(token, nowMs, hasTokenGrant);
  if (!resolved.ok) {
    return resolved.response;
  }

  const { record } = resolved;
  const validGrant = verifyDropDownloadGrant(grantParam, token, nowMs, record.id);
  if (record.max_downloads != null && !validGrant) {
    return goneResponse('limit_reached');
  }

  const targetBlob = resolveTargetBlobKey(record, itemIndex);
  if (!targetBlob.ok) {
    return targetBlob.response;
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return publicDropJson({ error: 'Invalid Range header.' }, 416);
    }

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : undefined;
    if (
      !Number.isSafeInteger(start) ||
      (end !== undefined && (!Number.isSafeInteger(end) || end < start))
    ) {
      return publicDropJson({ error: 'Invalid Range header.' }, 416);
    }

    const range = await readLocalBlobRange(targetBlob.blobKey, start, end);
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

  const data = await readLocalBlob(targetBlob.blobKey);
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
