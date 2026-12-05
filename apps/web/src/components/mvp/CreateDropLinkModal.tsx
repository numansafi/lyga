'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Modal } from '@mantine/core';
import { Check, ChevronDown, Copy, FileText, Image as ImageIcon, Lock, X } from 'lucide-react';
import {
  MAX_DROP_CUSTOM_SECONDS,
  MIN_DROP_CUSTOM_SECONDS,
  type DropLinkExpiry,
  type DropLinkSummary,
} from '@/lib/mvp/constants';
import {
  createDropLinkForItem,
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkItemTitle,
  resolveShareUrlForActiveDropLink,
  updateDropLinkExpiryForItem,
} from '@/lib/mvp/drop-client';
import { formatBytes, type DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

type ExpirySelection = DropLinkExpiry | 'custom';
type CustomUnit = 'minutes' | 'hours' | 'days';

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
  item: DecryptedFeedItem | null;
  activeDropLinks: DropLinkSummary[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  onClose: () => void;
  onCreated: (dropLink: DropLinkSummary, shareUrl: string) => void;
  onUpdated?: (dropLink: DropLinkSummary) => void;
  onRevoke: (dropLinkId: string) => Promise<void>;
  onRequirePro: () => void;
}

export function CreateDropLinkModal({
  opened,
  item,
  activeDropLinks,
  cryptoKey,
  hkdfKey,
  onClose,
  onCreated,
  onUpdated,
  onRevoke,
  onRequirePro,
}: CreateDropLinkModalProps) {
  const [expiry, setExpiry] = useState<ExpirySelection | null>('7d');
  const [customValue, setCustomValue] = useState('3');
  const [customUnit, setCustomUnit] = useState<CustomUnit>('hours');
  const [creating, setCreating] = useState(false);
  const [updatingExpiry, setUpdatingExpiry] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copiedMain, setCopiedMain] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string | null>>({});
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const rowCopyTimerRef = useRef<number | null>(null);

  const itemId = item?.raw.id ?? null;
  const primaryActiveLink = activeDropLinks[0] ?? null;
  const extraActiveLinks = activeDropLinks.slice(1);

  useEffect(() => {
    setExpiry(primaryActiveLink ? (primaryActiveLink.expiresAt ? null : 'never') : '7d');
    setCustomValue('3');
    setCustomUnit('hours');
    setCreating(false);
    setUpdatingExpiry(false);
    setProgressPct(null);
    setGeneratedUrl(null);
    setCopiedMain(false);
    setStatusMsg(null);
    setErrorMsg(null);
    setCopiedLinkId(null);
    setRevokingId(null);
    // Reset cleanly when opening or switching item; ignore live activeDropLinks ticks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, itemId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!opened || !item || activeDropLinks.length === 0) {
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
  }, [opened, item, activeDropLinks, hkdfKey]);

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
          onRequirePro();
          return;
        }
        setErrorMsg(res.error);
        return;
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
    setExpiry(next);
    setErrorMsg(null);
    if (primaryActiveLink && next !== 'custom') {
      void applyExpiryUpdate(primaryActiveLink, next);
    }
  };

  const handleCreate = async () => {
    if (creating || !item) return;
    if (!cryptoKey) {
      setErrorMsg('Workspace encryption key is unavailable on this browser.');
      return;
    }
    if (expiry === 'custom' && validatedCustomSeconds == null) {
      setErrorMsg('Enter a duration between 1 minute and 365 days.');
      return;
    }

    setCreating(true);
    setProgressPct(null);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await createDropLinkForItem({
        item,
        cryptoKey,
        hkdfKey,
        expiry: expiry ?? '7d',
        customSeconds: validatedCustomSeconds ?? undefined,
        onProgress: (pct) => setProgressPct(pct),
      });

      if (!res.ok) {
        if (res.code === 'pro_required') {
          onClose();
          onRequirePro();
          return;
        }
        setErrorMsg(res.error);
        return;
      }

      setGeneratedUrl(res.shareUrl);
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
        setGeneratedUrl(null);
        setExpiry('7d');
      }
    } finally {
      setRevokingId(null);
    }
  };

  const displayTitle = getDropLinkItemTitle(item ?? undefined);
  const isImage =
    item?.raw.kind === 'media' || Boolean(item?.meta.mimeType?.startsWith('image/'));
  const isFile = item?.raw.kind === 'media' || item?.raw.kind === 'file';
  const sizeBytes = item?.meta.sizeBytes ?? item?.raw.size_bytes ?? 0;
  const ctaLabel =
    creating && progressPct !== null
      ? `Encrypting… ${progressPct}%`
      : creating
        ? 'Creating link…'
        : 'Create & copy link';
  const splitUrl = activeShareUrl ? splitShareUrl(activeShareUrl) : null;
  const primaryUnavailableOnDevice =
    primaryActiveLink !== null && resolvedUrls[primaryActiveLink.id] === null && !generatedUrl;
  const isBusy = creating || updatingExpiry || Boolean(revokingId);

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
          Share link
        </h2>

        {/* Header: File/item as subject + Encrypted pill + Close */}
        <div className={styles.shareModalHeader}>
          <div className={styles.shareModalSubject}>
            <div className={styles.shareModalIconBox} aria-hidden="true">
              {isImage ? <ImageIcon size={17} /> : <FileText size={17} />}
            </div>
            <div className={styles.shareModalSubjectText}>
              <div className={styles.shareModalItemTitle}>{displayTitle}</div>
              <div className={styles.shareModalItemSub}>
                {isFile && sizeBytes > 0 ? formatBytes(sizeBytes) : 'Note'}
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
          {/* Time limit selector */}
          <div className={styles.shareExpirySection}>
            <div className={styles.shareExpiryRow}>
              <span className={styles.shareExpiryLabel}>Link expires after</span>
              <div
                className={styles.shareSegmentedTrack}
                role="group"
                aria-label="Link expires after"
              >
                {EXPIRY_OPTIONS.map((opt) => (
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
                    {opt.label}
                  </button>
                ))}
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

            <div className={styles.shareExpiryHint}>{previewStopHint}</div>
          </div>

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
              disabled={creating || !item || !cryptoKey}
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

              {primaryActiveLink && (
                <div className={styles.shareReadyFooter}>
                  <span className={styles.shareReadyStats}>
                    {formatDropDownloadCount(primaryActiveLink.downloadCount)}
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

          {/* Extra active links (only if > 1 exist) */}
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
                        <span className={styles.dropActiveExpiry}>{expiryInfo.label}</span>
                        <span className={styles.dropActiveDownloads}>
                          {formatDropDownloadCount(dl.downloadCount)}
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
        </div>
      </div>
    </Modal>
  );
}
