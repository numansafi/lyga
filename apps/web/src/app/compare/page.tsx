import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/app/SeoPages.module.css';
import { JsonLd } from '@/components/JsonLd';
import { RelatedHubLinks } from '@/components/RelatedHubLinks';
import { SeoPageShell } from '@/components/SeoPageShell';
import { buildBreadcrumbJsonLd, MARKETING_SITE_URL, SEO_COMPARISONS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Compare Lyga to Alternatives',
  description:
    'See how Lyga compares to AirDrop, WhatsApp self-chats, WeTransfer, Blip, LocalSend, and PairDrop for moving and sharing files.',
  alternates: { canonical: '/compare' },
  openGraph: {
    title: 'Compare Lyga to Alternatives — Lyga',
    description:
      'Side-by-side comparisons of Lyga vs. AirDrop, WhatsApp, WeTransfer, Blip, LocalSend, and PairDrop.',
    url: '/compare',
    type: 'website',
  },
};

export default function CompareIndexPage() {
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Compare', path: '/compare' },
  ]);

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Lyga Comparisons',
    url: `${MARKETING_SITE_URL}/compare`,
    description:
      'Compare Lyga with AirDrop alternatives, WhatsApp messaging yourself, WeTransfer, Blip, LocalSend, and PairDrop.',
  };

  return (
    <SeoPageShell breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Compare' }]}>
      <JsonLd data={breadcrumbJsonLd} />
      <JsonLd data={collectionJsonLd} />

      <section className={styles.card}>
        <span className={styles.eyebrow}>Comparisons</span>
        <h1 className={styles.title}>How Lyga compares</h1>
        <p className={styles.lead}>
          Honest comparisons with AirDrop, messaging yourself on WhatsApp, WeTransfer, Blip,
          LocalSend, and PairDrop.
        </p>

        <div className={styles.grid}>
          {SEO_COMPARISONS.map((item) => (
            <Link key={item.slug} href={`/compare/${item.slug}`} className={styles.guideCard}>
              <div>
                <span className={styles.eyebrow}>{item.category}</span>
                <h2 className={styles.guideCardTitle}>{item.title}</h2>
                <p className={styles.guideCardCopy}>{item.metaDescription}</p>
              </div>
              <span className={styles.guideCardLink}>View comparison →</span>
            </Link>
          ))}
        </div>

        <div className={styles.ctaBanner}>
          <div>
            <p className={styles.ctaBannerTitle}>Looking for step-by-step workflows?</p>
            <p className={styles.ctaBannerCopy}>
              See how to move 4K video, convert HEIC to JPG, and share encrypted client links.
            </p>
          </div>
          <Link href="/guides" className={styles.ctaButton}>
            Browse Guides →
          </Link>
        </div>
        <RelatedHubLinks current="compare" />
      </section>
    </SeoPageShell>
  );
}
