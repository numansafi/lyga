'use client';

import { memo, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Loader, Menu } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  LayoutGrid,
  Link2,
  List,
  Minus,
  MoreHorizontal,
  Pencil,
  Pin,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { DarkFileBadge } from '@/components/mvp/DarkFileBadge';
import {
  formatBytes,
  formatTime,
  getFileExtension,
  getLinkPreviewInfo,
  getPreviewKind,
  isOwnFeedItem,
  splitFileNameParts,
  type DecryptedFeedItem,
  type DeviceOption,
  type TabFilter,
} from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

interface WorkspaceCategoryViewProps {
  filter: TabFilter;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  deviceFilter: string;
  setDeviceFilter: (v: string) => void;
  sortBy: 'newest' | 'oldest' | 'largest';
  setSortBy: (v: 'newest' | 'oldest' | 'largest') => void;
  mediaView: 'grid' | 'list';
  setMediaView: (v: 'grid' | 'list') => void;
  categoryGroups: Array<{ label: string; items: DecryptedFeedItem[] }>;
  selectedIds: string[];
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  toggleSelect: (id: string) => void;
  deviceOptions: DeviceOption[];
  deviceOptionMap: Map<string, DeviceOption>;
  deviceId: string | null;
  myDeviceName: string;
  previewUrls: Record<string, string>;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  downloadingId: string | null;
  copiedId: string | null;
  onCopyText: (id: string, value: string) => void;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onBulkDownload: () => void;
  onBulkDelete: () => void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
}

