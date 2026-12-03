'use client';

import { memo, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import dynamic from 'next/dynamic';
import { Modal, Tooltip } from '@mantine/core';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  Info,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserX,
} from 'lucide-react';
import { PLANS } from '@/lib/pricingplan';
import { type WorkspaceRecord } from '@/lib/mvp/constants';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { saveDeviceName } from '@/lib/mvp/device-label';
import {
  formatStorageBytes,
  type DecryptedFeedItem,
  type DeviceOption,
  type TabFilter,
} from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

const LygaQrCode = dynamic(
  () => import('@/components/LygaQrCode').then((m) => m.LygaQrCode),
  { ssr: false }
);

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
}: WorkspaceAccountMenuProps) {
  const accountInitial = (userEmail?.trim()?.[0] || 'L').toUpperCase();
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const firstItem = popoverRef.current?.querySelector<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)'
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
                '[role="menuitem"]:not(:disabled)'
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
            {recoveryCopied ? <Check size={13} /> : <ShieldCheck size={13} />}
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
              <span>Upgrade to Pro · from £3.75/mo →</span>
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

interface WorkspaceRailPanelProps {
  desktopMenuProps: WorkspaceAccountMenuProps;
  recentMedia: DecryptedFeedItem[];
  recentFiles: DecryptedFeedItem[];
  previewUrls: Record<string, string>;
  downloadingId: string | null;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  usedBytes: number;
  workspaceLimits: {
    plan: 'free' | 'pro';
    maxStorageBytes: number;
    expiryDays: number | null;
  };
  vaultBreakdown: {
    mediaBytes: number;
    mediaCount: number;
    fileBytes: number;
    fileCount: number;
    noteBytes: number;
    noteCount: number;
  };
  onSelectFilter: (filter: TabFilter) => void;
  devices: Array<{ id: string; label: string }>;
  deviceId: string | null;
  deviceOptionMap: Map<string, DeviceOption>;
  myDeviceName: string;
  setMyDeviceName: (name: string) => void;
  setDevices: Dispatch<SetStateAction<Array<{ id: string; label: string }>>>;
  editingDeviceId: string | null;
  setEditingDeviceId: (id: string | null) => void;
  nameDraft: string;
  setNameDraft: (v: string) => void;
  confirmDisconnectId: string | null;
  setConfirmDisconnectId: Dispatch<SetStateAction<string | null>>;
  onRemoveDevice: (id: string) => void;
  showQr: boolean;
  setShowQr: Dispatch<SetStateAction<boolean>>;
  pairUrl: string;
  pairCopied: boolean;
  onCopyPairUrl: () => void;
  qrModalOpen: boolean;
  onCloseQrModal: () => void;
}

