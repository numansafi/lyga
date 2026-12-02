'use client';

import {
  memo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Loader } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Eye,
  Link2,
  Lock,
  Pencil,
  Pin,
  Send,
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
  getPreviewKind,
  isOwnFeedItem,
  type DecryptedFeedItem,
  type DeviceOption,
} from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

interface WorkspaceStreamProps {
  chronologicalItems: DecryptedFeedItem[];
  deviceId: string | null;
  activeDevices: Array<{ id: string; label: string }>;
  myDeviceName: string;
  deviceOptionMap: Map<string, DeviceOption>;
  peerColorMap: Map<string, string>;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  copiedId: string | null;
  onCopyText: (id: string, value: string) => void;
  selectedBubbleId: string | null;
  setSelectedBubbleId: Dispatch<SetStateAction<string | null>>;
  downloadingId: string | null;
  previewUrls: Record<string, string>;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  onTriggerUpload?: () => void;
  onTriggerPair?: () => void;
  showQr?: boolean;
  bottomRef: RefObject<HTMLDivElement | null>;
}

export const WorkspaceStream = memo(function WorkspaceStream({
  chronologicalItems,
  deviceId,
  activeDevices,
  myDeviceName,
  deviceOptionMap,
  peerColorMap,
  pinnedIds,
  togglePin,
  copiedId,
  onCopyText,
  selectedBubbleId,
  setSelectedBubbleId,
  downloadingId,
  previewUrls,
  onPreview,
  onDownload,
  onEditItem,
  onDeleteItem,
  onTriggerUpload,
  onTriggerPair,
  showQr = false,
  bottomRef,
}: WorkspaceStreamProps) {
  return (
    <>
      <div className={styles.dayPillWrap}>
        <span className={styles.dayPill}>
          <Lock size={11} aria-hidden="true" />
          Only your paired devices can unlock this chat
        </span>
      </div>

      {chronologicalItems.length === 0 ? (
        <div className={styles.emptyThread}>
          <div className={styles.emptyIcon} aria-hidden="true">
            <Send size={18} />
          </div>
          <h2 className={styles.emptyTitle}>Your encrypted thread is ready</h2>
          <p className={styles.emptyCopy}>
            Send a note, link, code snippet, or drag a 4K video anywhere here. Everything arrives
            encrypted at full original quality.
          </p>
          {(onTriggerUpload || onTriggerPair) && (
            <div className={styles.emptyActions}>
              {onTriggerUpload && (
                <button
                  type="button"
                  className={`${styles.emptyActionBtn} ${styles.emptyActionPrimary}`}
                  onClick={onTriggerUpload}
                >
                  Upload a file
                </button>
              )}
              {onTriggerPair && activeDevices.length < 2 && (
                <button
                  type="button"
                  className={`${styles.emptyActionBtn} ${showQr ? styles.emptyPairMobileOnly : ''}`}
                  onClick={onTriggerPair}
                >
                  Pair another device
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        chronologicalItems.map((item, idx) => {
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
              isPinned={pinnedIds.includes(item.raw.id)}
              isSwiped={selectedBubbleId === item.raw.id}
              setSelectedBubbleId={setSelectedBubbleId}
              copiedId={copiedId}
              downloadingId={downloadingId}
              onCopyText={onCopyText}
              onPreview={onPreview}
              onDownload={onDownload}
              onEditItem={onEditItem}
              onDeleteItem={onDeleteItem}
              togglePin={togglePin}
            />
          );
        })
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
  isSwiped: boolean;
  setSelectedBubbleId: Dispatch<SetStateAction<string | null>>;
  copiedId: string | null;
  downloadingId: string | null;
  onCopyText: (id: string, value: string) => void;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  togglePin: (id: string) => void;
}

const StreamBubbleRow = memo(function StreamBubbleRow({
  item,
  isSelf,
  peerClass,
  senderName,
  isGroupedWithPrev,
  isPinned,
  isSwiped,
  setSelectedBubbleId,
  copiedId,
  downloadingId,
  onCopyText,
  onPreview,
  onDownload,
  onEditItem,
  onDeleteItem,
  togglePin,
}: StreamBubbleRowProps) {
  const kind = item.raw.kind;
  const isFile = kind === 'media' || kind === 'file';
  const copyValue = item.bodyText ?? item.meta.title;
  const pKind = isFile ? getPreviewKind(item) : null;
  const canEdit = (kind === 'text' || kind === 'code') && Boolean(item.bodyText);
  const isDownloading = downloadingId === item.raw.id;

  const trayRef = useRef<HTMLDivElement | null>(null);
  const touchState = useRef<{
    startX: number;
    startY: number;
    baseOffset: number;
    lock: 'h' | 'v' | null;
    currentOffset: number;
  }>({ startX: 0, startY: 0, baseOffset: 0, lock: null, currentOffset: 0 });
  const [dragOffset, setDragOffset] = useState<number | null>(null);

  const getTrayWidth = () => trayRef.current?.offsetWidth || (canEdit ? 220 : 168);

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const trayWidth = getTrayWidth();
    const baseOffset = isSwiped ? -trayWidth : 0;
    touchState.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      baseOffset,
      lock: null,
      currentOffset: baseOffset,
    };
  };

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const st = touchState.current;
    const dx = touch.clientX - st.startX;
    const dy = touch.clientY - st.startY;

    if (st.lock === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      st.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'h' : 'v';
    }
    if (st.lock !== 'h') return;

    const trayWidth = getTrayWidth();
    const next = Math.max(-trayWidth - 10, Math.min(0, st.baseOffset + dx));
    st.currentOffset = next;
    setDragOffset(next);
  };

  const handleTouchEnd = () => {
    const st = touchState.current;
    if (st.lock === 'h') {
      const trayWidth = getTrayWidth();
      if (st.currentOffset < -trayWidth * 0.4) {
        setSelectedBubbleId(item.raw.id);
      } else {
        setSelectedBubbleId(null);
      }
    }
    st.lock = null;
    setDragOffset(null);
  };

  const activeOffset = dragOffset !== null ? dragOffset : isSwiped ? -getTrayWidth() : 0;
  const isTrayVisible = isSwiped || (dragOffset !== null && dragOffset < -6);

  return (
    <div
      className={`${styles.msgRow} ${isSelf ? styles.msgOut : styles.msgIn} ${
        isGroupedWithPrev ? styles.msgGrouped : ''
      } ${isSwiped ? styles.msgSelected : ''}`}
    >
      <div className={styles.swipeViewport}>
        {/* Mobile/Touch: Swipe-to-reveal action tray */}
        <div
          ref={trayRef}
          className={`${styles.swipeTray} ${isTrayVisible ? styles.swipeTrayVisible : ''}`}
          aria-hidden={!isTrayVisible}
        >
          <button
            type="button"
            tabIndex={isTrayVisible ? 0 : -1}
            className={`${styles.swipeTrayBtn} ${isPinned ? styles.swipeTrayBtnActive : ''}`}
            aria-label={isPinned ? 'Unpin' : 'Pin'}
            onClick={() => {
              togglePin(item.raw.id);
              setSelectedBubbleId(null);
            }}
          >
            <Pin size={15} aria-hidden="true" />
            <span>{isPinned ? 'Unpin' : 'Pin'}</span>
          </button>

          {isFile ? (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={styles.swipeTrayBtn}
              aria-label={`Save ${item.meta.fileName || item.meta.title}`}
              disabled={isDownloading}
              onClick={() => {
                onDownload(item);
                setSelectedBubbleId(null);
              }}
            >
              <ArrowDownToLine size={15} aria-hidden="true" />
              <span>Save</span>
            </button>
          ) : (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={styles.swipeTrayBtn}
              aria-label={copiedId === item.raw.id ? 'Copied' : 'Copy message'}
              onClick={() => {
                onCopyText(item.raw.id, copyValue);
                setSelectedBubbleId(null);
              }}
            >
              {copiedId === item.raw.id ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              <span>{copiedId === item.raw.id ? 'Copied' : 'Copy'}</span>
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              tabIndex={isTrayVisible ? 0 : -1}
              className={styles.swipeTrayBtn}
              aria-label="Edit message"
              onClick={() => {
                onEditItem(item);
                setSelectedBubbleId(null);
              }}
            >
              <Pencil size={15} aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}

          <button
            type="button"
            tabIndex={isTrayVisible ? 0 : -1}
            className={`${styles.swipeTrayBtn} ${styles.swipeTrayBtnDanger}`}
            aria-label="Delete message"
            onClick={() => {
              onDeleteItem(item.raw.id);
              setSelectedBubbleId(null);
            }}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>

        {/* Foreground swipeable bubble */}
        <div
          className={`${styles.swipeForeground} ${dragOffset !== null ? styles.swipeDragging : ''}`}
          style={
            activeOffset !== 0 ? { transform: `translate3d(${activeOffset}px, 0, 0)` } : undefined
          }
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onClickCapture={(e) => {
            if (isSwiped) {
              e.preventDefault();
              e.stopPropagation();
              setSelectedBubbleId(null);
            }
          }}
        >
          <div className={styles.bubbleCluster}>
            {/* Desktop: 1-click top-border floating toolbar */}
            <div className={styles.topToolbar}>
              {isFile && pKind && (
                <button
                  type="button"
                  className={styles.topToolbarBtn}
                  title="Preview"
                  aria-label="Preview"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreview(item);
                  }}
                >
                  <Eye size={13} aria-hidden="true" />
                </button>
              )}
              {!isFile && (
                <button
                  type="button"
                  className={styles.topToolbarBtn}
                  title={copiedId === item.raw.id ? 'Copied' : 'Copy message'}
                  aria-label={copiedId === item.raw.id ? 'Copied' : 'Copy message'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyText(item.raw.id, copyValue);
                  }}
                >
                  {copiedId === item.raw.id ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className={styles.topToolbarBtn}
                  title="Edit message"
                  aria-label="Edit message"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditItem(item);
                  }}
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={`${styles.topToolbarBtn} ${isPinned ? styles.topToolbarBtnActive : ''}`}
                title={isPinned ? 'Unpin' : 'Pin'}
                aria-label={isPinned ? 'Unpin' : 'Pin'}
                onClick={(e) => {
                  e.stopPropagation();
                  togglePin(item.raw.id);
                }}
              >
                <Pin size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${styles.topToolbarBtn} ${styles.actionDeleteBtn}`}
                title="Delete message"
                aria-label="Delete message"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteItem(item.raw.id);
                }}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>

            <div
              className={`${isSelf ? styles.bubbleOut : `${styles.bubbleIn} ${peerClass}`} ${
                isFile ? styles.bubbleFile : ''
              }`}
            >
              {!isGroupedWithPrev && (
                <div className={styles.bubbleMetaRow}>
                  {!isSelf && <span className={styles.senderCaption}>{senderName}</span>}
                  {!isSelf && <span className={styles.metaDot}>·</span>}
                  <span className={styles.bubbleTime}>{formatTime(item.raw.created_at)}</span>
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
                  const fileInfo = (
                    <>
                      <div className={styles.fileIconWrap} aria-hidden="true">
                        <DarkFileBadge ext={ext} />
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
                    <div className={styles.attachmentCard}>
                      {pKind ? (
                        <button
                          type="button"
                          className={styles.attachmentPreviewBtn}
                          aria-label={`Preview ${fileName}`}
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
                          title={isDownloading ? 'Saving…' : 'Save'}
                          aria-label={isDownloading ? `Saving ${fileName}` : `Save ${fileName}`}
                          disabled={isDownloading}
                          onClick={() => onDownload(item)}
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
                  );
                })()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
