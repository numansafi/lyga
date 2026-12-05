import { NextResponse } from 'next/server';
import { withWorkspaceSession } from '@/lib/mvp/api-context';
import { handleBatchDownloadUrls } from '@/lib/mvp/download-urls-handler';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp download-urls POST',
    'Unable to prepare downloads.',
    async ({ session }) => {
      const rawBody = await req.json().catch(() => null);
      const result = await handleBatchDownloadUrls(
        session.workspaceId,
        session.deviceId,
        rawBody
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: result.headers,
      });
    }
  );
}
