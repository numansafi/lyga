'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Loader, Menu, Modal } from '@mantine/core';
import {
  AlignLeft,
  ArrowDownToLine,
  Check,
  CheckSquare,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FolderDown,
  LayoutGrid,
  Link2,
  List,
  ListFilter,
  MoreHorizontal,
  Pencil,
  Pin,
  Search,
  Share2,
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
  isHeicItem,
  isOwnFeedItem,
  splitFileNameParts,
  type DecryptedFeedItem,
  type DeviceOption,
} from '@/lib/mvp/feed-selectors';
import { useWorkspaceCategory } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

export const WorkspaceCategoryView = memo(function WorkspaceCategoryView() {
  const {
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
    onRequestThumbnail,
    onPrefetchPreview,
    onCancelPrefetchPreview,
    pinnedIds,
    togglePin,
    setPins,
    downloadingId,
    convertingId,
    copiedId,
    onCopyText,
    onPreview,
    onDownload,
    onDownloadAsJpg,
    connectedFolderName,
    onSaveToFolder,
    onBulkSaveToFolder,
    onBulkDownload,
    onBulkShareAlbum,
    onBulkDelete,
    onClearCategory,
    onEditItem,
    onDeleteItem,
    activeDropLinkItemIds,
    onShareItem,
    onTriggerUpload,
    uploadDisabled = false,
    externalLinkPreviews,
  } = useWorkspaceCategory();
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const allSelectedPinned = selectedIds.length > 0 && selectedIds.every((id) => pinnedSet.has(id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [selectionBarOpen, setSelectionBarOpen] = useState(() => selectedIds.length > 0);
  const [clearCategoryOpen, setClearCategoryOpen] = useState(false);
  const [clearingCategory, setClearingCategory] = useState(false);

  useEffect(() => {
    if (selectedIds.length === 0) {
      setConfirmBulkDelete(false);
    } else {
      setSelectionBarOpen(true);
    }
  }, [selectedIds.length]);

  useEffect(() => {
    setSelectionBarOpen(false);
    setClearCategoryOpen(false);
  }, [filter]);

  useEffect(() => {
    if (!confirmBulkDelete) return;
    const timer = window.setTimeout(() => setConfirmBulkDelete(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmBulkDelete]);

  const categoryViewRef = useRef<HTMLDivElement | null>(null);
  const categoryItemById = useMemo(() => {
    const map = new Map<string, DecryptedFeedItem>();
    for (const group of categoryGroups) {
      for (const item of group.items) {
        map.set(item.raw.id, item);
      }
    }
    return map;
  }, [categoryGroups]);
  const visibleItemIds = useMemo(
    () => categoryGroups.flatMap((group) => group.items.map((item) => item.raw.id)),
    [categoryGroups]
  );
  const allVisibleSelected =
    visibleItemIds.length > 0 && visibleItemIds.every((id) => selectedSet.has(id));

  const visibleIds = useMemo(
    () => Array.from(categoryItemById.keys()),
    [categoryItemById]
  );

  useEffect(() => {
    if (visibleItemIds.length === 0) {
      setSelectionBarOpen(false);
    }
  }, [visibleItemIds.length]);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  const someSelected = !allSelected && visibleIds.some((id) => selectedSet.has(id));

  useEffect(() => {
    if (filter !== 'media' && filter !== 'file') return;
    const container = categoryViewRef.current;
    if (!container) return;
    const targets = container.querySelectorAll<HTMLElement>('[data-thumb-item-id]');
    if (targets.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => {
        const id = el.dataset.thumbItemId;
        const item = id ? categoryItemById.get(id) : undefined;
        if (item) onRequestThumbnail(item);
      });
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const id = el.dataset.thumbItemId;
          const item = id ? categoryItemById.get(id) : undefined;
          if (item) onRequestThumbnail(item);
          observer.unobserve(el);
        }
      },
      { rootMargin: '200px 0px' }
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [categoryItemById, filter, mediaView, onRequestThumbnail]);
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
  const hasActiveFilter = deviceFilter !== 'all' || sortBy !== 'newest';
  const totalDeviceItemCount = deviceOptions.reduce((sum, d) => sum + d.count, 0);
  const itemNoun = (count: number) => {
    if (filter === 'text') return count === 1 ? 'note' : 'notes';
    if (filter === 'link') return count === 1 ? 'link' : 'links';
    if (filter === 'file') return count === 1 ? 'file' : 'files';
    if (filter === 'code') return count === 1 ? 'snippet' : 'snippets';
    return count === 1 ? 'item' : 'items';
  };
  const clearableCategory =
    filter === 'text' || filter === 'media' || filter === 'link' || filter === 'file'
      ? filter
      : null;
  const categoryPlural =
    filter === 'text'
      ? 'notes'
      : filter === 'media'
        ? 'media'
        : filter === 'link'
          ? 'links'
          : filter === 'file'
            ? 'files'
            : 'items';
  const categoryTotalCount = totalDeviceItemCount;
  const summaryText =
    deviceFilter !== 'all' && !searchQuery
      ? `${visibleIds.length} of ${totalDeviceItemCount} ${itemNoun(totalDeviceItemCount)}`
      : `${visibleIds.length} ${itemNoun(visibleIds.length)}`;
  const searchPlaceholder =
    filter === 'text'
      ? 'Search notes…'
      : filter === 'media'
        ? 'Search media…'
        : filter === 'link'
          ? 'Search links…'
          : filter === 'code'
            ? 'Search code…'
            : 'Search files…';

  return (
    <div ref={categoryViewRef} className={styles.categoryView}>
      <div className={styles.categoryToolbar}>
        <div className={styles.commandBarRow}>
          <div className={`${styles.categorySummaryGroup} ${hasActiveFilter ? styles.categorySummaryGroupActive : ''}`}>
            <span className={styles.categorySummary}>{summaryText}</span>

            {activeDevice && (
              <button
                type="button"
                className={styles.activeFilterChip}
                onClick={() => setDeviceFilter('all')}
                aria-label={`Clear ${activeDevice.label} filter`}
              >
                <span
                  className={styles.deviceDot}
                  style={{ backgroundColor: activeDevice.dotColor }}
                  aria-hidden="true"
                />
                <span>{activeDevice.label}</span>
                <X size={11} className={styles.activeFilterChipClose} aria-hidden="true" />
              </button>
            )}

            {sortBy !== 'newest' && (
              <button
                type="button"
                className={styles.activeFilterChip}
                onClick={() => setSortBy('newest')}
                aria-label={`Reset sort from ${sortLabel} to Newest`}
              >
                <span>{sortLabel}</span>
                <X size={11} className={styles.activeFilterChipClose} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className={styles.commandControls}>
            <div className={styles.categorySearchWrap}>
              <Search size={13} className={styles.categorySearchIcon} aria-hidden="true" />
              <input
                data-category-search-input="true"
                type="search"
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                className={styles.categorySearchInput}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.currentTarget.value)}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className={styles.categorySearchClearBtn}
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : (
                <kbd className={styles.categorySearchKbd} aria-hidden="true">/</kbd>
              )}
            </div>

            <div className={styles.commandActionBtns}>
            {filter === 'media' && (
              <button
                type="button"
                className={styles.commandControlBtn}
                aria-label={mediaView === 'list' ? 'Switch to grid view' : 'Switch to list view'}
                title={mediaView === 'list' ? 'Grid view' : 'List view'}
                onClick={() => setMediaView(mediaView === 'list' ? 'grid' : 'list')}
              >
                {mediaView === 'list' ? (
                  <LayoutGrid size={14} aria-hidden="true" />
                ) : (
                  <List size={14} aria-hidden="true" />
                )}
              </button>
            )}

            {visibleIds.length > 0 && (
              <button
                type="button"
                className={`${styles.commandControlBtn} ${
                  selectionBarOpen ? styles.commandControlBtnActive : ''
                }`}
                aria-label={selectionBarOpen ? 'Done selecting' : 'Select items'}
                aria-pressed={selectionBarOpen}
                title={selectionBarOpen ? 'Done selecting' : 'Select items'}
                onClick={() => {
                  if (selectionBarOpen) {
                    setSelectedIds([]);
                    setSelectionBarOpen(false);
                  } else {
                    setSelectionBarOpen(true);
                  }
                }}
              >
                <CheckSquare size={14} aria-hidden="true" />
              </button>
            )}

            <Menu
              position="bottom-end"
              offset={{ mainAxis: 10, crossAxis: 8 }}
              middlewares={{ flip: true, shift: { padding: 8 } }}
              withinPortal
              shadow="md"
              width={264}
            >
              <Menu.Target>
                <button
                  type="button"
                  aria-label="Filter and options"
                  title="Filter & options"
                  className={`${styles.commandControlBtn} ${
                    hasActiveFilter
                      ? styles.commandControlBtnActive
                      : ''
                  }`}
                >
                  <ListFilter size={14} aria-hidden="true" />
                </button>
              </Menu.Target>
              <Menu.Dropdown className={`${styles.bubbleMenuDropdown} ${styles.filterMenuDropdown}`}>
                <div className={styles.filterSection}>
                  <div className={styles.filterSectionLabel}>Sort</div>
                  <div
                    className={styles.filterSegmentGroup}
                    style={{
                      gridTemplateColumns: `repeat(${sortOptions.length}, minmax(0, 1fr))`,
                    }}
                    role="group"
                    aria-label="Sort by"
                  >
                    {sortOptions.map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`${styles.filterSegmentBtn} ${
                          sortBy === key ? styles.filterSegmentBtnActive : ''
                        }`}
                        aria-pressed={sortBy === key}
                        onClick={() => setSortBy(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.filterSection}>
                  <div className={styles.filterSectionLabel}>Device</div>
                  <div className={styles.filterChipGrid} role="group" aria-label="Filter by device">
                    <button
                      type="button"
                      className={`${styles.filterChip} ${
                        deviceFilter === 'all' ? styles.filterChipActive : ''
                      }`}
                      aria-pressed={deviceFilter === 'all'}
                      onClick={() => setDeviceFilter('all')}
                    >
                      <span>All</span>
                      <span className={styles.filterChipCount}>{totalDeviceItemCount}</span>
                    </button>
                    {deviceOptions.map((dev) => (
                      <button
                        key={dev.id}
                        type="button"
                        className={`${styles.filterChip} ${
                          deviceFilter === dev.id ? styles.filterChipActive : ''
                        }`}
                        aria-pressed={deviceFilter === dev.id}
                        onClick={() => setDeviceFilter(dev.id)}
                      >
                        <span
                          className={styles.deviceDot}
                          style={{ backgroundColor: dev.dotColor }}
                          aria-hidden="true"
                        />
                        <span className={styles.filterChipLabel}>{dev.label}</span>
                        <span className={styles.filterChipCount}>{dev.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </Menu.Dropdown>
            </Menu>

            {(filter === 'media' || filter === 'file') && (
              <button
                type="button"
                className={styles.commandUploadBtn}
                disabled={uploadDisabled}
                aria-label={filter === 'media' ? 'Upload media' : 'Upload files'}
                onClick={onTriggerUpload}
              >
                <UploadCloud size={14} aria-hidden="true" />
                <span className={styles.bulkDesktopLabel}>Upload</span>
              </button>
            )}

            {clearableCategory && onClearCategory && categoryTotalCount > 0 && (
              <button
                type="button"
                className={styles.commandClearBtn}
                aria-label={`Clear all ${categoryPlural}`}
                title={`Clear all ${categoryPlural}`}
                onClick={() => setClearCategoryOpen(true)}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span className={styles.bulkDesktopLabel}>Clear</span>
              </button>
            )}
            </div>
          </div>
        </div>

        {(selectedIds.length > 0 || selectionBarOpen) && (
          <div className={styles.bulkBar}>
            <div className={styles.bulkMeta}>
              <span
                className={styles.bulkCount}
                data-single={visibleItemIds.length <= 1 && selectedIds.length > 0 ? 'true' : undefined}
              >
                {selectedIds.length} selected
              </span>
              {visibleItemIds.length > 0 && (visibleItemIds.length > 1 || selectedIds.length === 0) && (
                <button
                  type="button"
                  className={styles.bulkSelectAllBtn}
                  aria-label={allVisibleSelected ? 'Deselect all' : `Select all (${visibleItemIds.length})`}
                  onClick={() => setSelectedIds(allVisibleSelected ? [] : visibleItemIds)}
                >
                  <span className={styles.bulkBtnChip}>
                    <span className={styles.bulkDesktopLabel}>
                      {allVisibleSelected ? 'Deselect all' : `Select all (${visibleItemIds.length})`}
                    </span>
                    <span className={styles.bulkMobileLabel} aria-hidden="true">
                      {selectedIds.length}/{visibleItemIds.length} · {allVisibleSelected ? 'None' : 'All'}
                    </span>
                  </span>
                </button>
              )}
            </div>
            <div className={styles.bulkActions}>
              <button
                type="button"
                className={`${styles.previewBtn} ${allSelectedPinned ? styles.pinActiveBtn : ''}`}
                disabled={selectedIds.length === 0}
                aria-label={allSelectedPinned ? 'Unpin selected' : 'Pin selected'}
                title={allSelectedPinned ? 'Unpin selected' : 'Pin selected'}
                onClick={() => setPins(selectedIds, !allSelectedPinned)}
              >
                <span className={styles.bulkBtnChip}>
                  <Pin size={13} aria-hidden="true" />
                  <span className={styles.bulkDesktopLabel}>
                    {allSelectedPinned ? 'Unpin' : 'Pin'}
                  </span>
                </span>
              </button>
              {connectedFolderName &&
                onBulkSaveToFolder &&
                (filter === 'file' || filter === 'media') && (
                  <button
                    type="button"
                    className={styles.previewBtn}
                    disabled={selectedIds.length === 0}
                    aria-label={
                      selectedIds.length > 0
                        ? `Save ${selectedIds.length} to ${connectedFolderName}`
                        : `Save to ${connectedFolderName}`
                    }
                    onClick={onBulkSaveToFolder}
                  >
                    <span className={styles.bulkBtnChip}>
                      <FolderDown size={13} aria-hidden="true" />
                      <span className={styles.bulkDesktopLabel}>
                        {selectedIds.length > 0
                          ? `Save ${selectedIds.length} to ${connectedFolderName}`
                          : `Save to ${connectedFolderName}`}
                      </span>
                    </span>
                  </button>
                )}
              {(filter === 'file' || filter === 'media') &&
                !(connectedFolderName && onBulkSaveToFolder) && (
                <button
                  type="button"
                  className={styles.previewBtn}
                  disabled={selectedIds.length === 0}
                  aria-label={selectedIds.length > 1 ? `Save ${selectedIds.length}` : 'Save'}
                  onClick={onBulkDownload}
                >
                  <span className={styles.bulkBtnChip}>
                    <ArrowDownToLine size={13} aria-hidden="true" />
                    <span className={styles.bulkDesktopLabel}>
                      {selectedIds.length > 1 ? `Save ${selectedIds.length}` : 'Save'}
                    </span>
                  </span>
                </button>
              )}
              {onBulkShareAlbum && (
                <button
                  type="button"
                  className={styles.previewBtn}
                  disabled={selectedIds.length === 0}
                  aria-label={selectedIds.length >= 2 && filter === 'media' ? 'Share album' : 'Share'}
                  onClick={onBulkShareAlbum}
                >
                  <span className={styles.bulkBtnChip}>
                    <Share2 size={13} aria-hidden="true" />
                    <span className={styles.bulkDesktopLabel}>
                      {selectedIds.length >= 2 && filter === 'media' ? 'Share album' : 'Share'}
                    </span>
                  </span>
                </button>
              )}
              <button
                type="button"
                className={`${styles.bulkDeleteBtn} ${
                  confirmBulkDelete ? styles.removeDevConfirm : ''
                }`}
                disabled={selectedIds.length === 0}
                aria-label={confirmBulkDelete ? 'Confirm delete?' : 'Delete'}
                onClick={() => {
                  if (confirmBulkDelete) {
                    setConfirmBulkDelete(false);
                    setSelectionBarOpen(false);
                    onBulkDelete();
                  } else {
                    setConfirmBulkDelete(true);
                  }
                }}
              >
                <span className={styles.bulkBtnChip}>
                  <Trash2 size={13} aria-hidden="true" />
                  <span className={styles.bulkDesktopLabel}>
                    {confirmBulkDelete ? 'Confirm delete?' : 'Delete'}
                  </span>
                  {confirmBulkDelete && (
                    <span className={styles.bulkMobileLabel} aria-hidden="true">
                      Confirm?
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                className={styles.actionIconBtn}
                aria-label="Clear selection"
                title="Clear selection"
                onClick={() => {
                  setSelectedIds([]);
                  setSelectionBarOpen(false);
                }}
              >
                <span className={styles.bulkBtnChip}>
                  <X size={13} aria-hidden="true" />
                </span>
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
                ? 'No notes yet. Write one below to save it here.'
                : filter === 'media'
                  ? 'No photos or videos yet. Click Upload or drop files anywhere.'
                  : filter === 'link'
                    ? 'No links yet. Paste a URL below to save it here.'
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
                  const pKind = getPreviewKind(item);
                  const thumbUrl = pKind === 'image' ? previewUrls[item.raw.id] : undefined;
                  const needsLazyThumb =
                    !thumbUrl && pKind === 'image' && Boolean(item.raw.blob_key);
                  const ext = getFileExtension(item.meta.fileName || item.meta.title);
                  const isSelected = selectedSet.has(item.raw.id);
                  const isPinned = pinnedSet.has(item.raw.id);
                  const isShared = activeDropLinkItemIds.has(item.raw.id);
                  return (
                    <div
                      key={item.raw.id}
                      data-thumb-item-id={needsLazyThumb ? item.raw.id : undefined}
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
                      {isShared && (
                        <span className={styles.mediaTileSharedPill} data-testid="shared-badge">
                          <Share2 size={10} aria-hidden="true" />
                          <span>Shared</span>
                        </span>
                      )}
                      <button
                        type="button"
                        className={styles.mediaTilePreview}
                        aria-label={`Preview ${item.meta.fileName || item.meta.title}`}
                        onPointerEnter={
                          pKind === 'image' ? () => onPrefetchPreview?.(item) : undefined
                        }
                        onPointerLeave={
                          pKind === 'image'
                            ? () => onCancelPrefetchPreview?.(item.raw.id)
                            : undefined
                        }
                        onFocus={pKind === 'image' ? () => onPrefetchPreview?.(item) : undefined}
                        onBlur={
                          pKind === 'image'
                            ? () => onCancelPrefetchPreview?.(item.raw.id)
                            : undefined
                        }
                        onPointerDown={
                          pKind === 'image'
                            ? (e) => {
                                if (e.pointerType !== 'touch') {
                                  onPrefetchPreview?.(item, { immediate: true });
                                }
                              }
                            : undefined
                        }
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
                            aria-label={
                              connectedFolderName && onSaveToFolder
                                ? `Save to ${connectedFolderName}`
                                : 'Save'
                            }
                            title={
                              connectedFolderName && onSaveToFolder
                                ? `Save to ${connectedFolderName}`
                                : 'Save'
                            }
                            onClick={() =>
                              connectedFolderName && onSaveToFolder
                                ? onSaveToFolder(item)
                                : onDownload(item)
                            }
                          >
                            <ArrowDownToLine size={13} />
                          </button>
                          <Menu position="bottom-end" withinPortal shadow="md">
                            <Menu.Target>
                              <button
                                type="button"
                                className={styles.actionIconBtn}
                                aria-label="More actions"
                                title="More actions"
                              >
                                <MoreHorizontal size={13} />
                              </button>
                            </Menu.Target>
                            <Menu.Dropdown className={styles.bubbleMenuDropdown}>
                              {pKind && (
                                <Menu.Item
                                  className={styles.bubbleMenuItem}
                                  leftSection={<Eye size={13} />}
                                  onClick={() => onPreview(item)}
                                >
                                  Preview
                                </Menu.Item>
                              )}
                              {connectedFolderName && onSaveToFolder && (
                                <Menu.Item
                                  className={styles.bubbleMenuItem}
                                  leftSection={<ArrowDownToLine size={13} />}
                                  onClick={() => onDownload(item)}
                                >
                                  Download copy
                                </Menu.Item>
                              )}
                              {isHeicItem(item) && (
                                <Menu.Item
                                  className={styles.bubbleMenuItem}
                                  leftSection={<ArrowDownToLine size={13} />}
                                  disabled={convertingId === item.raw.id}
                                  onClick={() => onDownloadAsJpg(item)}
                                >
                                  {convertingId === item.raw.id ? 'Converting…' : 'Save as JPG'}
                                </Menu.Item>
                              )}
                              <Menu.Item
                                className={styles.bubbleMenuItem}
                                leftSection={<Share2 size={13} />}
                                onClick={() => onShareItem(item)}
                              >
                                Share
                              </Menu.Item>
                              <Menu.Item
                                className={styles.bubbleMenuItem}
                                leftSection={<Pin size={13} />}
                                onClick={() => togglePin(item.raw.id)}
                              >
                                {isPinned ? 'Unpin' : 'Pin'}
                              </Menu.Item>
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
                        const thumbUrl = isFile && pKind === 'image' ? previewUrls[item.raw.id] : undefined;
                        const needsLazyThumb =
                          isFile &&
                          pKind === 'image' &&
                          !thumbUrl &&
                          Boolean(item.raw.blob_key);
                        const linkInfo =
                          kind === 'link' && item.bodyText ? getLinkPreviewInfo(item.bodyText) : null;
                        const isSelected = selectedSet.has(item.raw.id);
                        const isPinned = pinnedSet.has(item.raw.id);
                        const isShared = activeDropLinkItemIds.has(item.raw.id);
                        const canPreview = Boolean(
                          (isFile && pKind) || (externalLinkPreviews && linkInfo?.youtubeEmbedUrl)
                        );

                        return (
                          <div
                            key={item.raw.id}
                            data-thumb-item-id={needsLazyThumb ? item.raw.id : undefined}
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
                                {isSelected ? <Check size={9} strokeWidth={3.2} /> : null}
                              </span>
                            </button>

                            <div className={styles.groupRowLeft}>
                              {isFile ? (
                                thumbUrl ? (
                                  <button
                                    type="button"
                                    className={styles.thumbBtn}
                                    aria-label={`Preview ${item.meta.fileName || item.meta.title}`}
                                    onPointerEnter={
                                      pKind === 'image' ? () => onPrefetchPreview?.(item) : undefined
                                    }
                                    onPointerLeave={
                                      pKind === 'image'
                                        ? () => onCancelPrefetchPreview?.(item.raw.id)
                                        : undefined
                                    }
                                    onFocus={
                                      pKind === 'image' ? () => onPrefetchPreview?.(item) : undefined
                                    }
                                    onBlur={
                                      pKind === 'image'
                                        ? () => onCancelPrefetchPreview?.(item.raw.id)
                                        : undefined
                                    }
                                    onPointerDown={
                                      pKind === 'image'
                                        ? (e) => {
                                            if (e.pointerType !== 'touch') {
                                              onPrefetchPreview?.(item, { immediate: true });
                                            }
                                          }
                                        : undefined
                                    }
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
                                ) : pKind ? (
                                  <button
                                    type="button"
                                    className={styles.thumbBtn}
                                    aria-label={`Preview ${item.meta.fileName || item.meta.title}`}
                                    title="Click to preview"
                                    onClick={() => onPreview(item)}
                                  >
                                    <DarkFileBadge ext={ext} />
                                  </button>
                                ) : (
                                  <div className={styles.fileIconWrap} aria-hidden="true">
                                    <DarkFileBadge ext={ext} />
                                  </div>
                                )
                              ) : externalLinkPreviews && linkInfo?.youtubeThumbUrl ? (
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
                              ) : externalLinkPreviews && linkInfo ? (
                                <div className={styles.groupRowIcon} aria-hidden="true">
                                  <img
                                    src={linkInfo.faviconUrl}
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className={styles.linkFavicon}
                                  />
                                </div>
                              ) : kind === 'text' ? (
                                <div className={styles.groupRowNoteGlyph} aria-hidden="true">
                                  <AlignLeft size={15} />
                                </div>
                              ) : (
                                <div className={styles.groupRowIcon} aria-hidden="true">
                                  {kind === 'link' && <Link2 size={14} />}
                                  {kind === 'code' && <Code2 size={14} />}
                                </div>
                              )}

                              <div className={styles.groupRowBody}>
                                <div className={styles.groupRowTitleRow}>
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
                                        onPointerEnter={
                                          pKind === 'image'
                                            ? () => onPrefetchPreview?.(item)
                                            : undefined
                                        }
                                        onPointerLeave={
                                          pKind === 'image'
                                            ? () => onCancelPrefetchPreview?.(item.raw.id)
                                            : undefined
                                        }
                                        onFocus={
                                          pKind === 'image'
                                            ? () => onPrefetchPreview?.(item)
                                            : undefined
                                        }
                                        onBlur={
                                          pKind === 'image'
                                            ? () => onCancelPrefetchPreview?.(item.raw.id)
                                            : undefined
                                        }
                                        onPointerDown={
                                          pKind === 'image'
                                            ? (e) => {
                                                if (e.pointerType !== 'touch') {
                                                  onPrefetchPreview?.(item, { immediate: true });
                                                }
                                              }
                                            : undefined
                                        }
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
                                  {isShared && (
                                    <span className={styles.sharedBadge} data-testid="shared-badge">
                                      <Share2 size={10} aria-hidden="true" />
                                      <span>Shared</span>
                                    </span>
                                  )}
                                </div>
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
                                  aria-label={
                                    isDownloading
                                      ? 'Saving'
                                      : connectedFolderName && onSaveToFolder
                                        ? `Save to ${connectedFolderName}`
                                        : 'Save'
                                  }
                                  title={
                                    isDownloading
                                      ? 'Saving…'
                                      : connectedFolderName && onSaveToFolder
                                        ? `Save to ${connectedFolderName}`
                                        : 'Save'
                                  }
                                  disabled={isDownloading}
                                  onClick={() =>
                                    connectedFolderName && onSaveToFolder
                                      ? onSaveToFolder(item)
                                      : onDownload(item)
                                  }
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
                                  className={`${styles.actionIconBtn} ${styles.actionPrimaryBtn}`}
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
                                  {isFile && connectedFolderName && onSaveToFolder && (
                                    <Menu.Item
                                      className={styles.bubbleMenuItem}
                                      leftSection={<ArrowDownToLine size={13} />}
                                      onClick={() => onDownload(item)}
                                    >
                                      Download copy
                                    </Menu.Item>
                                  )}
                                  {isHeicItem(item) && (
                                    <Menu.Item
                                      className={styles.bubbleMenuItem}
                                      leftSection={<ArrowDownToLine size={13} />}
                                      disabled={convertingId === item.raw.id}
                                      onClick={() => onDownloadAsJpg(item)}
                                    >
                                      {convertingId === item.raw.id ? 'Converting…' : 'Save as JPG'}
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
                                    leftSection={<Share2 size={13} />}
                                    onClick={() => onShareItem(item)}
                                  >
                                    Share
                                  </Menu.Item>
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

      {clearCategoryOpen && clearableCategory && onClearCategory && (
        <Modal
          opened={clearCategoryOpen}
          onClose={() => {
            if (!clearingCategory) setClearCategoryOpen(false);
          }}
          title={`Clear all ${categoryPlural}?`}
          centered
          classNames={{
            inner: styles.darkModalInner,
            content: styles.darkModalContent,
            header: styles.darkModalHeader,
            title: styles.darkModalTitle,
            close: styles.darkModalClose,
            body: styles.darkModalBody,
          }}
          closeButtonProps={{ 'aria-label': 'Close modal' }}
        >
          <div className={styles.modalStack}>
            <p className={styles.modalConfirmCopy}>
              This permanently deletes all {categoryTotalCount.toLocaleString()}{' '}
              {itemNoun(categoryTotalCount)} in this tab from your encrypted storage. Other tabs
              stay intact.
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={clearingCategory}
                onClick={() => setClearCategoryOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={clearingCategory}
                onClick={() => {
                  setClearingCategory(true);
                  void Promise.resolve(onClearCategory(clearableCategory))
                    .then(() => {
                      setSelectedIds([]);
                      setSelectionBarOpen(false);
                      setClearCategoryOpen(false);
                    })
                    .finally(() => {
                      setClearingCategory(false);
                    });
                }}
              >
                {clearingCategory
                  ? 'Clearing…'
                  : `Clear ${categoryTotalCount.toLocaleString()} ${itemNoun(categoryTotalCount)}`}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
});
