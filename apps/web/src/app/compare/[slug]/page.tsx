import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GuideArticleView } from '@/components/GuideArticleView';
import { getComparisonBySlug, SEO_COMPARISONS } from '@/lib/seo';

export function generateStaticParams() {
  return SEO_COMPARISONS.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const item = getComparisonBySlug(slug);
  if (!item) {
    return { title: 'Comparison not found', robots: { index: false, follow: false } };
  }

  return {
    title: item.metaTitle,
    description: item.metaDescription,
    alternates: { canonical: `/compare/${item.slug}` },
    openGraph: {
      title: `${item.metaTitle} — Lyga`,
      description: item.metaDescription,
      url: `/compare/${item.slug}`,
      type: 'article',
      publishedTime: item.updatedAt,
      modifiedTime: item.updatedAt,
    },
    twitter: {
      card: 'summary_large_image',
      title: `${item.metaTitle} — Lyga`,
      description: item.metaDescription,
    },
  };
}

export default async function CompareDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const item = getComparisonBySlug(slug);
  if (!item) {
    notFound();
  }

  return <GuideArticleView item={item} />;
}
