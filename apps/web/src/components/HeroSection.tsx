import { PLANS } from '@/lib/pricingplan';
import { TrackedCtaButton } from './LandingAnalytics';
import { VideoShowcaseCard } from './VideoShowcaseCard';
import styles from './HeroSection.module.css';

export function HeroSection() {
  return (
    <section className={styles.section}>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h1 className={styles.headline}>DM yourself the important stuff.</h1>

          <p className={`${styles.bubble} ${styles.bubbleRight} ${styles.step1}`}>
            Send 4K videos, photos, and any file between your phone and computer.
          </p>

          <TrackedCtaButton href="/login?mode=signup" plan="hero" className={styles.heroCta}>
            Get started free →
          </TrackedCtaButton>

          <p className={styles.heroNote}>
            Free up to {PLANS.free.maxFileLabel}/file. Upgrade anytime for {PLANS.pro.maxFileLabel} files and {PLANS.pro.maxStorageLabel} persistent vault.
          </p>
        </div>

        <VideoShowcaseCard
          src="/videos/overview.mp4"
          poster="/videos/overview-poster.jpg"
          ariaLabel="Lyga encrypted feed sending a 4K video and note between phone and computer"
          variant="hero"
        />
      </div>
    </section>
  );
}
