'use client';

import { memo, useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Image as ImageIcon,
  Link2,
  Lock,
  Monitor,
  Pencil,
  QrCode,
  ShieldCheck,
  Smartphone,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import {
  WorkspaceAccountMenu,
  type WorkspaceAccountMenuProps,
} from '@/components/mvp/WorkspaceAccountMenu';
import { PLANS } from '@/lib/pricingplan';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { saveDeviceName } from '@/lib/mvp/device-label';
import {
  formatStorageBytes,
  orderDevicesCurrentFirst,
  type TabFilter,
} from '@/lib/mvp/feed-selectors';
import { useWorkspaceRail } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

export { WorkspaceAccountMenu, type WorkspaceAccountMenuProps };

const LygaQrCode = dynamic(
  () => import('@/components/LygaQrCode').then((m) => m.LygaQrCode),
  { ssr: false }
);

export const WorkspaceRailPanel = memo(function WorkspaceRailPanel() {
  const {
    desktopMenuProps,
    usedBytes,
    workspaceLimits,
    vaultBreakdown,
    onSelectFilter,
    onClearCategory,
    devices,
    deviceId,
    deviceOptionMap,
    myDeviceName,
    setMyDeviceName,
    setDevices,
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
    isCompactViewport,
    mobilePairBtnRef,
  } = useWorkspaceRail();
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const disconnectTimerRef = useRef<number | null>(null);
  const clearCategoryTimerRef = useRef<number | null>(null);
  const mobileWsRef = useRef<HTMLElement | null>(null);
  const mobileWsBackBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevMobileWsOpenRef = useRef(false);
  const swipeStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const [confirmClearCategory, setConfirmClearCategory] = useState<'media' | 'file' | 'link' | 'text' | null>(null);
  const [storageExpanded, setStorageExpanded] = useState(false);
  const [cleanupMode, setCleanupMode] = useState(false);

  useEffect(() => {
    return () => {
      if (disconnectTimerRef.current !== null) window.clearTimeout(disconnectTimerRef.current);
      if (clearCategoryTimerRef.current !== null) window.clearTimeout(clearCategoryTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const wasOpen = prevMobileWsOpenRef.current;
    prevMobileWsOpenRef.current = qrModalOpen;
    if (qrModalOpen && !wasOpen) {
      const raf = window.requestAnimationFrame(() => {
        mobileWsBackBtnRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (!qrModalOpen && wasOpen) {
      setCleanupMode(false);
      setConfirmClearCategory(null);
      setEditingDeviceId(null);
      setConfirmDisconnectId(null);
      const raf = window.requestAnimationFrame(() => {
        mobilePairBtnRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [qrModalOpen, mobilePairBtnRef, setConfirmDisconnectId]);

  useEffect(() => {
    if (!qrModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingDeviceId) {
        onCloseQrModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrModalOpen, editingDeviceId, onCloseQrModal]);

  const maxDevices =
    workspaceLimits.plan === 'pro' ? PLANS.pro.maxDevices : PLANS.free.maxDevices;

  const handleSelectFilter = (nextFilter: TabFilter) => {
    if (qrModalOpen) onCloseQrModal();
    onSelectFilter(nextFilter);
  };

  const handleRenameSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingDeviceId) return;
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
    setDevices((prev) => prev.map((d) => (d.id === targetId ? { ...d, label: saved } : d)));
    setEditingDeviceId(null);
    void workspaceFetch('/api/mvp/devices', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: targetId, label: saved }),
    }).catch(() => undefined);
  };

  const handleRequestDisconnect = (targetId: string) => {
    setConfirmDisconnectId(targetId);
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
    }
    disconnectTimerRef.current = window.setTimeout(
      () => setConfirmDisconnectId((curr) => (curr === targetId ? null : curr)),
      4000
    );
  };

  const handleClearCategoryClick = (catFilter: 'media' | 'file' | 'link' | 'text') => {
    if (!onClearCategory) return;
    if (confirmClearCategory === catFilter) {
      if (clearCategoryTimerRef.current !== null) {
        window.clearTimeout(clearCategoryTimerRef.current);
      }
      setConfirmClearCategory(null);
      onClearCategory(catFilter);
    } else {
      setConfirmClearCategory(catFilter);
      if (clearCategoryTimerRef.current !== null) {
        window.clearTimeout(clearCategoryTimerRef.current);
      }
      clearCategoryTimerRef.current = window.setTimeout(() => setConfirmClearCategory(null), 3000);
    }
  };

  const handleMobileWsPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!qrModalOpen || !e.isPrimary) return;
    const el = mobileWsRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (e.clientX - rect.left <= 34) {
      swipeStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      };
    }
  };

  const handleMobileWsPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = swipeStateRef.current;
    const el = mobileWsRef.current;
    if (!drag || !el || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = Math.abs(e.clientY - drag.startY);
    if (!drag.active && dx > 10 && dx > dy) {
      drag.active = true;
      el.style.transition = 'none';
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture failures
      }
    }
    if (drag.active) {
      const clampedDx = Math.max(0, dx);
      el.style.transform = `translate3d(${clampedDx}px, 0, 0)`;
    }
  };

  const handleMobileWsPointerEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = swipeStateRef.current;
    const el = mobileWsRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const wasActive = drag.active;
    swipeStateRef.current = null;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
      if (wasActive && el.hasPointerCapture(e.pointerId)) {
        try {
          el.releasePointerCapture(e.pointerId);
        } catch {
          // ignore pointer capture release errors
        }
      }
    }
    if (wasActive && dx > 85) {
      onCloseQrModal();
    }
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

  const buildVaultCategories = () => [
    {
      filter: 'media' as const,
      label: 'Media',
      shortLabel: 'media',
      icon: ImageIcon,
      iconToneClass: styles.vaultIconMedia,
      mobileIconToneClass: styles.mobileVaultIconMedia,
      mobileSegToneClass: styles.mobileVaultSegMedia,
      bytes: vaultBreakdown.mediaBytes,
      count: vaultBreakdown.mediaCount,
    },
    {
      filter: 'file' as const,
      label: 'Files',
      shortLabel: 'files',
      icon: FileText,
      iconToneClass: styles.vaultIconFiles,
      mobileIconToneClass: styles.mobileVaultIconFiles,
      mobileSegToneClass: styles.mobileVaultSegFiles,
      bytes: vaultBreakdown.fileBytes,
      count: vaultBreakdown.fileCount,
    },
    {
      filter: 'link' as const,
      label: 'Links',
      shortLabel: 'links',
      icon: Link2,
      iconToneClass: styles.vaultIconLinks,
      mobileIconToneClass: styles.mobileVaultIconLinks,
      mobileSegToneClass: styles.mobileVaultSegLinks,
      bytes: vaultBreakdown.linkBytes,
      count: vaultBreakdown.linkCount,
    },
    {
      filter: 'text' as const,
      label: 'Notes',
      shortLabel: 'notes',
      icon: StickyNote,
      iconToneClass: styles.vaultIconNotes,
      mobileIconToneClass: styles.mobileVaultIconNotes,
      mobileSegToneClass: styles.mobileVaultSegNotes,
      bytes: vaultBreakdown.noteBytes,
      count: vaultBreakdown.noteCount,
    },
  ];

  const renderStorageCard = () => {
    const planConfig = workspaceLimits.plan === 'pro' ? PLANS.pro : PLANS.free;
    const maxBytes = Math.max(1, workspaceLimits.maxStorageBytes);
    const usedPct = Math.min(100, (usedBytes / maxBytes) * 100);
    const isNearLimit = usedPct >= 80;
    const isBreakdownOpen = storageExpanded || isNearLimit;

    const segmentWidth = (bytes: number) =>
      bytes > 0 ? `${Math.max(2, Math.min(100, (bytes / maxBytes) * 100))}%` : '0%';

    const categories = buildVaultCategories();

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
            {vaultBreakdown.linkBytes > 0 && (
              <div
                className={`${styles.vaultSeg} ${styles.vaultToneLinks}`}
                style={{ width: segmentWidth(vaultBreakdown.linkBytes) }}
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

        {isBreakdownOpen && (() => {
          const largestCategory = categories.reduce((best, curr) =>
            curr.bytes > best.bytes ? curr : best
          );
          const isFull = usedPct >= 100;

          return (
            <div className={styles.storageBreakdownPanel}>
              {isNearLimit && (
                <div
                  className={styles.storageWarningStrip}
                  data-full={isFull ? 'true' : undefined}
                >
                  <span className={styles.storageWarningLabel}>
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>{isFull ? 'Storage full' : `${Math.round(usedPct)}% used`}</span>
                  </span>
                  <button
                    type="button"
                    className={styles.storageReviewBtn}
                    onClick={() => handleSelectFilter(largestCategory.filter)}
                  >
                    Review {largestCategory.label}
                  </button>
                </div>
              )}
              <div className={styles.vaultList}>
                {categories.map((cat) => {
                  const isConfirmingClear = confirmClearCategory === cat.filter;

                  return (
                    <div key={cat.filter} className={styles.vaultRow}>
                      <button
                        type="button"
                        className={styles.vaultItemBtn}
                        data-empty={cat.count === 0 ? 'true' : undefined}
                        onClick={() => handleSelectFilter(cat.filter)}
                      >
                        <span className={styles.vaultItemLeft}>
                          <span className={`${styles.vaultItemIcon} ${cat.iconToneClass}`} aria-hidden="true">
                            <cat.icon size={13} />
                          </span>
                          <span>{cat.label}</span>
                        </span>
                        <span className={styles.vaultItemValue}>
                          <span className={styles.vaultItemCount}>
                            {cat.count.toLocaleString()} {cat.count === 1 ? 'item' : 'items'}
                          </span>
                          <span className={styles.vaultItemSize}>{formatStorageBytes(cat.bytes)}</span>
                        </span>
                      </button>
                      {cat.count > 0 && onClearCategory && (
                        <button
                          type="button"
                          className={styles.vaultClearBtn}
                          data-confirm={isConfirmingClear ? 'true' : undefined}
                          aria-label={isConfirmingClear ? `Confirm clear ${cat.label}` : `Clear ${cat.label}`}
                          title={isConfirmingClear ? `Confirm clear ${cat.label}` : `Clear ${cat.label}`}
                          onClick={() => handleClearCategoryClick(cat.filter)}
                        >
                          {isConfirmingClear ? 'Confirm?' : <Trash2 size={12} aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className={styles.storageBreakdownFoot}>
                Up to {planConfig.maxFileLabel} per file
              </div>
            </div>
          );
        })()}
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
      <div
        className={styles.qrCollapse}
        data-open={showQr ? 'true' : 'false'}
        aria-hidden={!showQr}
        inert={!showQr}
      >
        <div className={styles.qrCollapseInner}>{showQr ? renderQrCard() : null}</div>
      </div>
      {editingDeviceId && (
        <form className={styles.deviceEditRow} onSubmit={handleRenameSubmit}>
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
            <Check size={14} aria-hidden="true" />
          </button>
        </form>
      )}
      {devices.length > 0 && (
        <div className={styles.devicesList}>
          {orderDevicesCurrentFirst(devices, deviceId).map((dev) => {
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
                      <Pencil size={12} aria-hidden="true" />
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
                        onClick={() => handleRequestDisconnect(dev.id)}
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

  const renderMobileWorkspace = () => {
    if (!isCompactViewport) return null;
    const planConfig = workspaceLimits.plan === 'pro' ? PLANS.pro : PLANS.free;
    const maxBytes = Math.max(1, workspaceLimits.maxStorageBytes);
    const usedPct = Math.min(100, (usedBytes / maxBytes) * 100);
    const isNearLimit = usedPct >= 80;
    const isFull = usedPct >= 100;

    const segmentWidth = (bytes: number) =>
      bytes > 0 ? `${Math.max(2, Math.min(100, (bytes / maxBytes) * 100))}%` : '0%';

    const categories = buildVaultCategories();

    const totalItemsCount = categories.reduce((sum, cat) => sum + cat.count, 0);
    const largestCategory = categories.reduce((best, curr) =>
      curr.bytes > best.bytes ? curr : best
    );

    return (
      <section
        ref={mobileWsRef}
        role="dialog"
        aria-modal={qrModalOpen ? 'true' : undefined}
        className={styles.mobileWorkspaceScreen}
        data-open={qrModalOpen ? 'true' : 'false'}
        aria-label="Workspace and devices"
        aria-hidden={!qrModalOpen}
        inert={!qrModalOpen}
        onPointerDown={handleMobileWsPointerDown}
        onPointerMove={handleMobileWsPointerMove}
        onPointerUp={handleMobileWsPointerEnd}
        onPointerCancel={handleMobileWsPointerEnd}
      >
        <nav className={styles.mobileWsNav} aria-label="Workspace navigation">
          <button
            ref={mobileWsBackBtnRef}
            type="button"
            className={styles.mobileWsBackBtn}
            aria-label="Back to feed"
            onClick={onCloseQrModal}
          >
            <ChevronLeft size={18} aria-hidden="true" />
            <span>Feed</span>
          </button>
          <div className={styles.mobileWsNavTitle}>Workspace</div>
          <div className={styles.mobileWsNavBadge} title="End-to-end encrypted sync active">
            <span className={styles.mobileWsNavDot} aria-hidden="true" />
            <span>
              E2EE · {devices.length}/{maxDevices}
            </span>
          </div>
        </nav>

        <div className={styles.mobileWsScroll}>
          <div className={styles.mobileWsGrid}>
            {workspaceLimits.plan !== 'pro' && (
              <div className={styles.mobileWsUpgradeTop}>
                <button
                  type="button"
                  className={styles.mobileUpgradeStrip}
                  onClick={() => {
                    onCloseQrModal();
                    desktopMenuProps.onOpenUpgradeModal();
                  }}
                >
                  <span className={styles.railUpgradeMeta}>
                    <span className={styles.mobileUpgradeTitle}>Upgrade to Pro</span>
                    <span className={styles.mobileUpgradeSub}>
                      {PLANS.pro.maxStorageLabel} · {PLANS.pro.maxFileLabel} per file · Never expires
                    </span>
                  </span>
                  <span className={styles.mobileUpgradePrice}>{PLANS.pro.priceLabel}/mo</span>
                </button>
              </div>
            )}

            <div className={styles.mobileWsColLeft}>
              <section className={styles.mobileWsSection} aria-labelledby="mobileWsDevicesHeading">
                <div className={styles.mobileWsSectionHead}>
                  <h2 id="mobileWsDevicesHeading" className={styles.mobileWsSectionTitle}>
                    Devices
                  </h2>
                  <span className={styles.mobileWsSectionMeta}>
                    {devices.length} of {maxDevices} connected
                  </span>
                </div>

                {devices.length > 0 && (
                  <div className={styles.mobileDevList}>
                    {orderDevicesCurrentFirst(devices, deviceId).map((dev) => {
                      const isCurrent = dev.id === deviceId;
                      const opt = deviceOptionMap.get(dev.id);
                      const dotColor = opt?.dotColor ?? (isCurrent ? '#2dd4bf' : '#7dd3fc');
                      const label = isCurrent ? myDeviceName : dev.label;
                      const isEditing = editingDeviceId === dev.id;
                      const isConfirming = confirmDisconnectId === dev.id;
                      const isMobileHardware = /iphone|ipad|android|mobile|phone/i.test(label);

                      if (isEditing) {
                        return (
                          <div key={dev.id} className={styles.mobileDevRow}>
                            <form className={styles.mobileDevEditForm} onSubmit={handleRenameSubmit}>
                              <input
                                type="text"
                                className={styles.mobileDevEditInput}
                                aria-label="Device name"
                                value={nameDraft}
                                maxLength={32}
                                autoFocus
                                onChange={(e) => setNameDraft(e.currentTarget.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setEditingDeviceId(null);
                                }}
                              />
                              <button
                                type="submit"
                                className={styles.mobileDevIconBtn}
                                aria-label="Save device name"
                              >
                                <Check size={16} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className={styles.mobileDevIconBtn}
                                aria-label="Cancel rename"
                                onClick={() => setEditingDeviceId(null)}
                              >
                                <X size={16} aria-hidden="true" />
                              </button>
                            </form>
                          </div>
                        );
                      }

                      return (
                        <div key={dev.id} className={styles.mobileDevRow}>
                          <div className={styles.mobileDevLeft}>
                            <span
                              className={styles.mobileDevHardwareChip}
                              style={{
                                color: dotColor,
                                backgroundColor: `${dotColor}1a`,
                              }}
                              aria-hidden="true"
                            >
                              {isMobileHardware ? <Smartphone size={16} /> : <Monitor size={16} />}
                            </span>
                            <div className={styles.mobileDevInfo}>
                              <div className={styles.mobileDevNameLine}>
                                <span className={styles.mobileDevName}>{label}</span>
                                {isCurrent && <span className={styles.mobileThisDeviceTag}>This device</span>}
                              </div>
                              <div className={styles.mobileDevSub}>
                                <span
                                  className={styles.mobileDevStatusDot}
                                  style={{ backgroundColor: dotColor }}
                                  aria-hidden="true"
                                />
                                <span>{isCurrent ? 'Active now' : 'Connected'}</span>
                              </div>
                            </div>
                          </div>
                          <div className={styles.mobileDevActions}>
                            <button
                              type="button"
                              className={styles.mobileDevIconBtn}
                              aria-label={`Rename ${label}`}
                              title={`Rename ${label}`}
                              onClick={() => {
                                setNameDraft(label);
                                setEditingDeviceId(dev.id);
                              }}
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </button>
                            {!isCurrent &&
                              (isConfirming ? (
                                <button
                                  type="button"
                                  className={`${styles.mobileRemoveDevBtn} ${styles.mobileRemoveDevConfirm}`}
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
                                  className={styles.mobileRemoveDevBtn}
                                  aria-label={`Disconnect ${label}`}
                                  onClick={() => handleRequestDisconnect(dev.id)}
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

                <div className={styles.mobilePairActionBar}>
                  <button
                    type="button"
                    aria-expanded={showQr}
                    className={styles.mobilePairPrimaryBtn}
                    onClick={() => setShowQr((prev) => !prev)}
                  >
                    <QrCode size={15} aria-hidden="true" />
                    <span>{showQr ? 'Hide QR code' : 'Pair another device'}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.mobilePairLinkQuickBtn}
                    data-copied={pairCopied ? 'true' : undefined}
                    disabled={!pairUrl}
                    aria-label={pairCopied ? 'Pairing link copied' : 'Copy pairing link'}
                    onClick={onCopyPairUrl}
                  >
                    {pairCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    <span>{pairCopied ? 'Copied' : 'Copy link'}</span>
                  </button>
                </div>

                <div
                  className={styles.qrCollapse}
                  data-open={showQr ? 'true' : 'false'}
                  aria-hidden={!showQr}
                  inert={!showQr}
                >
                  <div className={styles.qrCollapseInner}>
                    {showQr ? (
                      <div className={styles.mobileQrStagePanel}>
                        <div className={styles.mobileQrViewfinder}>
                          <span className={`${styles.cornerBracket} ${styles.cornerTL}`} aria-hidden="true" />
                          <span className={`${styles.cornerBracket} ${styles.cornerTR}`} aria-hidden="true" />
                          <span className={`${styles.cornerBracket} ${styles.cornerBL}`} aria-hidden="true" />
                          <span className={`${styles.cornerBracket} ${styles.cornerBR}`} aria-hidden="true" />
                          <div className={styles.mobileQrWhiteCard}>
                            <LygaQrCode value={pairUrl} size={152} />
                          </div>
                        </div>
                        <div>
                          <div className={styles.mobileQrCopyTitle}>Scan with your phone or tablet</div>
                          <p className={styles.mobileQrCopyNote}>
                            The encryption key stays inside the link fragment and never reaches our servers.
                          </p>
                        </div>
                        <button
                          type="button"
                          className={styles.mobileQrFullCopyBtn}
                          data-copied={pairCopied ? 'true' : undefined}
                          disabled={!pairUrl}
                          onClick={onCopyPairUrl}
                        >
                          {pairCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                          <span>{pairCopied ? 'Pairing link copied to clipboard' : 'Copy pairing link'}</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            </div>

            <div className={styles.mobileWsColRight}>
              <section className={styles.mobileWsSection} aria-labelledby="mobileWsStorageHeading">
                <div className={styles.mobileWsSectionHead}>
                  <h2 id="mobileWsStorageHeading" className={styles.mobileWsSectionTitle}>
                    Storage
                  </h2>
                  <span className={styles.mobileRetentionPill}>
                    {workspaceLimits.expiryDays === null
                      ? 'Never expires'
                      : `${workspaceLimits.expiryDays}-day expiry`}
                  </span>
                </div>

                <div className={styles.mobileStorageHeroRow}>
                  <div>
                    <span className={styles.mobileStorageHeroNum}>{formatStorageBytes(usedBytes)}</span>
                    <span className={styles.mobileStorageHeroOf}>of {planConfig.maxStorageLabel}</span>
                  </div>
                  <span className={styles.mobileStoragePct}>
                    {usedPct < 1 && usedBytes > 0 ? '<1' : Math.round(usedPct)}% used
                  </span>
                </div>

                <div
                  className={styles.mobileVaultTrack}
                  role="progressbar"
                  aria-label="Storage used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Number(usedPct.toFixed(1))}
                >
                  {categories.map((cat) =>
                    cat.bytes > 0 ? (
                      <div
                        key={cat.filter}
                        className={`${styles.vaultSeg} ${cat.mobileSegToneClass}`}
                        style={{ width: segmentWidth(cat.bytes) }}
                      />
                    ) : null
                  )}
                </div>

                {isNearLimit && (
                  <div
                    className={styles.mobileStorageWarnBar}
                    data-full={isFull ? 'true' : undefined}
                  >
                    <span className={styles.storageWarningLabel}>
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>
                        {isFull
                          ? 'Storage full'
                          : `${Math.round(usedPct)}% full — review ${largestCategory.label.toLowerCase()}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={styles.storageReviewBtn}
                      onClick={() => handleSelectFilter(largestCategory.filter)}
                    >
                      Review {largestCategory.label}
                    </button>
                  </div>
                )}

                <div className={styles.mobileVaultGrid}>
                  {categories.map((cat) => {
                    const isConfirmingClear = confirmClearCategory === cat.filter;
                    const showClearBtn = cleanupMode && cat.count > 0 && Boolean(onClearCategory);
                    return (
                      <div
                        key={cat.filter}
                        className={styles.mobileVaultTile}
                        data-cleanup={showClearBtn ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          className={styles.mobileVaultTileBtn}
                          onClick={() => handleSelectFilter(cat.filter)}
                        >
                          <div className={styles.mobileVaultTileTop}>
                            <span className={styles.mobileVaultTileIdentity}>
                              <span
                                className={`${styles.mobileVaultTileIcon} ${cat.mobileIconToneClass}`}
                                aria-hidden="true"
                              >
                                <cat.icon size={14} />
                              </span>
                              <span className={styles.mobileVaultTileLabel}>{cat.label}</span>
                            </span>
                            {!showClearBtn && (
                              <ChevronRight size={13} className={styles.mobileVaultChevron} aria-hidden="true" />
                            )}
                          </div>
                          <div className={styles.mobileVaultTileStats}>
                            <span>
                              {cat.count.toLocaleString()} {cat.count === 1 ? 'item' : 'items'}
                            </span>
                            <span className={styles.mobileVaultTileSize}>{formatStorageBytes(cat.bytes)}</span>
                          </div>
                        </button>
                        {showClearBtn && (
                          <button
                            type="button"
                            className={styles.mobileVaultTileClear}
                            data-confirm={isConfirmingClear ? 'true' : undefined}
                            aria-label={isConfirmingClear ? `Confirm clear ${cat.label}` : `Clear ${cat.label}`}
                            onClick={() => handleClearCategoryClick(cat.filter)}
                          >
                            {isConfirmingClear ? 'Confirm?' : 'Clear'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className={styles.mobileStorageFoot}>
                  <span>Up to {planConfig.maxFileLabel} per file</span>
                  {totalItemsCount > 0 && onClearCategory && (
                    <button
                      type="button"
                      className={styles.mobileCleanupToggle}
                      aria-pressed={cleanupMode}
                      onClick={() => {
                        setCleanupMode((prev) => !prev);
                        setConfirmClearCategory(null);
                      }}
                    >
                      {cleanupMode ? 'Done' : 'Clean up'}
                    </button>
                  )}
                </div>
              </section>

              {workspaceLimits.plan === 'pro' && (
                <section className={styles.mobileWsSection} aria-label="Vault backup and export">
                  <div className={styles.mobileSafetyActions}>
                    <button
                      type="button"
                      className={styles.mobileSafetyBtn}
                      disabled={!desktopMenuProps.pairUrl}
                      onClick={desktopMenuProps.onCopyRecoveryLink}
                    >
                      {desktopMenuProps.recoveryCopied ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <ShieldCheck size={14} className={styles.mobileSafetyShieldIcon} aria-hidden="true" />
                      )}
                      <span>
                        {desktopMenuProps.recoveryCopied
                          ? 'Copied'
                          : desktopMenuProps.recoveryBackedUp
                            ? 'Key backed up'
                            : 'Backup key'}
                      </span>
                      {!desktopMenuProps.recoveryBackedUp && !desktopMenuProps.recoveryCopied && (
                        <span className={styles.mobileSafetyWarnDot} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      className={styles.mobileSafetyBtn}
                      disabled={desktopMenuProps.itemsCount === 0 || desktopMenuProps.exportingZip}
                      onClick={() => {
                        onCloseQrModal();
                        desktopMenuProps.onExportZip();
                      }}
                    >
                      <Archive size={14} aria-hidden="true" />
                      <span>{desktopMenuProps.exportingZip ? 'Exporting…' : 'Export ZIP'}</span>
                    </button>
                  </div>
                  <div className={styles.mobileWsE2eeLine}>
                    <Lock size={12} aria-hidden="true" />
                    <span>End-to-end encrypted · Zero-knowledge</span>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  };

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

      {renderMobileWorkspace()}
    </>
  );
});
