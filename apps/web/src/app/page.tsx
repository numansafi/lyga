import type { Metadata } from 'next';
import { DmFeedSection } from '@/components/DmFeedSection';
import { DualDevicePreview } from '@/components/DualDevicePreview';
import { HeroSection } from '@/components/HeroSection';
import heroStyles from '@/components/HeroSection.module.css';
import { JsonLd } from '@/components/JsonLd';
import { LandingAnalyticsBeacon } from '@/components/LandingAnalytics';
import { LandingHeader } from '@/components/LandingHeader';
import { SiteFooter } from '@/components/SiteFooter';
import { buildHomepageJsonLd } from '@/lib/seo';

export const metadata: Metadata = {
  alternates: {
    canonical: '/',
  },
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={buildHomepageJsonLd()} />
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
      <SiteFooter />
    </>
  );
}
