'use client';

import { memo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Loader, Menu } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Eye,
  Link2,
  Lock,
  MoreHorizontal,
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
          const kind = item.raw.kind;
          const isFile = kind === 'media' || kind === 'file';
          const copyValue = item.bodyText ?? item.meta.title;
          const isSelf = isOwnFeedItem(item, deviceId, myDeviceName, activeDevices);
          const isPinned = pinnedIds.includes(item.raw.id);
          const pKind = isFile ? getPreviewKind(item) : null;

          const hoverActions = (
            <div className={styles.bubbleHoverActions}>
              {!isFile && (
                <button
                  type="button"
                  className={styles.actionIconBtn}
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
                  {(kind === 'text' || kind === 'code') && item.bodyText && (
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

          const isSelected = selectedBubbleId === item.raw.id;

          return (
            <div
              key={item.raw.id}
              className={`${styles.msgRow} ${isSelf ? styles.msgOut : styles.msgIn} ${
                isGroupedWithPrev ? styles.msgGrouped : ''
              } ${isSelected ? styles.msgSelected : ''}`}
            >
              <div className={styles.bubbleCluster}>
                {isSelf && hoverActions}
                <div
                  className={`${isSelf ? styles.bubbleOut : `${styles.bubbleIn} ${peerClass}`} ${
                    isFile ? styles.bubbleFile : ''
                  }`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button, a, input, textarea')) {
                      return;
                    }
                    setSelectedBubbleId((curr) => (curr === item.raw.id ? null : item.raw.id));
                  }}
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
                      const isDownloading = downloadingId === item.raw.id;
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
                {!isSelf && hoverActions}
              </div>
            </div>
          );
        })
      )}
      <div ref={bottomRef} className={styles.streamBottomSpacer} aria-hidden="true" />
    </>
  );
});