export const WorkspaceCategoryView = memo(function WorkspaceCategoryView({
  filter,
  searchQuery,
  setSearchQuery,
  deviceFilter,
  setDeviceFilter,
  sortBy,
  setSortBy,
  mediaView,
  setMediaView,
  categoryGroups,
  selectedIds,
  setSelectedIds,
  toggleSelect,
  deviceOptions,
  deviceOptionMap,
  deviceId,
  myDeviceName,
  previewUrls,
  pinnedIds,
  togglePin,
  downloadingId,
  copiedId,
  onCopyText,
  onPreview,
  onDownload,
  onBulkDownload,
  onBulkDelete,
  onEditItem,
  onDeleteItem,
}: WorkspaceCategoryViewProps) {
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  useEffect(() => {
    if (selectedIds.length === 0) setConfirmBulkDelete(false);
  }, [selectedIds.length]);

  useEffect(() => {
    if (!confirmBulkDelete) return;
    const timer = window.setTimeout(() => setConfirmBulkDelete(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmBulkDelete]);

  const visibleIds = useMemo(
    () => Array.from(new Set(categoryGroups.flatMap((g) => g.items.map((it) => it.raw.id)))),
    [categoryGroups]
  );
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  const someSelected = !allSelected && visibleIds.some((id) => selectedIds.includes(id));

  return (
    <div className={styles.categoryView}>
      <div className={styles.categoryToolbar}>
        <div className={styles.searchBox}>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search workspace items"
            className={styles.searchInput}
            placeholder={`Search ${
              filter === 'text'
                ? 'notes'
                : filter === 'media'
                  ? 'media'
                  : filter === 'link'
                    ? 'links'
                    : filter === 'code'
                      ? 'code'
                      : 'files'
            }…`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
          />
        </div>

        <div className={styles.toolbarFilters}>
          <div className={styles.deviceFilterRow} role="group" aria-label="Filter by device">
            <button
              type="button"
              className={`${styles.masterCheckPill} ${
                allSelected || someSelected ? styles.masterCheckPillActive : ''
              }`}
              aria-label={allSelected ? 'Deselect all items' : 'Select all items'}
              aria-pressed={allSelected}
              disabled={visibleIds.length === 0}
              onClick={() => {
                if (allSelected) {
                  setSelectedIds([]);
                } else {
                  setSelectedIds(visibleIds);
                }
              }}
            >
              <span
                className={`${styles.itemCheckbox} ${
                  allSelected ? styles.itemCheckboxChecked : ''
                } ${someSelected ? styles.itemCheckboxIndeterminate : ''}`}
                aria-hidden="true"
              >
                {allSelected ? (
                  <Check size={11} strokeWidth={3} />
                ) : someSelected ? (
                  <Minus size={11} strokeWidth={3} />
                ) : null}
              </span>
              <span>{someSelected ? `${selectedIds.length}` : 'All'}</span>
            </button>
            <button
              type="button"
              aria-pressed={deviceFilter === 'all'}
              className={`${styles.devicePill} ${
                deviceFilter === 'all' ? styles.devicePillActive : ''
              }`}
              onClick={() => setDeviceFilter('all')}
            >
              All devices
            </button>
            {deviceOptions.map((dev) => (
              <button
                key={dev.id}
                type="button"
                aria-pressed={deviceFilter === dev.id}
                className={`${styles.devicePill} ${
                  deviceFilter === dev.id ? styles.devicePillActive : ''
                }`}
                onClick={() => setDeviceFilter(dev.id)}
              >
                <span
                  className={styles.deviceDot}
                  style={{ backgroundColor: dev.dotColor }}
                  aria-hidden="true"
                />
                <span>{dev.label}</span>
              </button>
            ))}
          </div>

          <div className={styles.sortRow} role="group" aria-label="Sort items">
            {(
              [
                ['newest', 'Newest'],
                ['oldest', 'Oldest'],
                ...(filter === 'file' || filter === 'media'
                  ? ([['largest', 'Largest']] as const)
                  : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={sortBy === key}
                className={`${styles.sortBtn} ${sortBy === key ? styles.sortBtnActive : ''}`}
                onClick={() => setSortBy(key)}
              >
                {label}
              </button>
            ))}
            {filter === 'media' && (
              <div className={styles.viewSwitchGroup} role="group" aria-label="Media layout">
                <button
                  type="button"
                  className={`${styles.viewSwitchBtn} ${
                    mediaView === 'grid' ? styles.viewSwitchBtnActive : ''
                  }`}
                  aria-label="Grid view"
                  aria-pressed={mediaView === 'grid'}
                  title="Grid view"
                  onClick={() => setMediaView('grid')}
                >
                  <LayoutGrid size={13} />
                </button>
                <button
                  type="button"
                  className={`${styles.viewSwitchBtn} ${
                    mediaView === 'list' ? styles.viewSwitchBtnActive : ''
                  }`}
                  aria-label="List view"
                  aria-pressed={mediaView === 'list'}
                  title="List view"
                  onClick={() => setMediaView('list')}
                >
                  <List size={13} />
                </button>
              </div>
            )}
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className={styles.bulkBar}>
            <span className={styles.bulkCount}>{selectedIds.length} selected</span>
            <div className={styles.bulkActions}>
              {(filter === 'file' || filter === 'media') && (
                <button
                  type="button"
                  className={styles.previewBtn}
                  onClick={onBulkDownload}
                >
                  <ArrowDownToLine size={13} />
                  <span>Save</span>
                </button>
              )}
              <button
                type="button"
                className={`${styles.bulkDeleteBtn} ${
                  confirmBulkDelete ? styles.removeDevConfirm : ''
                }`}
                onClick={() => {
                  if (confirmBulkDelete) {
                    setConfirmBulkDelete(false);
                    onBulkDelete();
                  } else {
                    setConfirmBulkDelete(true);
                  }
                }}
              >
                <Trash2 size={13} />
                <span>{confirmBulkDelete ? 'Confirm delete?' : 'Delete'}</span>
              </button>
              <button
                type="button"
                className={styles.actionIconBtn}
                aria-label="Clear selection"
                title="Clear selection"
                onClick={() => setSelectedIds([])}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}
      </div>

      {categoryGroups.length === 0 ? (
        <div className={styles.emptyThread}>
          <div className={styles.emptyCopy}>
            {searchQuery || deviceFilter !== 'all'
              ? 'No items match your current filter.'
              : filter === 'text'
                ? 'No notes saved yet. Send a note from the All tab to keep it here.'
                : filter === 'media'
                  ? 'No photos or videos yet. Upload full-quality media below.'
                  : filter === 'link'
                    ? 'No saved links yet. Paste a URL in All to capture it here.'
                    : 'No files yet. Drop or upload documents below.'}
          </div>
          {(searchQuery || deviceFilter !== 'all') && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setSearchQuery('');
                setDeviceFilter('all');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        categoryGroups.map((group) => (
          <div key={group.label} className={styles.dateGroup}>
            <div className={styles.dateGroupLabel}>{group.label}</div>
            {filter === 'media' && mediaView === 'grid' ? (
              <div className={styles.mediaGrid}>
                {group.items.map((item) => {
                  const thumbUrl = previewUrls[item.raw.id];
                  const ext = getFileExtension(item.meta.fileName || item.meta.title);
                  const isSelected = selectedIds.includes(item.raw.id);
                  const isPinned = pinnedIds.includes(item.raw.id);
                  return (
                    <div
                      key={item.raw.id}
                      className={`${styles.mediaTile} ${
                        isSelected ? styles.mediaTileSelected : ''
                      }`}
                    >
                      <button
                        type="button"
                        className={`${styles.tileCheckBtn} ${
                          isSelected ? styles.tileCheckBtnSelected : ''
                        }`}
                        aria-label={
                          isSelected
                            ? `Deselect ${item.meta.fileName || item.meta.title}`
                            : `Select ${item.meta.fileName || item.meta.title}`
                        }
                        aria-pressed={isSelected}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(item.raw.id);
                        }}
                      >
                        <span
                          className={`${styles.itemCheckbox} ${styles.itemCheckboxRound} ${
                            isSelected ? styles.itemCheckboxChecked : ''
                          }`}
                          aria-hidden="true"
                        >
                          {isSelected ? <Check size={11} strokeWidth={3} /> : null}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={styles.mediaTilePreview}
                        aria-label={`Preview ${item.meta.fileName || item.meta.title}`}
                        onClick={() => onPreview(item)}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={item.meta.fileName || item.meta.title}
                            loading="lazy"
                            decoding="async"
                            className={styles.mediaTileImg}
                          />
                        ) : (
                          <div className={styles.mediaTileFallback}>
                            <DarkFileBadge ext={ext} />
                          </div>
                        )}
                      </button>
                      <div className={styles.mediaTileBar}>
                        <span className={styles.mediaTileName}>
                          {item.meta.fileName || item.meta.title}
                        </span>
                        <div className={styles.mediaTileBtns}>
                          <button
                            type="button"
                            className={`${styles.actionIconBtn} ${
                              isPinned ? styles.pinActiveBtn : ''
                            }`}
                            aria-label={isPinned ? 'Unpin' : 'Pin'}
                            onClick={() => togglePin(item.raw.id)}
                          >
                            <Pin size={13} />
                          </button>
                          <button
                            type="button"
                            className={styles.actionIconBtn}
                            aria-label="Save"
                            onClick={() => onDownload(item)}
                          >
                            <ArrowDownToLine size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={styles.groupCard}>
                {(() => {
                  const showSizeCol = filter === 'file' || filter === 'media';
                  return (
                    <>
                      <div
                        className={`${styles.groupTableHead} ${
                          showSizeCol ? styles.groupTableColsFile : styles.groupTableColsNote
                        }`}
                      >
                        <div />
                        <div>Name</div>
                        <div>Device</div>
                        {showSizeCol && <div>Size</div>}
                        <div>Time</div>
                        <div />
                      </div>
                      {group.items.map((item) => {
                        const kind = item.raw.kind;
                        const isFile = kind === 'media' || kind === 'file';
                        const isSelf = isOwnFeedItem(item, deviceId, myDeviceName, deviceOptions);
                        const senderId = item.meta.senderDeviceId ?? deviceId ?? '';
                        const senderOpt = deviceOptionMap.get(senderId);
                        const senderName = isSelf
                          ? myDeviceName
                          : senderOpt?.label || item.meta.senderLabel || 'Paired device';
                        const dotColor = senderOpt?.dotColor ?? '#7dd3fc';
                        const copyValue = item.bodyText ?? item.meta.title;
                        const ext = getFileExtension(item.meta.fileName || item.meta.title);
                        const isDownloading = downloadingId === item.raw.id;
                        const pKind = isFile ? getPreviewKind(item) : null;
                        const thumbUrl = isFile ? previewUrls[item.raw.id] : undefined;
                        const linkInfo =
                          kind === 'link' && item.bodyText ? getLinkPreviewInfo(item.bodyText) : null;
                        const isSelected = selectedIds.includes(item.raw.id);
                        const isPinned = pinnedIds.includes(item.raw.id);
                        const canPreview = Boolean((isFile && pKind) || linkInfo?.youtubeEmbedUrl);

                        return (
                          <div
                            key={item.raw.id}
                            className={`${styles.groupRow} ${
                              showSizeCol ? styles.groupTableColsFile : styles.groupTableColsNote
                            } ${isSelected ? styles.groupRowSelected : ''}`}
                          >
                            <button
                              type="button"
                              className={styles.rowCheckBtn}
                              aria-label={
                                isSelected
                                  ? `Deselect ${item.meta.title || 'item'}`
                                  : `Select ${item.meta.title || 'item'}`
                              }
                              aria-pressed={isSelected}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(item.raw.id);
                              }}
                            >
                              <span
                                className={`${styles.itemCheckbox} ${
                                  isSelected ? styles.itemCheckboxChecked : ''
                                }`}
                                aria-hidden="true"
                              >
                                {isSelected ? <Check size={11} strokeWidth={3} /> : null}
                              </span>
                            </button>

                            <div className={styles.groupRowLeft}>
                              {isFile ? (
                                thumbUrl ? (
                                  <button
                                    type="button"
                                    className={styles.thumbBtn}
                                    aria-label={`Preview ${item.meta.fileName || item.meta.title}`}
                                    onClick={() => onPreview(item)}
                                  >
                                    <img
                                      src={thumbUrl}
                                      alt={item.meta.fileName || item.meta.title}
                                      loading="lazy"
                                      decoding="async"
                                      className={styles.thumbImg}
                                    />
                                  </button>
                                ) : (
                                  <div className={styles.fileIconWrap} aria-hidden="true">
                                    <DarkFileBadge ext={ext} />
                                  </div>
                                )
                              ) : linkInfo?.youtubeThumbUrl ? (
                                <a
                                  href={linkInfo.safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={styles.linkThumbWrap}
                                >
                                  <img
                                    src={linkInfo.youtubeThumbUrl}
                                    alt={linkInfo.hostname}
                                    loading="lazy"
                                    decoding="async"
                                    className={styles.thumbImg}
                                  />
                                </a>
                              ) : linkInfo ? (
                                <div className={styles.groupRowIcon} aria-hidden="true">
                                  <img
                                    src={linkInfo.faviconUrl}
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className={styles.linkFavicon}
                                  />
                                </div>
                              ) : (
                                <div className={styles.groupRowIcon} aria-hidden="true">
                                  {kind === 'link' && <Link2 size={14} />}
                                  {kind === 'code' && <Code2 size={14} />}
                                  {kind === 'text' && <StickyNote size={14} />}
                                </div>
                              )}

                              <div className={styles.groupRowBody}>
                                {(() => {
                                  const displayTitle = isFile
                                    ? item.meta.fileName || item.meta.title
                                    : item.bodyText || item.meta.title;
                                  if (kind === 'link' && item.bodyText) {
                                    return linkInfo ? (
                                      <a
                                        href={linkInfo.safeHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={styles.groupRowLink}
                                        title={item.bodyText}
                                      >
                                        {item.bodyText}
                                      </a>
                                    ) : (
                                      <span className={styles.groupRowTitle} title={item.bodyText}>
                                        {item.bodyText}
                                      </span>
                                    );
                                  }

                                  const nameContent = isFile ? (() => {
                                    const { stem, ext: nameExt } = splitFileNameParts(displayTitle);
                                    return (
                                      <span className={styles.nameSplit}>
                                        <span className={styles.nameStem}>{stem}</span>
                                        {nameExt && (
                                          <span className={styles.nameExt}>{nameExt}</span>
                                        )}
                                      </span>
                                    );
                                  })() : (
                                    displayTitle
                                  );

                                  return canPreview ? (
                                    <button
                                      type="button"
                                      className={styles.groupRowTitleBtn}
                                      title={displayTitle}
                                      onClick={() => onPreview(item)}
                                    >
                                      {nameContent}
                                    </button>
                                  ) : (
                                    <div className={styles.groupRowTitle} title={displayTitle}>
                                      {nameContent}
                                    </div>
                                  );
                                })()}
                              </div>
                            </div>

                            <div className={styles.groupRowDevice}>
                              <span
                                className={styles.deviceDot}
                                style={{ backgroundColor: dotColor }}
                                aria-hidden="true"
                              />
                              <span className={styles.groupRowDeviceText}>{senderName}</span>
                            </div>

                            {showSizeCol && (
                              <div className={styles.groupRowMono}>
                                {formatBytes(item.raw.size_bytes)}
                              </div>
                            )}

                            <div className={styles.groupRowMono}>
                              {formatTime(item.raw.created_at)}
                            </div>

                            <div className={styles.groupRowActions}>
                              {isFile ? (
                                <button
                                  type="button"
                                  className={`${styles.actionIconBtn} ${styles.actionPrimaryBtn}`}
                                  aria-label={isDownloading ? 'Saving' : 'Save'}
                                  title={isDownloading ? 'Saving…' : 'Save'}
                                  disabled={isDownloading}
                                  onClick={() => onDownload(item)}
                                >
                                  {isDownloading ? (
                                    <Loader size={13} color="currentColor" />
                                  ) : (
                                    <ArrowDownToLine size={14} />
                                  )}
                                </button>
                              ) : kind === 'link' && linkInfo ? (
                                <a
                                  href={linkInfo.safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`${styles.actionIconBtn} ${styles.actionPrimaryBtn}`}
                                  aria-label="Open link"
                                  title="Open link"
                                >
                                  <ExternalLink size={14} />
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  className={styles.actionIconBtn}
                                  aria-label={copiedId === item.raw.id ? 'Copied' : 'Copy'}
                                  title={copiedId === item.raw.id ? 'Copied' : 'Copy'}
                                  onClick={() => onCopyText(item.raw.id, copyValue)}
                                >
                                  {copiedId === item.raw.id ? (
                                    <Check size={14} />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                </button>
                              )}

                              <Menu position="bottom-end" withinPortal shadow="md">
                                <Menu.Target>
                                  <button
                                    type="button"
                                    className={styles.actionIconBtn}
                                    aria-label="More actions"
                                    title="More actions"
                                  >
                                    <MoreHorizontal size={14} />
                                  </button>
                                </Menu.Target>
                                <Menu.Dropdown className={styles.bubbleMenuDropdown}>
                                  {canPreview && (
                                    <Menu.Item
                                      className={styles.bubbleMenuItem}
                                      leftSection={<Eye size={13} />}
                                      onClick={() => onPreview(item)}
                                    >
                                      Preview
                                    </Menu.Item>
                                  )}
                                  {!isFile && (
                                    <Menu.Item
                                      className={styles.bubbleMenuItem}
                                      leftSection={<Copy size={13} />}
                                      onClick={() => onCopyText(item.raw.id, copyValue)}
                                    >
                                      Copy
                                    </Menu.Item>
                                  )}
                                  <Menu.Item
                                    className={styles.bubbleMenuItem}
                                    leftSection={<Pin size={13} />}
                                    onClick={() => togglePin(item.raw.id)}
                                  >
                                    {isPinned ? 'Unpin' : 'Pin'}
                                  </Menu.Item>
                                  {(kind === 'text' || kind === 'code') && item.bodyText && (
                                    <Menu.Item
                                      className={styles.bubbleMenuItem}
                                      leftSection={<Pencil size={13} />}
                                      onClick={() => onEditItem(item)}
                                    >
                                      Edit
                                    </Menu.Item>
                                  )}
                                  <Menu.Item
                                    className={styles.bubbleMenuItem}
                                    data-danger="true"
                                    leftSection={<Trash2 size={13} />}
                                    onClick={() => onDeleteItem(item.raw.id)}
                                  >
                                    Delete
                                  </Menu.Item>
                                </Menu.Dropdown>
                              </Menu>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
});
