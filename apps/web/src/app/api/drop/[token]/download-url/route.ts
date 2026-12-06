import { checkRateLimit } from '@/lib/mvp/api-context';
import { handleGetPublicDropDownloadUrl, publicDropJson } from '@/lib/mvp/drop-public-service';

function parseItemIndexParam(raw: unknown): { ok: true; value?: number } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: undefined };
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(num) || num < 0) return { ok: false };
  return { ok: true, value: num };
}

async function handleDownloadUrlRequest(
  req: Request,
  token: string,
  raw: { refresh: boolean; purpose: unknown; itemIndex: unknown; grant: unknown },
  label: string
) {
  if (!checkRateLimit(req, 'drop_public', 120, 60_000)) {
    return publicDropJson({ error: 'Too many requests. Please wait a moment.' }, 429);
  }

  try {
    const purpose =
      raw.purpose === 'preview'
        ? 'preview'
        : raw.purpose === 'download' ||
            raw.purpose === undefined ||
            raw.purpose === null ||
            raw.purpose === ''
          ? 'download'
          : null;
    const itemIdx = parseItemIndexParam(raw.itemIndex);
    if (!purpose || !itemIdx.ok) {
      return publicDropJson({ error: 'Invalid download parameters.' }, 400);
    }
    return await handleGetPublicDropDownloadUrl(token, {
      refresh: raw.refresh,
      purpose,
      itemIndex: itemIdx.value,
      grant: typeof raw.grant === 'string' && raw.grant ? raw.grant : undefined,
    });
  } catch (err) {
    console.error(`[drop download-url ${label}]`, err);
    return publicDropJson({ error: 'Unable to prepare download.' }, 500);
  }
}

export async function GET(req: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const sp = new URL(req.url).searchParams;
  return handleDownloadUrlRequest(
    req,
    token,
    {
      refresh: sp.get('refresh') === '1',
      purpose: sp.get('purpose'),
      itemIndex: sp.get('itemIndex'),
      grant: sp.get('grant'),
    },
    'GET'
  );
}

export async function POST(req: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    refresh?: unknown;
    purpose?: unknown;
    itemIndex?: unknown;
    grant?: unknown;
  };
  return handleDownloadUrlRequest(
    req,
    token,
    {
      refresh: body.refresh === true,
      purpose: body.purpose,
      itemIndex: body.itemIndex,
      grant: body.grant,
    },
    'POST'
  );
}
