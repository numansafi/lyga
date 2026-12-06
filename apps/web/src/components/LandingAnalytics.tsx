'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { initAnalytics, trackEvent, type PlanTier } from '@/lib/analytics';
import { getAppEntryHref } from '@/lib/hosts';

export function LandingAnalyticsBeacon() {
  useEffect(() => {
    initAnalytics();
    trackEvent('landing_viewed');
  }, []);

  return null;
}

export function TrackedCtaButton({
  href,
  plan,
  className,
  children,
}: {
  href: string;
  plan: 'hero' | PlanTier;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        trackEvent('cta_clicked', { plan });
        const target = getAppEntryHref(href);
        if (target.startsWith('http://') || target.startsWith('https://')) {
          window.location.assign(target);
          return;
        }
        router.push(target);
      }}
    >
      {children}
    </button>
  );
}
