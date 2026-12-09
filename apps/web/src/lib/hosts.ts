const DEFAULT_SITE_URL = 'https://uselyga.com';
const DEFAULT_APP_URL = 'https://app.uselyga.com';

const MARKETING_HOSTNAMES = new Set(['uselyga.com', 'www.uselyga.com']);
const APP_SUBDOMAIN_HOSTNAMES = new Set(['app.uselyga.com', 'app.localhost']);

function parseUrlSafe(raw: string | undefined | null): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const normalized =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`;
    return new URL(normalized);
  } catch {
    return null;
  }
}

export function normalizeHost(rawHost?: string | null): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? '';
  return first;
}

export function stripPort(host: string): string {
  if (!host) return '';
  if (host.startsWith('[')) {
    const endBracket = host.indexOf(']');
    return endBracket >= 0 ? host.slice(0, endBracket + 1) : host;
  }
  const colonIdx = host.indexOf(':');
  return colonIdx >= 0 ? host.slice(0, colonIdx) : host;
}

function getConfiguredSplitOrigins(): { siteUrl: URL | null; appUrl: URL | null } {
  const siteUrl = parseUrlSafe(process.env.NEXT_PUBLIC_SITE_URL);
  const appUrl = parseUrlSafe(process.env.NEXT_PUBLIC_APP_URL);
  return { siteUrl, appUrl };
}

export function isAppSubdomainHost(rawHost?: string | null): boolean {
  const hostname = stripPort(normalizeHost(rawHost));
  if (!hostname) return false;
  if (APP_SUBDOMAIN_HOSTNAMES.has(hostname)) return true;

  const { siteUrl, appUrl } = getConfiguredSplitOrigins();
  if (
    siteUrl &&
    appUrl &&
    siteUrl.hostname.toLowerCase() !== appUrl.hostname.toLowerCase() &&
    hostname === appUrl.hostname.toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function isMarketingSiteHost(rawHost?: string | null): boolean {
  const hostname = stripPort(normalizeHost(rawHost));
  if (!hostname) return false;
  if (MARKETING_HOSTNAMES.has(hostname)) return true;

  const { siteUrl, appUrl } = getConfiguredSplitOrigins();
  if (
    siteUrl &&
    appUrl &&
    siteUrl.hostname.toLowerCase() !== appUrl.hostname.toLowerCase() &&
    hostname === siteUrl.hostname.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function getCurrentBrowserHost(): string {
  if (typeof window === 'undefined') return '';
  return window.location.host;
}

export function getWorkspacePath(rawHost?: string | null): '/' | '/app' {
  const host = rawHost ?? getCurrentBrowserHost();
  return isAppSubdomainHost(host) ? '/' : '/app';
}

export function getAppOrigin(rawHost?: string | null, protocol = 'https:'): string {
  const host = normalizeHost(rawHost);
  if (isAppSubdomainHost(host)) {
    return `${protocol}//${host}`;
  }
  if (isMarketingSiteHost(host)) {
    const { appUrl } = getConfiguredSplitOrigins();
    if (appUrl && appUrl.hostname.toLowerCase() !== stripPort(host)) {
      return appUrl.origin;
    }
    return DEFAULT_APP_URL;
  }
  if (host) {
    return `${protocol}//${host}`;
  }
  const { appUrl } = getConfiguredSplitOrigins();
  return appUrl?.origin ?? DEFAULT_APP_URL;
}

export function getSiteOrigin(currentOrigin?: string | null): string {
  const parsed = parseUrlSafe(currentOrigin);
  if (parsed) {
    if (isAppSubdomainHost(parsed.host)) {
      if (parsed.hostname.toLowerCase() === 'app.localhost') {
        const port = parsed.port ? `:${parsed.port}` : '';
        return `${parsed.protocol}//localhost${port}`;
      }
      const { siteUrl } = getConfiguredSplitOrigins();
      if (siteUrl && siteUrl.hostname.toLowerCase() !== parsed.hostname.toLowerCase()) {
        return siteUrl.origin;
      }
      return DEFAULT_SITE_URL;
    }
    return parsed.origin;
  }

  const { siteUrl } = getConfiguredSplitOrigins();
  return siteUrl?.origin ?? DEFAULT_SITE_URL;
}

export function getAppEntryHref(path: string, rawHost?: string | null): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const host = rawHost ?? getCurrentBrowserHost();
  if (isMarketingSiteHost(host)) {
    const protocol =
      typeof window !== 'undefined' && window.location.protocol
        ? window.location.protocol
        : 'https:';
    return `${getAppOrigin(host, protocol)}${normalizedPath}`;
  }
  return normalizedPath;
}

export type HostProxyAction =
  | { type: 'next' }
  | { type: 'rewrite'; pathname: string }
  | { type: 'redirect'; destination: string; status: 307 | 308 };

const APP_ONLY_ROUTES = new Set([
  '/login',
  '/pair',
  '/qr-approve',
  '/reset-password',
  '/auth/callback',
  '/checkout',
]);

export function resolveHostProxyAction(input: {
  pathname: string;
  search: string;
  host: string;
  protocol?: string;
}): HostProxyAction {
  const { pathname, search } = input;
  const host = normalizeHost(input.host);
  const protocol = input.protocol || 'https:';

  if (
    !host ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/api/') ||
    pathname === '/sw-preview.js' ||
    pathname === '/site.webmanifest' ||
    (pathname !== '/llms.txt' && pathname !== '/pricing.md' && /\.[a-z0-9]+$/i.test(pathname))
  ) {
    return { type: 'next' };
  }

  const origin = `${protocol}//${host}`;

  if (isAppSubdomainHost(host)) {
    if (pathname === '/') {
      return { type: 'rewrite', pathname: '/app' };
    }
    if (pathname === '/app') {
      return { type: 'redirect', destination: `${origin}/${search}`, status: 308 };
    }
    if (pathname.startsWith('/app/')) {
      return {
        type: 'redirect',
        destination: `${origin}${pathname.slice(4)}${search}`,
        status: 308,
      };
    }
    if (pathname === '/drop' || pathname.startsWith('/drop/') || pathname === '/try') {
      return {
        type: 'redirect',
        destination: `${getSiteOrigin(origin)}${pathname}${search}`,
        status: 307,
      };
    }
    return { type: 'next' };
  }

  if (isMarketingSiteHost(host)) {
    const appOrigin = getAppOrigin(host, protocol);
    if (pathname === '/app') {
      return { type: 'redirect', destination: `${appOrigin}/${search}`, status: 307 };
    }
    if (pathname.startsWith('/app/')) {
      return {
        type: 'redirect',
        destination: `${appOrigin}${pathname.slice(4)}${search}`,
        status: 307,
      };
    }
    if (APP_ONLY_ROUTES.has(pathname)) {
      return {
        type: 'redirect',
        destination: `${appOrigin}${pathname}${search}`,
        status: 307,
      };
    }
    if (stripPort(host) === 'www.uselyga.com') {
      return {
        type: 'redirect',
        destination: `${protocol}//uselyga.com${pathname}${search}`,
        status: 308,
      };
    }
  }

  return { type: 'next' };
}
