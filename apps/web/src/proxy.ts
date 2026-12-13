import { NextResponse, type NextRequest } from 'next/server';
import { resolveHostProxyAction } from './lib/hosts';

export function proxy(req: NextRequest) {
  const host =
    req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto
    ? `${forwardedProto.replace(/:$/, '')}:`
    : req.nextUrl.protocol;

  const action = resolveHostProxyAction({
    pathname: req.nextUrl.pathname,
    search: req.nextUrl.search,
    host,
    protocol,
  });

  if (action.type === 'rewrite') {
    const url = req.nextUrl.clone();
    url.pathname = action.pathname;
    return NextResponse.rewrite(url);
  }

  if (action.type === 'redirect') {
    return NextResponse.redirect(action.destination, action.status);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api/|_next/static|_next/image|robots\\.txt|sitemap\\.xml|favicon\\.ico|favicon\\.svg|apple-touch-icon\\.png|icon-192\\.png|icon-512\\.png|maskable-512\\.png|og-image\\.png|sw-preview\\.js|site\\.webmanifest).*)',
  ],
};
