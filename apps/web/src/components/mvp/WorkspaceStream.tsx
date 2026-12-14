'use client';

import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import Link from 'next/link';
import { Loader, Menu } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Eye,
  FolderDown,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Pin,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { DarkFileBadge } from '@/components/mvp/DarkFileBadge';
import {
  formatBubbleFileName,
  formatBytes,
  formatExpiryRemaining,
  formatTime,
  getFileExtension,
  getLinkPreviewInfo,
  isHeicItem,
  getPreviewKind,
  isOwnFeedItem,
  isSafeImageThumbDataUrl,
  type DecryptedFeedItem,
  type DeviceOption,
} from '@/lib/mvp/feed-selectors';
import { useWorkspaceStream } from '@/lib/mvp/workspace-client-store';
import { isExpiringWithinWindow } from '@/lib/mvp/upgrade-context';
import styles from '@/app/app/Workspace.module.css';

export const WorkspaceStream = memo(function WorkspaceStream() {
  const {
    chronologicalItems,
    deviceId,
    activeDevices,
    myDeviceName,
    deviceOptionMap,
    peerColorMap,
    previewUrls,
    onPrefetchPreview,
    onCancelPrefetchPreview,
    onPrefetchDownloadUrls,
    pinnedIds,
    togglePin,
    copiedId,
    onCopyText,
    selectedBubbleId,
    setSelectedBubbleId,
    downloadingId,
    convertingId,
    onPreview,
    onDownload,
    onDownloadAsJpg,
    connectedFolderName,
    onSaveToFolder,
    onEditItem,
    onDeleteItem,
    activeDropLinkItemIds,
    onShareItem,
    isPro,
    onRequireProExpiry,
    onTriggerUpload,
    onTriggerPair,
    emptyCta,
    showQr = false,
    isDecrypting = false,
    bottomRef,
  } = useWorkspaceStream();
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const streamWrapRef = useRef<HTMLDivElement | null>(null);
  const prefetchedUrlIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!onPrefetchDownloadUrls) return;
    const container = streamWrapRef.current;
    if (!container) return;
    const targets = container.querySelectorAll<HTMLElement>('[data-stream-image-id]');
    if (targets.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      const ids: string[] = [];
      targets.forEach((el) => {
        const id = el.dataset.streamImageId;
        if (id && !prefetchedUrlIdsRef.current.has(id)) {
          prefetchedUrlIdsRef.current.add(id);
          ids.push(id);
        }
      });
      if (ids.length >= 2) onPrefetchDownloadUrls(ids);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const batch: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const id = el.dataset.streamImageId;
          if (id && !prefetchedUrlIdsRef.current.has(id)) {
            prefetchedUrlIdsRef.current.add(id);
            batch.push(id);
          }
          observer.unobserve(el);
        }
        if (batch.length >= 2) {
          onPrefetchDownloadUrls(batch);
        }
      },
      { rootMargin: '200px 0px' }
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [chronologicalItems, onPrefetchDownloadUrls]);

  return (
    <>
      {chronologicalItems.length === 0 && isDecrypting ? (
        <div className={styles.decryptingStream} aria-label="Decrypting messages" aria-busy="true">
          <div className={`${styles.msgRow} ${styles.msgIn}`}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonBubbleIn}`} />
          </div>
          <div className={`${styles.msgRow} ${styles.msgOut}`}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonBubbleOut}`} />
          </div>
          <div className={`${styles.msgRow} ${styles.msgIn}`}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonBubbleInShort}`} />
          </div>
        </div>
      ) : chronologicalItems.length === 0 ? (
        <>
          <div className={styles.dayPillWrap}>
            <span className={styles.dayPill}>
              <Lock size={11} aria-hidden="true" />
              Only your paired devices can unlock this chat
            </span>
          </div>
          {(() => {
            const hasPairedSecondDevice = activeDevices.length >= 2;
            return (
              <div className={styles.emptyThread}>
                <div className={styles.emptyIcon} aria-hidden="true">
                  <Send size={18} />
                </div>
                <h2 className={styles.emptyTitle}>Your encrypted thread is ready</h2>
                <p className={styles.emptyCopy}>
                  {hasPairedSecondDevice
                    ? 'Send a note, link, code snippet, or drag a 4K video anywhere here. Everything arrives encrypted at full original quality.'
                    : 'Pair your second device once, then drop 4K videos, photos, links, or notes at full original quality.'}
                </p>
                <ol className={styles.emptySteps} aria-label="Getting started">
                  <li className={`${styles.emptyStep} ${styles.emptyStepDone}`}>
                    <span className={styles.emptyStepBadge} aria-hidden="true">
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span className={styles.emptyStepText}>Workspace encrypted &amp; ready</span>
                  </li>
                  <li
                    className={`${styles.emptyStep} ${
                      hasPairedSecondDevice ? styles.emptyStepDone : styles.emptyStepActive
                    }`}
                  >
                    <span className={styles.emptyStepBadge} aria-hidden="true">
                      {hasPairedSecondDevice ? <Check size={11} strokeWidth={3} /> : '2'}
                    </span>
                    <span className={styles.emptyStepText}>
                      <span>Connect your phone or computer</span>
                      {!hasPairedSecondDevice && (
                        <span className={styles.emptyStepHint}>
                          {showQr
                            ? 'Scan the QR code on the right to link'
                            : 'Tap Pair another device below to scan'}
                        </span>
                      )}
                    </span>
                  </li>
                  <li
                    className={`${styles.emptyStep} ${
                      hasPairedSecondDevice ? styles.emptyStepActive : ''
                    }`}
                  >
                    <span className={styles.emptyStepBadge} aria-hidden="true">
                      3
                    </span>
                    <span className={styles.emptyStepText}>
                      Drop your first photo, video, or note
                    </span>
                  </li>
                </ol>
                {(onTriggerUpload || onTriggerPair || emptyCta) && (
                  <div className={styles.emptyActions}>
                    {onTriggerPair && !hasPairedSecondDevice && (
                      <button
                        type="button"
                        className={`${styles.emptyActionBtn} ${styles.emptyActionPrimary} ${
                          showQr ? styles.emptyPairMobileOnly : ''
                        }`}
                        onClick={onTriggerPair}
                      >
                        Pair another device
                      </button>
                    )}
                    {emptyCta ? (
                      emptyCta.onClick ? (
                        <button
                          type="button"
                          className={`${styles.emptyActionBtn} ${styles.emptyActionPrimary}`}
                          onClick={emptyCta.onClick}
                        >
                          {emptyCta.label}
                        </button>
                      ) : (
                        <Link
                          href={emptyCta.href ?? '/login'}
                          className={`${styles.emptyActionBtn} ${styles.emptyActionPrimary}`}
                        >
                          {emptyCta.label}
                        </Link>
                      )
                    ) : (
                      onTriggerUpload && (
                        <button
                          type="button"
                          className={`${styles.emptyActionBtn} ${
                            hasPairedSecondDevice ? styles.emptyActionPrimary : ''
                          }`}
                          onClick={onTriggerUpload}
                        >
                          Upload a file
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </>
      ) : (
        <div ref={streamWrapRef} className={styles.streamFadeIn}>
          <div className={styles.dayPillWrap}>
            <span className={styles.dayPill}>
              <Lock size={11} aria-hidden="true" />
              Only your paired devices can unlock this chat
            </span>
          </div>
          {chronologicalItems.map((item, idx) => {
            const isSelf = isOwnFeedItem(item, deviceId, myDeviceName, activeDevices);
            const peerClass =
              !isSelf && item.meta.senderDeviceId
                ? (peerColorMap.get(item.meta.senderDeviceId) ?? styles.peer0)
                : styles.peer0;
            const senderName =
              (item.meta.senderDeviceId
                ? deviceOptionMap.get(item.meta.senderDeviceId)?.label
                : undefined) ||
              item.meta.senderLabel ||
              'Paired device';

            const prevItem = idx > 0 ? chronologicalItems[idx - 1] : null;
            const prevIsSelf = prevItem
              ? isOwnFeedItem(prevItem, deviceId, myDeviceName, activeDevices)
              : false;
            const senderKey = item.meta.senderDeviceId || (isSelf ? '__self__' : senderName);
            const prevSenderName = prevItem
              ? (prevItem.meta.senderDeviceId
                  ? deviceOptionMap.get(prevItem.meta.senderDeviceId)?.label
                  : undefined) ||
                prevItem.meta.senderLabel ||
                'Paired device'
              : '';
            const prevSenderKey = prevItem
              ? prevItem.meta.senderDeviceId || (prevIsSelf ? '__self__' : prevSenderName)
              : null;
            const isGroupedWithPrev =
              prevItem !== null && prevIsSelf === isSelf && prevSenderKey === senderKey;

            return (
              <StreamBubbleRow
                key={item.raw.id}
                item={item}
                isSelf={isSelf}
                peerClass={peerClass}
                senderName={senderName}
                isGroupedWithPrev={isGroupedWithPrev}
                isPinned={pinnedSet.has(item.raw.id)}
                isShared={activeDropLinkItemIds.has(item.raw.id)}
                isSwiped={selectedBubbleId === item.raw.id}
                setSelectedBubbleId={setSelectedBubbleId}
                isCopied={copiedId === item.raw.id}
                isDownloading={downloadingId === item.raw.id}
                isConverting={convertingId === item.raw.id}
                onCopyText={onCopyText}
                onPreview={onPreview}
                previewUrl={previewUrls[item.raw.id]}
                onPrefetchPreview={onPrefetchPreview}
                onCancelPrefetchPreview={onCancelPrefetchPreview}
                onDownload={onDownload}
                onDownloadAsJpg={onDownloadAsJpg}
                connectedFolderName={connectedFolderName}
                onSaveToFolder={onSaveToFolder}
                onEditItem={onEditItem}
                onDeleteItem={onDeleteItem}
                onShareItem={onShareItem}
                isPro={isPro}
                onRequireProExpiry={onRequireProExpiry}
                togglePin={togglePin}
              />
            );
          })}
        </div>
      )}
      <div ref={bottomRef} className={styles.streamBottomSpacer} aria-hidden="true" />
    </>
  );
});

interface StreamBubbleRowProps {
  item: DecryptedFeedItem;
  isSelf: boolean;
  peerClass: string;
  senderName: string;
  isGroupedWithPrev: boolean;
  isPinned: boolean;
  isShared: boolean;
  isSwiped: boolean;
  setSelectedBubbleId: Dispatch<SetStateAction<string | null>>;
  isCopied: boolean;
  isDownloading: boolean;
  isConverting: boolean;
  onCopyText: (id: string, value: string) => void;
  onPreview: (item: DecryptedFeedItem) => void;
  previewUrl?: string;
  onPrefetchPreview?: (item: DecryptedFeedItem, options?: { immediate?: boolean }) => void;
  onCancelPrefetchPreview?: (itemId: string) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onDownloadAsJpg: (item: DecryptedFeedItem) => void;
  connectedFolderName?: string | null;
  onSaveToFolder?: (item: DecryptedFeedItem) => void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  onShareItem: (item: DecryptedFeedItem) => void;
  isPro: boolean;
  onRequireProExpiry?: (item: DecryptedFeedItem) => void;
  togglePin: (id: string) => void;
}

const StreamBubbleRow = memo(function StreamBubbleRow({
  item,
  isSelf,
  peerClass,
  senderName,
  isGroupedWithPrev,
  isPinned,
  isShared,
  isSwiped,
  setSelectedBubbleId,
  isCopied,
  isDownloading,
  isConverting,
  onCopyText,
  onPreview,
  previewUrl,
  onPrefetchPreview,
  onCancelPrefetchPreview,
  onDownload,
  onDownloadAsJpg,
  connectedFolderName,
  onSaveToFolder,
  onEditItem,
  onDeleteItem,
  onShareItem,
  isPro,
  onRequireProExpiry,
  togglePin,
}: StreamBubbleRowProps) {
  const kind = item.raw.kind;
  const isFile = kind === 'media' || kind === 'file';
  const copyValue = item.bodyText ?? item.meta.title;
  const pKind = isFile ? getPreviewKind(item) : null;
  const canEdit = (kind === 'text' || kind === 'code') && Boolean(item.bodyText);

  const trayRef = useRef<HTMLDivElement | null>(null);
  const foregroundRef = useRef<HTMLDivElement | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const touchState = useRef<{
    startX: number;
    startY: number;
    baseOffset: number;
    lock: 'h' | 'v' | null;
    currentOffset: number;
    didVibrate: boolean;
  }>({ startX: 0, startY: 0, baseOffset: 0, lock: null, currentOffset: 0, didVibrate: false });
  const [flashedAction, setFlashedAction] = useState<
    'pin' | 'share' | 'save' | 'copy' | 'edit' | 'delete' | null
  >(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [measuredTrayWidth, setMeasuredTrayWidth] = useState(0);
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null);

  const swipeButtonCount = canEdit ? 5 : 4;
  const getTrayWidth = () =>
    trayRef.current?.offsetWidth || measuredTrayWidth || swipeButtonCount * 38 + 8;

  const syncRestStyles = (open: boolean) => {
    if (foregroundRef.current) {
      foregroundRef.current.style.transition = '';
      foregroundRef.current.style.transform = open
        ? `translate3d(${isSelf ? -getTrayWidth() : getTrayWidth()}px, 0, 0)`
        : '';
    }
    if (trayRef.current) {
      trayRef.current.style.transition = '';
      trayRef.current.style.opacity = '';
      trayRef.current.style.transform = '';
      trayRef.current.style.pointerEvents = '';
      trayRef.current.style.visibility = '';
    }
  };

  useLayoutEffect(() => {
    if (!isSwiped || !trayRef.current) return;
    const width = trayRef.current.offsetWidth;
    if (width > 0 && width !== measuredTrayWidth) {
      setMeasuredTrayWidth(width);
    }
  }, [isSwiped, confirmDelete, swipeButtonCount, measuredTrayWidth]);

  useEffect(() => {
    if (!isSwiped) {
      setConfirmDelete(false);
      setMeasuredTrayWidth(0);
      syncRestStyles(false);
      touchState.current.lock = null;
      longPressTriggeredRef.current = false;
    }
  }, [isSwiped]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (longPressResetTimerRef.current) clearTimeout(longPressResetTimerRef.current);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const triggerActionWithFlash = (
    action: 'pin' | 'share' | 'save' | 'copy' | 'edit' | 'delete',
    fn: () => void
  ) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlashedAction(action);
    if (typeof navigator !== 'undefined') navigator.vibrate?.(8);
    fn();
    flashTimerRef.current = setTimeout(() => {
      setFlashedAction(null);
      setConfirmDelete(false);
      setSelectedBubbleId(null);
    }, 110);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      clearLongPress();
      return;
    }
    syncRestStyles(isSwiped);
    const touch = e.touches[0];
    const trayWidth = getTrayWidth();
    const baseOffset = isSwiped ? (isSelf ? -trayWidth : trayWidth) : 0;
    if (longPressResetTimerRef.current) {
      clearTimeout(longPressResetTimerRef.current);
      longPressResetTimerRef.current = null;
    }
    longPressTriggeredRef.current = false;
    touchState.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      baseOffset,
      lock: null,
      currentOffset: baseOffset,
      didVibrate: isSwiped,
    };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      if (touchState.current.lock !== null) return;
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined') navigator.vibrate?.(10);
      setSelectedBubbleId((curr) => (curr === item.raw.id ? null : item.raw.id));
    }, 450);
  };

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) return;
    if (e.touches.length !== 1) {
      clearLongPress();
      syncRestStyles(isSwiped);
      touchState.current.lock = null;
      return;
    }
    const touch = e.touches[0];
    const st = touchState.current;
    const dx = touch.clientX - st.startX;
    const dy = touch.clientY - st.startY;

    if (st.lock === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearLongPress();
      st.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'h' : 'v';
    }
    if (st.lock !== 'h') return;

    const trayWidth = getTrayWidth();
    const raw = st.baseOffset + dx;
    let next: number;
    if (isSelf) {
      const clamped = Math.min(0, raw);
      next = clamped < -trayWidth ? -trayWidth + (clamped + trayWidth) * 0.22 : clamped;
    } else {
      const clamped = Math.max(0, raw);
      next = clamped > trayWidth ? trayWidth + (clamped - trayWidth) * 0.22 : clamped;
    }
    st.currentOffset = next;

    if (!st.didVibrate && Math.abs(next) >= trayWidth * 0.4) {
      st.didVibrate = true;
      if (typeof navigator !== 'undefined') navigator.vibrate?.(8);
    }

    if (foregroundRef.current) {
      foregroundRef.current.style.transition = 'none';
      foregroundRef.current.style.transform = `translate3d(${next}px, 0, 0)`;
    }
    if (trayRef.current) {
      const progress = Math.min(1, Math.abs(next) / trayWidth);
      trayRef.current.style.transition = 'none';
      trayRef.current.style.visibility = progress > 0.02 ? 'visible' : 'hidden';
      trayRef.current.style.opacity = String(progress);
      trayRef.current.style.transform = `scale(${0.85 + 0.15 * progress})`;
      trayRef.current.style.pointerEvents = progress > 0.25 ? 'auto' : 'none';
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    const st = touchState.current;
    if (st.lock === 'h') {
      const trayWidth = getTrayWidth();
      const pastThreshold = isSelf
        ? st.currentOffset < -trayWidth * 0.4
        : st.currentOffset > trayWidth * 0.4;
      syncRestStyles(pastThreshold);
      setSelectedBubbleId(pastThreshold ? item.raw.id : null);
    } else if (!longPressTriggeredRef.current) {
      syncRestStyles(isSwiped);
    } else {
      if (longPressResetTimerRef.current) clearTimeout(longPressResetTimerRef.current);
      longPressResetTimerRef.current = setTimeout(() => {
        longPressTriggeredRef.current = false;
        longPressResetTimerRef.current = null;
      }, 400);
    }
    st.lock = null;
  };

  const activeTrayWidth = measuredTrayWidth || getTrayWidth();
  const snappedOffset = isSwiped ? (isSelf ? -activeTrayWidth : activeTrayWidth) : 0;
  const isTrayVisible = isSwiped;

  const hoverActions = (
    <div className={styles.bubbleHoverActions}>
      <button
        type="button"
        className={`${styles.actionIconBtn} ${isShared ? styles.actionIconBtnActive : ''}`}
        title="Share"
        aria-label="Share"
        onClick={(e) => {
          e.stopPropagation();
          onShareItem(item);
        }}
      >
        <Share2 size={13} aria-hidden="true" />
      </button>
      {!isFile && (
        <button
          type="button"
          className={styles.actionIconBtn}
          title={isCopied ? 'Copied' : 'Copy message'}
          aria-label={isCopied ? 'Copied' : 'Copy message'}
          onClick={(e) => {
            e.stopPropagation();
            onCopyText(item.raw.id, copyValue);
          }}
        >
          {isCopied ? (
            <Check size={13} aria-hidden="true" />
          ) : (
            <Copy size={13} aria-hidden="true" />
          )}
        </button>
      )}
      <Menu
        position={isSelf ? 'bottom-end' : 'bottom-start'}
        withinPortal
        shadow="md"
        width={148}
        classNames={{
          dropdown: styles.bubbleMenuDropdown,
          item: styles.bubbleMenuItem,
          divider: styles.bubbleMenuDivider,
        }}
      >
        <Menu.Target>
          <button
            type="button"
            className={styles.actionIconBtn}
            title="Message actions"
            aria-label="Message actions"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal size={14} aria-hidden="true" />
          </button>
        </Menu.Target>
        <Menu.Dropdown>
          {isFile && pKind && (
            <Menu.Item
              leftSection={<Eye size={13} aria-hidden="true" />}
              onClick={() => onPreview(item)}
            >
              Preview
            </Menu.Item>
          )}
          {isFile && connectedFolderName && onSaveToFolder && (
            <>
              <Menu.Item
                leftSection={<FolderDown size={13} aria-hidden="true" />}
                onClick={() => onSaveToFolder(item)}
              >
                Save to {connectedFolderName}
              </Menu.Item>
              <Menu.Item
                leftSection={<ArrowDownToLine size={13} aria-hidden="true" />}
                onClick={() => onDownload(item)}
              >
                Download copy
              </Menu.Item>
            </>
          )}
          {isHeicItem(item) && (
            <Menu.Item
              leftSection={<ArrowDownToLine size={13} aria-hidden="true" />}
              disabled={isConverting}
              onClick={() => onDownloadAsJpg(item)}
            >
              {isConverting ? 'Converting…' : 'Save as JPG'}
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={<Share2 size={13} aria-hidden="true" />}
            onClick={() => onShareItem(item)}
          >
            Share
          </Menu.Item>
          {canEdit && (
            <Menu.Item
              leftSection={<Pencil size={13} aria-hidden="true" />}
              onClick={() => onEditItem(item)}
            >
              Edit
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={<Pin size={13} aria-hidden="true" />}
            onClick={() => togglePin(item.raw.id)}
          >
            {isPinned ? 'Unpin' : 'Pin'}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            data-danger="true"
            leftSection={<Trash2 size={13} aria-hidden="true" />}
            onClick={() => onDeleteItem(item.raw.id)}
          >
            Delete
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );

  return (
    <div
      className={`${styles.msgRow} ${isSelf ? styles.msgOut : styles.msgIn} ${
        isGroupedWithPrev ? styles.msgGrouped : ''
      } ${isSwiped ? styles.msgSelected : ''}`}
    >
      <div className={styles.swipeViewport}>
        {/* Mobile/Touch: Swipe-to-reveal icon-only action tray */}
        <div
          ref={trayRef}
          className={`${styles.swipeTray} ${isTrayVisible ? styles.swipeTrayVisible : ''}`}
          aria-hidden={!isTrayVisible}
          inert={!isTrayVisible}
        >
          <button
            type="button"
            tabIndex={isTrayVisible ? 0 : -1}
            className={`${styles.swipeTrayBtn} ${isPinned ? styles.swipeTrayBtnActive : ''} ${
              flashedAction === 'pin' ? styles.swipeTrayBtnFlashed : ''
            }`}
            title={isPinned ? 'Unpin' : 'Pin'}
            aria-label={isPinned ? 'Unpin' : 'Pin'}
            onClick={() => triggerActionWithFlash('pin', () => togglePin(item.raw.id))}
          >
            <Pin size={16} aria-hidden="true" />
          </button>

          {isFile ? (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={`${styles.swipeTrayBtn} ${
                flashedAction === 'save' ? styles.swipeTrayBtnFlashed : ''
              }`}
              title={
                connectedFolderName && onSaveToFolder
                  ? `Save to ${connectedFolderName}`
                  : 'Save'
              }
              aria-label={
                connectedFolderName && onSaveToFolder
                  ? `Save ${item.meta.fileName || item.meta.title} to ${connectedFolderName}`
                  : `Save ${item.meta.fileName || item.meta.title}`
              }
              disabled={isDownloading}
              onClick={() =>
                triggerActionWithFlash('save', () =>
                  connectedFolderName && onSaveToFolder ? onSaveToFolder(item) : onDownload(item)
                )
              }
            >
              <ArrowDownToLine size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={`${styles.swipeTrayBtn} ${
                flashedAction === 'copy' ? styles.swipeTrayBtnFlashed : ''
              }`}
              title={isCopied || flashedAction === 'copy' ? 'Copied' : 'Copy'}
              aria-label={isCopied ? 'Copied' : 'Copy message'}
              onClick={() => triggerActionWithFlash('copy', () => onCopyText(item.raw.id, copyValue))}
            >
              {isCopied || flashedAction === 'copy' ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Copy size={16} aria-hidden="true" />
              )}
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={`${styles.swipeTrayBtn} ${
                flashedAction === 'edit' ? styles.swipeTrayBtnFlashed : ''
              }`}
              title="Edit"
              aria-label="Edit message"
              onClick={() => triggerActionWithFlash('edit', () => onEditItem(item))}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            tabIndex={isTrayVisible ? 0 : -1}
            className={`${styles.swipeTrayBtn} ${isShared ? styles.swipeTrayBtnActive : ''} ${
              flashedAction === 'share' ? styles.swipeTrayBtnFlashed : ''
            }`}
            title="Share"
            aria-label="Share"
            onClick={() => triggerActionWithFlash('share', () => onShareItem(item))}
          >
            <Share2 size={16} aria-hidden="true" />
          </button>

          <button
            type="button"
            tabIndex={isTrayVisible ? 0 : -1}
            className={`${styles.swipeTrayBtn} ${styles.swipeTrayBtnDanger} ${
              confirmDelete ? styles.swipeTrayBtnConfirm : ''
            } ${flashedAction === 'delete' ? styles.swipeTrayBtnDangerFlashed : ''}`}
            title={confirmDelete ? 'Tap again to delete' : 'Delete'}
            aria-label={confirmDelete ? 'Confirm delete message' : 'Delete message'}
            onClick={() => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                if (typeof navigator !== 'undefined') navigator.vibrate?.(8);
                return;
              }
              triggerActionWithFlash('delete', () => onDeleteItem(item.raw.id));
            }}
          >
            <Trash2 size={confirmDelete ? 14 : 16} aria-hidden="true" />
            {confirmDelete && <span>Delete</span>}
          </button>
        </div>

        {/* Foreground swipeable bubble */}
        <div
          ref={foregroundRef}
          className={styles.swipeForeground}
          style={
            snappedOffset !== 0 ? { transform: `translate3d(${snappedOffset}px, 0, 0)` } : undefined
          }
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onContextMenu={(e) => {
            if (longPressTriggeredRef.current) {
              e.preventDefault();
            }
          }}
          onClickCapture={(e) => {
            if (longPressTriggeredRef.current) {
              longPressTriggeredRef.current = false;
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (isSwiped) {
              e.preventDefault();
              e.stopPropagation();
              setSelectedBubbleId(null);
            }
          }}
        >
          <div className={styles.bubbleCluster}>
            {isSelf && hoverActions}

            <div
              className={`${isSelf ? styles.bubbleOut : `${styles.bubbleIn} ${peerClass}`} ${
                isFile ? styles.bubbleFile : ''
              }`}
            >
              {(!isGroupedWithPrev || isShared) && (
                <div className={styles.bubbleMetaRow}>
                  {!isGroupedWithPrev && !isSelf && (
                    <span className={styles.senderCaption}>{senderName}</span>
                  )}
                  {!isGroupedWithPrev && !isSelf && <span className={styles.metaDot}>·</span>}
                  {!isGroupedWithPrev && (
                    <span className={styles.bubbleTime}>{formatTime(item.raw.created_at)}</span>
                  )}
                  {isShared && (
                    <span className={styles.sharedBadge} data-testid="shared-badge">
                      <Share2 size={10} aria-hidden="true" />
                      <span>Shared</span>
                    </span>
                  )}
                </div>
              )}

              {kind === 'link' &&
                item.bodyText &&
                (() => {
                  const linkInfo = getLinkPreviewInfo(item.bodyText);
                  return (
                    <div className={styles.linkPreviewCard}>
                      <div className={styles.linkPreviewMeta}>
                        <div className={styles.linkPreviewHostRow}>
                          {linkInfo ? (
                            <img
                              src={linkInfo.faviconUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className={styles.linkFavicon}
                            />
                          ) : (
                            <Link2 size={13} aria-hidden="true" />
                          )}
                          <span>{linkInfo?.hostname ?? 'Link'}</span>
                        </div>
                        {linkInfo ? (
                          <a
                            href={linkInfo.safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.linkPreviewUrl}
                          >
                            {item.bodyText}
                          </a>
                        ) : (
                          <span className={styles.linkPreviewUrl}>{item.bodyText}</span>
                        )}
                      </div>
                    </div>
                  );
                })()}

              {kind === 'code' && item.bodyText && (
                <pre className={styles.bubbleCode}>
                  <code>{item.bodyText}</code>
                </pre>
              )}

              {kind === 'text' && item.bodyText && (
                <p className={styles.bubbleText}>{item.bodyText}</p>
              )}

              {isFile &&
                (() => {
                  const fileName = item.meta.fileName || item.meta.title;
                  const ext = getFileExtension(fileName);
                  const expiry = formatExpiryRemaining(item.raw.expires_at);
                  const streamThumbUrl =
                    pKind === 'image'
                      ? previewUrl ||
                        (isSafeImageThumbDataUrl(item.meta.thumbDataUrl)
                          ? item.meta.thumbDataUrl
                          : undefined)
                      : undefined;
                  const showStreamThumb = Boolean(
                    streamThumbUrl && failedThumbUrl !== streamThumbUrl
                  );
                  const fileInfo = (
                    <>
                      <div className={styles.fileIconWrap} aria-hidden="true">
                        {showStreamThumb ? (
                          <img
                            src={streamThumbUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onError={() => setFailedThumbUrl(streamThumbUrl!)}
                            className={styles.streamThumbImg}
                          />
                        ) : (
                          <DarkFileBadge ext={ext} />
                        )}
                      </div>
                      <div className={styles.attachmentMeta}>
                        <div className={styles.attachmentName} title={fileName}>
                          {formatBubbleFileName(fileName)}
                        </div>
                        <div className={styles.attachmentSub}>
                          {formatBytes(item.raw.size_bytes)} ·{' '}
                          <span className={expiry.urgent ? styles.expiryUrgent : undefined}>
                            {expiry.label}
                          </span>
                        </div>
                      </div>
                    </>
                  );
                  return (
                    <>
                      <div
                        className={styles.attachmentCard}
                        data-stream-image-id={
                          pKind === 'image' && item.raw.blob_key && !previewUrl
                            ? item.raw.id
                            : undefined
                        }
                      >
                      {pKind ? (
                        <button
                          type="button"
                          className={styles.attachmentPreviewBtn}
                          aria-label={`Preview ${fileName}`}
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
                          {fileInfo}
                        </button>
                      ) : (
                        <div className={styles.attachmentPreviewStatic}>{fileInfo}</div>
                      )}
                      <div className={styles.bubbleIconRow}>
                        <button
                          type="button"
                          className={`${styles.bubbleIconBtn} ${styles.bubbleIconBtnPrimary}`}
                          title={
                            isDownloading
                              ? 'Saving…'
                              : connectedFolderName && onSaveToFolder
                                ? `Save to ${connectedFolderName}`
                                : 'Save'
                          }
                          aria-label={
                            isDownloading
                              ? `Saving ${fileName}`
                              : connectedFolderName && onSaveToFolder
                                ? `Save ${fileName} to ${connectedFolderName}`
                                : `Save ${fileName}`
                          }
                          disabled={isDownloading}
                          onClick={() =>
                            connectedFolderName && onSaveToFolder
                              ? onSaveToFolder(item)
                              : onDownload(item)
                          }
                        >
                          {isDownloading ? (
                            <Loader size={12} color="currentColor" />
                          ) : (
                            <ArrowDownToLine
                              size={14}
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </div>
                    </div>
                    {!isPro &&
                      isExpiringWithinWindow(item.raw.expires_at) &&
                      onRequireProExpiry && (
                        <button
                          type="button"
                          className={styles.expiryKeepBtn}
                          onClick={() => onRequireProExpiry(item)}
                        >
                          {expiry.label} · Keep forever
                        </button>
                      )}
                  </>
                  );
                })()}
            </div>
            {!isSelf && hoverActions}
          </div>
        </div>
      </div>
    </div>
  );
});
