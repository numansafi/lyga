'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Modal } from '@mantine/core';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Image as ImageIcon,
  Link2,
  Lock,
  Pencil,
  QrCode,
  Share2,
  ShieldCheck,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  WorkspaceAccountMenu,
  type WorkspaceAccountMenuProps,
} from '@/components/mvp/WorkspaceAccountMenu';
import { PLANS } from '@/lib/pricingplan';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { saveDeviceName } from '@/lib/mvp/device-label';
import {
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkItemTitle,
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
    onRevokeDropLink,
  } = useWorkspaceRail();
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const disconnectTimerRef = useRef<number | null>(null);
  const clearCategoryTimerRef = useRef<number | null>(null);
  const copyDropTimerRef = useRef<number | null>(null);
  const [confirmClearCategory, setConfirmClearCategory] = useState<'media' | 'file' | 'link' | 'text' | null>(null);
  const [storageExpanded, setStorageExpanded] = useState(false);
  const [sharedLinksExpanded, setSharedLinksExpanded] = useState<boolean | null>(null);
  const [copiedDropLinkId, setCopiedDropLinkId] = useState<string | null>(null);
  const [revokingDropLinkId, setRevokingDropLinkId] = useState<string | null>(null);

  const itemById = useMemo(() => new Map(items.map((it) => [it.raw.id, it])), [items]);
  const isSharedLinksOpen = sharedLinksExpanded ?? dropLinks.length > 0;

  useEffect(() => {
    return () => {
      if (disconnectTimerRef.current !== null) window.clearTimeout(disconnectTimerRef.current);
      if (clearCategoryTimerRef.current !== null) window.clearTimeout(clearCategoryTimerRef.current);
      if (copyDropTimerRef.current !== null) window.clearTimeout(copyDropTimerRef.current);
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
        label: 'Media',
        shortLabel: 'media',
        icon: ImageIcon,
        iconToneClass: styles.vaultIconMedia,
        bytes: vaultBreakdown.mediaBytes,
        count: vaultBreakdown.mediaCount,
      },
      {
        filter: 'file' as const,
        label: 'Files',
        shortLabel: 'files',
        icon: FileText,
        iconToneClass: styles.vaultIconFiles,
        bytes: vaultBreakdown.fileBytes,
        count: vaultBreakdown.fileCount,
      },
      {
        filter: 'link' as const,
        label: 'Links',
        shortLabel: 'links',
        icon: Link2,
        iconToneClass: styles.vaultIconLinks,
        bytes: vaultBreakdown.linkBytes,
        count: vaultBreakdown.linkCount,
      },
      {
        filter: 'text' as const,
        label: 'Notes',
        shortLabel: 'notes',
        icon: StickyNote,
        iconToneClass: styles.vaultIconNotes,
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
                          onClick={() => {
                            if (isConfirmingClear) {
                              if (clearCategoryTimerRef.current !== null) {
                                window.clearTimeout(clearCategoryTimerRef.current);
                              }
                              setConfirmClearCategory(null);
                              onClearCategory(cat.filter);
                            } else {
                              setConfirmClearCategory(cat.filter);
                              if (clearCategoryTimerRef.current !== null) {
                                window.clearTimeout(clearCategoryTimerRef.current);
                              }
                              clearCategoryTimerRef.current = window.setTimeout(
                                () => setConfirmClearCategory(null),
                                3000
                              );
                            }
                          }}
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

  const renderSharedLinksCard = () => (
    <div className={styles.railSection}>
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

      {isSharedLinksOpen && (
        dropLinks.length === 0 ? (
          <p className={styles.sharedLinksEmpty}>
            No active links yet. Use Share link on any item.
          </p>
        ) : (
          <div className={styles.sharedLinksList}>
            {dropLinks.map((dl) => {
              const matchedItem = itemById.get(dl.itemId);
              const title = getDropLinkItemTitle(matchedItem);
              const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
              const downloadsLabel = formatDropDownloadCount(dl.downloadCount);
              const isCopied = copiedDropLinkId === dl.id;
              const isRevoking = revokingDropLinkId === dl.id;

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
                      <span>{downloadsLabel}</span>
                    </div>
                  </div>
                  <div className={styles.sharedLinkActions}>
                    <button
                      type="button"
                      className={styles.sharedLinkActionBtn}
                      aria-label={isCopied ? `Copied link for ${title}` : `Copy link for ${title}`}
                      title={isCopied ? 'Copied' : 'Copy link'}
                      onClick={() => {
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
                      }}
                    >
                      {isCopied ? (
                        <Check size={12} aria-hidden="true" />
                      ) : (
                        <Copy size={12} aria-hidden="true" />
                      )}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.sharedLinkActionBtn} ${styles.sharedLinkRevokeBtn}`}
                      aria-label={`Revoke link for ${title}`}
                      title="Revoke link"
                      disabled={Boolean(revokingDropLinkId)}
                      onClick={() => {
                        setRevokingDropLinkId(dl.id);
                        void onRevokeDropLink(dl.id).finally(() => {
                          setRevokingDropLinkId((curr) => (curr === dl.id ? null : curr));
                        });
                      }}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>{isRevoking ? 'Revoking…' : 'Revoke'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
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
          <div className={styles.railHairline} />
          {renderSharedLinksCard()}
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
        {qrModalOpen ? (
          <div className={styles.mobileModalStack}>
            {renderDeviceCard()}
            <div className={styles.railHairline} />
            {renderStorageCard()}
            <div className={styles.railHairline} />
            {renderSharedLinksCard()}
          </div>
        ) : null}
      </Modal>
    </>
  );
});
