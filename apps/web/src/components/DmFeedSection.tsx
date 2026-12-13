'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, Lock } from 'lucide-react';
import { trackEvent, type PlanTier } from '@/lib/analytics';
import { getAppEntryHref } from '@/lib/hosts';
import {
  CURRENCY_PRICING,
  detectBrowserCurrency,
  PLANS,
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '@/lib/pricingplan';
import { SITE_FAQS as FAQS } from '@/lib/seo';
import styles from './DmFeedSection.module.css';

const POPULAR_SEO_LINKS: { href: string; label: string }[] = [
  {
    href: '/compare/airdrop-alternative-iphone-windows',
    label: 'AirDrop alternative for iPhone & Windows',
  },
  {
    href: '/compare/send-large-files-without-whatsapp-compression',
    label: 'Send 4K video without WhatsApp compression',
  },
  {
    href: '/guides/send-4k-video-iphone-to-windows',
    label: 'Send 4K video from iPhone to Windows',
  },
  {
    href: '/guides/convert-iphone-heic-to-jpg-on-windows',
    label: 'Convert iPhone HEIC photos to JPG on Windows',
  },
  {
    href: '/guides/send-files-phone-to-pc',
    label: 'Send any file between phone and computer',
  },
  {
    href: '/guides/encrypted-share-links-for-clients',
    label: 'Encrypted share links for clients',
  },
];

type CompetitorKey = 'whatsapp' | 'email' | 'apps';

const COMPETITOR_TABS: { key: CompetitorKey; tabLabel: string; name: string }[] = [
  { key: 'whatsapp', tabLabel: 'vs. Messaging yourself', name: 'Messaging yourself' },
  { key: 'email', tabLabel: 'vs. Email', name: 'Email' },
  { key: 'apps', tabLabel: 'vs. Sharing apps', name: 'File sharing apps' },
];

const COMPARE_ROWS: {
  feature: string;
  whatsapp: { text: string; pct?: number };
  email: { text: string; pct?: number };
  apps: { text: string; pct?: number };
  lyga: { text: string; pct?: number };
}[] = [
  {
    feature: 'How big can a file be?',
    whatsapp: { text: 'Tiny — 16 MB', pct: 4 },
    email: { text: '25 MB', pct: 6 },
    apps: { text: '2 GB (free tier)', pct: 40 },
    lyga: { text: `${PLANS.free.maxFileLabel} free, ${PLANS.pro.maxFileLabel} ${PLANS.pro.shortName}`, pct: 100 },
  },
  {
    feature: 'Does it ruin quality?',
    whatsapp: { text: 'Compresses videos & photos' },
    email: { text: 'Keeps original' },
    apps: { text: 'Keeps original' },
    lyga: { text: 'Never — 100% original' },
  },
  {
    feature: 'Works anywhere?',
    whatsapp: { text: 'Yes' },
    email: { text: 'Yes' },
    apps: { text: 'Links expire or same Wi-Fi' },
    lyga: { text: 'Yes — even if your PC is asleep' },
  },
  {
    feature: 'Easy to find later?',
    whatsapp: { text: 'Buried under old chats' },
    email: { text: 'Lost in your inbox' },
    apps: { text: 'Gone after one transfer' },
    lyga: { text: 'Clean, searchable timeline' },
  },
];

interface AnimatedMsgProps {
  side: 'left' | 'right';
  delayMs?: number;
  id?: string;
  children: React.ReactNode;
}

const revealCallbacks = new WeakMap<Element, () => void>();
let sharedRevealObserver: IntersectionObserver | null = null;

function observeReveal(el: Element, onReveal: () => void): () => void {
  if (!sharedRevealObserver) {
    sharedRevealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const cb = revealCallbacks.get(entry.target);
            if (cb) {
              revealCallbacks.delete(entry.target);
              sharedRevealObserver?.unobserve(entry.target);
              cb();
            }
          }
        }
      },
      { threshold: 0.01, rootMargin: '0px 0px -48px 0px' }
    );
  }
  revealCallbacks.set(el, onReveal);
  sharedRevealObserver.observe(el);
  return () => {
    revealCallbacks.delete(el);
    sharedRevealObserver?.unobserve(el);
  };
}

