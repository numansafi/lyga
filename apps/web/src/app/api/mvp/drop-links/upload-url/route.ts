import { NextResponse } from 'next/server';
import { withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  handlePrepareDropUpload,
  handlePutLocalDropBlob,
  MAX_DROP_UPLOAD_WIRE_BYTES,
} from '@/lib/mvp/drop-links-service';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp drop-links upload-url POST',
    'Unable to prepare drop upload.',
    async ({ session }) => {
      const body = await req.json().catch(() => null);
      return handlePrepareDropUpload(session, body);
    }
  );
}

export async function PUT(req: Request) {
  return withWorkspaceSession(
    'mvp drop-links upload-url PUT',
    'Unable to store drop blob.',
    async ({ session }) => {
      const contentLen = Number(req.headers.get('content-length') ?? '0');
      if (Number.isFinite(contentLen) && contentLen > MAX_DROP_UPLOAD_WIRE_BYTES) {
        return NextResponse.json(
          { error: 'Drop upload exceeds size limit.' },
          { status: 413, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }

      const blobKey = new URL(req.url).searchParams.get('blobKey');
      const buf = new Uint8Array(await req.arrayBuffer());
      return handlePutLocalDropBlob(session, blobKey, buf);
    }
  );
}
