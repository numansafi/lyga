'use client';

import { memo, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Drawer, Loader, Menu } from '@mantine/core';
import {
  ArrowDownToLine,
  ArrowUpDown,
  Check,
  ChevronDown,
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
  SlidersHorizontal,
  StickyNote,
  Trash2,
  UploadCloud,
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
  onTriggerUpload: () => void;
  uploadDisabled?: boolean;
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
  onTriggerUpload,
  uploadDisabled = false,
}: WorkspaceCategoryViewProps) {
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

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
  const activeDevice = deviceFilter === 'all' ? null : deviceOptionMap.get(deviceFilter) ?? null;
  const hasLargestSort = filter === 'file' || filter === 'media';
  const sortLabel = sortBy === 'newest' ? 'Newest' : sortBy === 'oldest' ? 'Oldest' : 'Largest';
  const sortOptions: ReadonlyArray<readonly ['newest' | 'oldest' | 'largest', string]> = hasLargestSort
    ? [
        ['newest', 'Newest'],
        ['oldest', 'Oldest'],
        ['largest', 'Largest'],
      ]
    : [
        ['newest', 'Newest'],
        ['oldest', 'Oldest'],
      ];
  const hasActiveMobileFilter = deviceFilter !== 'all' || sortBy !== 'newest';
  const hasActiveSheetState =
    hasActiveMobileFilter || (filter === 'media' && mediaView === 'list');
  const totalDeviceItemCount = deviceOptions.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className={styles.categoryView}>
      <div className={styles.categoryToolbar}>
        <div className={styles.commandBarRow}>
          <div className={styles.commandSearchBox}>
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
            {searchQuery && (
              <button
                type="button"
                className={styles.floatingToastClose}
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <span className={styles.commandDivider} aria-hidden="true" />

          <div className={styles.commandControls}>
            <div className={styles.desktopFilterControls}>
              <Menu position="bottom-end" withinPortal shadow="md">
                <Menu.Target>
                  <button
                    type="button"
                    aria-label="Filter by device"
                    className={`${styles.commandControlBtn} ${
                      activeDevice ? styles.commandControlBtnActive : ''
                    }`}
                  >
                    {activeDevice && (
                      <span
                        className={styles.deviceDot}
                        style={{ backgroundColor: activeDevice.dotColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span className={styles.commandControlLabel}>
                      {activeDevice ? activeDevice.label : 'All devices'}
                    </span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                </Menu.Target>
                <Menu.Dropdown className={styles.bubbleMenuDropdown}>
                  <Menu.Item
                    className={styles.bubbleMenuItem}
                    data-active={deviceFilter === 'all' ? 'true' : undefined}
                    rightSection={
                      <span className={styles.deviceMenuMeta}>{totalDeviceItemCount}</span>
                    }
                    onClick={() => setDeviceFilter('all')}
                  >
                    All devices
                  </Menu.Item>
                  {deviceOptions.map((dev) => (
                    <Menu.Item
                      key={dev.id}
                      className={styles.bubbleMenuItem}
                      data-active={deviceFilter === dev.id ? 'true' : undefined}
                      leftSection={
                        <span
                          className={styles.deviceDot}
                          style={{ backgroundColor: dev.dotColor }}
                          aria-hidden="true"
                        />
                      }
                      rightSection={<span className={styles.deviceMenuMeta}>{dev.count}</span>}
                      onClick={() => setDeviceFilter(dev.id)}
                    >
                      {dev.label}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>

              {hasLargestSort ? (
                <Menu position="bottom-end" withinPortal shadow="md">
                  <Menu.Target>
                    <button
                      type="button"
                      aria-label="Sort items"
                      className={`${styles.commandControlBtn} ${
                        sortBy !== 'newest' ? styles.commandControlBtnActive : ''
                      }`}
                    >
                      <ArrowUpDown size={13} aria-hidden="true" />
                      <span>{sortLabel}</span>
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  </Menu.Target>
                  <Menu.Dropdown className={styles.bubbleMenuDropdown}>
                    {sortOptions.map(([key, label]) => (
                      <Menu.Item
                        key={key}
                        className={styles.bubbleMenuItem}
                        rightSection={sortBy === key ? <Check size={13} /> : null}
                        onClick={() => setSortBy(key)}
                      >
                        {label}
                      </Menu.Item>
                    ))}
                  </Menu.Dropdown>
                </Menu>
              ) : (
                <button
                  type="button"
                  aria-label={`Sort order: ${sortLabel}. Click to switch.`}
                  className={`${styles.commandControlBtn} ${
                    sortBy !== 'newest' ? styles.commandControlBtnActive : ''
                  }`}
                  onClick={() => setSortBy(sortBy === 'newest' ? 'oldest' : 'newest')}
                >
                  <ArrowUpDown size={13} aria-hidden="true" />
                  <span>{sortLabel}</span>
                </button>
              )}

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

            <button
              type="button"
              className={`${styles.mobileFilterBtn} ${
                hasActiveSheetState ? styles.commandControlBtnActive : ''
              }`}
              aria-label="Filter and sort"
              aria-expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {hasActiveSheetState && <span className={styles.mobileFilterDot} aria-hidden="true" />}
            </button>

            <button
              type="button"
              data-has-selection={someSelected || allSelected ? 'true' : undefined}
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
              <span className={styles.masterCheckLabel}>
                {someSelected || allSelected ? `${selectedIds.length}` : 'Select'}
              </span>
            </button>

            {(filter === 'media' || filter === 'file') && (
              <button
                type="button"
                className={styles.commandUploadBtn}
                disabled={uploadDisabled}
                aria-label={filter === 'media' ? 'Upload media' : 'Upload files'}
                onClick={onTriggerUpload}
              >
                <UploadCloud size={14} aria-hidden="true" />
                <span>Upload</span>
              </button>
            )}
          </div>
        </div>

        {hasActiveMobileFilter && (
          <div className={styles.mobileActiveFilterRow}>
            <button
              type="button"
              className={styles.mobileActiveFilterChip}
              onClick={() => {
                setDeviceFilter('all');
                setSortBy('newest');
              }}
              aria-label="Clear active filters"
            >
              {activeDevice && (
                <span
                  className={styles.deviceDot}
                  style={{ backgroundColor: activeDevice.dotColor }}
                  aria-hidden="true"
                />
              )}
              <span>
                {[
                  activeDevice ? activeDevice.label : null,
                  sortBy !== 'newest' ? sortLabel : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}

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
                  ? 'No photos or videos yet. Click Upload or drop files anywhere.'
                  : filter === 'link'
                    ? 'No saved links yet. Paste a URL in All to capture it here.'
                    : 'No files yet. Click Upload or drop documents anywhere.'}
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
