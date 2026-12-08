'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Lock } from 'lucide-react';
import { trackEvent, type PlanTier } from '@/lib/analytics';
import { getAppEntryHref } from '@/lib/hosts';
import { PLANS } from '@/lib/pricingplan';
import styles from './DmFeedSection.module.css';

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

const FAQS = [
  {
    value: 'devices',
    question: 'Which devices work with Lyga?',
    answer:
      'Any device with a browser: phones, tablets, laptops, and desktops (iPhone, iPad, Android, Windows, Mac, or Linux). Send phone-to-PC, computer-to-computer, or tablet-to-phone with no desktop install.',
  },
  {
    value: 'privacy',
    question: 'Can Lyga see my photos or files?',
    answer:
      'No. Everything is encrypted on your device before upload, and your key never leaves your devices. On a shared or work computer, turn on Shared Device mode so keys wipe automatically when you sign out.',
  },
  {
    value: 'share-links',
    question: 'Do people I share links with need a Lyga account?',
    answer:
      'No. Anyone with your Share Link can view and download your photos, videos, or files in their browser without signing up. On Pro, you can add a passcode or set links to delete after one download.',
  },
  {
    value: 'auto-save',
    question: 'How does Desktop Folder Auto-Save work without an app?',
    answer:
      'In Chrome or Edge on Windows or Mac, pick any folder on your computer. Whenever you drop a file from your phone, Lyga saves a copy straight into that folder automatically, with optional HEIC to JPG conversion.',
  },
  {
    value: 'wifi',
    question: 'Do my devices need to be on the same Wi-Fi?',
    answer:
      'No. Send files over cellular data or different networks, even while your computer is asleep at home. Everything syncs as soon as you open Lyga.',
  },
  {
    value: 'quality',
    question: 'Will it shrink my photos or ruin 4K video quality?',
    answer:
      'Never. Every photo, 4K video, and file arrives in its exact original size and resolution. Need a JPG instead of an iPhone HEIC photo on Windows? Pro converts it in one click.',
  },
  {
    value: 'expiry',
    question: `What happens to my files after ${PLANS.free.expiryLabel} on the Free plan?`,
    answer:
      `Uploaded files are removed after ${PLANS.free.expiryLabel}, while your text notes and links stay. ${PLANS.pro.shortName} gives you ${PLANS.pro.maxStorageLabel} of storage that never expires.`,
  },
  {
    value: 'billing',
    question: 'Do I need a card to start, and can I cancel Pro anytime?',
    answer:
      `No card is needed for ${PLANS.free.shortName}. If you upgrade to ${PLANS.pro.shortName}, your ${PLANS.pro.priceLabel}/month Founder Rate is locked in and you can cancel in one click from account settings with no lock-in.`,
  },
  {
    value: 'browsers',
    question: 'Why does another browser on the same computer count as a new device?',
    answer:
      'Each browser keeps its own private lock on your files for safety. That way, you can remove one browser anytime without signing out of your others.',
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
  const isYearly = billing === 'yearly';

  const onSelectPlan = (plan: PlanTier) => {
    trackEvent('cta_clicked', { plan });
    const target = getAppEntryHref(`/login?mode=signup&plan=${plan}`);
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.location.assign(target);
      return;
    }
    router.push(target);
  };

  const selectedCompetitor =
    COMPETITOR_TABS.find((tab) => tab.key === activeCompetitor) ?? COMPETITOR_TABS[0];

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
            <h2 className={styles.compareMsgTitle}>Drop it in Lyga instead.</h2>
            <p className={styles.proIntro}>
              A private feed for full-quality 4K videos, photos, links, and code. Free up to{' '}
              {PLANS.free.maxFileLabel} per file, or unlock Pro:
            </p>
            <div className={styles.proGrid}>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>Pro Share Links</h3>
                <p className={styles.proCardDesc}>
                  Send photos, videos, or files in one link. Anyone can view and download, even
                  without a Lyga account.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>Desktop Folder Auto-Save</h3>
                <p className={styles.proCardDesc}>
                  Pick a folder on Windows or Mac and drops from any device save straight to it.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>1-Click HEIC → JPG</h3>
                <p className={styles.proCardDesc}>
                  Turn iPhone photos into JPG in one click locally in your browser.
                </p>
              </article>
              <article className={styles.proCard}>
                <h3 className={styles.proCardTitle}>
                  {PLANS.pro.maxFileLabel} per file · {PLANS.pro.maxStorageLabel} Storage
                </h3>
                <p className={styles.proCardDesc}>
                  Uploads never expire. Sync across up to {PLANS.pro.maxDevices} paired devices.
                </p>
              </article>
            </div>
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
                    aria-controls="compare-tabpanel"
                    tabIndex={isSelected ? 0 : -1}
                    className={`${styles.cmpTab} ${isSelected ? styles.cmpTabActive : ''}`}
                    onClick={() => setActiveCompetitor(tab.key)}
                  >
                    {tab.tabLabel}
                  </button>
                );
              })}
            </div>

            <div
              id="compare-tabpanel"
              role="tabpanel"
              aria-labelledby={`tab-${activeCompetitor}`}
            >
              <table className={styles.cmpTable}>
                <thead>
                  <tr>
                    <th>What matters</th>
                    <th>{selectedCompetitor.name}</th>
                    <th className={styles.lygaColHeader}>Lyga</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE_ROWS.map((row) => (
                    <tr key={row.feature}>
                      <td>{row.feature}</td>
                      <td>{row[activeCompetitor].text}</td>
                      <td className={styles.lygaWin}>{row.lyga.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

            <div className={styles.v8PricingGrid}>
              <div className={styles.v8PlanCard}>
                <div>
                  <div className={styles.v8PlanNameRow}>
                    <h3 className={styles.v8PlanName}>Starter Free</h3>
                  </div>
                  <div className={styles.v8PlanPrice}>
                    £0 <span>/month</span>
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
                    {isYearly ? `£${PLANS.pro.yearlyPriceGbp}` : PLANS.pro.priceLabel}{' '}
                    <span>
                      {isYearly ? (
                        `/year (${PLANS.pro.yearlyMonthlyLabel}/mo · 3 months free)`
                      ) : (
                        <>
                          /month{' '}
                          <s className={styles.v8PlanStrike}>{PLANS.pro.regularPriceLabel}</s>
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
                    <li>Multi-file album Share Links</li>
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
            <h2 className={styles.compareMsgTitle}>Of course. Here&apos;s what to know.</h2>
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
                    {isOpen && (
                      <p id={`faq-answer-${item.value}`} className={styles.faqAnswer}>
                        {item.answer}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </AnimatedMsg>

        {/* Message 11: Closing CTA from Lyga */}
        <AnimatedMsg side="right">
          <div className={styles.closingCtaCard}>
            <div className={styles.senderMetaOutgoing}>
              <span>Lyga</span>
              <span className={styles.ticks}>4:22 PM</span>
            </div>
            <p className={styles.closingCtaCopy}>
              Ready when you are. Start free in seconds.
            </p>
            <div className={styles.closingCtaActions}>
              <button
                type="button"
                className={`${styles.pressBtn} ${styles.closingCtaBtn}`}
                onClick={() => onSelectPlan('free')}
              >
                Start Free →
              </button>
              <button
                type="button"
                className={styles.closingCtaSecondary}
                onClick={() => onSelectPlan('pro')}
              >
                Or lock in Pro ({PLANS.pro.priceLabel}/mo) →
              </button>
            </div>
          </div>
        </AnimatedMsg>
        </div>
      </div>
    </section>
  );
}
