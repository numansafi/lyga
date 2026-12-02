'use client';

import { memo, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import dynamic from 'next/dynamic';
import { Modal } from '@mantine/core';
import {
  Archive,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eraser,
  FileText,
  Film,
  Image as ImageIcon,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserX,
} from 'lucide-react';
import { PLANS } from '@/lib/pricingplan';
import { type WorkspaceRecord } from '@/lib/mvp/constants';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { saveDeviceName } from '@/lib/mvp/device-label';
import {
  formatBytes,
  getFileExtension,
  getPreviewKind,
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
  recentMedia,
  recentFiles,
  previewUrls,
  downloadingId,
  onPreview,
  onDownload,
  usedBytes,
  workspaceLimits,
  vaultBreakdown,
  onSelectFilter,
  devices,
  deviceId,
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
  const [recentTabOverride, setRecentTabOverride] = useState<'media' | 'files' | null>(null);
  const activeRecentTab: 'media' | 'files' =
    recentTabOverride ?? (recentMedia.length === 0 && recentFiles.length > 0 ? 'files' : 'media');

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

  const handlePreview = (item: DecryptedFeedItem) => {
    if (qrModalOpen) onCloseQrModal();
    onPreview(item);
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

  const renderRecentSection = () => (
    <div className={`${styles.railSection} ${styles.recentSection}`}>
      <div className={styles.sectionHeaderRow}>
        <span className={styles.sectionTitle}>Recent</span>
        <div className={styles.recentMiniTabs} role="group" aria-label="Recent items">
          <button
            type="button"
            aria-pressed={activeRecentTab === 'media'}
            className={styles.recentMiniTab}
            onClick={() => setRecentTabOverride('media')}
          >
            Media
          </button>
          <button
            type="button"
            aria-pressed={activeRecentTab === 'files'}
            className={styles.recentMiniTab}
            onClick={() => setRecentTabOverride('files')}
          >
            Files
          </button>
        </div>
      </div>

      {activeRecentTab === 'media' ? (
        recentMedia.length === 0 ? (
          <div className={styles.recentEmptyBox}>
            <span className={styles.recentEmptyTitle}>No photos or videos yet</span>
            <span className={styles.recentEmptyDesc}>
              Drop media in your feed for 1-click pickup across devices.
            </span>
          </div>
        ) : (
          <>
            <div className={styles.recentMediaGrid}>
              {recentMedia.map((item) => {
                const previewUrl = previewUrls[item.raw.id];
                const kind = getPreviewKind(item);
                const ext = getFileExtension(item.meta.fileName || item.meta.title).toUpperCase();
                const name = item.meta.fileName || item.meta.title || 'Media item';
                const isVideo = kind === 'video';
                const isDownloading = downloadingId === item.raw.id;

                return (
                  <div key={item.raw.id} className={styles.recentMediaTile}>
                    <button
                      type="button"
                      className={styles.recentMediaOpenBtn}
                      aria-label={`Preview ${name}`}
                      title={name}
                      onClick={() => handlePreview(item)}
                    >
                      {previewUrl ? (
                        isVideo ? (
                          <video
                            src={previewUrl}
                            className={styles.recentMediaThumb}
                            muted
                            playsInline
                            preload="metadata"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={previewUrl}
                            alt={name}
                            className={styles.recentMediaThumb}
                            loading="lazy"
                          />
                        )
                      ) : (
                        <span className={styles.recentMediaFallback} aria-hidden="true">
                          {isVideo ? <Film size={16} /> : <ImageIcon size={16} />}
                        </span>
                      )}
                      <span className={styles.recentMediaScrim} aria-hidden="true" />
                      <span className={styles.recentMediaBadge}>{ext}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.recentMediaSaveBtn}
                      aria-label={`Download ${name}`}
                      title={`Download ${name}`}
                      disabled={isDownloading}
                      onClick={() => onDownload(item)}
                    >
                      <Download size={11} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
            {vaultBreakdown.mediaCount > recentMedia.length && (
              <button
                type="button"
                className={styles.recentViewAllBtn}
                onClick={() => handleSelectFilter('media')}
              >
                <span>All {vaultBreakdown.mediaCount} media</span>
                <ChevronRight size={12} aria-hidden="true" />
              </button>
            )}
          </>
        )
      ) : recentFiles.length === 0 ? (
        <div className={styles.recentEmptyBox}>
          <span className={styles.recentEmptyTitle}>No files yet</span>
          <span className={styles.recentEmptyDesc}>
            Drop PDFs or documents in your feed for quick access here.
          </span>
        </div>
      ) : (
        <>
          <div className={styles.recentFilesList}>
            {recentFiles.map((item) => {
              const name = item.meta.fileName || item.meta.title || 'Encrypted file';
              const sizeLabel = formatBytes(Number(item.raw.size_bytes || 0));
              const ext = getFileExtension(name).toUpperCase();
              const canPreview = getPreviewKind(item) !== null;
              const isDownloading = downloadingId === item.raw.id;

              return (
                <div key={item.raw.id} className={styles.recentFileRow}>
                  <button
                    type="button"
                    className={styles.recentFileMainBtn}
                    aria-label={canPreview ? `Preview ${name}` : `Download ${name}`}
                    title={name}
                    disabled={!canPreview && isDownloading}
                    onClick={() => (canPreview ? handlePreview(item) : onDownload(item))}
                  >
                    <span className={styles.recentFileIcon} aria-hidden="true">
                      <FileText size={13} />
                    </span>
                    <span className={styles.recentFileMeta}>
                      <span className={styles.recentFileName}>{name}</span>
                      <span className={styles.recentFileSub}>
                        {sizeLabel} · {ext}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={styles.recentFileSaveBtn}
                    aria-label={`Download ${name}`}
                    title={`Download ${name}`}
                    disabled={isDownloading}
                    onClick={() => onDownload(item)}
                  >
                    {isDownloading ? '…' : 'Save'}
                  </button>
                </div>
              );
            })}
          </div>
          {vaultBreakdown.fileCount > recentFiles.length && (
            <button
              type="button"
              className={styles.recentViewAllBtn}
              onClick={() => handleSelectFilter('file')}
            >
              <span>All {vaultBreakdown.fileCount} files</span>
              <ChevronRight size={12} aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </div>
  );

  const renderStorageCard = () => {
    const planConfig = workspaceLimits.plan === 'pro' ? PLANS.pro : PLANS.free;
    const maxBytes = Math.max(1, workspaceLimits.maxStorageBytes);
    const freeBytes = Math.max(0, maxBytes - usedBytes);
    const usedPct = Math.min(100, (usedBytes / maxBytes) * 100);
    const pctLabel =
      usedBytes === 0
        ? '0% used'
        : usedPct < 0.1
          ? '< 0.1% used'
          : `${usedPct >= 10 ? Math.round(usedPct) : usedPct.toFixed(1)}% used`;
    const isNearLimit = usedPct >= 80;

    const segmentWidth = (bytes: number) =>
      bytes > 0 ? `${Math.max(1.5, Math.min(100, (bytes / maxBytes) * 100))}%` : '0%';

    const categories = [
      {
        filter: 'media' as const,
        label: 'Photos & Videos',
        toneClass: styles.vaultToneMedia,
        bytes: vaultBreakdown.mediaBytes,
        count: vaultBreakdown.mediaCount,
      },
      {
        filter: 'file' as const,
        label: 'Files & PDFs',
        toneClass: styles.vaultToneFiles,
        bytes: vaultBreakdown.fileBytes,
        count: vaultBreakdown.fileCount,
      },
      {
        filter: 'text' as const,
        label: 'Notes & Links',
        toneClass: styles.vaultToneNotes,
        bytes: vaultBreakdown.noteBytes,
        count: vaultBreakdown.noteCount,
      },
    ];

    return (
      <div className={styles.railSection}>
        <div className={styles.storageHeader}>
          <div className={styles.storageRow}>
            <span>Storage</span>
            <span
              className={styles.storagePctBadge}
              data-warning={isNearLimit ? 'true' : undefined}
            >
              {pctLabel}
            </span>
          </div>

          <div className={styles.storageHeroRow}>
            <div className={styles.storageUsedGroup}>
              <span className={styles.storageUsedValue}>{formatBytes(usedBytes)}</span>
              <span className={styles.storageOfTotal}>of {planConfig.maxStorageLabel}</span>
            </div>
            <span className={styles.storageFreeValue}>{formatBytes(freeBytes)} free</span>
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
        </div>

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
                <span className={styles.vaultItemSize}>{formatBytes(cat.bytes)}</span>
                <ChevronRight size={12} className={styles.vaultItemChevron} aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>

        <div className={styles.vaultDivider} />

        <div className={styles.vaultMetaRow}>
          <span className={styles.vaultMetaLabel}>
            <Clock size={12} aria-hidden="true" />
            <span>
              {workspaceLimits.expiryDays === null
                ? "Uploads don't expire"
                : `Auto-delete: ${workspaceLimits.expiryDays} days`}
            </span>
          </span>
          <span>Up to {planConfig.maxFileLabel} per file</span>
        </div>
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
      {showQr && renderQrCard()}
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
            const label = isCurrent ? myDeviceName : dev.label;
            const isMobile = /iphone|android|pixel|galaxy|mobile|phone|ipad|tablet/i.test(label);
            const isConfirming = confirmDisconnectId === dev.id;

            return (
              <div
                key={dev.id}
                className={`${styles.connectedDevRow} ${isConfirming ? styles.connectedDevRowConfirming : ''}`}
              >
                <div className={styles.connectedDevInfo}>
                  <span
                    className={`${styles.deviceGlyph} ${isCurrent ? styles.deviceGlyphCurrent : ''}`}
                    aria-hidden="true"
                  >
                    {isMobile ? <Smartphone size={14} /> : <Laptop size={14} />}
                  </span>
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
            <span className={styles.railFooterBadge}>
              <Lock size={11} aria-hidden="true" />
              <span>AES-256 E2EE active</span>
            </span>
            <span>Zero-knowledge</span>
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
          <div className={styles.railHairline} />
          {renderRecentSection()}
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
          <div className={styles.railHairline} />
          {renderRecentSection()}
        </div>
      </Modal>
    </>
  );
});
