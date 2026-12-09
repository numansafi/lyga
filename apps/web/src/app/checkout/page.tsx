'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CreditCard,
  ExternalLink,
  Lock,
  Sparkles,
} from 'lucide-react';
import { trackEvent } from '@/lib/analytics';
import { getWorkspacePath } from '@/lib/hosts';
import {
  CURRENCY_PRICING,
  PLANS,
  SUPPORTED_CURRENCIES,
  detectBrowserCurrency,
  parseCurrency,
  type SupportedCurrency,
} from '@/lib/pricingplan';
import styles from './Checkout.module.css';

type BillingInterval = 'monthly' | 'yearly';

type AuthCheckState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; email: string | null; isPro: boolean };

const PRO_FEATURES = [
  `${PLANS.pro.maxFileLabel} max per file & ${PLANS.pro.maxStorageLabel} permanent vault`,
  'Uploads never expire (no 3-day auto-delete)',
  `Up to ${PLANS.pro.maxDevices} paired devices`,
  'Auto-save incoming drops to a PC or Mac folder',
  '1-click iPhone HEIC → JPG photo conversion',
  'Multi-file Share Link albums, passcodes & burn-after-download',
];

export default function CheckoutPage() {
  const [interval, setInterval] = useState<BillingInterval>('yearly');
  const [currency, setCurrency] = useState<SupportedCurrency>('gbp');
  const [authState, setAuthState] = useState<AuthCheckState>({ status: 'loading' });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qInterval = params.get('interval');
    if (qInterval === 'monthly' || qInterval === 'yearly') {
      setInterval(qInterval);
    }

    const qCurrency = params.get('currency');
    if (qCurrency === 'gbp' || qCurrency === 'usd' || qCurrency === 'eur') {
      setCurrency(parseCurrency(qCurrency));
    } else {
      try {
        const saved = localStorage.getItem('lyga:currency');
        if (saved === 'gbp' || saved === 'usd' || saved === 'eur') {
          setCurrency(saved);
        } else {
          setCurrency(detectBrowserCurrency());
        }
      } catch {
        setCurrency(detectBrowserCurrency());
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      try {
        const res = await fetch('/api/auth/session', { cache: 'no-store' });
        if (!res.ok) {
          if (!cancelled) setAuthState({ status: 'unauthenticated' });
          return;
        }
        const sessionData = (await res.json().catch(() => null)) as {
          authenticated?: boolean;
          user?: { email?: string };
        } | null;

        let isPro = false;
        const wsRes = await fetch('/api/mvp/workspace', { cache: 'no-store' }).catch(() => null);
        if (wsRes?.ok) {
          const wsData = (await wsRes.json().catch(() => null)) as {
            workspace?: { plan?: string };
          } | null;
          isPro = wsData?.workspace?.plan === 'pro';
        }

        if (!cancelled) {
          setAuthState({
            status: 'authenticated',
            email: sessionData?.user?.email ?? null,
            isPro,
          });
        }
      } catch {
        if (!cancelled) setAuthState({ status: 'unauthenticated' });
      }
    }
    void loadSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectCurrency = (next: SupportedCurrency) => {
    setCurrency(next);
    try {
      localStorage.setItem('lyga:currency', next);
    } catch {
      // Ignore storage access errors
    }
  };

  const handleStartCheckout = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    trackEvent('pro_checkout_clicked', { reason: 'checkout_page', interval, currency });
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interval, currency }),
      });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error ?? 'Unable to start Stripe checkout.');
        setSubmitting(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Unable to reach Stripe checkout. Please try again.');
      setSubmitting(false);
    }
  };

  const handleOpenPortal = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/billing/portal', { method: 'POST' });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error ?? 'Unable to open billing portal.');
        setSubmitting(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Unable to reach billing portal.');
      setSubmitting(false);
    }
  };

  const pricePlan = CURRENCY_PRICING[currency];
  const isYearly = interval === 'yearly';
  const totalLabel = isYearly ? pricePlan.proYearlyTotalAmountLabel : pricePlan.proMonthlyLabel;
  const cycleLabel = isYearly
    ? `Yearly (${pricePlan.proYearlyMonthlyLabel}/mo)`
    : `Monthly (Founder Rate)`;
  const workspaceHref = getWorkspacePath();
  const nextCheckoutPath = `/checkout?interval=${interval}&currency=${currency}`;
  const signupHref = `/login?mode=signup&plan=pro&interval=${interval}&currency=${currency}&next=${encodeURIComponent(nextCheckoutPath)}`;
  const signinHref = `/login?plan=pro&interval=${interval}&currency=${currency}&next=${encodeURIComponent(nextCheckoutPath)}`;

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <div className={styles.topBar}>
          <Link href={workspaceHref} className={styles.backLink}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to workspace</span>
          </Link>
          <div className={styles.brandMark}>
            <span className={styles.brandDot} aria-hidden="true" />
            <span>Lyga Pro · Encrypted Vault</span>
          </div>
        </div>

        <header className={styles.header}>
          <span className={styles.kicker}>
            <Sparkles size={12} aria-hidden="true" />
            Founder Rate · Locked for life
          </span>
          <h1 className={styles.title}>Upgrade to Lyga Pro</h1>
          <p className={styles.subtitle}>
            Unlock 100 GB permanent E2EE storage, 5 GB files, 5 devices, Desktop Save to Folder,
            and full Share Links.
          </p>
        </header>

        <div className={styles.grid}>
          <section className={styles.card} aria-label="Plan configuration">
            <div>
              <div className={styles.sectionLabel}>Currency</div>
              <div className={styles.currencyRow} role="group" aria-label="Currency">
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
            </div>

            <div>
              <div className={styles.sectionLabel}>Billing cycle</div>
              <div className={styles.intervalGrid} role="radiogroup" aria-label="Billing interval">
                <button
                  type="button"
                  role="radio"
                  aria-checked={isYearly}
                  className={`${styles.intervalCard} ${isYearly ? styles.intervalCardActive : ''}`}
                  onClick={() => setInterval('yearly')}
                >
                  <div className={styles.intervalTop}>
                    <span className={styles.intervalName}>Yearly</span>
                    <span className={styles.saveBadge}>{PLANS.pro.yearlySaveLabel}</span>
                  </div>
                  <div className={styles.priceRow}>
                    <span className={styles.priceValue}>{pricePlan.proYearlyMonthlyLabel}</span>
                    <span className={styles.priceUnit}>/mo</span>
                  </div>
                  <div className={styles.priceSub}>Billed {pricePlan.proYearlyTotalLabel}</div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={!isYearly}
                  className={`${styles.intervalCard} ${!isYearly ? styles.intervalCardActive : ''}`}
                  onClick={() => setInterval('monthly')}
                >
                  <div className={styles.intervalTop}>
                    <span className={styles.intervalName}>Monthly</span>
                    <span className={styles.strikePrice}>{pricePlan.proRegularMonthlyLabel}</span>
                  </div>
                  <div className={styles.priceRow}>
                    <span className={styles.priceValue}>{pricePlan.proMonthlyLabel}</span>
                    <span className={styles.priceUnit}>/mo</span>
                  </div>
                  <div className={styles.priceSub}>Founder Rate</div>
                </button>
              </div>
            </div>

            <div>
              <div className={styles.sectionLabel}>Included in Pro</div>
              <ul className={styles.featureList}>
                {PRO_FEATURES.map((feat) => (
                  <li key={feat} className={styles.featureItem}>
                    <Check size={16} className={styles.featureIcon} aria-hidden="true" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <aside className={styles.summaryCard} aria-label="Order summary">
            <div className={styles.sectionLabel}>Order summary</div>

            <div className={styles.summaryRows}>
              <div className={styles.summaryRow}>
                <span>Plan</span>
                <strong>Lyga Pro</strong>
              </div>
              <div className={styles.summaryRow}>
                <span>Billing</span>
                <strong>{cycleLabel}</strong>
              </div>
              <div className={styles.summaryRow}>
                <span>Currency</span>
                <strong>{pricePlan.isoCurrency}</strong>
              </div>
            </div>

            <div className={styles.totalRow}>
              <span className={styles.totalLabel}>Due today</span>
              <span className={styles.totalAmount}>{totalLabel}</span>
            </div>

            {authState.status === 'authenticated' && authState.email && (
              <div className={styles.accountLine}>
                Signed in as <strong>{authState.email}</strong>
              </div>
            )}

            {errorMsg && (
              <div className={styles.errorBox} role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {authState.status === 'loading' && (
              <button type="button" className={styles.primaryBtn} disabled>
                Checking account…
              </button>
            )}

            {authState.status === 'unauthenticated' && (
              <>
                <Link href={signupHref} className={styles.primaryBtn}>
                  <span>Create account to continue</span>
                </Link>
                <Link href={signinHref} className={styles.secondaryBtn}>
                  <span>Already have an account? Sign in</span>
                </Link>
              </>
            )}

            {authState.status === 'authenticated' && authState.isPro && (
              <>
                <div className={styles.statusBox}>
                  This workspace is already on <strong>Lyga Pro</strong>. Manage your subscription,
                  invoices, or payment method in the Stripe billing portal.
                </div>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={submitting}
                  onClick={() => void handleOpenPortal()}
                >
                  <ExternalLink size={16} aria-hidden="true" />
                  <span>{submitting ? 'Opening portal…' : 'Manage billing'}</span>
                </button>
              </>
            )}

            {authState.status === 'authenticated' && !authState.isPro && (
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={submitting}
                onClick={() => void handleStartCheckout()}
              >
                <CreditCard size={16} aria-hidden="true" />
                <span>{submitting ? 'Redirecting to Stripe…' : 'Continue to Stripe Checkout'}</span>
              </button>
            )}

            <p className={styles.trustNote}>
              <Lock size={12} aria-hidden="true" />
              <span>Secured by Stripe · Cancel anytime in 1 click</span>
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
