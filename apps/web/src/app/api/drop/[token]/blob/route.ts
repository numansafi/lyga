import { handleGetPublicDropLocalBlob, publicDropJson } from '@/lib/mvp/drop-public-service';

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    return await handleGetPublicDropLocalBlob(req, token);
  } catch (err) {
    console.error('[drop blob GET]', err);
    return publicDropJson({ error: 'Unable to read drop blob.' }, 500);
  }
}
