'use client';

import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import {
  ChevronsUpDown,
  CreditCard,
  Download,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
} from 'lucide-react';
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
  storageSummary?: string;
  recoveryBackedUp?: boolean;
  sharedDeviceMode?: boolean;
  deferredInstallPrompt: BeforeInstallPromptLike | null;
  onInstallPwa: () => void;
  pairUrl: string;
  recoveryCopied: boolean;
  onCopyRecoveryLink: () => void;
  itemsCount: number;
  exportingZip: boolean;
  onExportZip: () => void;
  onOpenSettings: () => void;
  onOpenSecurity: () => void;
  onOpenFeedback: () => void;
  onManageBilling: () => void;
  onOpenUpgradeModal: () => void;
  onSignOut: () => void;
  onOpenClearFeed?: () => void;
  onOpenDeleteAccount?: () => void;
  externalLinkPreviews?: boolean;
  onToggleExternalLinkPreviews?: () => void;
}

export function WorkspaceAccountMenu({
  menuRef,
  showLabel = false,
  accountMenuOpen,
  setAccountMenuOpen,
  userEmail,
  workspacePlan,
  storageSummary,
  recoveryBackedUp = false,
  sharedDeviceMode = false,
  deferredInstallPrompt,
  onInstallPwa,
  pairUrl,
  onOpenSettings,
  onOpenSecurity,
  onOpenFeedback,
  onManageBilling,
  onOpenUpgradeModal,
  onSignOut,
}: WorkspaceAccountMenuProps) {
  const accountInitial = (userEmail?.trim()?.[0] || 'L').toUpperCase();
  const accountHandle = userEmail?.split('@')[0] || 'Account';
  const planLabel = workspacePlan === 'pro' ? 'Pro' : 'Free';
  const showRecoveryNudge = !recoveryBackedUp && Boolean(pairUrl);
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
        <span className={styles.accountSquircleWrap}>
          <span className={showLabel ? styles.avatarSquircleInner : undefined}>{accountInitial}</span>
          {showRecoveryNudge && (
            <span
              className={styles.accountRecDot}
              aria-hidden="true"
              title="Back up your recovery key"
            />
          )}
        </span>
        {showLabel && (
          <>
            <span className={styles.accountTriggerMeta}>
              <span className={styles.accountTriggerTopRow}>
                <span className={styles.accountTriggerName} title={userEmail ?? undefined}>
                  {accountHandle}
                </span>
                <span
                  className={`${styles.accountTriggerPlanBadge} ${
                    workspacePlan === 'pro' ? styles.accountTriggerPlanBadgePro : ''
                  }`}
                >
                  {planLabel}
                </span>
              </span>
              <span className={styles.accountTriggerPlan}>Encrypted workspace</span>
            </span>
            <ChevronsUpDown
              size={14}
              className={styles.accountTriggerChevron}
              aria-hidden="true"
            />
          </>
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
          <div className={styles.accountPopMetaHeader}>
            <span className={styles.accountPopEmail}>{userEmail ?? 'Signed in'}</span>
            <span className={styles.accountPopMetaSub}>
              {storageSummary ? `${planLabel} plan — ${storageSummary}` : `${planLabel} plan`}
            </span>
          </div>
          <div className={styles.railHairline} />

          {deferredInstallPrompt && (
            <button
              type="button"
              role="menuitem"
              className={styles.accountPopBtn}
              onClick={onInstallPwa}
            >
              <Download size={15} className={styles.accountPopIcon} aria-hidden="true" />
              <span>Install Lyga app</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenSettings();
            }}
          >
            <Settings size={15} className={styles.accountPopIcon} aria-hidden="true" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenSecurity();
            }}
          >
            <ShieldCheck size={15} className={styles.accountPopIcon} aria-hidden="true" />
            <span className={styles.accountPopLabel}>Security</span>
            {showRecoveryNudge && (
              <span
                className={styles.accountPopDot}
                aria-hidden="true"
                title="Recovery key not backed up"
              />
            )}
          </button>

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
              <CreditCard size={15} className={styles.accountPopIcon} aria-hidden="true" />
              <span>Manage billing</span>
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
              <CreditCard size={15} className={styles.accountPopIcon} aria-hidden="true" />
              <span>Upgrade to Pro</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className={styles.accountPopBtn}
            onClick={() => {
              setAccountMenuOpen(false);
              onOpenFeedback();
            }}
          >
            <MessageSquare size={15} className={styles.accountPopIcon} aria-hidden="true" />
            <span>Send feedback</span>
          </button>

          <div className={styles.railHairline} />

          <button
            type="button"
            role="menuitem"
            className={`${styles.accountPopBtn} ${sharedDeviceMode ? styles.accountPopBtnMultiline : ''}`}
            onClick={() => {
              setAccountMenuOpen(false);
              onSignOut();
            }}
          >
            <LogOut size={15} className={styles.accountPopIcon} aria-hidden="true" />
            <span className={styles.accountPopSignOutCol}>
              <span>Sign out</span>
              {sharedDeviceMode && (
                <span className={styles.accountPopSub}>Clears key from this browser</span>
              )}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
