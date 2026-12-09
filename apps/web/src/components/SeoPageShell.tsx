import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from '@/app/SeoPages.module.css';
import { TrackedCtaButton } from '@/components/LandingAnalytics';
import { SiteFooter } from '@/components/SiteFooter';

export function SeoPageShell({
  breadcrumbs,
  children,
}: {
  breadcrumbs: { name: string; href?: string }[];
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <div className={styles.topBarInner}>
          <Link href="/" className={styles.brand}>
            <svg width="26" height="26" viewBox="48 48 160 178" fill="none" aria-hidden="true">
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

          <nav className={styles.topNav} aria-label="Primary">
            <Link href="/#live-demo" className={styles.topNavLink}>
              Demo
            </Link>
            <Link href="/#pricing" className={styles.topNavLink}>
              Pricing
            </Link>
            <Link href="/guides" className={styles.topNavLink}>
              Guides
            </Link>
            <Link href="/compare" className={styles.topNavLink}>
              Compare
            </Link>
            <Link href="/security" className={styles.topNavLink}>
              Security
            </Link>
          </nav>

          <TrackedCtaButton href="/login" plan="hero" className={styles.topCta}>
            Open Lyga →
          </TrackedCtaButton>
        </div>
      </header>

      <main className={styles.main}>
        <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
          {breadcrumbs.map((crumb, idx) => (
            <span key={crumb.name}>
              {idx > 0 ? ' / ' : null}
              {crumb.href ? <Link href={crumb.href}>{crumb.name}</Link> : <span>{crumb.name}</span>}
            </span>
          ))}
        </nav>

        {children}
      </main>

      <SiteFooter />
    </div>
  );
}