export const WorkspaceRailPanel = memo(function WorkspaceRailPanel({
  desktopMenuProps,
  usedBytes,
  workspaceLimits,
  vaultBreakdown,
  onSelectFilter,
  devices,
  deviceId,
  deviceOptionMap,
  myDeviceName,
  setMyDeviceName,
  setDevices,
  editingDeviceId,
  setEditingDeviceId,
  nameDraft,
  setNameDraft,
  confirmDisconnectId,
  setConfirmDisconnectId,
  onRemoveDevice,
  showQr,
  setShowQr,
  pairUrl,
  pairCopied,
  onCopyPairUrl,
  qrModalOpen,
  onCloseQrModal,
}: WorkspaceRailPanelProps) {
  const disconnectTimerRef = useRef<number | null>(null);
  const [storageExpanded, setStorageExpanded] = useState(false);

  useEffect(() => {
    return () => {
      if (disconnectTimerRef.current !== null) window.clearTimeout(disconnectTimerRef.current);
    };
  }, []);

  const maxDevices =
    workspaceLimits.plan === 'pro' ? PLANS.pro.maxDevices : PLANS.free.maxDevices;

  const handleSelectFilter = (nextFilter: TabFilter) => {
    if (qrModalOpen) onCloseQrModal();
    onSelectFilter(nextFilter);
  };

  const renderQrCard = () => (
    <div className={styles.qrCard}>
      <div className={styles.qrHero}>
        <div className={styles.qrStage}>
          <span className={`${styles.cornerBracket} ${styles.cornerTL}`} aria-hidden="true" />
          <span className={`${styles.cornerBracket} ${styles.cornerTR}`} aria-hidden="true" />
          <span className={`${styles.cornerBracket} ${styles.cornerBL}`} aria-hidden="true" />
          <span className={`${styles.cornerBracket} ${styles.cornerBR}`} aria-hidden="true" />
          <div className={styles.qrBox}>
            <LygaQrCode value={pairUrl} size={200} />
          </div>
        </div>
      </div>
      <div className={styles.qrBody}>
        <div className={styles.qrTextGroup}>
          <div className={styles.qrTitle}>Pair another device</div>
          <div className={styles.qrSubtitle}>Scan with your phone or copy the link</div>
        </div>
        <button
          type="button"
          className={styles.qrCopyLinkBtn}
          data-copied={pairCopied ? 'true' : undefined}
          title={pairCopied ? 'Pairing link copied' : 'Copy pairing link'}
          aria-label={pairCopied ? 'Pairing link copied' : 'Copy pairing link'}
          disabled={!pairUrl}
          onClick={onCopyPairUrl}
        >
          {pairCopied ? <Check size={13} /> : <Copy size={13} />}
          <span>{pairCopied ? 'Copied to clipboard' : 'Copy pairing link'}</span>
        </button>
      </div>
    </div>
  );

  const renderStorageCard = () => {
    const planConfig = workspaceLimits.plan === 'pro' ? PLANS.pro : PLANS.free;
    const maxBytes = Math.max(1, workspaceLimits.maxStorageBytes);
    const usedPct = Math.min(100, (usedBytes / maxBytes) * 100);
    const isNearLimit = usedPct >= 80;
    const isBreakdownOpen = storageExpanded || isNearLimit;

    const segmentWidth = (bytes: number) =>
      bytes > 0 ? `${Math.max(2, Math.min(100, (bytes / maxBytes) * 100))}%` : '0%';

    const categories = [
      {
        filter: 'media' as const,
        label: 'Photos & Videos',
        shortLabel: 'media',
        toneClass: styles.vaultToneMedia,
        bytes: vaultBreakdown.mediaBytes,
        count: vaultBreakdown.mediaCount,
      },
      {
        filter: 'file' as const,
        label: 'Files & PDFs',
        shortLabel: 'files',
        toneClass: styles.vaultToneFiles,
        bytes: vaultBreakdown.fileBytes,
        count: vaultBreakdown.fileCount,
      },
      {
        filter: 'text' as const,
        label: 'Notes & Links',
        shortLabel: 'notes',
        toneClass: styles.vaultToneNotes,
        bytes: vaultBreakdown.noteBytes,
        count: vaultBreakdown.noteCount,
      },
    ];

    const summaryParts = categories
      .filter((c) => c.count > 0)
      .map((c) => `${c.count.toLocaleString()} ${c.shortLabel}`);
    const summaryLabel = summaryParts.length > 0 ? summaryParts.join(' · ') : '0 items';

    return (
      <div className={styles.railSection}>
        <div className={styles.storageHeader}>
          <div className={styles.storageRow}>
            <span>Storage</span>
            <span className={styles.storageQuota}>
              {isNearLimit && (
                <span className={styles.storagePctBadge} data-warning="true">
                  {Math.round(usedPct)}%
                </span>
              )}
              <strong className={styles.storageUsedInline}>{formatStorageBytes(usedBytes)}</strong>
              <span className={styles.storageOfTotal}> / {planConfig.maxStorageLabel}</span>
            </span>
          </div>

          <div
            className={styles.vaultBarTrack}
            role="progressbar"
            aria-label="Storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Number(usedPct.toFixed(1))}
          >
            {vaultBreakdown.mediaBytes > 0 && (
              <div
                className={`${styles.vaultSeg} ${styles.vaultToneMedia}`}
                style={{ width: segmentWidth(vaultBreakdown.mediaBytes) }}
              />
            )}
            {vaultBreakdown.fileBytes > 0 && (
              <div
                className={`${styles.vaultSeg} ${styles.vaultToneFiles}`}
                style={{ width: segmentWidth(vaultBreakdown.fileBytes) }}
              />
            )}
            {vaultBreakdown.noteBytes > 0 && (
              <div
                className={`${styles.vaultSeg} ${styles.vaultToneNotes}`}
                style={{ width: segmentWidth(vaultBreakdown.noteBytes) }}
              />
            )}
          </div>

          <div className={styles.storageSummaryRow}>
            <button
              type="button"
              className={styles.storageBreakdownBtn}
              aria-expanded={isBreakdownOpen}
              onClick={() => setStorageExpanded((prev) => !prev)}
            >
              <span>{summaryLabel}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            <span className={styles.storageRetention}>
              {workspaceLimits.expiryDays === null
                ? 'Never expires'
                : `${workspaceLimits.expiryDays}-day expiry`}
            </span>
          </div>
        </div>

        {isBreakdownOpen && (
          <div className={styles.storageBreakdownPanel}>
            <div className={styles.vaultList}>
              {categories.map((cat) => (
                <button
                  key={cat.filter}
                  type="button"
                  className={styles.vaultItemBtn}
                  data-empty={cat.count === 0 ? 'true' : undefined}
                  onClick={() => handleSelectFilter(cat.filter)}
                >
                  <span className={styles.vaultItemLeft}>
                    <span className={`${styles.vaultSwatch} ${cat.toneClass}`} />
                    <span>{cat.label}</span>
                  </span>
                  <span className={styles.vaultItemValue}>
                    <span className={styles.vaultItemCount}>
                      {cat.count.toLocaleString()} {cat.count === 1 ? 'item' : 'items'}
                    </span>
                    <span className={styles.vaultItemSize}>{formatStorageBytes(cat.bytes)}</span>
                    <ChevronRight size={12} className={styles.vaultItemChevron} aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
            <div className={styles.storageBreakdownFoot}>
              Up to {planConfig.maxFileLabel} per file
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderDeviceCard = () => (
    <div className={styles.railSection}>
      <div
        className={`${styles.deviceRow} ${devices.length >= 2 ? styles.deviceHeaderBar : ''}`}
      >
        {devices.length >= 2 ? (
          <div
            role="status"
            className={styles.devicesHeader}
            title="End-to-end encrypted sync active"
          >
            <span className={styles.devicesHeaderTitle}>Devices</span>
            <span className={styles.devicesHeaderCount}>
              {devices.length} / {maxDevices}
            </span>
            <Tooltip
              label="Each browser counts as its own device."
              withArrow
              events={{ hover: true, focus: true, touch: true }}
            >
              <button
                type="button"
                className={styles.devicesInfoBtn}
                aria-label="Each browser counts as its own device"
              >
                <Info size={12} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        ) : (
          <button
            type="button"
            aria-expanded={showQr}
            className={`${styles.syncStatusPill} ${styles.syncStatusSingle}`}
            onClick={() => setShowQr((prev) => !prev)}
            title="Click to show QR code"
          >
            <span className={styles.syncStatusDot} aria-hidden="true" />
            <span>1 device · Pair another</span>
          </button>
        )}
        <div className={styles.deviceActions}>
          <button
            type="button"
            aria-expanded={showQr}
            className={styles.qrToggleBtn}
            onClick={() => setShowQr((prev) => !prev)}
          >
            <QrCode size={12} aria-hidden="true" />
            <span>{showQr ? 'Hide QR' : 'Pair'}</span>
          </button>
        </div>
      </div>
      <div
        className={styles.qrCollapse}
        data-open={showQr ? 'true' : 'false'}
        aria-hidden={!showQr}
        inert={!showQr}
      >
        <div className={styles.qrCollapseInner}>{renderQrCard()}</div>
      </div>
      {editingDeviceId && (
        <form
          className={styles.deviceEditRow}
          onSubmit={(e) => {
            e.preventDefault();
            const targetId = editingDeviceId;
            const saved =
              targetId === deviceId
                ? saveDeviceName(targetId, nameDraft)
                : nameDraft.trim().slice(0, 32);
            if (!saved) {
              setEditingDeviceId(null);
              return;
            }
            if (targetId === deviceId) {
              setMyDeviceName(saved);
            }
            setDevices((prev) =>
              prev.map((d) => (d.id === targetId ? { ...d, label: saved } : d))
            );
            setEditingDeviceId(null);
            void workspaceFetch('/api/mvp/devices', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: targetId, label: saved }),
            }).catch(() => undefined);
          }}
        >
          <input
            type="text"
            className={styles.deviceInput}
            aria-label="Device name"
            value={nameDraft}
            maxLength={32}
            autoFocus
            onChange={(e) => setNameDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditingDeviceId(null);
            }}
          />
          <button type="submit" className={styles.deviceIconBtn} aria-label="Save device name">
            <Check size={14} />
          </button>
        </form>
      )}
      {devices.length > 0 && (
        <div className={styles.devicesList}>
          {devices.map((dev) => {
            const isCurrent = dev.id === deviceId;
            const opt = deviceOptionMap.get(dev.id);
            const dotColor = opt?.dotColor ?? (isCurrent ? '#2dd4bf' : '#7dd3fc');
            const label = isCurrent ? myDeviceName : dev.label;
            const isConfirming = confirmDisconnectId === dev.id;

            return (
              <div
                key={dev.id}
                className={`${styles.connectedDevRow} ${isConfirming ? styles.connectedDevRowConfirming : ''}`}
              >
                <div className={styles.connectedDevInfo}>
                  <span
                    className={styles.deviceDot}
                    style={{ backgroundColor: dotColor }}
                    aria-hidden="true"
                  />
                  <span className={styles.connectedDevName}>{label}</span>
                  {isCurrent && <span className={styles.connectedDevTag}>you</span>}
                </div>
                <div className={styles.connectedDevActions}>
                  {editingDeviceId !== dev.id && (
                    <button
                      type="button"
                      className={styles.deviceIconBtn}
                      aria-label={`Rename ${label}`}
                      title={`Rename ${label}`}
                      onClick={() => {
                        setNameDraft(label);
                        setEditingDeviceId(dev.id);
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                  )}
                  {!isCurrent &&
                    (isConfirming ? (
                      <button
                        type="button"
                        className={`${styles.removeDevBtn} ${styles.removeDevConfirm}`}
                        aria-label={`Confirm disconnect ${label}`}
                        onClick={() => {
                          setConfirmDisconnectId(null);
                          onRemoveDevice(dev.id);
                        }}
                      >
                        Confirm?
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.removeDevBtn}
                        aria-label={`Disconnect ${label}`}
                        onClick={() => {
                          setConfirmDisconnectId(dev.id);
                          if (disconnectTimerRef.current !== null) {
                            window.clearTimeout(disconnectTimerRef.current);
                          }
                          disconnectTimerRef.current = window.setTimeout(
                            () => setConfirmDisconnectId((curr) => (curr === dev.id ? null : curr)),
                            4000
                          );
                        }}
                      >
                        Remove
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderVaultFooter = () => (
    <div className={styles.railFooter}>
      {workspaceLimits.plan === 'pro' ? (
        <>
          <div className={styles.railFooterE2ee}>
            <span
              className={styles.railFooterBadge}
              title="AES-256-GCM End-to-End Encrypted · Zero-knowledge"
            >
              <Lock size={11} aria-hidden="true" />
              <span>End-to-end encrypted</span>
            </span>
          </div>
          <div className={styles.railFooterActions}>
            <button
              type="button"
              className={styles.railFooterBtn}
              disabled={!desktopMenuProps.pairUrl}
              onClick={desktopMenuProps.onCopyRecoveryLink}
            >
              {desktopMenuProps.recoveryCopied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <ShieldCheck size={12} aria-hidden="true" />
              )}
              <span>{desktopMenuProps.recoveryCopied ? 'Copied' : 'Backup key'}</span>
            </button>
            <button
              type="button"
              className={styles.railFooterBtn}
              disabled={desktopMenuProps.itemsCount === 0 || desktopMenuProps.exportingZip}
              onClick={desktopMenuProps.onExportZip}
            >
              <Archive size={12} aria-hidden="true" />
              <span>{desktopMenuProps.exportingZip ? 'Exporting…' : 'Export ZIP'}</span>
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className={styles.railUpgradeCard}
          onClick={desktopMenuProps.onOpenUpgradeModal}
        >
          <span className={styles.railUpgradeMeta}>
            <span className={styles.railUpgradeTitle}>Upgrade to Pro</span>
            <span className={styles.railUpgradeSub}>
              {PLANS.pro.maxStorageLabel} · {PLANS.pro.maxFileLabel} files · Never expire
            </span>
          </span>
          <span className={styles.railUpgradePrice}>{PLANS.pro.priceLabel}/mo</span>
        </button>
      )}
    </div>
  );

  return (
    <>
      <aside className={styles.rail} aria-label="Workspace devices and pairing">
        <div className={styles.railHeaderBar}>
          <WorkspaceAccountMenu {...desktopMenuProps} showLabel />
        </div>
        <div className={styles.railHairline} />
        <div className={styles.railBody}>
          {renderDeviceCard()}
          <div className={styles.railHairline} />
          {renderStorageCard()}
        </div>
        {renderVaultFooter()}
      </aside>

      <Modal
        opened={qrModalOpen}
        onClose={onCloseQrModal}
        title="Workspace & devices"
        centered
        closeButtonProps={{ 'aria-label': 'Close modal' }}
        classNames={{
          content: styles.darkModalContent,
          header: styles.darkModalHeader,
          title: styles.darkModalTitle,
          close: styles.darkModalClose,
          body: styles.darkModalBody,
        }}
      >
        <div className={styles.mobileModalStack}>
          {renderDeviceCard()}
          <div className={styles.railHairline} />
          {renderStorageCard()}
        </div>
      </Modal>
    </>
  );
});
