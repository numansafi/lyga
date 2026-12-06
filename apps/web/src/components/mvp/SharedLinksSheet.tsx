'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Drawer } from '@mantine/core';
import { Check, Copy, Download, Flame, Lock, Pencil, Search, Trash2, X } from 'lucide-react';
import {
  MAX_DROP_CUSTOM_SECONDS,
  MIN_DROP_CUSTOM_SECONDS,
  type DropLinkExpiry,
  type DropLinkSummary,
} from '@/lib/mvp/constants';
import {
  formatDropDownloadCount,
  formatDropLinkExpiry,
  getDropLinkDisplayTitle,
  updateDropLinkExpiryForItem,
} from '@/lib/mvp/drop-client';
import { useResolvedAlbumTitles } from '@/components/mvp/useResolvedAlbumTitles';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

type SheetFilter = 'all' | 'expiring' | 'never';
type CustomUnit = 'minutes' | 'hours' | 'days';
type ExpirySelection = DropLinkExpiry | 'custom';

const EXPIRY_OPTIONS: ReadonlyArray<{ key: ExpirySelection; label: string }> = [
  { key: '1h', label: '1h' },
  { key: '24h', label: '24h' },
  { key: '7d', label: '7d' },
  { key: 'never', label: 'Never' },
  { key: 'custom', label: 'Custom' },
];

const CUSTOM_UNIT_SECONDS: Record<CustomUnit, number> = {
  minutes: 60,
  hours: 3600,
  days: 86400,
};

function computeCustomSeconds(rawValue: string, unit: CustomUnit): number | null {
  const num = Number(rawValue);
  if (!Number.isInteger(num) || num < 1) return null;
  const total = num * CUSTOM_UNIT_SECONDS[unit];
  if (total < MIN_DROP_CUSTOM_SECONDS || total > MAX_DROP_CUSTOM_SECONDS) return null;
  return total;
}

export interface SharedLinksSheetProps {
  opened: boolean;
  dropLinks: DropLinkSummary[];
  itemById: Map<string, DecryptedFeedItem>;
  onClose: () => void;
  onCopy: (dropLink: DropLinkSummary) => Promise<boolean>;
  onUpdated: (dropLink: DropLinkSummary) => void;
  onRevoke: (dropLinkId: string) => Promise<void>;
  onRequirePro: (context?: UpgradeContext) => void;
}

