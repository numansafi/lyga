import { NextResponse, type NextRequest } from 'next/server';
import { getWorkspacePath } from '@/lib/hosts';

export const dynamic = 'force-dynamic';

export function GET(req: NextRequest) {
  const host =
    req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const startUrl = getWorkspacePath(host);

  const manifest = {
    name: 'Lyga',
    short_name: 'Lyga',
    start_url: startUrl,
    scope: '/',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    theme_color: '#0b2623',
    background_color: '#061a18',
    display: 'standalone',
  };

  return NextResponse.json(manifest, {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
      Vary: 'Host, X-Forwarded-Host',
    },
  });
}
