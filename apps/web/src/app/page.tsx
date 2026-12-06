import Link from 'next/link';
import { DmFeedSection } from '@/components/DmFeedSection';
import feedStyles from '@/components/DmFeedSection.module.css';
import { FeatureVideosSection } from '@/components/FeatureVideosSection';
import { HeroSection } from '@/components/HeroSection';
import { LandingAnalyticsBeacon } from '@/components/LandingAnalytics';
import { LandingHeader } from '@/components/LandingHeader';

export default function HomePage() {
  return (
    <>
      <LandingAnalyticsBeacon />
      <LandingHeader />
      <main>
        <HeroSection />
        <FeatureVideosSection />
        <DmFeedSection />
      </main>
      <footer className={feedStyles.siteFooter}>
        <strong className={feedStyles.siteFooterBrand}>LYGA</strong> · Built for phone and
        computer · Encrypted on your device ·{' '}
        <Link href="/privacy" className={feedStyles.siteFooterLink}>
          Privacy
        </Link>{' '}
        ·{' '}
        <Link href="/terms" className={feedStyles.siteFooterLink}>
          Terms
        </Link>
      </footer>
    </>
  );
}
