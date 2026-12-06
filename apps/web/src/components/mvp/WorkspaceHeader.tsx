'use client';

import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, ChevronRight, Search } from 'lucide-react';
import { PLANS } from '@/lib/pricingplan';
import type { FeedItemKind } from '@/lib/mvp/constants';
import { orderDevicesCurrentFirst, type TabFilter } from '@/lib/mvp/feed-selectors';
import { useWorkspaceRail } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

interface WorkspaceHeaderProps {
  totalItems: number;
  counts: Record<FeedItemKind, number>;
  filter: TabFilter;
  isSyncing?: boolean;
  searchOpen: boolean;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchQueryChange: (query: string) => void;
  onToggleSearch: () => void;
  onCloseSearch: () => void;
  onSelectFilter: (filter: TabFilter) => void;
  onOpenDevicesModal: () => void;
  mobileAccountMenu: ReactNode;
}

export const WorkspaceHeader = memo(function WorkspaceHeader({
  totalItems,
  counts,
  filter,
  isSyncing = false,
  searchOpen,
  searchQuery,
  searchInputRef,
  onSearchQueryChange,
  onToggleSearch,
  onCloseSearch,
  onSelectFilter,
  onOpenDevicesModal,
  mobileAccountMenu,
}: WorkspaceHeaderProps) {
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const headerRightRef = useRef<HTMLDivElement>(null);
  const [morphSize, setMorphSize] = useState<{ width: number; height: number } | null>(null);
  const {
    devices,
    deviceId,
    deviceOptionMap,
    usedBytes,
    workspaceLimits,
    vaultBreakdown,
    mobilePairBtnRef,
  } = useWorkspaceRail();

  const orderedDevices = orderDevicesCurrentFirst(devices, deviceId);
  const maxDevices =
    workspaceLimits.plan === 'pro' ? PLANS.pro.maxDevices : PLANS.free.maxDevices;
  const maxBytes = Math.max(1, workspaceLimits.maxStorageBytes);
  const usedPct = Math.min(100, (usedBytes / maxBytes) * 100);
  const hasStorageAlert = usedPct >= 80;
  const gaugeScale = usedPct > 0 && usedPct < 4 ? 14 : 1;
  const gaugeSegments = [
    { key: 'media', bytes: vaultBreakdown.mediaBytes, color: '#2dd4bf' },
    { key: 'file', bytes: vaultBreakdown.fileBytes, color: '#60a5fa' },
    { key: 'link', bytes: vaultBreakdown.linkBytes, color: '#fbbf24' },
    { key: 'note', bytes: vaultBreakdown.noteBytes, color: '#cbd5e1' },
  ].filter((seg) => seg.bytes > 0);

  useLayoutEffect(() => {
    if (searchOpen) return;
    const el = headerRightRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.ceil(rect.width);
    const height = Math.ceil(rect.height);
    if (width > 0 && height > 0) {
      setMorphSize((prev) =>
        prev && prev.width === width && prev.height === height ? prev : { width, height }
      );
    }
  }, [searchOpen, totalItems, counts, filter]);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (searchQuery.trim()) return;
      const target = e.target as Node | null;
      if (target && searchWrapRef.current?.contains(target)) return;
      onCloseSearch();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [searchOpen, searchQuery, onCloseSearch]);

  const searchPlaceholder =
    filter === 'text'
      ? 'Search notes…'
      : filter === 'media'
        ? 'Search media…'
        : filter === 'link'
          ? 'Search links…'
          : filter === 'code'
            ? 'Search code…'
            : filter === 'file'
              ? 'Search files…'
              : 'Search Feed, Notes, Media, Links, Files…';

  const handleGoToFeed = () => {
    if (searchOpen) onCloseSearch();
    if (filter !== 'all') onSelectFilter('all');
  };

  return (
    <header className={styles.chatHeader}>
      <div className={styles.chatIdentity}>
        <svg
          className={styles.chatLogo}
          width="44"
          height="44"
          viewBox="48 48 160 178"
          fill="none"
          aria-hidden="true"
        >
          <path
            stroke="currentColor"
            strokeWidth="25"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M64 94L92 66v116h100l-28 28"
          />
        </svg>
        <div className={styles.chatIdentityText}>
          <h1 className={styles.chatTitle}>
            <button
              type="button"
              className={styles.chatTitleBtn}
              onClick={handleGoToFeed}
              title="Back to Feed"
            >
              My Lyga
            </button>
          </h1>
          <div className={styles.chatSub} aria-live="polite">
            <span
              className={styles.chatSubEncrypted}
              title={isSyncing ? 'Syncing latest changes' : 'End-to-end encrypted'}
            >
              <span
                className={
                  isSyncing ? `${styles.chatSubDot} ${styles.chatSubDotSyncing}` : styles.chatSubDot
                }
                aria-hidden="true"
              />
              <span className={styles.chatSubEncryptedText}>
                {isSyncing ? 'Syncing…' : 'Encrypted'}
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className={styles.headerRight}>
        {searchOpen && filter === 'all' ? (
          <div
            ref={searchWrapRef}
            className={styles.headerSearchMorph}
            style={
              morphSize
                ? { width: `${morphSize.width}px`, height: `${morphSize.height}px` }
                : undefined
            }
          >
            <button
              type="button"
              onClick={onCloseSearch}
              aria-label="Back to tabs"
              title="Back to tabs"
              className={styles.headerSearchBackBtn}
            >
              <ArrowLeft size={14} aria-hidden="true" />
            </button>
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search all encrypted items"
              className={styles.headerSearchInput}
              placeholder={searchPlaceholder}
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.currentTarget.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className={styles.headerSearchClearBtn}
                onClick={() => {
                  onSearchQueryChange('');
                  searchInputRef.current?.focus();
                }}
              >
                Clear
              </button>
            )}
          </div>
        ) : (
          <div ref={headerRightRef} className={styles.headerNavRow}>
            <div
              className={styles.filterStrip}
              role="tablist"
              aria-label="Filter messages"
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                const tabs = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                );
                const idx = tabs.indexOf(e.target as HTMLButtonElement);
                if (idx < 0 || tabs.length === 0) return;
                e.preventDefault();
                const nextIdx =
                  e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? tabs.length - 1
                      : e.key === 'ArrowRight'
                        ? (idx + 1) % tabs.length
                        : (idx - 1 + tabs.length) % tabs.length;
                tabs[nextIdx]?.focus();
                tabs[nextIdx]?.click();
              }}
            >
              {(
                [
                  ['all', 'Feed', totalItems],
                  ['text', 'Notes', counts.text + counts.code],
                  ['media', 'Media', counts.media],
                  ['link', 'Links', counts.link],
                  ['file', 'Files', counts.file],
                ] as const
              ).map(([key, label, count], idx) => (
                <Fragment key={key}>
                  {idx === 1 && <span className={styles.filterDivider} aria-hidden="true" />}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    className={`${styles.filterBtn} ${filter === key ? styles.filterBtnActive : ''}`}
                    onClick={() => onSelectFilter(key)}
                  >
                    <span>{label}</span>
                    {key !== 'all' && count > 0 && (
                      <span className={styles.filterCount}>{count}</span>
                    )}
                  </button>
                </Fragment>
              ))}
            </div>
            {filter === 'all' && (
              <button
                type="button"
                className={styles.headerSearchBtn}
                aria-label="Search all items"
                aria-expanded={searchOpen}
                title="Search (/)"
                onClick={onToggleSearch}
              >
                <Search size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className={styles.headerActions}>
          <button
            ref={mobilePairBtnRef}
            type="button"
            className={styles.mobilePairBtn}
            data-alert={hasStorageAlert ? 'true' : undefined}
            aria-label="Open workspace devices and storage"
            onClick={onOpenDevicesModal}
          >
            <span className={styles.relayNodes} aria-hidden="true">
              {orderedDevices.slice(0, 5).map((dev) => {
                const isCurrent = dev.id === deviceId;
                const dotColor =
                  deviceOptionMap.get(dev.id)?.dotColor ?? (isCurrent ? '#2dd4bf' : '#7dd3fc');
                return (
                  <span
                    key={dev.id}
                    className={`${styles.relayDot} ${isCurrent ? styles.relayDotCurrent : ''}`}
                    style={{ backgroundColor: dotColor }}
                  />
                );
              })}
            </span>
            <span className={styles.relayRatio}>
              {devices.length}/{maxDevices}
            </span>
            <ChevronRight size={13} className={styles.relayChevron} aria-hidden="true" />
            <span className={styles.relayGaugeTrack} aria-hidden="true">
              {gaugeSegments.map((seg) => {
                const widthPct = Math.max(3, Math.min(100, (seg.bytes / maxBytes) * 100 * gaugeScale));
                return (
                  <span
                    key={seg.key}
                    className={styles.relayGaugeSeg}
                    style={{ width: `${widthPct.toFixed(1)}%`, backgroundColor: seg.color }}
                  />
                );
              })}
            </span>
          </button>
          <div className={styles.mobileAccountWrap}>{mobileAccountMenu}</div>
        </div>
      </div>
    </header>
  );
});
