import Link from 'next/link';
import { DmFeedSection } from '@/components/DmFeedSection';
import feedStyles from '@/components/DmFeedSection.module.css';
import { DualDevicePreview } from '@/components/DualDevicePreview';
import { HeroSection } from '@/components/HeroSection';
import heroStyles from '@/components/HeroSection.module.css';
import { LandingAnalyticsBeacon } from '@/components/LandingAnalytics';
import { LandingHeader } from '@/components/LandingHeader';

export default function HomePage() {
  return (
    <>
      <LandingAnalyticsBeacon />
      <LandingHeader />
      <main>
        <HeroSection />
        <section
          id="live-demo"
          className={heroStyles.demoBand}
          aria-label="Interactive cross-device demo"
        >
          <div className={heroStyles.demoBandInner}>
            <DualDevicePreview />
          </div>
        </section>
        <DmFeedSection />
      </main>
      <footer className={feedStyles.siteFooter}>
        <strong className={feedStyles.siteFooterBrand}>LYGA</strong> · Built for any device ·
        Encrypted in your browser ·{' '}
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
