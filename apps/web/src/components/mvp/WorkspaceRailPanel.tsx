'use client';

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Flame,
  Image as ImageIcon,
  Link2,
  Lock,
  Monitor,
  Pencil,
  QrCode,
  Share2,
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
import { SharedLinksSheet } from '@/components/mvp/SharedLinksSheet';
import { DesktopFolderSyncCard } from '@/components/mvp/DesktopFolderSyncCard';
import { useResolvedAlbumTitles } from '@/components/mvp/useResolvedAlbumTitles';
import { PLANS } from '@/lib/pricingplan';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { saveDeviceName } from '@/lib/mvp/device-label';
import {
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkDisplayTitle,
} from '@/lib/mvp/drop-client';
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
    dropLinks,
    items,
    onCopyDropLink,
    onUpdatedDropLink,
    onRevokeDropLink,
    onRequirePro,
    isCompactViewport,
    mobilePairBtnRef,
  } = useWorkspaceRail();
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const disconnectTimerRef = useRef<number | null>(null);
  const clearCategoryTimerRef = useRef<number | null>(null);
  const copyDropTimerRef = useRef<number | null>(null);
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
  const [manageDevices, setManageDevices] = useState(false);
  const [manageStorage, setManageStorage] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [sharedLinksExpanded, setSharedLinksExpanded] = useState<boolean | null>(null);
  const [sharedSheetOpen, setSharedSheetOpen] = useState(false);
  const [copiedDropLinkId, setCopiedDropLinkId] = useState<string | null>(null);

  const itemById = useMemo(() => new Map(items.map((it) => [it.raw.id, it])), [items]);
  const isSharedLinksOpen = sharedLinksExpanded ?? dropLinks.length > 0;
  const visibleRailDropLinks = useMemo(() => dropLinks.slice(0, 3), [dropLinks]);
  const resolvedAlbumTitles = useResolvedAlbumTitles(visibleRailDropLinks, itemById);

  useEffect(() => {
    return () => {
      if (disconnectTimerRef.current !== null) window.clearTimeout(disconnectTimerRef.current);
      if (clearCategoryTimerRef.current !== null) window.clearTimeout(clearCategoryTimerRef.current);
      if (copyDropTimerRef.current !== null) window.clearTimeout(copyDropTimerRef.current);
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
      setManageDevices(false);
      setManageStorage(false);
      setCategoriesOpen(false);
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
      if (e.key === 'Escape' && !editingDeviceId && !sharedSheetOpen) {
        onCloseQrModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrModalOpen, editingDeviceId, sharedSheetOpen, onCloseQrModal]);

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

  const buildVaultCategories = () => [
    {
      filter: 'media' as const,
      label: 'Media',
      icon: ImageIcon,
      mobileIconToneClass: styles.mobileVaultIconMedia,
      mobileSegToneClass: styles.mobileVaultSegMedia,
      bytes: vaultBreakdown.mediaBytes,
      count: vaultBreakdown.mediaCount,
    },
    {
      filter: 'file' as const,
      label: 'Files',
      icon: FileText,
      mobileIconToneClass: styles.mobileVaultIconFiles,
      mobileSegToneClass: styles.mobileVaultSegFiles,
      bytes: vaultBreakdown.fileBytes,
      count: vaultBreakdown.fileCount,
    },
    {
      filter: 'link' as const,
      label: 'Links',
      icon: Link2,
      mobileIconToneClass: styles.mobileVaultIconLinks,
      mobileSegToneClass: styles.mobileVaultSegLinks,
      bytes: vaultBreakdown.linkBytes,
      count: vaultBreakdown.linkCount,
    },
    {
      filter: 'text' as const,
      label: 'Notes',
      icon: StickyNote,
      mobileIconToneClass: styles.mobileVaultIconNotes,
      mobileSegToneClass: styles.mobileVaultSegNotes,
      bytes: vaultBreakdown.noteBytes,
      count: vaultBreakdown.noteCount,
    },
  ];

  const renderWorkspaceBody = (isMobileOverlay: boolean) => {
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

    const devicesHeadingId = isMobileOverlay ? 'mobileWsDevicesHeading' : 'desktopWsDevicesHeading';
    const storageHeadingId = isMobileOverlay ? 'mobileWsStorageHeading' : 'desktopWsStorageHeading';
    const categoriesListId = isMobileOverlay ? 'mobileWsStorageCategories' : 'desktopWsStorageCategories';

    return (
      <div className={styles.mobileWsGrid}>
        {workspaceLimits.plan !== 'pro' && (
          <div className={styles.mobileWsUpgradeTop}>
            <button
              type="button"
              className={styles.mobileUpgradeStrip}
              onClick={() => {
                if (isMobileOverlay) onCloseQrModal();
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
          <section className={styles.mobileWsSection} aria-labelledby={devicesHeadingId}>
            <div className={styles.mobileWsSectionHead}>
              <div className={styles.mobileWsSectionTitleStack}>
                <h2 id={devicesHeadingId} className={styles.mobileWsSectionTitle}>
                  Devices
                </h2>
                <span className={styles.mobileWsSectionMeta}>
                  {devices.length} of {maxDevices} connected
                </span>
              </div>
              <div className={styles.mobileSectionHeadRight}>
                <div className={styles.mobilePairCornerBar}>
                  <button
                    type="button"
                    aria-expanded={showQr}
                    aria-label={
                      devices.length === 1
                        ? showQr
                          ? '1 device · Hide QR code'
                          : '1 device · Add another device'
                        : showQr
                          ? 'Hide QR code'
                          : 'Add another device'
                    }
                    className={styles.mobilePairCornerBtn}
                    onClick={() => setShowQr((prev) => !prev)}
                  >
                    <QrCode size={13} aria-hidden="true" />
                    <span>{showQr ? 'Hide' : 'Add'}</span>
                  </button>
                  <span className={styles.mobilePairCornerDivider} aria-hidden="true" />
                  <button
                    type="button"
                    className={styles.mobilePairCornerCopyBtn}
                    data-copied={pairCopied ? 'true' : undefined}
                    disabled={!pairUrl}
                    title={pairCopied ? 'Pairing link copied' : 'Copy pairing link'}
                    aria-label={pairCopied ? 'Pairing link copied' : 'Copy pairing link'}
                    onClick={onCopyPairUrl}
                  >
                    {pairCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  </button>
                </div>
                {devices.length > 0 && (
                  <button
                    type="button"
                    className={styles.mobileManageToggleBtn}
                    aria-pressed={manageDevices}
                    aria-label={manageDevices ? 'Done managing devices' : 'Manage devices'}
                    onClick={() => {
                      setManageDevices((prev) => !prev);
                      setEditingDeviceId(null);
                      setConfirmDisconnectId(null);
                    }}
                  >
                    {manageDevices ? 'Done' : 'Manage'}
                  </button>
                )}
              </div>
            </div>

            {devices.length > 0 && (
              <div
                className={styles.mobileDevList}
                data-managing={manageDevices ? 'true' : undefined}
              >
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
                      <div
                      key={dev.id}
                      className={styles.mobileDevRow}
                      data-confirming={isConfirming ? 'true' : undefined}
                    >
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
                    <div
                      key={dev.id}
                      className={styles.mobileDevRow}
                      data-confirming={isConfirming ? 'true' : undefined}
                    >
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
                          </div>
                          <div className={styles.mobileDevSub}>
                            <span
                              className={styles.mobileDevStatusDot}
                              style={{ backgroundColor: dotColor }}
                              aria-hidden="true"
                            />
                            <span>{isCurrent ? 'Active now' : 'Connected'}</span>
                            {isCurrent && <span className={styles.mobileThisDeviceTag}>This device</span>}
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
                              title="Remove device"
                              onClick={() => handleRequestDisconnect(dev.id)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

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
                    <div className={styles.mobileQrCopyTitle}>Scan to connect another device</div>
                    {devices.length >= maxDevices && workspaceLimits.plan !== 'pro' && (
                      <p className={styles.qrLimitHelper}>
                        {devices.length} of {maxDevices} Free devices used. Pairing a new one swaps
                        an old device, or{' '}
                        <button
                          type="button"
                          className={styles.qrLimitUpgradeBtn}
                          onClick={() => {
                            if (isMobileOverlay) onCloseQrModal();
                            onRequirePro({
                              reason: 'devices',
                              connectedCount: devices.length,
                              maxDevices,
                            });
                          }}
                        >
                          upgrade for {PLANS.pro.maxDevices}
                        </button>
                        .
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        </div>

        <div className={styles.mobileWsColRight}>
          <section className={styles.mobileWsSection} aria-labelledby={storageHeadingId}>
            <div className={styles.mobileWsSectionHead}>
              <h2 id={storageHeadingId} className={styles.mobileWsSectionTitle}>
                Storage
              </h2>
              <div className={styles.mobileSectionHeadRight}>
                <span className={styles.mobileRetentionPill}>
                  {workspaceLimits.expiryDays === null
                    ? 'Never expires'
                    : `${workspaceLimits.expiryDays}-day expiry`}
                </span>
                {totalItemsCount > 0 && onClearCategory && (
                  <button
                    type="button"
                    className={styles.mobileManageToggleBtn}
                    aria-pressed={manageStorage}
                    aria-label={manageStorage ? 'Done managing storage' : 'Manage storage'}
                    onClick={() => {
                      const nextManage = !manageStorage;
                      setManageStorage(nextManage);
                      if (nextManage) setCategoriesOpen(true);
                      setConfirmClearCategory(null);
                    }}
                  >
                    {manageStorage ? 'Done' : 'Manage'}
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              className={styles.mobileStorageHeroRow}
              aria-expanded={categoriesOpen}
              aria-controls={categoriesListId}
              onClick={() => setCategoriesOpen((prev) => !prev)}
            >
              <span>
                <span className={styles.mobileStorageHeroNum}>{formatStorageBytes(usedBytes)}</span>
                <span className={styles.mobileStorageHeroOf}>of {planConfig.maxStorageLabel}</span>
              </span>
              <span className={`${styles.mobileStoragePct} ${styles.mobileStoragePctBtn}`}>
                <span>{usedPct < 1 && usedBytes > 0 ? '<1' : Math.round(usedPct)}% used</span>
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className={styles.storageCategoriesChevron}
                  data-open={categoriesOpen ? 'true' : undefined}
                />
              </span>
            </button>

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
                <div className={styles.storageWarnActions}>
                  {workspaceLimits.plan !== 'pro' && (
                    <button
                      type="button"
                      className={styles.storageUpgradeBtn}
                      onClick={() => {
                        if (isMobileOverlay) onCloseQrModal();
                        onRequirePro({
                          reason: 'storage',
                          usedBytes,
                          maxBytes,
                        });
                      }}
                    >
                      Upgrade ({PLANS.pro.maxStorageLabel})
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.storageReviewBtn}
                    onClick={() => handleSelectFilter(largestCategory.filter)}
                  >
                    Review {largestCategory.label}
                  </button>
                </div>
              </div>
            )}

            {categoriesOpen && (
              <div
                id={categoriesListId}
                className={styles.mobileVaultList}
                data-managing={manageStorage ? 'true' : undefined}
                role="list"
                aria-label="Storage by category"
              >
                {categories.map((cat) => {
                  const isConfirmingClear = confirmClearCategory === cat.filter;
                  return (
                    <div
                      key={cat.filter}
                      className={styles.mobileVaultRow}
                      data-confirming={isConfirmingClear ? 'true' : undefined}
                      role="listitem"
                    >
                      <div className={styles.mobileVaultRowInfo}>
                        <span
                          className={`${styles.mobileVaultTileIcon} ${cat.mobileIconToneClass}`}
                          aria-hidden="true"
                        >
                          <cat.icon size={14} />
                        </span>
                        <span className={styles.mobileVaultRowMeta}>
                          <span className={styles.mobileVaultTileLabel}>{cat.label}</span>
                          <span className={styles.mobileVaultRowStats}>
                            {cat.count.toLocaleString()} {cat.count === 1 ? 'item' : 'items'} ·{' '}
                            {formatStorageBytes(cat.bytes)}
                          </span>
                        </span>
                      </div>
                      {cat.count > 0 && onClearCategory && (
                        <button
                          type="button"
                          className={styles.mobileVaultClearIconBtn}
                          data-confirm={isConfirmingClear ? 'true' : undefined}
                          aria-label={isConfirmingClear ? `Confirm clear ${cat.label}` : `Clear ${cat.label}`}
                          title={isConfirmingClear ? undefined : `Clear ${cat.label}`}
                          onClick={() => handleClearCategoryClick(cat.filter)}
                        >
                          {isConfirmingClear ? 'Confirm?' : <Trash2 size={14} aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className={styles.mobileStorageFoot}>
              <span>Up to {planConfig.maxFileLabel} per file</span>
            </div>
          </section>

          {!isMobileOverlay && !isCompactViewport && (
            <DesktopFolderSyncCard plan={workspaceLimits.plan} />
          )}

          {renderSharedLinksCard()}
        </div>
      </div>
    );
  };

  const renderWorkspaceFooter = (isMobileOverlay: boolean) => (
    <div className={`${styles.railFooter} ${isMobileOverlay ? styles.workspaceFooterMobile : ''}`}>
      <div className={styles.railFooterE2ee}>
        <span
          className={styles.railFooterBadge}
          title="AES-256-GCM End-to-End Encrypted · Zero-knowledge"
        >
          <Lock size={11} aria-hidden="true" />
          <span>End-to-end encrypted</span>
        </span>
      </div>
      {workspaceLimits.plan === 'pro' && (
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
            onClick={() => {
              if (isMobileOverlay) onCloseQrModal();
              desktopMenuProps.onExportZip();
            }}
          >
            <Archive size={12} aria-hidden="true" />
            <span>{desktopMenuProps.exportingZip ? 'Exporting…' : 'Export ZIP'}</span>
          </button>
        </div>
      )}
    </div>
  );

  const renderSharedLinksCard = () => {
    const visibleLinks = dropLinks.slice(0, 3);
    const triggerCopy = (dl: (typeof dropLinks)[number]) => {
      void onCopyDropLink(dl).then((ok) => {
        if (!ok) return;
        setCopiedDropLinkId(dl.id);
        if (copyDropTimerRef.current !== null) {
          window.clearTimeout(copyDropTimerRef.current);
        }
        copyDropTimerRef.current = window.setTimeout(
          () => setCopiedDropLinkId((curr) => (curr === dl.id ? null : curr)),
          1600
        );
      });
    };

    return (
      <div className={styles.railSection}>
        <div className={styles.sharedLinksHeaderRow}>
          <button
            type="button"
            className={styles.sharedLinksToggle}
            aria-expanded={isSharedLinksOpen}
            onClick={() => setSharedLinksExpanded(!isSharedLinksOpen)}
          >
            <span className={styles.sharedLinksToggleLeft}>
              <Share2 size={13} aria-hidden="true" />
              <span>Shared links</span>
              <span className={styles.sharedLinksCount}>{dropLinks.length}</span>
            </span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>

          {dropLinks.length > 0 && (
            <button
              type="button"
              className={styles.sharedLinksAllBtn}
              aria-label={`View all ${dropLinks.length} shared links`}
              onClick={() => setSharedSheetOpen(true)}
            >
              All ({dropLinks.length}) →
            </button>
          )}
        </div>

        {isSharedLinksOpen && (
          dropLinks.length === 0 ? (
            <p className={styles.sharedLinksEmpty}>
              No active links yet. Use Share link on any item.
            </p>
          ) : (
            <div className={styles.sharedLinksList}>
              {visibleLinks.map((dl) => {
                const title = getDropLinkDisplayTitle(dl, itemById, resolvedAlbumTitles);
                const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
                const downloadsLabel = formatDropDownloadCount(dl.downloadCount, dl.maxDownloads);
                const isAlbum = (dl.itemCount ?? 1) > 1 || dl.kind === 'album';
                const isBurn = dl.maxDownloads === 1;
                const isCopied = copiedDropLinkId === dl.id;

                return (
                  <div key={dl.id} className={styles.sharedLinkRow}>
                    <div className={styles.sharedLinkInfo}>
                      <div className={styles.sharedLinkTitle} title={title}>
                        {title}
                      </div>
                      <div className={styles.sharedLinkMeta}>
                        <span className={expiryInfo.urgent ? styles.expiryUrgent : undefined}>
                          {expiryInfo.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={styles.sharedDownloadStat}
                          aria-label={downloadsLabel}
                          title={downloadsLabel}
                        >
                          {isBurn ? (
                            <Flame size={11} aria-hidden="true" />
                          ) : (
                            <Download size={11} aria-hidden="true" />
                          )}
                          <span>
                            {dl.maxDownloads != null
                              ? `${dl.downloadCount}/${dl.maxDownloads}`
                              : dl.downloadCount}
                          </span>
                        </span>
                        {isAlbum && (
                          <span className={styles.sharedLinkBadge}>{dl.itemCount} items</span>
                        )}
                        {dl.hasPasscode && (
                          <span
                            className={styles.sharedLinkBadge}
                            title="Passcode protected"
                            aria-label="Passcode protected"
                          >
                            <Lock size={10} aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`${styles.sharedLinkCopyBtn} ${
                        isCopied ? styles.sharedLinkCopyBtnCopied : ''
                      }`}
                      aria-label={isCopied ? `Copied link for ${title}` : `Copy link for ${title}`}
                      title={isCopied ? 'Copied' : 'Copy link'}
                      onClick={() => triggerCopy(dl)}
                    >
                      {isCopied ? (
                        <Check size={12} aria-hidden="true" />
                      ) : (
                        <Copy size={12} aria-hidden="true" />
                      )}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>
    );
  };

  const renderMobileWorkspace = () => {
    if (!isCompactViewport) return null;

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
          <div
            className={styles.mobileWsNavBadge}
            title={`${devices.length} of ${maxDevices} devices connected`}
          >
            <span className={styles.mobileWsNavDot} aria-hidden="true" />
            <span>
              {devices.length}/{maxDevices}
            </span>
          </div>
        </nav>

        <div className={styles.mobileWsScroll}>{renderWorkspaceBody(true)}</div>
        {renderWorkspaceFooter(true)}
      </section>
    );
  };

  return (
    <>
      <aside className={styles.rail} aria-label="Workspace devices and pairing">
        <div className={styles.railHeaderBar}>
          <WorkspaceAccountMenu {...desktopMenuProps} showLabel />
        </div>
        <div className={styles.railBody}>{renderWorkspaceBody(false)}</div>
        {renderWorkspaceFooter(false)}
      </aside>

      {renderMobileWorkspace()}

      <SharedLinksSheet
        opened={sharedSheetOpen}
        dropLinks={dropLinks}
        itemById={itemById}
        onClose={() => setSharedSheetOpen(false)}
        onCopy={onCopyDropLink}
        onUpdated={onUpdatedDropLink}
        onRevoke={onRevokeDropLink}
        onRequirePro={onRequirePro}
      />
    </>
  );
});
