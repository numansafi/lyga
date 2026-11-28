'use client';

import { memo, type ReactNode } from 'react';
import { Lock, Search, Smartphone } from 'lucide-react';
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
  onToggleSearch: () => void;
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
  onToggleSearch,
  onSelectFilter,
  onOpenDevicesModal,
  mobileAccountMenu,
}: WorkspaceHeaderProps) {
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
              ['all', 'All', totalItems],
              ['text', 'Notes', counts.text + counts.code],
              ['media', 'Media', counts.media],
              ['link', 'Links', counts.link],
              ['file', 'Files', counts.file],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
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
          ))}
        </div>

        <div className={styles.headerActions}>
          {filter === 'all' && (
            <button
              type="button"
              className={`${styles.headerSearchBtn} ${
                searchOpen ? styles.headerSearchBtnActive : ''
              }`}
              aria-label={searchOpen ? 'Close search' : 'Search all items'}
              aria-expanded={searchOpen}
              title="Search (/)"
              onClick={onToggleSearch}
            >
              <Search size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className={styles.mobilePairBtn}
            aria-label="Open workspace devices, storage, and pinned items"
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
