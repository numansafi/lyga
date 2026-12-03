'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { initAnalytics, trackEvent, type PlanTier } from '@/lib/analytics';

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
        router.push(href);
      }}
    >
      {children}
    </button>
  );
}
