import { PLANS } from '@/lib/pricingplan';
import { TrackedCtaButton } from './LandingAnalytics';
import styles from './HeroSection.module.css';

export function HeroSection() {
  return (
    <section className={styles.section}>
      <div className={styles.inner}>
        <div className={styles.copy}>
          <h1 className={styles.headline}>DM yourself the important stuff.</h1>

          <p className={`${styles.bubble} ${styles.bubbleRight} ${styles.step1}`}>
            Encrypted file transfer between any phone, tablet, or computer. Scan a QR code and send
            full-size 4K videos, photos, or links.
          </p>

          <div className={styles.heroCtaRow}>
            <TrackedCtaButton href="/login" plan="hero" className={styles.heroCta}>
              Get started free →
            </TrackedCtaButton>
            <a href="#live-demo" className={styles.heroSecondaryCta}>
              Try live demo ↓
            </a>
          </div>

          <p className={styles.heroNote}>
            Free up to {PLANS.free.maxFileLabel}/file, no card required. Upgrade anytime for{' '}
            {PLANS.pro.maxFileLabel} files and {PLANS.pro.maxStorageLabel} of permanent storage.
          </p>
        </div>
      </div>
    </section>
  );
}
