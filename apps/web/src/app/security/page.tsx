import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/app/SeoPages.module.css';
import { JsonLd } from '@/components/JsonLd';
import { TrackedCtaButton } from '@/components/LandingAnalytics';
import { SeoPageShell } from '@/components/SeoPageShell';
import {
  buildBreadcrumbJsonLd,
  getGuideBySlug,
  MARKETING_SITE_URL,
  SEO_LAST_MODIFIED,
} from '@/lib/seo';

export const metadata: Metadata = {
  title: 'End-to-End Encryption & Security',
  description:
    'Learn how Lyga locks your 4K videos, photos, notes, and Share Links in your browser so your encryption keys never leave your devices.',
  alternates: { canonical: '/security' },
  openGraph: {
    title: 'End-to-End Encryption & Security | Lyga',
    description:
      'Learn how Lyga encrypts files in your browser with AES-256-GCM so keys never touch our servers.',
    url: '/security',
    type: 'website',
  },
};

const SECURITY_GUIDE_SLUGS = [
  'how-end-to-end-encryption-works',
  'safe-transfers-on-shared-computers',
  'back-up-your-encryption-key',
  'encrypted-share-links-for-clients',
] as const;

export default function SecurityPage() {
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Security', path: '/security' },
  ]);

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'End-to-End Encryption & Security | Lyga',
    url: `${MARKETING_SITE_URL}/security`,
    dateModified: SEO_LAST_MODIFIED,
    description:
      'Plain-English guides explaining how Lyga encrypts your files in the browser, protects keys on shared computers, and keeps Share Links private.',
  };

  const securityGuides = SECURITY_GUIDE_SLUGS.map((slug) => getGuideBySlug(slug)).filter(
    (guide): guide is NonNullable<typeof guide> => Boolean(guide)
  );

  return (
    <SeoPageShell breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Security' }]}>
      <JsonLd data={breadcrumbJsonLd} />
      <JsonLd data={collectionJsonLd} />

      <section className={styles.card}>
        <span className={styles.eyebrow}>Security &amp; Privacy</span>
        <h1 className={styles.title}>How Lyga keeps your transfers private</h1>
        <p className={styles.lead}>
          Your browser locks every file, filename, link, and note with AES-256-GCM before upload,
          and your encryption keys stay on your devices. Pick a guide below for a simple
          step-by-step walkthrough.
        </p>

        <div className={styles.grid}>
          {securityGuides.map((guide) => (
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
            <p className={styles.ctaBannerTitle}>Ready to try an encrypted transfer?</p>
            <p className={styles.ctaBannerCopy}>
              Pair your phone and computer via QR code in seconds with no desktop install.
            </p>
          </div>
          <TrackedCtaButton href="/login" plan="hero" className={styles.ctaButton}>
            Get started free →
          </TrackedCtaButton>
        </div>

        <section className={styles.section}>
          <h2 className={styles.heading}>Related pages</h2>
          <p className={styles.copy}>
            Explore all <Link href="/guides">cross-device transfer guides</Link>, or read the{' '}
            <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms of Service</Link>.
          </p>
        </section>
      </section>
    </SeoPageShell>
  );
}
