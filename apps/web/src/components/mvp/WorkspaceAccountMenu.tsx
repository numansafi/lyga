'use client';

import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import {
  Archive,
  Check,
  Download,
  Eraser,
  Link2,
  LogOut,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserX,
} from 'lucide-react';
import { PLANS } from '@/lib/pricingplan';
import { type WorkspaceRecord } from '@/lib/mvp/constants';
import styles from '@/app/app/Workspace.module.css';

interface BeforeInstallPromptLike {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

export interface WorkspaceAccountMenuProps {
  menuRef: RefObject<HTMLDivElement | null>;
  showLabel?: boolean;
  accountMenuOpen: boolean;
  setAccountMenuOpen: Dispatch<SetStateAction<boolean>>;
  userEmail: string | null;
  workspacePlan?: WorkspaceRecord['plan'];
  deferredInstallPrompt: BeforeInstallPromptLike | null;
  onInstallPwa: () => void;
  pairUrl: string;
  recoveryCopied: boolean;
  onCopyRecoveryLink: () => void;
  itemsCount: number;
  exportingZip: boolean;
  onExportZip: () => void;
  onOpenFeedback: () => void;
  onManageBilling: () => void;
  onOpenUpgradeModal: () => void;
  onSignOut: () => void;
  onOpenClearFeed: () => void;
  onOpenDeleteAccount: () => void;
  externalLinkPreviews: boolean;
  onToggleExternalLinkPreviews: () => void;
}

export function WorkspaceAccountMenu({
  menuRef,
  showLabel = false,
  accountMenuOpen,
  setAccountMenuOpen,
  userEmail,
  workspacePlan,
  deferredInstallPrompt,
  onInstallPwa,
  pairUrl,
  recoveryCopied,
  onCopyRecoveryLink,
  itemsCount,
  exportingZip,
  onExportZip,
  onOpenFeedback,
  onManageBilling,
  onOpenUpgradeModal,
  onSignOut,
  onOpenClearFeed,
  onOpenDeleteAccount,
  externalLinkPreviews,
  onToggleExternalLinkPreviews,
}: WorkspaceAccountMenuProps) {
  const accountInitial = (userEmail?.trim()?.[0] || 'L').toUpperCase();
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const firstItem = popoverRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'
    );
    firstItem?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        triggerBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accountMenuOpen, setAccountMenuOpen]);

  return (
    <div className={styles.accountMenuWrap} ref={menuRef}>
      <button
        ref={triggerBtnRef}
        type="button"
        className={showLabel ? styles.accountTriggerBtn : styles.avatarSquircle}
        aria-label="Account menu"
        aria-expanded={accountMenuOpen}
        aria-haspopup="menu"
        onClick={() => setAccountMenuOpen((prev) => !prev)}
      >
        <span className={showLabel ? styles.avatarSquircleInner : undefined}>{accountInitial}</span>
        {showLabel && (
          <span className={styles.accountTriggerMeta}>
            <span className={styles.accountTriggerName}>{userEmail ?? 'Account'}</span>
            <span className={styles.accountTriggerPlan}>
              {workspacePlan === 'pro' ? 'Pro plan' : 'Free plan'}
            </span>
          </span>
        )}
      </button>

      {accountMenuOpen && (
        <div
          ref={popoverRef}
          className={`${styles.accountPopover} ${showLabel ? styles.accountPopoverLeft : ''}`}
          role="menu"
          aria-label="Account"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            const items = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>(
                '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'
              )
            );
            if (items.length === 0) return;
            e.preventDefault();
            const idx = items.indexOf(document.activeElement as HTMLButtonElement);
            const nextIdx =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? items.length - 1
                  : e.key === 'ArrowDown'
                    ? (idx + 1) % items.length
                    : (idx - 1 + items.length) % items.length;
            items[nextIdx]?.focus();
          }}
        >
          {!showLabel && (
            <>
              <div className={styles.accountPopHeader}>
                <span className={styles.accountPopEmail}>{userEmail ?? 'Signed in'}</span>
                <span className={styles.accountPlanPill}>
                  {workspacePlan === 'pro' ? 'Pro plan' : 'Free plan'}
                </span>
              </div>
              <div className={styles.railHairline} />
            </>
          )}
          {deferredInstallPrompt && (
            <button
              type="button"
              role="menuitem"
              className={styles.accountPopBtn}
              onClick={onInstallPwa}
            >
              <Download size={13} aria-hidden="true" />
              <span>Install Lyga app</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            disabled={!pairUrl}
            onClick={onCopyRecoveryLink}
          >
            {recoveryCopied ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <ShieldCheck size={13} aria-hidden="true" />
            )}
            <span>{recoveryCopied ? 'Recovery link copied' : 'Copy backup recovery link'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            disabled={itemsCount === 0 || exportingZip}
            onClick={onExportZip}
          >
            <Archive size={13} aria-hidden="true" />
            <span>{exportingZip ? 'Exporting ZIP…' : 'Export all (.zip)'}</span>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={externalLinkPreviews}
            className={styles.accountPopBtn}
            onClick={onToggleExternalLinkPreviews}
          >
            <Link2 size={13} aria-hidden="true" />
            <span>Link previews &amp; favicons</span>
            <span className={styles.accountPopState}>
              {externalLinkPreviews ? 'On' : 'Off'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenFeedback();
            }}
          >
            <MessageSquare size={13} aria-hidden="true" />
            <span>Send feedback</span>
          </button>
          <div className={styles.railHairline} />
          {workspacePlan === 'pro' ? (
            <button
              type="button"
              role="menuitem"
              className={`${styles.accountPopBtn} ${styles.accountPopAccent}`}
              onClick={() => {
                setAccountMenuOpen(false);
                onManageBilling();
              }}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Pro · Manage billing →</span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className={`${styles.accountPopBtn} ${styles.accountPopAccent}`}
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenUpgradeModal();
              }}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Upgrade to Pro · from {PLANS.pro.yearlyMonthlyLabel}/mo →</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            onClick={() => {
              setAccountMenuOpen(false);
              onSignOut();
            }}
          >
            <LogOut size={13} aria-hidden="true" />
            <span>Sign out</span>
          </button>
          <div className={styles.railHairline} />
          <div className={styles.accountDangerLabel}>Danger zone</div>
          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            disabled={itemsCount === 0}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenClearFeed();
            }}
          >
            <Eraser size={13} aria-hidden="true" />
            <span>Clear all storage</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${styles.accountPopBtn} ${styles.accountPopDanger}`}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenDeleteAccount();
            }}
          >
            <UserX size={13} aria-hidden="true" />
            <span>Delete account</span>
          </button>
        </div>
      )}
    </div>
  );
}
