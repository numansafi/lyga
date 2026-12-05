import { PLANS } from '../pricingplan.ts';
import { formatBytes } from './feed-selectors.ts';

export type UpgradeContext =
  | { reason: 'drop_link'; fileName?: string }
  | { reason: 'heic_convert'; fileName?: string; count?: number }
  | { reason: 'file_size'; fileName: string; fileBytes: number; maxBytes: number }
  | {
      reason: 'storage';
      usedBytes: number;
      maxBytes: number;
      fileName?: string;
      fileBytes?: number;
    }
  | { reason: 'devices'; connectedCount: number; maxDevices: number }
  | { reason: 'expiry'; fileName: string; expiresAt: string }
  | { reason: 'folder_sync' };

export type UpgradeContextReason = UpgradeContext['reason'];

export interface UpgradePromptCopy {
  headline: string;
  detail: string;
  ctaLabel: string;
  analyticsReason: UpgradeContextReason | 'manual';
}

const DEFAULT_EXPIRY_WINDOW_MS = 24 * 60 * 60 * 1000;

function formatRemainingWindow(expiresAt: string, nowMs: number): string {
  const targetMs = Date.parse(expiresAt);
  if (!Number.isFinite(targetMs)) return 'soon';
  const remainingMs = Math.max(0, targetMs - nowMs);
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / (60 * 1000)));
  if (totalMinutes < 60) {
    return `in ${totalMinutes}m`;
  }
  const hours = Math.max(1, Math.round(remainingMs / (60 * 60 * 1000)));
  return `in ${hours}h`;
}

/**
 * Returns true when `expiresAt` is a valid future timestamp within `windowMs` (default 24h).
 */
export function isExpiringWithinWindow(
  expiresAt: string | null | undefined,
  nowMs = Date.now(),
  windowMs = DEFAULT_EXPIRY_WINDOW_MS
): boolean {
  if (!expiresAt) return false;
  const targetMs = Date.parse(expiresAt);
  if (!Number.isFinite(targetMs)) return false;
  const remaining = targetMs - nowMs;
  return remaining > 0 && remaining <= windowMs;
}

/**
 * Produces calm, context-specific Pro upgrade copy from structured limit facts.
 */
export function buildUpgradePromptCopy(
  ctx: UpgradeContext | null,
  nowMs = Date.now()
): UpgradePromptCopy {
  if (!ctx) {
    return {
      headline: `Unlock ${PLANS.pro.maxStorageLabel} persistent encrypted storage`,
      detail: `Send files up to ${PLANS.pro.maxFileLabel}, keep everything forever, and share encrypted Drop Links with Lyga Pro.`,
      ctaLabel: 'Continue to checkout →',
      analyticsReason: 'manual',
    };
  }

  switch (ctx.reason) {
    case 'file_size':
      return {
        headline: `${ctx.fileName} is ${formatBytes(ctx.fileBytes)}`,
        detail: `Free supports up to ${formatBytes(ctx.maxBytes)} per file. Upgrade to send files up to ${PLANS.pro.maxFileLabel} at original quality.`,
        ctaLabel: 'Upgrade & send up to 5 GB →',
        analyticsReason: 'file_size',
      };

    case 'storage':
      if (ctx.fileName && typeof ctx.fileBytes === 'number') {
        return {
          headline: `Not enough space for ${ctx.fileName} (${formatBytes(ctx.fileBytes)})`,
          detail: `You're using ${formatBytes(ctx.usedBytes)} of ${formatBytes(ctx.maxBytes)}. Unlock ${PLANS.pro.maxStorageLabel} of persistent encrypted storage with Lyga Pro.`,
          ctaLabel: 'Unlock 100 GB storage →',
          analyticsReason: 'storage',
        };
      }
      return {
        headline: `You've used ${formatBytes(ctx.usedBytes)} of ${formatBytes(ctx.maxBytes)}`,
        detail: `Unlock ${PLANS.pro.maxStorageLabel} of persistent encrypted storage that never expires with Lyga Pro.`,
        ctaLabel: 'Unlock 100 GB storage →',
        analyticsReason: 'storage',
      };

    case 'devices':
      return {
        headline: `${ctx.connectedCount} of ${ctx.maxDevices} Free devices paired`,
        detail: `Pair up to ${PLANS.pro.maxDevices} devices without replacing an existing browser or phone on Lyga Pro.`,
        ctaLabel: 'Upgrade for 5 devices →',
        analyticsReason: 'devices',
      };

    case 'expiry':
      return {
        headline: `${ctx.fileName} expires ${formatRemainingWindow(ctx.expiresAt, nowMs)}`,
        detail: `Free files auto-delete after ${PLANS.free.expiryLabel}. Keep your files permanently in a ${PLANS.pro.maxStorageLabel} encrypted vault with Lyga Pro.`,
        ctaLabel: 'Keep files forever →',
        analyticsReason: 'expiry',
      };

    case 'drop_link':
      return {
        headline: ctx.fileName
          ? `Share ${ctx.fileName} with an encrypted link`
          : 'Share encrypted public Drop Links',
        detail: `Share encrypted public Drop Links up to ${PLANS.pro.maxFileLabel} with Lyga Pro.`,
        ctaLabel: 'Unlock Drop Links →',
        analyticsReason: 'drop_link',
      };

    case 'heic_convert':
      return {
        headline:
          ctx.count && ctx.count > 1
            ? `Convert ${ctx.count} HEIC photos to JPG`
            : 'Convert iPhone HEIC photos to JPG',
        detail: 'Convert iPhone HEIC photos to universal JPG in one click with Lyga Pro.',
        ctaLabel: 'Unlock 1-click JPG →',
        analyticsReason: 'heic_convert',
      };

    case 'folder_sync':
      return {
        headline: 'Save incoming drops straight to a folder',
        detail:
          'Save incoming phone drops straight to a local folder on your PC with Lyga Pro.',
        ctaLabel: 'Unlock Save to Folder →',
        analyticsReason: 'folder_sync',
      };
  }
}
