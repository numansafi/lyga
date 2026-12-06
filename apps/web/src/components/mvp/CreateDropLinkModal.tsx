'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Modal } from '@mantine/core';
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Flame,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Shield,
  X,
} from 'lucide-react';
import {
  MAX_DROP_CUSTOM_SECONDS,
  MIN_DROP_CUSTOM_SECONDS,
  type DropLinkExpiry,
  type DropLinkSummary,
  type PlanName,
} from '@/lib/mvp/constants';
import {
  createAlbumDropLink,
  createDropLinkForItem,
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkItemTitle,
  resolveShareUrlForActiveDropLink,
  updateDropLinkExpiryForItem,
} from '@/lib/mvp/drop-client';
import {
  FREE_MAX_ACTIVE_DROP_LINKS,
  isFreeAllowedExpiry,
  MAX_DROP_ALBUM_ITEMS,
  type DropPolicyFailureReason,
} from '@/lib/mvp/drop-policy';
import { formatBytes, type DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import { PLANS } from '@/lib/pricingplan';
import styles from '@/app/app/Workspace.module.css';

type ExpirySelection = DropLinkExpiry | 'custom';
type CustomUnit = 'minutes' | 'hours' | 'days';
type DownloadLimitMode = 'unlimited' | 'burn' | 'custom';

const EXPIRY_OPTIONS: ReadonlyArray<{ key: ExpirySelection; label: string }> = [
  { key: '1h', label: '1h' },
  { key: '24h', label: '24h' },
  { key: '7d', label: '7d' },
  { key: 'never', label: 'Never' },
  { key: 'custom', label: 'Custom' },
];

const CUSTOM_UNITS: ReadonlyArray<{ key: CustomUnit; label: string; seconds: number }> = [
  { key: 'minutes', label: 'minutes', seconds: 60 },
  { key: 'hours', label: 'hours', seconds: 3600 },
  { key: 'days', label: 'days', seconds: 86400 },
];

function computeCustomSeconds(rawValue: string, unit: CustomUnit): number | null {
  const num = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(num) || num < 1) return null;
  const multiplier = CUSTOM_UNITS.find((u) => u.key === unit)?.seconds ?? 3600;
  const total = num * multiplier;
  if (total < MIN_DROP_CUSTOM_SECONDS || total > MAX_DROP_CUSTOM_SECONDS) return null;
  return total;
}

function formatStopWorkingLabel(expiresAtIso: string | null): string {
  if (!expiresAtIso) return 'Stays active until you stop sharing';
  const date = new Date(expiresAtIso);
  if (Number.isNaN(date.getTime())) return '';
  const formatted = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `Stops working ${formatted}`;
}

function defaultAlbumTitle(items: readonly DecryptedFeedItem[]): string {
  const shortDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(new Date());
  const allMedia = items.length > 0 && items.every((it) => it.raw.kind === 'media');
  const noun = allMedia ? 'photos & videos' : 'items';
  return `${items.length} ${noun} · ${shortDate}`;
}

