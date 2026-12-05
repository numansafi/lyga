import { checkRateLimit } from '@/lib/mvp/api-context';
import { handleGetPublicDropDownloadUrl, publicDropJson } from '@/lib/mvp/drop-public-service';

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  if (!checkRateLimit(req, 'drop_public', 120, 60_000)) {
    return publicDropJson({ error: 'Too many requests. Please wait a moment.' }, 429);
  }

  try {
    const { token } = await context.params;
    const refresh = new URL(req.url).searchParams.get('refresh') === '1';
    return await handleGetPublicDropDownloadUrl(token, { refresh });
  } catch (err) {
    console.error('[drop download-url GET]', err);
    return publicDropJson({ error: 'Unable to prepare download.' }, 500);
  }
}
