import { PLANS } from '../pricingplan.ts';
import type { DropLinkExpiryInput, PlanName } from './constants.ts';

export const FREE_MAX_ACTIVE_DROP_LINKS = 1;
export const FREE_MAX_EXPIRY_SECONDS = 24 * 60 * 60;
export const PRO_MAX_ACTIVE_DROP_LINKS = 200;
export const MAX_DROP_ALBUM_ITEMS = 50;

export type DropPolicyFailureReason =
  | 'free_active_limit'
  | 'free_expiry_cap'
  | 'free_album'
  | 'free_burn'
  | 'free_passcode'
  | 'free_size_cap'
  | 'album_limit'
  | 'pro_active_limit';

export interface DropCreateIntent {
  plan: PlanName;
  activeDropLinkCount: number;
  itemCount: number;
  totalSizeBytes: number;
  expiry: DropLinkExpiryInput;
  maxDownloads: number | null;
  hasPasscode: boolean;
}

export type DropPolicyResult =
  | { allowed: true }
  | { allowed: false; reason: DropPolicyFailureReason; message: string };

export function isProRequiredPolicyReason(reason: DropPolicyFailureReason): boolean {
  return reason.startsWith('free_');
}

export function isFreeAllowedExpiry(expiry: DropLinkExpiryInput): boolean {
  if (expiry === '1h' || expiry === '24h') return true;
  if (expiry === '7d' || expiry === 'never') return false;
  return expiry.customSeconds <= FREE_MAX_EXPIRY_SECONDS;
}

export function evaluateDropExpiryPolicy(
  plan: PlanName,
  expiry: DropLinkExpiryInput
): DropPolicyResult {
  if (plan === 'pro' || isFreeAllowedExpiry(expiry)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'free_expiry_cap',
    message: 'Free Drop Links expire within 24 hours. Upgrade to Pro for 7-day or permanent links.',
  };
}

/** Pure entitlement check for Drop Link creation shared across UI and backend services. */
export function evaluateDropPolicy(intent: DropCreateIntent): DropPolicyResult {
  const normalizedPlan: PlanName = intent.plan === 'pro' ? 'pro' : 'free';
  if (!Number.isInteger(intent.itemCount) || intent.itemCount < 1 || intent.itemCount > MAX_DROP_ALBUM_ITEMS) {
    if (normalizedPlan !== 'pro' && intent.itemCount > 1) {
      return {
        allowed: false,
        reason: 'free_album',
        message: 'Upgrade to Pro to share multi-file albums in one encrypted Drop Link.',
      };
    }
    return {
      allowed: false,
      reason: 'album_limit',
      message: `Albums support between 1 and ${MAX_DROP_ALBUM_ITEMS} items per link.`,
    };
  }

  if (normalizedPlan !== 'pro') {
    if (intent.itemCount > 1) {
      return {
        allowed: false,
        reason: 'free_album',
        message: 'Upgrade to Pro to share multi-file albums in one encrypted Drop Link.',
      };
    }
    if (intent.hasPasscode) {
      return {
        allowed: false,
        reason: 'free_passcode',
        message: 'Passcode-protected Drop Links require Lyga Pro.',
      };
    }
    if (intent.maxDownloads !== null) {
      return {
        allowed: false,
        reason: 'free_burn',
        message: 'Burn-after-download and download limits require Lyga Pro.',
      };
    }
    if (!isFreeAllowedExpiry(intent.expiry)) {
      return {
        allowed: false,
        reason: 'free_expiry_cap',
        message: 'Free Drop Links expire within 24 hours. Upgrade to Pro for 7-day or permanent links.',
      };
    }
    if (intent.totalSizeBytes > PLANS.free.maxFileBytes) {
      return {
        allowed: false,
        reason: 'free_size_cap',
        message: `Free Drop Links support files up to ${PLANS.free.maxFileLabel}. Upgrade to Pro for up to ${PLANS.pro.maxFileLabel}.`,
      };
    }
    if (intent.activeDropLinkCount >= FREE_MAX_ACTIVE_DROP_LINKS) {
      return {
        allowed: false,
        reason: 'free_active_limit',
        message:
          'Free includes 1 active 24h Drop Link. Revoke your active link or upgrade to Pro for unlimited links.',
      };
    }
    return { allowed: true };
  }

  if (intent.activeDropLinkCount >= PRO_MAX_ACTIVE_DROP_LINKS) {
    return {
      allowed: false,
      reason: 'pro_active_limit',
      message: `Active Drop Link limit (${PRO_MAX_ACTIVE_DROP_LINKS}) reached. Revoke older links first.`,
    };
  }

  return { allowed: true };
}
