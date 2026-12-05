'use client';

import { useEffect } from 'react';
import { Loader, Modal } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Share2,
} from 'lucide-react';
import {
  formatBytes,
  getLinkPreviewInfo,
  getPreviewKind,
  getPreviewSizeLimit,
  isSafeExternalOpenMime,
  type DecryptedFeedItem,
} from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

interface WorkspacePreviewModalProps {
  previewItem: DecryptedFeedItem | null;
  previewText: string | null;
  previewLoading: boolean;
  previewUrls: Record<string, string>;
  previewableCount: number;
  previewIndex: number;
  copiedImageId: string | null;
  downloadingId: string | null;
  externalLinkPreviews: boolean;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onCopyImage: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onShare?: (item: DecryptedFeedItem) => void;
  onRetryStream?: (item: DecryptedFeedItem) => void;
}

export function WorkspacePreviewModal({
  previewItem,
  previewText,
  previewLoading,
  previewUrls,
  previewableCount,
  previewIndex,
  copiedImageId,
  downloadingId,
  externalLinkPreviews,
  onClose,
  onStep,
  onCopyImage,
  onDownload,
  onShare,
  onRetryStream,
}: WorkspacePreviewModalProps) {
  const isLink = previewItem?.raw.kind === 'link';
  const linkInfo =
    previewItem && isLink && previewItem.bodyText
      ? getLinkPreviewInfo(previewItem.bodyText)
      : null;
  const pKind = previewItem && !isLink ? getPreviewKind(previewItem) : null;
  const url = previewItem && !isLink ? previewUrls[previewItem.raw.id] : undefined;
  const isSwStream = Boolean(url?.startsWith('/sw-preview/'));
  const maxPreviewBytes = getPreviewSizeLimit(pKind);
  const isTooLargeToPreview =
    Boolean(previewItem) &&
    !isLink &&
    !isSwStream &&
    maxPreviewBytes !== null &&
    (previewItem?.raw.size_bytes ?? 0) > maxPreviewBytes;
  const canOpenBlob =
    Boolean(url) &&
    !isSwStream &&
    isSafeExternalOpenMime(previewItem?.meta.mimeType, previewItem?.meta.fileName || previewItem?.meta.title);
  const openHref = isLink ? (linkInfo?.safeHref ?? undefined) : canOpenBlob ? url : undefined;

  useEffect(() => {
    if (!previewItem || previewableCount <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onStep(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onStep(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewItem, previewableCount, onStep]);

  return (
    <Modal
      opened={Boolean(previewItem)}
      onClose={onClose}
      title={previewItem?.meta.fileName || previewItem?.meta.title || 'Preview'}
      size="lg"
      centered
      closeButtonProps={{ 'aria-label': 'Close modal' }}
      classNames={{
        content: styles.darkModalContent,
        header: styles.darkModalHeader,
        title: styles.darkModalTitle,
        close: styles.darkModalClose,
        body: styles.darkModalBody,
      }}
    >
      {previewItem && (
        <div className={styles.previewModalBody}>
          {externalLinkPreviews && isLink && linkInfo?.youtubeEmbedUrl ? (
            <iframe
              src={linkInfo.youtubeEmbedUrl}
              title={previewItem.bodyText || 'YouTube preview'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className={styles.previewFrame}
            />
          ) : isTooLargeToPreview && previewItem ? (
            <div className={styles.previewLoadingBox}>
              <span>
                File is too large for in-app preview ({formatBytes(previewItem.raw.size_bytes)}).
                Use Save to download it.
              </span>
            </div>
          ) : previewLoading ? (
            <div className={styles.previewLoadingBox}>
              <Loader color="#5eead4" size="md" />
              <span>Decrypting preview…</span>
            </div>
          ) : pKind === 'text' && previewText ? (
            <pre className={styles.previewCode}>{previewText}</pre>
          ) : !url ? (
            <div className={styles.previewLoadingBox}>
              <span>Preview unavailable. Use Save to download the file.</span>
            </div>
          ) : pKind === 'image' ? (
            <img
              src={url}
              alt={previewItem.meta.fileName || previewItem.meta.title}
              className={styles.previewMedia}
            />
          ) : pKind === 'video' ? (
            <video
              key={url}
              src={url}
              controls
              playsInline
              className={styles.previewVideo}
              onError={() => {
                if (isSwStream && previewItem && onRetryStream) {
                  onRetryStream(previewItem);
                }
              }}
            />
          ) : pKind === 'pdf' &&
            isSafeExternalOpenMime(
              previewItem.meta.mimeType,
              previewItem.meta.fileName || previewItem.meta.title
            ) ? (
            <iframe
              src={url}
              title={previewItem.meta.fileName || 'PDF preview'}
              className={styles.previewFrame}
            />
          ) : pKind === 'text' ? (
            <pre className={styles.previewCode}>{previewText ?? 'Loading…'}</pre>
          ) : null}

          <div className={styles.previewFooter}>
            <div className={styles.previewNavGroup}>
              {previewableCount > 1 && (
                <>
                  <button
                    type="button"
                    className={styles.previewBtn}
                    title="Previous (←)"
                    aria-label="Previous item"
                    onClick={() => onStep(-1)}
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                  </button>
                  <span className={styles.previewMetaText}>
                    {previewIndex + 1} / {previewableCount}
                  </span>
                  <button
                    type="button"
                    className={styles.previewBtn}
                    title="Next (→)"
                    aria-label="Next item"
                    onClick={() => onStep(1)}
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </>
              )}
              {!isLink && (
                <span className={styles.previewMetaText}>
                  {formatBytes(previewItem.raw.size_bytes)} · Original quality
                </span>
              )}
            </div>
            <div className={styles.previewActionsGroup}>
              {pKind === 'image' && url && (
                <button
                  type="button"
                  className={styles.previewBtn}
                  onClick={() => onCopyImage(previewItem)}
                >
                  {copiedImageId === previewItem.raw.id ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                  <span>{copiedImageId === previewItem.raw.id ? 'Copied' : 'Copy image'}</span>
                </button>
              )}
              {openHref && (
                <a
                  href={openHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.previewBtn}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>Open</span>
                </a>
              )}
              {onShare && (
                <button
                  type="button"
                  className={styles.previewBtn}
                  onClick={() => onShare(previewItem)}
                >
                  <Share2 size={13} aria-hidden="true" />
                  <span>Share link</span>
                </button>
              )}
              {!isLink && (
                <button
                  type="button"
                  className={styles.saveBtnIn}
                  disabled={downloadingId === previewItem.raw.id}
                  onClick={() => onDownload(previewItem)}
                >
                  <ArrowDownToLine size={14} strokeWidth={2.2} aria-hidden="true" />
                  <span>{downloadingId === previewItem.raw.id ? 'Saving…' : 'Save'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