function AnimatedMsg({ side, delayMs = 0, id, children }: AnimatedMsgProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight) {
      setVisible(true);
      return;
    }

    setPending(true);
    return observeReveal(el, () => {
      setVisible(true);
      setPending(false);
    });
  }, []);

  const alignClass = side === 'left' ? styles.msgLeft : styles.msgRight;
  const animClass = side === 'left' ? styles.animLeft : styles.animRight;

  return (
    <div
      id={id}
      ref={ref}
      className={`${styles.msgRow} ${alignClass} ${animClass} ${
        pending ? styles.animPending : ''
      } ${visible ? styles.msgVisible : ''}`}
      style={{ transitionDelay: `${delayMs}ms` }}
    >
      {children}
    </div>
  );
}

export function DmFeedSection() {
  const router = useRouter();
  const [activeCompetitor, setActiveCompetitor] = useState<CompetitorKey>('whatsapp');
  const [openFaq, setOpenFaq] = useState<string | null>(FAQS[0]?.value ?? null);
  const [billing, setBilling] = useState<'monthly' | 'yearly'>('monthly');
  const [currency, setCurrency] = useState<SupportedCurrency>('gbp');
  const isYearly = billing === 'yearly';
  const pricePlan = CURRENCY_PRICING[currency];

  useEffect(() => {
    try {
      const saved = localStorage.getItem('lyga:currency');
      if (saved === 'gbp' || saved === 'usd' || saved === 'eur') {
        setCurrency(saved);
        return;
      }
    } catch {
      // Ignore storage access errors
    }
    setCurrency(detectBrowserCurrency());
  }, []);

  const handleSelectCurrency = (next: SupportedCurrency) => {
    setCurrency(next);
    try {
      localStorage.setItem('lyga:currency', next);
    } catch {
      // Ignore storage access errors
    }
  };

  const onSelectPlan = (plan: PlanTier) => {
    trackEvent('cta_clicked', { plan, currency });
    const target = getAppEntryHref(
      plan === 'pro'
        ? `/login?mode=signup&plan=${plan}&currency=${currency}&interval=${billing}`
        : `/login?mode=signup&plan=${plan}`
    );
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.location.assign(target);
      return;
    }
    router.push(target);
  };

  return (
    <section className={styles.canvas} aria-label="Personal feed walkthrough">
      <div className={styles.thread}>
        {/* Thread Status Pill */}
        <div className={styles.threadDivider}>
          <span className={styles.statusPill}>
            <Lock size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>TODAY · END-TO-END ENCRYPTED</span>
          </span>
        </div>

        {/* Exchange 1: Problem & Solution */}
        <div className={styles.exchangeGroup}>
          {/* Message 1: Left (The Problem) */}
          <AnimatedMsg side="left">
          <div className={styles.bubbleIncoming}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName}>You</span>
              <span className={styles.timestamp}>4:18 PM</span>
            </div>
            <p className={styles.msgText}>
              Ugh, just tried sending a 4K video to my PC. WhatsApp completely ruined the quality
              and email said it&apos;s too big.
            </p>
          </div>
        </AnimatedMsg>

        {/* Message 2: Right (The Lyga Solution + Why Pro) */}
        <AnimatedMsg side="right" delayMs={120}>
          <div className={styles.compareMsgCard}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                Lyga ✓✓
              </span>
              <span className={styles.timestamp}>4:18 PM</span>
            </div>
            <h2 className={styles.compareMsgTitle}>Send it with Lyga instead.</h2>
            <p className={styles.proIntro}>
              Send any file, 4K video, photo, or link and open it on another device at full
              quality. Start free up to {PLANS.free.maxFileLabel} per file, or upgrade to Pro:
            </p>
            <div className={styles.proGrid}>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>
                  {PLANS.pro.maxFileLabel} Full-Res 4K Videos &amp; Files
                </h3>
                <p className={styles.proCardDesc}>
                  Send long 4K videos, full-size photos, and large archives without size errors or
                  compression.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>
                  {PLANS.pro.maxStorageLabel} Storage That Never Expires
                </h3>
                <p className={styles.proCardDesc}>
                  Free files auto-delete after {PLANS.free.expiryLabel}. Keep up to{' '}
                  {PLANS.pro.maxStorageLabel} permanently across {PLANS.pro.maxDevices} paired
                  devices.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>Desktop Folder Auto-Save</h3>
                <p className={styles.proCardDesc}>
                  Pick a folder on Windows or Mac, and every file you send saves straight to it.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>Pro Share Albums &amp; Locks</h3>
                <p className={styles.proCardDesc}>
                  Bundle up to 50 files into one link with passcode lock, custom expiry, and
                  delete-after-download.
                </p>
              </article>
            </div>
          </div>
        </AnimatedMsg>
        </div>

        {/* Exchange 2: What is Lyga? */}
        <div className={styles.exchangeGroup}>
          <AnimatedMsg side="left">
            <div className={styles.bubbleIncoming}>
              <div className={styles.senderMeta}>
                <span className={styles.senderName}>You</span>
                <span className={styles.timestamp}>4:18 PM</span>
              </div>
              <p className={styles.msgText}>Okay, so what is Lyga?</p>
            </div>
          </AnimatedMsg>

          <AnimatedMsg side="right" delayMs={100}>
            <div className={styles.compareMsgCard} aria-labelledby="what-is-lyga">
              <div className={styles.senderMeta}>
                <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                  Lyga ✓✓
                </span>
                <span className={styles.timestamp}>4:18 PM</span>
              </div>
              <h2 id="what-is-lyga" className={styles.compareMsgTitle}>
                One private feed for all your devices.
              </h2>
              <p className={styles.proIntro} style={{ marginBottom: 0 }}>
                Lyga lets you move full-size 4K videos, photos, links, and files between your phone
                and computer in seconds. Open it in your browser, scan a QR code with your phone,
                and send files up to {PLANS.free.maxFileLabel} free or {PLANS.pro.maxFileLabel} on
                Pro. Every upload arrives in its original quality and stays encrypted on your
                devices.
              </p>
            </div>
          </AnimatedMsg>
        </div>

        {/* Exchange 2: Comparison */}
        <div className={styles.exchangeGroup}>
          {/* Message 3: Left Question from iPhone 16 */}
          <AnimatedMsg side="left">
          <div className={styles.bubbleIncoming}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName}>You</span>
              <span className={styles.timestamp}>4:19 PM</span>
            </div>
            <p className={styles.msgText}>
              Okay, but why wouldn&apos;t I just message myself, use email, or try another sharing
              app?
            </p>
          </div>
        </AnimatedMsg>

        {/* Message 4: Lyga Reply Rich Card (1-vs-1 Tabbed Comparison) */}
        <AnimatedMsg side="right" id="compare" delayMs={100}>
          <div className={styles.compareMsgCard}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                Lyga ✓✓
              </span>
              <span className={styles.timestamp}>4:19 PM</span>
            </div>
            <h2 className={styles.compareMsgTitle}>
              Built for moving files between all your devices
            </h2>

            <div
              className={styles.cmpTabs}
              role="tablist"
              aria-label="Compare Lyga against"
              onKeyDown={(e) => {
                const idx = COMPETITOR_TABS.findIndex((t) => t.key === activeCompetitor);
                if (idx === -1) return;
                let nextIdx = idx;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % COMPETITOR_TABS.length;
                else if (e.key === 'ArrowLeft')
                  nextIdx = (idx - 1 + COMPETITOR_TABS.length) % COMPETITOR_TABS.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = COMPETITOR_TABS.length - 1;
                else return;
                e.preventDefault();
                const nextKey = COMPETITOR_TABS[nextIdx].key;
                setActiveCompetitor(nextKey);
                document.getElementById(`tab-${nextKey}`)?.focus();
              }}
            >
              {COMPETITOR_TABS.map((tab) => {
                const isSelected = activeCompetitor === tab.key;
                return (
                  <button
                    key={tab.key}
                    id={`tab-${tab.key}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`compare-tabpanel-${tab.key}`}
                    tabIndex={isSelected ? 0 : -1}
                    className={`${styles.cmpTab} ${isSelected ? styles.cmpTabActive : ''}`}
                    onClick={() => setActiveCompetitor(tab.key)}
                  >
                    {tab.tabLabel}
                  </button>
                );
              })}
            </div>

            {COMPETITOR_TABS.map((tab) => {
              const isSelected = activeCompetitor === tab.key;
              return (
                <div
                  key={tab.key}
                  id={`compare-tabpanel-${tab.key}`}
                  role="tabpanel"
                  aria-labelledby={`tab-${tab.key}`}
                  hidden={!isSelected}
                >
                  <table className={styles.cmpTable}>
                    <thead>
                      <tr>
                        <th>What matters</th>
                        <th>{tab.name}</th>
                        <th className={styles.lygaColHeader}>Lyga</th>
                      </tr>
                    </thead>
                    <tbody>
                      {COMPARE_ROWS.map((row) => (
                        <tr key={row.feature}>
                          <td>{row.feature}</td>
                          <td>{row[tab.key].text}</td>
                          <td className={styles.lygaWin}>{row.lyga.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
            <div className={styles.cardLinkRow}>
              <Link href="/compare" className={styles.cardInlineLink}>
                Compare Lyga vs. LocalSend, Blip &amp; AirDrop →
              </Link>
              <Link href="/guides" className={styles.cardInlineLink}>
                Step-by-step transfer guides →
              </Link>
            </div>
          </div>
        </AnimatedMsg>
        </div>

        {/* Exchange 3: Security */}
        <div className={styles.exchangeGroup}>
          {/* Message 5: Left Security Question from iPhone 16 */}
          <AnimatedMsg side="left">
          <div className={styles.bubbleIncoming}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName}>You</span>
              <span className={styles.timestamp}>4:20 PM</span>
            </div>
            <p className={styles.msgText}>
              Wait, can anyone else see my photos or files?
            </p>
          </div>
        </AnimatedMsg>

        {/* Message 6: Right Reply Card (Security) */}
        <AnimatedMsg side="right" id="security" delayMs={100}>
          <div className={styles.securityMsgCard}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                Lyga ✓✓
              </span>
              <span className={styles.timestamp}>4:20 PM</span>
            </div>
            <div className={styles.pricingMsgHeader}>
              <h2 className={styles.compareMsgTitle} style={{ margin: 0 }}>
                Nobody can see them. Not even us.
              </h2>
              <span className={styles.securityBadge}>
                <Lock size={11} strokeWidth={2.2} aria-hidden="true" />
                <span>Only for your devices</span>
              </span>
            </div>

            <div className={styles.securitySplit} aria-label="What you see versus what Lyga sees">
              <div className={styles.securitySplitYou}>
                <div className={styles.securitySplitLabelYou}>What you see</div>
                <div className={styles.securityPreviewCard}>
                  <div className={styles.securityPreviewIconYou} aria-hidden="true">
                    4K
                  </div>
                  <div className={styles.securityPreviewMeta}>
                    <div className={styles.securityPreviewName}>Vacation_clip.mov</div>
                    <div className={styles.securityPreviewSub}>1.2 GB · Original quality</div>
                  </div>
                </div>
              </div>

              <div className={styles.securitySplitBridge} aria-hidden="true">
                <Lock size={12} strokeWidth={2.3} />
              </div>

              <div className={styles.securitySplitServer}>
                <div className={styles.securitySplitLabelServer}>What Lyga sees</div>
                <div className={styles.securityPreviewCardDark}>
                  <div className={styles.securityPreviewIconServer} aria-hidden="true">
                    <Lock size={14} strokeWidth={2.2} />
                  </div>
                  <div className={styles.securityPreviewMeta} style={{ flex: 1 }}>
                    <div className={styles.securityRedactBar} aria-hidden="true" />
                    <div className={styles.securityPreviewSubDark}>File &amp; name hidden</div>
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.securityList}>
              <div className={styles.securityItem}>
                <span className={styles.checkTick} aria-hidden="true">
                  ✓✓
                </span>
                <div>
                  <div className={styles.securityItemTitle}>Locked on your device</div>
                  <p className={styles.securityItemDesc}>
                    Files, names, and notes are encrypted before upload. Your key never leaves your
                    device.
                  </p>
                </div>
              </div>

              <div className={styles.securityItem}>
                <span className={styles.checkTick} aria-hidden="true">
                  ✓✓
                </span>
                <div>
                  <div className={styles.securityItemTitle}>Only your paired devices</div>
                  <p className={styles.securityItemDesc}>
                    Only devices you pair can unlock your feed.
                  </p>
                </div>
              </div>

              <div className={styles.securityItem}>
                <span className={styles.checkTick} aria-hidden="true">
                  ✓✓
                </span>
                <div>
                  <div className={styles.securityItemTitle}>Delete means gone</div>
                  <p className={styles.securityItemDesc}>
                    One tap deletes the file and wipes it from our servers right away.
                  </p>
                </div>
              </div>
            </div>
            <div className={styles.cardLinkRow}>
              <Link href="/security" className={styles.cardInlineLink}>
                How browser encryption &amp; #wmk= keys work →
              </Link>
            </div>
          </div>
        </AnimatedMsg>
        </div>

        {/* Exchange 4: Pricing */}
        <div className={styles.exchangeGroup}>
          {/* Message 7: Left Price Objection from iPhone 16 */}
          <AnimatedMsg side="left">
          <div className={styles.bubbleIncoming}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName}>You</span>
              <span className={styles.timestamp}>4:21 PM</span>
            </div>
            <p className={styles.msgText}>
              Sounds good, I bet it&apos;s really expensive though?
            </p>
          </div>
        </AnimatedMsg>

        {/* Message 8: Right Reply Card (Pricing) */}
        <AnimatedMsg side="right" id="pricing" delayMs={100}>
          <div className={styles.pricingMsgCard}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                Lyga ✓✓
              </span>
              <span className={styles.timestamp}>4:21 PM</span>
            </div>
            <div className={styles.pricingMsgHeader}>
              <h2 className={styles.compareMsgTitle} style={{ margin: 0 }}>
                Start free. Upgrade anytime.
              </h2>
              <div className={styles.pricingControls}>
                <div className={styles.currencySwitch} role="group" aria-label="Currency">
                  {SUPPORTED_CURRENCIES.map((code) => {
                    const item = CURRENCY_PRICING[code];
                    const active = currency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={active}
                        className={`${styles.currencyBtn} ${active ? styles.currencyBtnActive : ''}`}
                        onClick={() => handleSelectCurrency(code)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <div className={styles.v8BillingSwitch} role="group" aria-label="Billing interval">
                  <button
                    type="button"
                    aria-pressed={!isYearly}
                    className={`${styles.v8BillingBtn} ${!isYearly ? styles.v8BillingBtnActive : ''}`}
                    onClick={() => setBilling('monthly')}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    aria-pressed={isYearly}
                    className={`${styles.v8BillingBtn} ${isYearly ? styles.v8BillingBtnActive : ''}`}
                    onClick={() => setBilling('yearly')}
                  >
                    Yearly ({PLANS.pro.yearlySaveLabel})
                  </button>
                </div>
              </div>
            </div>

            <div className={styles.v8PricingGrid}>
              <div className={styles.v8PlanCard}>
                <div>
                  <div className={styles.v8PlanNameRow}>
                    <h3 className={styles.v8PlanName}>Starter Free</h3>
                  </div>
                  <div className={styles.v8PlanPrice}>
                    {pricePlan.freePriceLabel} <span>/month</span>
                  </div>
                  <ul className={styles.v8PlanList}>
                    <li>Unlimited notes, links &amp; code</li>
                    <li>
                      {PLANS.free.maxFileLabel} per file · {PLANS.free.maxStorageLabel} storage
                    </li>
                    <li>Files expire after {PLANS.free.expiryLabel}</li>
                    <li>Up to {PLANS.free.maxDevices} paired devices</li>
                    <li>1 active Share Link (up to 24h)</li>
                  </ul>
                </div>
                <div className={styles.v8PlanCtaWrap}>
                  <button
                    type="button"
                    className={styles.v8PlanBtnLight}
                    onClick={() => onSelectPlan('free')}
                  >
                    Start free →
                  </button>
                  <p className={styles.v8PlanTrustLight}>
                    No credit card required · Ready in seconds
                  </p>
                </div>
              </div>

              <div className={`${styles.v8PlanCard} ${styles.v8PlanCardPro}`}>
                <div>
                  <div className={styles.v8PlanNameRow}>
                    <h3 className={styles.v8PlanName}>Pro</h3>
                    <span className={styles.v8PlanBadge}>Founder Rate</span>
                  </div>
                  <div className={styles.v8PlanPrice}>
                    {isYearly ? pricePlan.proYearlyTotalAmountLabel : pricePlan.proMonthlyLabel}{' '}
                    <span>
                      {isYearly ? (
                        `/year (${pricePlan.proYearlyMonthlyLabel}/mo · 3 months free)`
                      ) : (
                        <>
                          /month{' '}
                          <s className={styles.v8PlanStrike}>{pricePlan.proRegularMonthlyLabel}</s>
                        </>
                      )}
                    </span>
                  </div>
                  <ul className={styles.v8PlanList}>
                    <li>
                      {PLANS.pro.maxFileLabel} per file · {PLANS.pro.maxStorageLabel} permanent
                      storage
                    </li>
                    <li>Files &amp; media never expire</li>
                    <li>Up to {PLANS.pro.maxDevices} paired devices</li>
                    <li>Auto-save drops to a PC or Mac folder</li>
                    <li>1-click iPhone HEIC → JPG conversion</li>
                    <li>Bundle files &amp; media into Share Link albums</li>
                    <li>Passcode lock &amp; delete-after-download</li>
                  </ul>
                </div>
                <div className={styles.v8PlanCtaWrap}>
                  <button
                    type="button"
                    className={styles.v8PlanBtnMint}
                    onClick={() => onSelectPlan('pro')}
                  >
                    Upgrade to Pro →
                  </button>
                  <p className={styles.v8PlanTrust}>
                    Founder rate locked for life · Cancel anytime in 1 click
                  </p>
                </div>
              </div>
            </div>
            <p className={styles.pricingFootnote}>
              Available worldwide · Native billing in GBP (£), USD ($), and EUR (€).
            </p>
          </div>
        </AnimatedMsg>
        </div>

        {/* Exchange 5: FAQ & Closing CTA */}
        <div className={styles.exchangeGroup}>
          {/* Message 9: Left FAQ Prompt from You */}
          <AnimatedMsg side="left">
          <div className={styles.bubbleIncoming}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName}>You</span>
              <span className={styles.timestamp}>4:22 PM</span>
            </div>
            <p className={styles.msgText}>
              I&apos;m ready to join, just got a few quick questions.
            </p>
          </div>
        </AnimatedMsg>

        {/* Message 10: Right FAQ Reply Bubble */}
        <AnimatedMsg side="right" id="faq" delayMs={100}>
          <div className={styles.faqCard}>
            <div className={styles.senderMeta}>
              <span className={styles.senderName} style={{ color: 'var(--accent-primary)' }}>
                Lyga ✓✓
              </span>
              <span className={styles.timestamp}>4:22 PM</span>
            </div>
            <h2 className={styles.compareMsgTitle}>Frequently asked questions</h2>
            <div className={styles.faqList}>
              {FAQS.map((item) => {
                const isOpen = openFaq === item.value;
                return (
                  <div
                    key={item.value}
                    className={`${styles.faqItem} ${isOpen ? styles.faqItemOpen : ''}`}
                  >
                    <button
                      type="button"
                      className={styles.faqTrigger}
                      aria-expanded={isOpen}
                      aria-controls={`faq-answer-${item.value}`}
                      onClick={() => setOpenFaq(isOpen ? null : item.value)}
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        size={16}
                        strokeWidth={2}
                        aria-hidden="true"
                        className={`${styles.faqChevron} ${
                          isOpen ? styles.faqChevronOpen : ''
                        }`}
                      />
                    </button>
                    <p id={`faq-answer-${item.value}`} className={styles.faqAnswer} hidden={!isOpen}>
                      {item.answer}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className={styles.faqGuides}>
              <div className={styles.faqGuidesHeader}>
                <span className={styles.faqGuidesTitle}>Popular guides &amp; comparisons</span>
                <div className={styles.faqGuidesHubs}>
                  <Link href="/guides" className={styles.faqGuidesHubLink}>
                    All guides →
                  </Link>
                  <Link href="/compare" className={styles.faqGuidesHubLink}>
                    All comparisons →
                  </Link>
                </div>
              </div>
              <div className={styles.faqGuidesGrid}>
                {POPULAR_SEO_LINKS.map((item) => (
                  <Link key={item.href} href={item.href} className={styles.faqGuideLink}>
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </AnimatedMsg>

        </div>
      </div>
    </section>
  );
}
