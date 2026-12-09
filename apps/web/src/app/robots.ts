import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { isAppSubdomainHost } from '@/lib/hosts';
import { MARKETING_SITE_URL, resolveSiteOriginForRequest } from '@/lib/seo';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const headerStore = await headers();
  const host = headerStore.get('x-forwarded-host') ?? headerStore.get('host');
  const proto = headerStore.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (isAppSubdomainHost(host)) {
    return {
      rules: {
        userAgent: '*',
        disallow: '/',
      },
    };
  }

  const origin = host ? resolveSiteOriginForRequest(host, proto) : MARKETING_SITE_URL;

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/guides', '/compare', '/security', '/privacy', '/terms', '/llms.txt', '/pricing.md'],
        disallow: [
          '/api/',
          '/app',
          '/checkout',
          '/login',
          '/pair',
          '/qr-approve',
          '/reset-password',
          '/auth/',
          '/drop/',
          '/try',
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