export function SharedLinksSheet({
  opened,
  dropLinks,
  itemById,
  onClose,
  onCopy,
  onUpdated,
  onRevoke,
  onRequirePro,
}: SharedLinksSheetProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SheetFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [customOpenId, setCustomOpenId] = useState<string | null>(null);
  const [customValue, setCustomValue] = useState('6');
  const [customUnit, setCustomUnit] = useState<CustomUnit>('hours');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [appliedPresets, setAppliedPresets] = useState<Record<string, ExpirySelection>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const resolvedTitles = useResolvedAlbumTitles(dropLinks, itemById, opened);

  useEffect(() => {
    if (!opened) {
      setQuery('');
      setFilter('all');
      setEditingId(null);
      setCustomOpenId(null);
      setErrorMsg(null);
    }
  }, [opened]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dropLinks.filter((dl) => {
      const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
      if (filter === 'expiring' && !expiryInfo.urgent) return false;
      if (filter === 'never' && dl.expiresAt !== null) return false;
      if (!q) return true;
      const title = getDropLinkDisplayTitle(dl, itemById, resolvedTitles).toLowerCase();
      return title.includes(q) || expiryInfo.label.toLowerCase().includes(q);
    });
  }, [dropLinks, itemById, resolvedTitles, filter, query]);

  const handleApplyExpiry = async (
    dl: DropLinkSummary,
    nextExpiry: ExpirySelection,
    customSeconds?: number
  ) => {
    if (updatingId || revokingId) return;
    if (nextExpiry === 'custom' && customSeconds == null) {
      setErrorMsg('Enter a duration between 1 minute and 365 days.');
      return;
    }
    setUpdatingId(dl.id);
    setErrorMsg(null);
    try {
      const res = await updateDropLinkExpiryForItem({
        dropLinkId: dl.id,
        expiry: nextExpiry,
        customSeconds,
      });
      if (!res.ok) {
        if (res.code === 'pro_required') {
          onClose();
          onRequirePro({
            reason: 'drop_link',
            proReason: res.proReason ?? 'free_expiry_cap',
          });
          return;
        }
        setErrorMsg(res.error);
        return;
      }
      onUpdated(res.dropLink);
      setAppliedPresets((curr) => ({ ...curr, [dl.id]: nextExpiry }));
      setCustomOpenId(null);
    } catch {
      setErrorMsg('Unable to update link timing.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size={420}
      withCloseButton={false}
      closeOnEscape={false}
      aria-label="All shared links"
      classNames={{
        content: styles.sharedSheetContent,
        body: styles.sharedSheetBody,
      }}
    >
      <div
        className={styles.sharedSheetRoot}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          // Close only the sheet; keep the mobile workspace screen's window Escape handler from firing too.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          onClose();
        }}
      >
        <div className={styles.sharedSheetHeader}>
          <div className={styles.sharedSheetTitleGroup}>
            <h2 id="shared-links-sheet-title" className={styles.sharedSheetTitle}>
              All shared links
            </h2>
            <span className={styles.sharedLinksCount}>{dropLinks.length}</span>
          </div>
          <button
            type="button"
            className={styles.sharedSheetCloseBtn}
            aria-label="Close shared links"
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.sharedSheetControls}>
          <div className={styles.sharedSheetSearchWrap}>
            <Search size={14} className={styles.sharedSheetSearchIcon} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              placeholder="Search shared links…"
              aria-label="Search shared links"
              className={styles.sharedSheetSearchInput}
            />
          </div>

          <div className={styles.sharedSheetTabs} role="group" aria-label="Filter shared links">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'expiring', label: 'Expiring' },
                { key: 'never', label: 'Never' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-pressed={filter === tab.key}
                className={`${styles.sharedSheetTabBtn} ${
                  filter === tab.key ? styles.sharedSheetTabBtnActive : ''
                }`}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className={styles.sharedSheetError}>
            {errorMsg}
          </div>
        )}

        <div className={styles.sharedSheetList}>
          {filteredLinks.length === 0 ? (
            <p className={styles.sharedSheetEmpty}>
              {dropLinks.length === 0
                ? 'No active shared links.'
                : 'No shared links match your filter.'}
            </p>
          ) : (
            filteredLinks.map((dl) => {
              const title = getDropLinkDisplayTitle(dl, itemById, resolvedTitles);
              const expiryInfo = formatDropLinkExpiry(dl.expiresAt);
              const downloadsLabel = formatDropDownloadCount(dl.downloadCount, dl.maxDownloads);
              const isAlbum = (dl.itemCount ?? 1) > 1 || dl.kind === 'album';
              const isBurn = dl.maxDownloads === 1;
              const isCopied = copiedId === dl.id;
              const isRevoking = revokingId === dl.id;
              const isEditing = editingId === dl.id;
              const isCustomOpen = customOpenId === dl.id;
              const isUpdating = updatingId === dl.id;

              return (
                <div
                  key={dl.id}
                  className={`${styles.sharedSheetCard} ${
                    isEditing ? styles.sharedSheetCardEditing : ''
                  }`}
                >
                  <div className={styles.sharedSheetCardTop}>
                    <div className={styles.sharedLinkInfo}>
                      <div className={styles.sharedLinkTitle} title={title}>
                        <span>{title}</span>
                      </div>
                      <div className={styles.sharedLinkMeta}>
                        <button
                          type="button"
                          className={`${styles.sharedSheetExpiryBtn} ${
                            expiryInfo.urgent ? styles.expiryUrgent : ''
                          }`}
                          aria-expanded={isEditing}
                          aria-label={`Adjust timing for ${title}: ${expiryInfo.label}`}
                          onClick={() => {
                            setEditingId((curr) => (curr === dl.id ? null : dl.id));
                            setCustomOpenId(null);
                            setErrorMsg(null);
                          }}
                        >
                          <span>{expiryInfo.label}</span>
                          <Pencil size={10} aria-hidden="true" />
                        </button>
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
                          <span className={styles.sharedLinkBadge}>
                            {dl.itemCount} items
                          </span>
                        )}
                        {isBurn && (
                          <span className={styles.sharedLinkBadge}>Burn after 1</span>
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

                    <div className={styles.sharedSheetCardActions}>
                      <button
                        type="button"
                        className={styles.sharedSheetCopyBtn}
                        aria-label={
                          isCopied ? `Copied link for ${title}` : `Copy link for ${title}`
                        }
                        onClick={() => {
                          void onCopy(dl)
                            .then((ok) => {
                              if (!ok) return;
                              setCopiedId(dl.id);
                              if (copyTimerRef.current !== null) {
                                window.clearTimeout(copyTimerRef.current);
                              }
                              copyTimerRef.current = window.setTimeout(
                                () => setCopiedId((curr) => (curr === dl.id ? null : curr)),
                                1500
                              );
                            })
                            .catch(() => setErrorMsg('Unable to copy link.'));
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
                        className={styles.sharedSheetStopBtn}
                        aria-label={`Revoke link for ${title}`}
                        disabled={Boolean(revokingId) || isUpdating}
                        onClick={() => {
                          setRevokingId(dl.id);
                          void onRevoke(dl.id)
                            .catch(() => setErrorMsg('Unable to stop sharing this link.'))
                            .finally(() => {
                              setRevokingId((curr) => (curr === dl.id ? null : curr));
                            });
                        }}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>{isRevoking ? 'Stopping…' : 'Stop'}</span>
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className={styles.sharedSheetTimingBox}>
                      <div className={styles.sharedSheetTimingRow}>
                        <span className={styles.sharedSheetTimingLabel}>Adjust timing</span>
                        <div className={styles.shareSegmentedTrack} role="group" aria-label="Timing presets">
                          {EXPIRY_OPTIONS.map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              disabled={isUpdating}
                              className={`${styles.shareSegmentedBtn} ${
                                (opt.key === 'custom' && isCustomOpen) ||
                                (!isCustomOpen && appliedPresets[dl.id] === opt.key) ||
                                (opt.key === 'never' &&
                                  dl.expiresAt === null &&
                                  !isCustomOpen &&
                                  !appliedPresets[dl.id])
                                  ? styles.shareSegmentedBtnActive
                                  : ''
                              }`}
                              onClick={() => {
                                if (opt.key === 'custom') {
                                  setCustomOpenId((curr) => (curr === dl.id ? null : dl.id));
                                  setErrorMsg(null);
                                  return;
                                }
                                setCustomOpenId(null);
                                void handleApplyExpiry(dl, opt.key);
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {isCustomOpen && (
                        <div className={styles.sharedSheetCustomRow}>
                          <input
                            type="number"
                            min={1}
                            max={Math.floor(MAX_DROP_CUSTOM_SECONDS / CUSTOM_UNIT_SECONDS[customUnit])}
                            inputMode="numeric"
                            aria-label="Custom expiration duration"
                            value={customValue}
                            disabled={isUpdating}
                            onChange={(e) => setCustomValue(e.currentTarget.value)}
                            className={styles.shareCustomNumber}
                          />
                          <select
                            aria-label="Custom expiration unit"
                            value={customUnit}
                            disabled={isUpdating}
                            onChange={(e) => setCustomUnit(e.currentTarget.value as CustomUnit)}
                            className={styles.sharedSheetUnitSelect}
                          >
                            <option value="minutes">minutes</option>
                            <option value="hours">hours</option>
                            <option value="days">days</option>
                          </select>
                          <button
                            type="button"
                            disabled={isUpdating}
                            className={styles.shareApplyBtn}
                            onClick={() => {
                              const secs = computeCustomSeconds(customValue, customUnit);
                              void handleApplyExpiry(dl, 'custom', secs ?? undefined);
                            }}
                          >
                            {isUpdating ? 'Saving…' : 'Apply'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </Drawer>
  );
}