function splitShareUrl(url: string): { base: string; fragment: string | null } {
  const hashIdx = url.indexOf('#');
  if (hashIdx === -1) return { base: url, fragment: null };
  return {
    base: url.slice(0, hashIdx).replace(/^https?:\/\//, ''),
    fragment: url.slice(hashIdx),
  };
}

export interface CreateDropLinkModalProps {
  opened: boolean;
  plan?: PlanName;
  item: DecryptedFeedItem | null;
  albumItems?: DecryptedFeedItem[] | null;
  activeDropLinks: DropLinkSummary[];
  allActiveDropLinks?: DropLinkSummary[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  onClose: () => void;
  onCreated: (dropLink: DropLinkSummary, shareUrl: string) => void;
  onUpdated?: (dropLink: DropLinkSummary) => void;
  onRevoke: (dropLinkId: string) => Promise<void>;
  onRequirePro: (proReason?: DropPolicyFailureReason) => void;
}

export function CreateDropLinkModal({
  opened,
  plan = 'pro',
  item,
  albumItems = null,
  activeDropLinks,
  allActiveDropLinks,
  cryptoKey,
  hkdfKey,
  onClose,
  onCreated,
  onUpdated,
  onRevoke,
  onRequirePro,
}: CreateDropLinkModalProps) {
  const isPro = plan === 'pro';
  const isAlbumMode = Array.isArray(albumItems) && albumItems.length >= 2;
  const defaultExpiry: ExpirySelection = isPro ? '7d' : '24h';

  const [expiry, setExpiry] = useState<ExpirySelection | null>(defaultExpiry);
  const [customValue, setCustomValue] = useState('3');
  const [customUnit, setCustomUnit] = useState<CustomUnit>('hours');
  const [albumTitle, setAlbumTitle] = useState('');
  const [securityOpen, setSecurityOpen] = useState(false);
  const [limitMode, setLimitMode] = useState<DownloadLimitMode>('unlimited');
  const [customDownloadCap, setCustomDownloadCap] = useState('5');
  const [passcodeEnabled, setPasscodeEnabled] = useState(false);
  const [passcodeValue, setPasscodeValue] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [copiedPasscode, setCopiedPasscode] = useState(false);
  const [creating, setCreating] = useState(false);
  const [updatingExpiry, setUpdatingExpiry] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [generatedLink, setGeneratedLink] = useState<DropLinkSummary | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedHasPasscode, setGeneratedHasPasscode] = useState(false);
  const [copiedMain, setCopiedMain] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string | null>>({});
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const rowCopyTimerRef = useRef<number | null>(null);

  const itemId = item?.raw.id ?? null;
  const albumKey = isAlbumMode ? albumItems.map((it) => it.raw.id).join(',') : '';
  const primaryActiveLink = isAlbumMode ? generatedLink : (activeDropLinks[0] ?? null);
  const extraActiveLinks = isAlbumMode ? [] : activeDropLinks.slice(1);
  const activeWorkspaceCount = allActiveDropLinks?.length ?? activeDropLinks.length;
  const existingFreeActiveLink =
    !isPro && !primaryActiveLink && activeWorkspaceCount >= FREE_MAX_ACTIVE_DROP_LINKS
      ? (allActiveDropLinks?.[0] ?? null)
      : null;

  useEffect(() => {
    setExpiry(primaryActiveLink ? (primaryActiveLink.expiresAt ? null : 'never') : defaultExpiry);
    setCustomValue('3');
    setCustomUnit('hours');
    setAlbumTitle(isAlbumMode && albumItems ? defaultAlbumTitle(albumItems) : '');
    setSecurityOpen(false);
    setLimitMode('unlimited');
    setCustomDownloadCap('5');
    setPasscodeEnabled(false);
    setPasscodeValue('');
    setShowPasscode(false);
    setCopiedPasscode(false);
    setCreating(false);
    setUpdatingExpiry(false);
    setProgressPct(null);
    setGeneratedLink(null);
    setGeneratedUrl(null);
    setGeneratedHasPasscode(false);
    setCopiedMain(false);
    setStatusMsg(null);
    setErrorMsg(null);
    setCopiedLinkId(null);
    setRevokingId(null);
    // Reset cleanly when opening or switching item/album selection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, itemId, albumKey, defaultExpiry]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!opened || isAlbumMode || !item || activeDropLinks.length === 0) {
      setResolvedUrls({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      activeDropLinks.map(async (dl) => {
        const url = await resolveShareUrlForActiveDropLink({
          dropLink: dl,
          item,
          hkdfKey,
        }).catch(() => null);
        return [dl.id, url] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setResolvedUrls((prev) => {
        const next: Record<string, string | null> = {};
        for (const [id, url] of entries) {
          next[id] = url ?? prev[id] ?? null;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [opened, isAlbumMode, item, activeDropLinks, hkdfKey]);

  const copyTextSafe = async (value: string): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return false;
    }
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  };

  const flashMainCopied = () => {
    setCopiedMain(true);
    setStatusMsg('Link copied');
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMain(false);
      setStatusMsg(null);
    }, 1800);
  };

  const validatedCustomSeconds = useMemo(
    () => (expiry === 'custom' ? computeCustomSeconds(customValue, customUnit) : undefined),
    [expiry, customValue, customUnit]
  );

  const validatedMaxDownloads = useMemo((): number | null => {
    if (limitMode === 'unlimited') return null;
    if (limitMode === 'burn') return 1;
    const parsed = Number.parseInt(customDownloadCap, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10_000) return null;
    return parsed;
  }, [limitMode, customDownloadCap]);

  const previewStopHint = useMemo(() => {
    if (primaryActiveLink && expiry !== 'custom') {
      return formatStopWorkingLabel(primaryActiveLink.expiresAt);
    }
    if (expiry === 'never') return formatStopWorkingLabel(null);
    if (expiry === 'custom') {
      if (validatedCustomSeconds == null) {
        return 'Choose between 1 minute and 365 days';
      }
      return formatStopWorkingLabel(new Date(Date.now() + validatedCustomSeconds * 1000).toISOString());
    }
    const presetMs =
      expiry === '1h' ? 3600_000 : expiry === '24h' ? 86400_000 : 7 * 86400_000;
    return formatStopWorkingLabel(new Date(Date.now() + presetMs).toISOString());
  }, [primaryActiveLink, expiry, validatedCustomSeconds]);

  const applyExpiryUpdate = async (
    link: DropLinkSummary,
    nextExpiry: ExpirySelection,
    customSeconds?: number
  ) => {
    if (updatingExpiry || creating) return;
    if (nextExpiry === 'custom' && customSeconds == null) {
      setErrorMsg('Enter a duration between 1 minute and 365 days.');
      return;
    }
    setUpdatingExpiry(true);
    setErrorMsg(null);
    try {
      const res = await updateDropLinkExpiryForItem({
        dropLinkId: link.id,
        expiry: nextExpiry,
        customSeconds,
      });
      if (!res.ok) {
        if (res.code === 'pro_required') {
          onClose();
          onRequirePro(res.proReason ?? 'free_expiry_cap');
          return;
        }
        setErrorMsg(res.error);
        return;
      }
      if (generatedLink?.id === res.dropLink.id) {
        setGeneratedLink(res.dropLink);
      }
      onUpdated?.(res.dropLink);
      setStatusMsg('Expiration updated');
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setStatusMsg(null), 1800);
    } catch {
      setErrorMsg('Unable to update link expiration.');
    } finally {
      setUpdatingExpiry(false);
    }
  };

  const handleSelectExpiry = (next: ExpirySelection) => {
    if (!isPro && (next === '7d' || next === 'never')) {
      onClose();
      onRequirePro('free_expiry_cap');
      return;
    }
    setExpiry(next);
    setErrorMsg(null);
    if (primaryActiveLink && next !== 'custom') {
      void applyExpiryUpdate(primaryActiveLink, next);
    }
  };

  const handleSelectLimitMode = (mode: DownloadLimitMode) => {
    if (!isPro && mode !== 'unlimited') {
      onClose();
      onRequirePro('free_burn');
      return;
    }
    setLimitMode(mode);
    setErrorMsg(null);
  };

  const handleTogglePasscode = () => {
    if (!isPro) {
      onClose();
      onRequirePro('free_passcode');
      return;
    }
    setPasscodeEnabled((curr) => !curr);
    setErrorMsg(null);
  };

  const totalSizeBytes = useMemo(() => {
    if (isAlbumMode && albumItems) {
      return albumItems.reduce(
        (sum, it) =>
          sum +
          (it.raw.kind === 'media' || it.raw.kind === 'file'
            ? (it.meta.sizeBytes ?? it.raw.size_bytes ?? 0)
            : 0),
        0
      );
    }
    return item?.meta.sizeBytes ?? item?.raw.size_bytes ?? 0;
  }, [isAlbumMode, albumItems, item]);

  const handleCreate = async () => {
    if (creating) return;
    if (!isAlbumMode && !item) return;
    if (isAlbumMode && (!albumItems || albumItems.length < 2)) return;
    if (!cryptoKey) {
      setErrorMsg('Workspace encryption key is unavailable on this browser.');
      return;
    }
    if (isAlbumMode && albumItems && albumItems.length > MAX_DROP_ALBUM_ITEMS) {
      setErrorMsg(`Albums support up to ${MAX_DROP_ALBUM_ITEMS} items per link.`);
      return;
    }
    if (expiry === 'custom' && validatedCustomSeconds == null) {
      setErrorMsg('Enter a duration between 1 minute and 365 days.');
      return;
    }
    if (
      !isPro &&
      expiry === 'custom' &&
      validatedCustomSeconds != null &&
      !isFreeAllowedExpiry({ customSeconds: validatedCustomSeconds })
    ) {
      onClose();
      onRequirePro('free_expiry_cap');
      return;
    }
    if (limitMode === 'custom' && validatedMaxDownloads == null) {
      setErrorMsg('Enter a download limit between 1 and 10,000.');
      return;
    }
    if (passcodeEnabled && passcodeValue.trim().length < 1) {
      setErrorMsg('Enter a passcode or turn off passcode lock.');
      return;
    }
    if (!isPro && existingFreeActiveLink) {
      onClose();
      onRequirePro('free_active_limit');
      return;
    }
    if (!isPro && (item?.raw.kind === 'media' || item?.raw.kind === 'file') && totalSizeBytes > PLANS.free.maxFileBytes) {
      onClose();
      onRequirePro('free_size_cap');
      return;
    }

    setCreating(true);
    setProgressPct(null);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const cleanPasscode = passcodeEnabled ? passcodeValue.trim() : null;
      const res = isAlbumMode && albumItems
        ? await createAlbumDropLink({
            items: albumItems,
            title: albumTitle.trim() || defaultAlbumTitle(albumItems),
            cryptoKey,
            hkdfKey,
            expiry: expiry ?? defaultExpiry,
            customSeconds: validatedCustomSeconds ?? undefined,
            maxDownloads: validatedMaxDownloads,
            passcode: cleanPasscode,
            onProgress: (pct) => setProgressPct(pct),
          })
        : await createDropLinkForItem({
            item: item!,
            cryptoKey,
            hkdfKey,
            expiry: expiry ?? defaultExpiry,
            customSeconds: validatedCustomSeconds ?? undefined,
            maxDownloads: validatedMaxDownloads,
            passcode: cleanPasscode,
            onProgress: (pct) => setProgressPct(pct),
          });

      if (!res.ok) {
        if (res.code === 'pro_required') {
          onClose();
          onRequirePro(res.proReason);
          return;
        }
        setErrorMsg(res.error);
        return;
      }

      setGeneratedLink(res.dropLink);
      setGeneratedUrl(res.shareUrl);
      setGeneratedHasPasscode(Boolean(cleanPasscode));
      setResolvedUrls((prev) => ({ ...prev, [res.dropLink.id]: res.shareUrl }));
      onCreated(res.dropLink, res.shareUrl);

      const copied = await copyTextSafe(res.shareUrl);
      if (copied) {
        flashMainCopied();
      } else {
        setStatusMsg('Link created — copy it below');
      }
    } catch {
      setErrorMsg('Unable to create encrypted link.');
    } finally {
      setCreating(false);
      setProgressPct(null);
    }
  };

  const activeShareUrl = primaryActiveLink
    ? resolvedUrls[primaryActiveLink.id] ?? generatedUrl
    : generatedUrl;

  const handleCopyPrimary = async () => {
    if (!activeShareUrl) return;
    const copied = await copyTextSafe(activeShareUrl);
    if (copied) {
      flashMainCopied();
    } else {
      setErrorMsg('Clipboard access is unavailable — copy the link manually.');
    }
  };

  const handleCopyPasscode = async () => {
    const clean = passcodeValue.trim();
    if (!clean) return;
    const copied = await copyTextSafe(clean);
    if (copied) {
      setCopiedPasscode(true);
      window.setTimeout(() => setCopiedPasscode(false), 1600);
    }
  };

  const handleCopyExtraLink = async (dl: DropLinkSummary) => {
    if (!item) return;
    const cached = resolvedUrls[dl.id];
    const url =
      typeof cached === 'string'
        ? cached
        : await resolveShareUrlForActiveDropLink({ dropLink: dl, item, hkdfKey }).catch(() => null);
    if (!url) {
      setResolvedUrls((prev) => ({ ...prev, [dl.id]: null }));
      return;
    }
    const copied = await copyTextSafe(url);
    if (copied) {
      setCopiedLinkId(dl.id);
      setStatusMsg('Link copied');
      if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
      rowCopyTimerRef.current = window.setTimeout(() => setCopiedLinkId(null), 1600);
    }
  };

  const handleRevoke = async (dropLinkId: string) => {
    if (revokingId) return;
    setRevokingId(dropLinkId);
    setErrorMsg(null);
    try {
      await onRevoke(dropLinkId);
      if (primaryActiveLink?.id === dropLinkId) {
        setGeneratedLink(null);
        setGeneratedUrl(null);
        setExpiry(defaultExpiry);
      }
    } finally {
      setRevokingId(null);
    }
  };

  const displayTitle = isAlbumMode && albumItems
    ? (albumTitle.trim() || `${albumItems.length} items album`)
    : getDropLinkItemTitle(item ?? undefined);
  const isImage =
    !isAlbumMode &&
    (item?.raw.kind === 'media' || Boolean(item?.meta.mimeType?.startsWith('image/')));
  const isFile = isAlbumMode || item?.raw.kind === 'media' || item?.raw.kind === 'file';
  const ctaLabel =
    creating && progressPct !== null
      ? `Encrypting… ${progressPct}%`
      : creating
        ? 'Creating link…'
        : isAlbumMode
          ? 'Create & copy album link'
          : 'Create & copy link';
  const splitUrl = activeShareUrl ? splitShareUrl(activeShareUrl) : null;
  const primaryUnavailableOnDevice =
    primaryActiveLink !== null && resolvedUrls[primaryActiveLink.id] === null && !generatedUrl;
  const isBusy = creating || updatingExpiry || Boolean(revokingId);
  const hasActiveSecurityTweaks = limitMode !== 'unlimited' || passcodeEnabled;

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!creating) onClose();
      }}
      closeOnEscape={!creating}
      closeOnClickOutside={!creating}
      withCloseButton={false}
      aria-labelledby="share-link-modal-title"
      centered
      classNames={{
        content: styles.shareModalContent,
        body: styles.shareModalBody,
      }}
    >
      <div className={styles.shareModalRoot}>
        <h2 id="share-link-modal-title" className={styles.srOnly}>
          {isAlbumMode ? 'Share encrypted album link' : 'Share link'}
        </h2>

        {/* Header: File/item/album subject + Encrypted pill + Close */}
        <div className={styles.shareModalHeader}>
          <div className={styles.shareModalSubject}>
            <div className={styles.shareModalIconBox} aria-hidden="true">
              {isAlbumMode ? (
                <FolderOpen size={17} />
              ) : isImage ? (
                <ImageIcon size={17} />
              ) : (
                <FileText size={17} />
              )}
            </div>
            <div className={styles.shareModalSubjectText}>
              <div className={styles.shareModalItemTitle}>{displayTitle}</div>
              <div className={styles.shareModalItemSub}>
                {isAlbumMode && albumItems
                  ? `${albumItems.length} items${totalSizeBytes > 0 ? ` · ${formatBytes(totalSizeBytes)}` : ''}`
                  : isFile && totalSizeBytes > 0
                    ? formatBytes(totalSizeBytes)
                    : 'Note'}
              </div>
            </div>
          </div>

          <div className={styles.shareModalHeaderRight}>
            <span className={styles.shareEncryptedPill}>
              <Lock size={11} aria-hidden="true" />
              <span>Encrypted</span>
            </span>
            <button
              type="button"
              className={styles.shareModalCloseBtn}
              aria-label="Close modal"
              disabled={creating}
              onClick={onClose}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className={styles.shareModalInner}>
          {/* Starter Free already has 1 active link on another item */}
          {existingFreeActiveLink ? (
            <div className={styles.shareFreeLimitBox}>
              <p className={styles.shareFreeLimitTitle}>
                Free includes 1 active 24h Drop Link
              </p>
              <p className={styles.shareFreeLimitCopy}>
                Stop sharing your current link to create a new one, or upgrade to Lyga Pro for
                unlimited links, albums, and burn-after-download.
              </p>
              <div className={styles.shareFreeLimitActions}>
                <button
                  type="button"
                  disabled={Boolean(revokingId)}
                  onClick={() => void handleRevoke(existingFreeActiveLink.id)}
                  className={styles.shareSecondaryActionBtn}
                >
                  {revokingId === existingFreeActiveLink.id
                    ? 'Stopping…'
                    : 'Stop existing link'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequirePro('free_active_limit');
                  }}
                  className={styles.sharePrimaryBtn}
                >
                  Upgrade to Pro
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Album title input before creation */}
              {isAlbumMode && !primaryActiveLink && !generatedUrl && (
                <div className={styles.shareFieldGroup}>
                  <label htmlFor="share-album-title-input" className={styles.shareExpiryLabel}>
                    Album title
                  </label>
                  <input
                    id="share-album-title-input"
                    type="text"
                    maxLength={120}
                    value={albumTitle}
                    disabled={isBusy}
                    onChange={(e) => setAlbumTitle(e.currentTarget.value)}
                    placeholder="Album title…"
                    className={styles.shareTextInput}
                  />
                </div>
              )}

              {/* Time limit selector */}
              <div className={styles.shareExpirySection}>
                <div className={styles.shareExpiryRow}>
                  <span className={styles.shareExpiryLabel}>Link expires after</span>
                  <div
                    className={styles.shareSegmentedTrack}
                    role="group"
                    aria-label="Link expires after"
                  >
                    {EXPIRY_OPTIONS.map((opt) => {
                      const proGated = !isPro && (opt.key === '7d' || opt.key === 'never');
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={expiry === opt.key}
                          disabled={isBusy}
                          className={`${styles.shareSegmentedBtn} ${
                            expiry === opt.key ? styles.shareSegmentedBtnActive : ''
                          }`}
                          onClick={() => handleSelectExpiry(opt.key)}
                        >
                          <span>{opt.label}</span>
                          {proGated && (
                            <span className={styles.shareProBadge} aria-hidden="true">
                              Pro
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {expiry === 'custom' && (
                  <div className={styles.shareCustomRow}>
                    <span className={styles.shareCustomLabel}>Valid for</span>
                    <div className={styles.shareCustomControls}>
                      <input
                        type="number"
                        min={1}
                        max={Math.floor(
                          MAX_DROP_CUSTOM_SECONDS /
                            (CUSTOM_UNITS.find((u) => u.key === customUnit)?.seconds ?? 3600)
                        )}
                        inputMode="numeric"
                        aria-label="Custom expiration duration"
                        value={customValue}
                        disabled={isBusy}
                        onChange={(e) => {
                          setCustomValue(e.currentTarget.value);
                          setErrorMsg(null);
                        }}
                        className={styles.shareCustomNumber}
                      />
                      <Menu position="bottom-end" withinPortal shadow="md">
                        <Menu.Target>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label="Custom expiration unit"
                            className={styles.shareUnitTrigger}
                          >
                            <span>{customUnit}</span>
                            <ChevronDown size={13} aria-hidden="true" />
                          </button>
                        </Menu.Target>
                        <Menu.Dropdown className={styles.shareUnitMenu}>
                          {CUSTOM_UNITS.map((unit) => {
                            const active = customUnit === unit.key;
                            return (
                              <Menu.Item
                                key={unit.key}
                                className={`${styles.shareUnitItem} ${
                                  active ? styles.shareUnitItemActive : ''
                                }`}
                                onClick={() => {
                                  setCustomUnit(unit.key);
                                  setErrorMsg(null);
                                }}
                                rightSection={active ? <Check size={13} aria-hidden="true" /> : null}
                              >
                                {unit.label}
                              </Menu.Item>
                            );
                          })}
                        </Menu.Dropdown>
                      </Menu>
                      {primaryActiveLink && (
                        <button
                          type="button"
                          disabled={isBusy || validatedCustomSeconds == null}
                          onClick={() =>
                            void applyExpiryUpdate(
                              primaryActiveLink,
                              'custom',
                              validatedCustomSeconds ?? undefined
                            )
                          }
                          className={styles.shareApplyBtn}
                        >
                          Apply
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className={styles.shareExpiryHint}>
                  {!isPro ? `${previewStopHint} · Free 24h max` : previewStopHint}
                </div>
              </div>

              {/* Collapsible Security options (Burn after download & Passcode lock) */}
              {!primaryActiveLink && !generatedUrl && (
                <div className={styles.shareSecuritySection}>
                  <button
                    type="button"
                    aria-expanded={securityOpen}
                    disabled={isBusy}
                    onClick={() => setSecurityOpen((o) => !o)}
                    className={styles.shareSecurityToggle}
                  >
                    <span className={styles.shareSecurityToggleLeft}>
                      <Shield size={13} aria-hidden="true" />
                      <span>Security options</span>
                      {!isPro && (
                        <span className={styles.shareProBadge}>Pro</span>
                      )}
                      {isPro && hasActiveSecurityTweaks && (
                        <span className={styles.shareSecurityActiveDot} aria-hidden="true" />
                      )}
                    </span>
                    <ChevronDown
                      size={14}
                      aria-hidden="true"
                      className={securityOpen ? styles.shareChevronOpen : undefined}
                    />
                  </button>

                  {securityOpen && (
                    <div className={styles.shareSecurityPanel}>
                      {/* Download cap */}
                      <div className={styles.shareSecurityRow}>
                        <span className={styles.shareCustomLabel}>Download limit</span>
                        <div
                          className={styles.shareSegmentedTrack}
                          role="group"
                          aria-label="Download limit"
                        >
                          <button
                            type="button"
                            aria-pressed={limitMode === 'unlimited'}
                            disabled={isBusy}
                            className={`${styles.shareSegmentedBtn} ${
                              limitMode === 'unlimited' ? styles.shareSegmentedBtnActive : ''
                            }`}
                            onClick={() => handleSelectLimitMode('unlimited')}
                          >
                            Unlimited
                          </button>
                          <button
                            type="button"
                            aria-pressed={limitMode === 'burn'}
                            disabled={isBusy}
                            className={`${styles.shareSegmentedBtn} ${
                              limitMode === 'burn' ? styles.shareSegmentedBtnActive : ''
                            }`}
                            onClick={() => handleSelectLimitMode('burn')}
                          >
                            <Flame size={11} aria-hidden="true" />
                            <span>Burn after 1</span>
                          </button>
                          <button
                            type="button"
                            aria-pressed={limitMode === 'custom'}
                            disabled={isBusy}
                            className={`${styles.shareSegmentedBtn} ${
                              limitMode === 'custom' ? styles.shareSegmentedBtnActive : ''
                            }`}
                            onClick={() => handleSelectLimitMode('custom')}
                          >
                            Cap
                          </button>
                        </div>
                      </div>

                      {limitMode === 'custom' && (
                        <div className={styles.shareCustomRow}>
                          <label
                            htmlFor="share-custom-download-cap"
                            className={styles.shareCustomLabel}
                          >
                            Max downloads
                          </label>
                          <input
                            id="share-custom-download-cap"
                            type="number"
                            min={1}
                            max={10000}
                            inputMode="numeric"
                            aria-label="Maximum download count"
                            value={customDownloadCap}
                            disabled={isBusy}
                            onChange={(e) => {
                              setCustomDownloadCap(e.currentTarget.value);
                              setErrorMsg(null);
                            }}
                            className={styles.shareCustomNumber}
                          />
                        </div>
                      )}

                      {/* Passcode lock */}
                      <div className={styles.shareSecurityRow}>
                        <span className={styles.shareCustomLabel}>Passcode lock</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={passcodeEnabled}
                          aria-label="Require passcode to unlock link"
                          disabled={isBusy}
                          onClick={handleTogglePasscode}
                          className={`${styles.shareSwitchBtn} ${
                            passcodeEnabled ? styles.shareSwitchBtnOn : ''
                          }`}
                        >
                          <span className={styles.shareSwitchThumb} />
                        </button>
                      </div>

                      {passcodeEnabled && (
                        <div className={styles.sharePasscodeWrap}>
                          <div className={styles.sharePasscodeRow}>
                            <input
                              type={showPasscode ? 'text' : 'password'}
                              value={passcodeValue}
                              disabled={isBusy}
                              autoComplete="new-password"
                              data-ph-no-capture="true"
                              aria-label="Drop link passcode"
                              placeholder="Enter passcode…"
                              onChange={(e) => {
                                setPasscodeValue(e.currentTarget.value);
                                setErrorMsg(null);
                              }}
                              className={`${styles.sharePasscodeInput} ph-no-capture`}
                            />
                            <button
                              type="button"
                              aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                              onClick={() => setShowPasscode((v) => !v)}
                              className={styles.sharePasscodeIconBtn}
                            >
                              {showPasscode ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                            </button>
                            <button
                              type="button"
                              disabled={!passcodeValue.trim()}
                              onClick={() => void handleCopyPasscode()}
                              className={styles.sharePasscodeCopyBtn}
                            >
                              {copiedPasscode ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <span className={styles.shareExpiryHint}>
                            Needs both the link and this passcode to decrypt. Neither leaves your
                            browser.
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {creating && progressPct !== null && (
                <div className={styles.dropProgressWrap} aria-live="polite">
                  <div className={styles.dropProgressTrack}>
                    <div
                      className={styles.dropProgressFill}
                      style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                    />
                  </div>
                </div>
              )}

              {errorMsg && (
                <p className={styles.securityInlineError} role="alert">
                  {errorMsg}
                </p>
              )}

              {/* Primary State: Create vs Link ready */}
              {!primaryActiveLink && !generatedUrl ? (
                <button
                  type="button"
                  className={styles.sharePrimaryBtn}
                  disabled={creating || (!isAlbumMode && !item) || !cryptoKey}
                  onClick={() => void handleCreate()}
                >
                  {ctaLabel}
                </button>
              ) : (
                <div className={styles.shareReadySection}>
                  {splitUrl ? (
                    <div className={styles.shareUrlBar}>
                      <div
                        className={styles.shareUrlText}
                        title={activeShareUrl ?? undefined}
                        aria-label="Shareable encrypted link"
                      >
                        <span className={styles.shareUrlBase}>{splitUrl.base}</span>
                        {splitUrl.fragment && (
                          <span className={styles.shareUrlFragment}>{splitUrl.fragment}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className={styles.shareCopyBtn}
                        onClick={() => void handleCopyPrimary()}
                      >
                        {copiedMain ? 'Copied ✓' : 'Copy link'}
                      </button>
                    </div>
                  ) : primaryUnavailableOnDevice ? (
                    <div className={styles.shareUnavailableNote}>
                      Created on another device — encryption key is only stored there.
                    </div>
                  ) : null}

                  {(primaryActiveLink?.hasPasscode || generatedHasPasscode) && (
                    <div className={styles.sharePasscodeReminder}>
                      <Lock size={12} aria-hidden="true" />
                      <span>Passcode protected — share the passcode separately.</span>
                      {passcodeValue.trim() && (
                        <button
                          type="button"
                          onClick={() => void handleCopyPasscode()}
                          className={styles.shareInlineCopyPassBtn}
                        >
                          {copiedPasscode ? 'Copied' : 'Copy passcode'}
                        </button>
                      )}
                    </div>
                  )}

                  {primaryActiveLink && (
                    <div className={styles.shareReadyFooter}>
                      <span className={styles.shareReadyStats}>
                        {formatDropDownloadCount(
                          primaryActiveLink.downloadCount,
                          primaryActiveLink.maxDownloads
                        )}
                        {statusMsg ? ` · ${statusMsg}` : ''}
                      </span>
                      <button
                        type="button"
                        aria-label={`Revoke link for ${displayTitle}`}
                        disabled={isBusy}
                        onClick={() => void handleRevoke(primaryActiveLink.id)}
                        className={styles.shareStopBtn}
                      >
                        {revokingId === primaryActiveLink.id ? 'Stopping…' : 'Stop sharing'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Extra active links (only if > 1 exist on single item) */}
              {extraActiveLinks.length > 0 && (
                <div className={styles.dropActiveSection}>
                  <div className={styles.shareExpiryHint}>
                    Other active links ({extraActiveLinks.length})
                  </div>
                  <div className={styles.dropActiveList}>
                    {extraActiveLinks.map((dl) => {
                      const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
                      const isUnavailable = resolvedUrls[dl.id] === null;
                      const isCopiedRow = copiedLinkId === dl.id;
                      const isRevokingRow = revokingId === dl.id;
                      return (
                        <div key={dl.id} className={styles.dropActiveRow}>
                          <div className={styles.dropActiveMeta}>
                            <span className={styles.dropActiveExpiry}>
                              {expiryInfo.label}
                              {dl.hasPasscode ? ' · Passcode' : ''}
                            </span>
                            <span className={styles.dropActiveDownloads}>
                              {formatDropDownloadCount(dl.downloadCount, dl.maxDownloads)}
                            </span>
                          </div>
                          <div className={styles.dropActiveActions}>
                            <button
                              type="button"
                              className={styles.dropRowActionBtn}
                              disabled={isUnavailable || isRevokingRow}
                              onClick={() => void handleCopyExtraLink(dl)}
                            >
                              {isCopiedRow ? (
                                <Check size={12} aria-hidden="true" />
                              ) : (
                                <Copy size={12} aria-hidden="true" />
                              )}
                              <span>{isCopiedRow ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              className={`${styles.dropRowActionBtn} ${styles.dropRowRevokeBtn}`}
                              disabled={isRevokingRow}
                              onClick={() => void handleRevoke(dl.id)}
                            >
                              {isRevokingRow ? 'Stopping…' : 'Stop'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
