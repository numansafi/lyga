import Link from 'next/link';
import { TrackedCtaButton } from '@/components/LandingAnalytics';
import { LygaQrCode } from '@/components/LygaQrCode';
import styles from './SiteFooter.module.css';

const FOOTER_QR_URL = 'https://app.uselyga.com/login';

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.footerDivider} aria-hidden="true">
          <span className={styles.footerDividerLine} />
          <span className={styles.footerDividerPill}>END OF FEED · READY TO SEND</span>
          <span className={styles.footerDividerLine} />
        </div>

        <div className={styles.card}>
          <div className={styles.copy}>
            <span className={styles.pill}>
              <span className={styles.pillDot} aria-hidden="true" />
              Free up to 250 MB per file
            </span>
            <h2 className={styles.headline}>
              Ready to move that 4K video without a cable?
            </h2>
            <p className={styles.sub}>
              Open Lyga in your desktop browser, scan the QR code on your phone, and send
              full-resolution files across any network.
            </p>
            <div className={styles.actions}>
              <TrackedCtaButton href="/login" plan="hero" className={styles.primaryCta}>
                Get started free
              </TrackedCtaButton>
              <Link href="/try" className={styles.secondaryCta}>
                Try Interactive Demo
              </Link>
            </div>
          </div>

          <div className={styles.qrBox}>
            <div className={styles.qrSvg}>
              <LygaQrCode value={FOOTER_QR_URL} size={132} />
            </div>
            <span className={styles.qrLabel}>Scan to open on phone</span>
          </div>
        </div>

        <div className={styles.bar}>
          <div className={styles.brandMeta}>
            <Link href="/" className={styles.brand}>
              <svg width="20" height="20" viewBox="48 48 160 178" fill="none" aria-hidden="true">
                <path
                  stroke="#115E59"
                  strokeWidth="28"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M64 94L92 66v116h100l-28 28"
                />
              </svg>
              <span>LYGA</span>
            </Link>
            <span className={styles.divider} aria-hidden="true">
              ·
            </span>
            <span className={styles.metaText}>Built for any device · Encrypted in your browser</span>
          </div>

          <nav className={styles.links} aria-label="Footer">
            <Link href="/guides" className={styles.link}>
              Guides
            </Link>
            <Link href="/compare" className={styles.link}>
              Compare
            </Link>
            <Link href="/security" className={styles.link}>
              Security
            </Link>
            <Link href="/privacy" className={styles.link}>
              Privacy
            </Link>
            <Link href="/terms" className={styles.link}>
              Terms
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
