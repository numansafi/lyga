'use client';

import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, Lock, Search, Smartphone } from 'lucide-react';
import type { FeedItemKind } from '@/lib/mvp/constants';
import type { TabFilter } from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

interface WorkspaceHeaderProps {
  deviceCount: number;
  maxDevices: number;
  totalItems: number;
  counts: Record<FeedItemKind, number>;
  filter: TabFilter;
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
  deviceCount,
  maxDevices,
  totalItems,
  counts,
  filter,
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

  return (
    <header className={styles.chatHeader}>
      <div className={styles.chatIdentity}>
        <div className={styles.chatAvatar} aria-hidden="true">
          <svg width="20" height="20" viewBox="48 48 160 178" fill="none">
            <path
              stroke="#FFFFFF"
              strokeWidth="28"
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M64 94L92 66v116h100l-28 28"
            />
          </svg>
        </div>
        <div className={styles.chatIdentityText}>
          <h1 className={styles.chatTitle}>
            My Lyga
          </h1>
          <div className={styles.chatSub}>
            <span className={styles.chatSubEncrypted}>
              <Lock size={11} aria-hidden="true" />
              <span>
                <span className={styles.hideMobile}>End-to-end </span>
                <span className={styles.chatSubEncryptedWord}>encrypted</span>
              </span>
            </span>
            <span className={styles.hideMobile}>·</span>
            <span className={styles.hideMobile}>
              {deviceCount} of {maxDevices} devices
            </span>
          </div>
        </div>
      </div>

      <div className={styles.headerRight}>
        {searchOpen ? (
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
          </div>
        )}

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.mobilePairBtn}
            aria-label="Open workspace devices, storage, and recent items"
            onClick={onOpenDevicesModal}
          >
            <Smartphone size={14} aria-hidden="true" />
            <span>Workspace</span>
          </button>
          <div className={styles.mobileAccountWrap}>{mobileAccountMenu}</div>
        </div>
      </div>
    </header>
  );
});
