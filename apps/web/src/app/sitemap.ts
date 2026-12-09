import type { MetadataRoute } from 'next';
import {
  MARKETING_SITE_URL,
  SEO_COMPARISONS,
  SEO_GUIDES,
  SEO_LAST_MODIFIED,
} from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date(SEO_LAST_MODIFIED);

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${MARKETING_SITE_URL}/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${MARKETING_SITE_URL}/guides`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${MARKETING_SITE_URL}/compare`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${MARKETING_SITE_URL}/security`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${MARKETING_SITE_URL}/pricing.md`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${MARKETING_SITE_URL}/privacy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.3,
    },
    {
      url: `${MARKETING_SITE_URL}/terms`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.3,
    },
  ];

  const guideRoutes: MetadataRoute.Sitemap = SEO_GUIDES.map((guide) => ({
    url: `${MARKETING_SITE_URL}/guides/${guide.slug}`,
    lastModified: new Date(guide.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  const compareRoutes: MetadataRoute.Sitemap = SEO_COMPARISONS.map((item) => ({
    url: `${MARKETING_SITE_URL}/compare/${item.slug}`,
    lastModified: new Date(item.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  return [...staticRoutes, ...guideRoutes, ...compareRoutes];
}
