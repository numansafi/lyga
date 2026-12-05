'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { Check, Copy, Link2, Lock, Trash2 } from 'lucide-react';
import type { DropLinkExpiry, DropLinkSummary } from '@/lib/mvp/constants';
import {
  createDropLinkForItem,
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkItemTitle,
  resolveShareUrlForActiveDropLink,
} from '@/lib/mvp/drop-client';
import { formatBytes, type DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

const DARK_MODAL_CLASSNAMES = {
  content: styles.darkModalContent,
  header: styles.darkModalHeader,
  title: styles.darkModalTitle,
  close: styles.darkModalClose,
  body: styles.darkModalBody,
};

const EXPIRY_OPTIONS: ReadonlyArray<{ key: DropLinkExpiry; label: string }> = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: 'never', label: 'Never' },
];

export interface CreateDropLinkModalProps {
  opened: boolean;
  item: DecryptedFeedItem | null;
  activeDropLinks: DropLinkSummary[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  onClose: () => void;
  onCreated: (dropLink: DropLinkSummary, shareUrl: string) => void;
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
  onRevoke,
  onRequirePro,
}: CreateDropLinkModalProps) {
  const [expiry, setExpiry] = useState<DropLinkExpiry>('7d');
  const [creating, setCreating] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string | null>>({});
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const rowCopyTimerRef = useRef<number | null>(null);

  const itemId = item?.raw.id ?? null;

  useEffect(() => {
    setExpiry('7d');
    setCreating(false);
    setProgressPct(null);
    setGeneratedUrl(null);
    setStatusMsg(null);
    setErrorMsg(null);
    setCopiedLinkId(null);
    setRevokingId(null);
  }, [opened, itemId]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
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

  const announceStatus = (msg: string) => {
    setStatusMsg(msg);
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleCreate = async () => {
    if (creating || !item) return;
    if (!cryptoKey) {
      setErrorMsg('Workspace encryption key is unavailable on this browser.');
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
        expiry,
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
      announceStatus(copied ? 'Link copied' : 'Link created — copy it below');
    } catch {
      setErrorMsg('Unable to create encrypted link.');
    } finally {
      setCreating(false);
      setProgressPct(null);
    }
  };

  const handleCopyGenerated = async () => {
    if (!generatedUrl) return;
    const copied = await copyTextSafe(generatedUrl);
    if (copied) {
      announceStatus('Link copied');
    } else {
      setErrorMsg('Clipboard access is unavailable — select and copy the link above.');
    }
  };

  const handleCopyActiveLink = async (dl: DropLinkSummary) => {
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
      announceStatus('Link copied');
      if (rowCopyTimerRef.current !== null) window.clearTimeout(rowCopyTimerRef.current);
      rowCopyTimerRef.current = window.setTimeout(() => setCopiedLinkId(null), 1600);
    } else {
      setGeneratedUrl(url);
      setErrorMsg('Clipboard access is unavailable — select and copy the link above.');
    }
  };

  const handleRevoke = async (dropLinkId: string) => {
    if (revokingId) return;
    setRevokingId(dropLinkId);
    setErrorMsg(null);
    try {
      await onRevoke(dropLinkId);
    } finally {
      setRevokingId(null);
    }
  };

  const displayTitle = getDropLinkItemTitle(item ?? undefined);
  const isFile = item?.raw.kind === 'media' || item?.raw.kind === 'file';
  const sizeBytes = item?.meta.sizeBytes ?? item?.raw.size_bytes ?? 0;
  const ctaLabel =
    creating && progressPct !== null
      ? `Encrypting… ${progressPct}%`
      : creating
        ? 'Creating link…'
        : 'Create & copy link';

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!creating) onClose();
      }}
      closeOnEscape={!creating}
      closeOnClickOutside={!creating}
      title="Share encrypted Drop Link"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal', disabled: creating }}
    >
      <div className={styles.modalStack}>
        <div className={styles.dropModalSummary}>
          <div className={styles.dropModalSummaryTitle} title={displayTitle}>
            {displayTitle}
          </div>
          <div className={styles.dropModalSummarySub}>
            <Lock size={11} aria-hidden="true" />
            <span>
              {isFile && sizeBytes > 0 ? `${formatBytes(sizeBytes)} · ` : ''}
              Decryption key stays after # — never sent to Lyga
            </span>
          </div>
        </div>

        <div className={styles.dropModalField}>
          <span className={styles.dropModalLabel}>Link expiration</span>
          <div className={styles.feedbackPills} role="group" aria-label="Link expiration">
            {EXPIRY_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={expiry === opt.key}
                disabled={creating}
                className={`${styles.feedbackPill} ${styles.dropExpiryPill} ${
                  expiry === opt.key ? styles.feedbackPillActive : ''
                }`}
                onClick={() => setExpiry(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>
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

        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onClose}
            disabled={creating}
          >
            Close
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={creating || !item || !cryptoKey}
            onClick={() => void handleCreate()}
          >
            <Link2 size={13} className={styles.inlineBtnIcon} aria-hidden="true" />
            <span>{ctaLabel}</span>
          </button>
        </div>

        {generatedUrl && (
          <div className={styles.dropGeneratedBox}>
            <div className={styles.dropGeneratedRow}>
              <input
                type="text"
                readOnly
                value={generatedUrl}
                aria-label="Shareable encrypted link"
                className={`${styles.modalInput} ${styles.dropUrlInput}`}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void handleCopyGenerated()}
              >
                <Copy size={13} className={styles.inlineBtnIcon} aria-hidden="true" />
                <span>Copy</span>
              </button>
            </div>
          </div>
        )}

        <div role="status" aria-live="polite" className={styles.dropLiveStatus}>
          {statusMsg ?? ''}
        </div>

        {activeDropLinks.length > 0 && (
          <div className={styles.dropActiveSection}>
            <div className={styles.dropModalLabel}>
              Active links ({activeDropLinks.length})
            </div>
            <div className={styles.dropActiveList}>
              {activeDropLinks.map((dl) => {
                const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
                const resolved = resolvedUrls[dl.id];
                const isUnavailableOnDevice = resolved === null;
                const isCopiedRow = copiedLinkId === dl.id;
                const isRevokingRow = revokingId === dl.id;

                return (
                  <div key={dl.id} className={styles.dropActiveRow}>
                    <div className={styles.dropActiveMeta}>
                      <span
                        className={`${styles.dropActiveExpiry} ${
                          expiryInfo.urgent ? styles.expiryUrgent : ''
                        }`}
                      >
                        {expiryInfo.label}
                      </span>
                      <span className={styles.dropActiveDownloads}>
                        {formatDropDownloadCount(dl.downloadCount)}
                      </span>
                    </div>
                    <div className={styles.dropActiveActions}>
                      <button
                        type="button"
                        className={styles.dropRowActionBtn}
                        disabled={isUnavailableOnDevice}
                        title={
                          isUnavailableOnDevice
                            ? 'Key stored on original device — create a new link'
                            : 'Copy link'
                        }
                        onClick={() => void handleCopyActiveLink(dl)}
                      >
                        {isCopiedRow ? (
                          <Check size={12} aria-hidden="true" />
                        ) : (
                          <Copy size={12} aria-hidden="true" />
                        )}
                        <span>
                          {isUnavailableOnDevice
                            ? 'On original device'
                            : isCopiedRow
                              ? 'Copied'
                              : 'Copy link'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`${styles.dropRowActionBtn} ${styles.dropRowRevokeBtn}`}
                        disabled={Boolean(revokingId)}
                        onClick={() => void handleRevoke(dl.id)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>{isRevokingRow ? 'Revoking…' : 'Revoke'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
