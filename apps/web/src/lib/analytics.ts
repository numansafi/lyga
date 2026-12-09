'use client';

type PostHogClient = typeof import('posthog-js').default;

let posthogPromise: Promise<PostHogClient | null> | null = null;
let initialized = false;

export type PlanTier = 'free' | 'pro';

async function loadPostHog(): Promise<PostHogClient | null> {
  if (typeof window === 'undefined') return null;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return null;

  if (!posthogPromise) {
    posthogPromise = import('posthog-js')
      .then((mod) => {
        const ph = mod.default;
        if (!initialized) {
          ph.init(key, {
            api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
            capture_pageview: false,
            capture_pageleave: false,
            autocapture: false,
            disable_session_recording: true,
            persistence: 'localStorage',
            sanitize_properties: (properties) => {
              const next = { ...properties };
              for (const propKey of ['$current_url', '$referrer', '$initial_current_url']) {
                const val = next[propKey];
                if (typeof val === 'string') {
                  next[propKey] = val.split('#')[0] ?? val;
                }
              }
              return next;
            },
          });
          initialized = true;
        }
        return ph;
      })
      .catch(() => null);
  }
  return posthogPromise;
}

export function initAnalytics(): void {
  void loadPostHog();
}

export function identifyUser(userId: string, properties?: Record<string, string>): void {
  if (typeof window === 'undefined' || !process.env.NEXT_PUBLIC_POSTHOG_KEY || !userId) return;
  void loadPostHog().then((ph) => {
    ph?.identify(userId, properties);
  });
}

export function trackEvent(
  eventName:
    | 'landing_viewed'
    | 'cta_clicked'
    | 'try_viewed'
    | 'drop_viewed'
    | 'signup_started'
    | 'signup_completed'
    | 'app_viewed'
    | 'device_paired'
    | 'item_sent'
    | 'drop_link_created'
    | 'pro_modal_opened'
    | 'pro_checkout_clicked'
    | 'pro_modal_dismissed'
    | 'pro_upgraded',
  properties?: Record<string, string>
): void {
  if (typeof window === 'undefined' || !process.env.NEXT_PUBLIC_POSTHOG_KEY) return;
  void loadPostHog().then((ph) => {
    ph?.capture(eventName, properties);
  });
}
