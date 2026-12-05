import { checkRateLimit } from '@/lib/mvp/api-context';
import { handleGetPublicDrop, publicDropJson } from '@/lib/mvp/drop-public-service';

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  if (!checkRateLimit(req, 'drop_public', 120, 60_000)) {
    return publicDropJson({ error: 'Too many requests. Please wait a moment.' }, 429);
  }

  try {
    const { token } = await context.params;
    return await handleGetPublicDrop(token);
  } catch (err) {
    console.error('[drop public GET]', err);
    return publicDropJson({ error: 'Unable to load drop link.' }, 500);
  }
}
