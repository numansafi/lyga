import { NextResponse } from 'next/server.js';
import { readLocalBlob, readLocalBlobRange } from './blob-store.ts';

/**
 * Serve a locally stored blob with full HTTP Range (`206` / `416`) parity,
 * standard security headers, and caller-supplied extra headers (e.g. cache or
 * public-drop headers).
 */
export async function serveLocalBlobResponse(
  req: Request,
  blobKey: string,
  extraHeaders?: Readonly<Record<string, string>>
): Promise<NextResponse> {
  const mergedExtra = extraHeaders ? { ...extraHeaders } : undefined;
  const rangeHeader = req.headers.get('range');

  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return NextResponse.json(
        { error: 'Invalid Range header.' },
        { status: 416, headers: mergedExtra }
      );
    }

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : undefined;
    if (
      !Number.isSafeInteger(start) ||
      (end !== undefined && (!Number.isSafeInteger(end) || end < start))
    ) {
      return NextResponse.json(
        { error: 'Invalid Range header.' },
        { status: 416, headers: mergedExtra }
      );
    }

    const range = await readLocalBlobRange(blobKey, start, end);
    if (!range) {
      return NextResponse.json(
        { error: 'Not found.' },
        { status: 404, headers: mergedExtra }
      );
    }

    if (start >= range.totalSize) {
      return NextResponse.json(
        { error: 'Requested range not satisfiable.' },
        {
          status: 416,
          headers: {
            ...mergedExtra,
            'Content-Range': `bytes */${range.totalSize}`,
          },
        }
      );
    }

    return new NextResponse(new Uint8Array(range.chunk), {
      status: 206,
      headers: {
        ...mergedExtra,
        'Content-Type': 'application/octet-stream',
        'Content-Range': `bytes ${range.start}-${range.end}/${range.totalSize}`,
        'Content-Length': String(range.chunk.byteLength),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const data = await readLocalBlob(blobKey);
  if (!data) {
    return NextResponse.json(
      { error: 'Not found.' },
      { status: 404, headers: mergedExtra }
    );
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      ...mergedExtra,
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
