import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/app/SeoPages.module.css';
import { JsonLd } from '@/components/JsonLd';
import { RelatedHubLinks } from '@/components/RelatedHubLinks';
import { SeoPageShell } from '@/components/SeoPageShell';
import { buildBreadcrumbJsonLd, MARKETING_SITE_URL, SEO_GUIDES } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Guides for Moving Files Between Phone and Computer',
  description:
    'Simple step-by-step guides for sending files, PDFs, ZIPs, 4K videos, and iPhone HEIC photos between your phone and computer.',
  alternates: { canonical: '/guides' },
  openGraph: {
    title: 'Guides for Moving Files Between Phone and Computer — Lyga',
    description:
      'Simple guides for moving files, 4K videos, photos, and links between your phone and computer.',
    url: '/guides',
    type: 'website',
  },
};

export default function GuidesIndexPage() {
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Guides', path: '/guides' },
  ]);

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Lyga Guides',
    url: `${MARKETING_SITE_URL}/guides`,
    description:
      'Simple guides for moving files, PDFs, 4K videos, photos, and links between your phone and computer.',
  };

  return (
    <SeoPageShell breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Guides' }]}>
      <JsonLd data={breadcrumbJsonLd} />
      <JsonLd data={collectionJsonLd} />

      <section className={styles.card}>
        <span className={styles.eyebrow}>Guides</span>
        <h1 className={styles.title}>How to move files with Lyga</h1>
        <p className={styles.lead}>
          Simple step-by-step guides for sending files, PDFs, 4K videos, iPhone photos, and links
          between your phone and computer.
        </p>

        <div className={styles.grid}>
          {SEO_GUIDES.map((guide) => (
            <Link key={guide.slug} href={`/guides/${guide.slug}`} className={styles.guideCard}>
              <div>
                <span className={styles.eyebrow}>{guide.category}</span>
                <h2 className={styles.guideCardTitle}>{guide.title}</h2>
                <p className={styles.guideCardCopy}>{guide.metaDescription}</p>
              </div>
              <span className={styles.guideCardLink}>Read guide →</span>
            </Link>
          ))}
        </div>

        <div className={styles.ctaBanner}>
          <div>
            <p className={styles.ctaBannerTitle}>Comparing tools?</p>
            <p className={styles.ctaBannerCopy}>
              See how Lyga compares to AirDrop, WhatsApp self-chats, LocalSend, and PairDrop.
            </p>
          </div>
          <Link href="/compare" className={styles.ctaButton}>
            View Comparisons →
          </Link>
        </div>
        <RelatedHubLinks current="guides" />
      </section>
    </SeoPageShell>
  );
}
