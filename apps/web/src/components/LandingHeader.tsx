'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { trackEvent } from '@/lib/analytics';
import { getAppEntryHref } from '@/lib/hosts';
import styles from './LandingHeader.module.css';

export function LandingHeader() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState<'demo' | 'pricing' | 'faq' | null>(null);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      rafId = 0;
      setScrolled(window.scrollY > 12);

      const faqEl = document.getElementById('faq');
      const pricingEl = document.getElementById('pricing');
      const demoEl = document.getElementById('live-demo');
      const offset = 140;
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;

      if ((faqEl && faqEl.getBoundingClientRect().top <= offset) || atBottom) {
        setActiveSection('faq');
      } else if (pricingEl && pricingEl.getBoundingClientRect().top <= offset) {
        setActiveSection('pricing');
      } else if (demoEl && demoEl.getBoundingClientRect().top <= offset) {
        setActiveSection('demo');
      } else {
        setActiveSection(null);
      }
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className={styles.headerWrap}>
      <header className={`${styles.header} ${scrolled ? styles.headerScrolled : ''}`}>
        <a href="#" className={styles.brand} onClick={() => setActiveSection(null)}>
          <svg
            width="30"
            height="30"
            viewBox="48 48 160 178"
            fill="none"
            aria-hidden="true"
          >
            <path
              stroke="#115E59"
              strokeWidth="28"
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M64 94L92 66v116h100l-28 28"
            />
          </svg>
          <span>LYGA</span>
        </a>
        <nav className={styles.nav} aria-label="Primary">
          <a
            href="#live-demo"
            className={`${styles.link} ${activeSection === 'demo' ? styles.linkActive : ''}`}
            aria-current={activeSection === 'demo' ? 'location' : undefined}
            onClick={() => setActiveSection('demo')}
          >
            Demo
          </a>
          <a
            href="#pricing"
            className={`${styles.link} ${activeSection === 'pricing' ? styles.linkActive : ''}`}
            aria-current={activeSection === 'pricing' ? 'location' : undefined}
            onClick={() => setActiveSection('pricing')}
          >
            Pricing
          </a>
          <a
            href="#faq"
            className={`${styles.link} ${activeSection === 'faq' ? styles.linkActive : ''}`}
            aria-current={activeSection === 'faq' ? 'location' : undefined}
            onClick={() => setActiveSection('faq')}
          >
            FAQ
          </a>
          <Link href="/guides" className={`${styles.link} ${styles.linkDesktopOnly}`}>
            Guides
          </Link>
          <Link href="/compare" className={`${styles.link} ${styles.linkDesktopOnly}`}>
            Compare
          </Link>
        </nav>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.ctaButton}
            onClick={() => {
              trackEvent('cta_clicked', { plan: 'hero' });
              const target = getAppEntryHref('/login');
              if (target.startsWith('http://') || target.startsWith('https://')) {
                window.location.assign(target);
                return;
              }
              router.push(target);
            }}
          >
            Log in
          </button>
        </div>
      </header>
    </div>
  );
}
