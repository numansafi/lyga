'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader, Modal } from '@mantine/core';
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Info,
  Link2,
  Lock,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatTime,
  getDateGroupLabel,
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
  previewableItems?: DecryptedFeedItem[];
  senderLabel?: string;
  senderDotColor?: string;
  onSelectPreview?: (item: DecryptedFeedItem) => void;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onCopyImage: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onRetryStream?: (item: DecryptedFeedItem) => void;
}

const HISTORY_TOKEN_KEY = 'lygaPreviewToken';
let pendingHistoryBackTimer: number | null = null;
let historyTokenSeq = 0;

function readHistoryToken(): string | null {
  if (typeof window === 'undefined') return null;
  const st = window.history.state as Record<string, unknown> | null;
  return typeof st?.[HISTORY_TOKEN_KEY] === 'string' ? (st[HISTORY_TOKEN_KEY] as string) : null;
}

function renderFilmstripIcon(item: DecryptedFeedItem) {
  if (item.raw.kind === 'link') {
    return <Link2 size={14} aria-hidden="true" />;
  }
  const kind = getPreviewKind(item);
  if (kind === 'image') return <ImageIcon size={14} aria-hidden="true" />;
  if (kind === 'video') return <Film size={14} aria-hidden="true" />;
  if (kind === 'text') return <FileCode2 size={14} aria-hidden="true" />;
  return <FileText size={14} aria-hidden="true" />;
}

function getWindowedFilmstrip(items: DecryptedFeedItem[], activeIndex: number, maxCount = 7) {
  if (items.length <= maxCount) {
    return items.map((item, index) => ({ item, index }));
  }
  const half = Math.floor(maxCount / 2);
  let start = Math.max(0, activeIndex - half);
  let end = start + maxCount;
  if (end > items.length) {
    end = items.length;
    start = Math.max(0, end - maxCount);
  }
  return items.slice(start, end).map((item, offset) => ({ item, index: start + offset }));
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
  previewableItems,
  senderLabel,
  senderDotColor,
  onSelectPreview,
  onClose,
  onStep,
  onCopyImage,
  onDownload,
  onRetryStream,
}: WorkspacePreviewModalProps) {
  const [zoomed, setZoomed] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [mediaDims, setMediaDims] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [streamAttempt, setStreamAttempt] = useState(0);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const activeTokenRef = useRef<string | null>(null);
  const pushedHistoryRef = useRef(false);
  const closedByPopstateRef = useRef(false);
  const retriedStreamIdsRef = useRef<Set<string>>(new Set());
  const copyTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isOpened = Boolean(previewItem);
  const itemId = previewItem?.raw.id ?? null;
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
    !previewLoading &&
    !isLink &&
    !isSwStream &&
    maxPreviewBytes !== null &&
    (previewItem?.raw.size_bytes ?? 0) > maxPreviewBytes;
  const canOpenBlob =
    Boolean(url) &&
    !isSwStream &&
    isSafeExternalOpenMime(previewItem?.meta.mimeType, previewItem?.meta.fileName || previewItem?.meta.title);
  const openHref = isLink ? (linkInfo?.safeHref ?? undefined) : canOpenBlob ? url : undefined;

  const canZoomImage =
    pKind === 'image' && Boolean(url) && !previewLoading && !isTooLargeToPreview && !mediaError;
  const displayName = previewItem?.meta.fileName || previewItem?.meta.title || 'Preview';
  const resolvedSender = senderLabel || previewItem?.meta.senderLabel || 'This device';
  const resolvedDotColor = senderDotColor || '#5eead4';
  const subtitleText = isLink
    ? linkInfo?.hostname || 'External link'
    : `${resolvedSender} · ${formatBytes(previewItem?.raw.size_bytes ?? 0)}`;

  // Reset per-item transient state when switching items
  useEffect(() => {
    setZoomed(false);
    setMediaDims(null);
    setCopiedText(false);
    setMediaError(false);
    setStreamAttempt(0);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [itemId]);

  useEffect(() => {
    if (!isOpened) {
      setChromeHidden(false);
      setDetailsOpen(false);
      retriedStreamIdsRef.current.clear();
    }
  }, [isOpened]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  // History Back-button support (StrictMode & rapid-reopen safe; preserves #wmk= fragment)
  useEffect(() => {
    if (!isOpened) return;

    if (pendingHistoryBackTimer !== null) {
      window.clearTimeout(pendingHistoryBackTimer);
      pendingHistoryBackTimer = null;
    }

    const existingToken = readHistoryToken();
    if (existingToken) {
      activeTokenRef.current = existingToken;
    } else {
      const token = `lyga-preview-${++historyTokenSeq}`;
      activeTokenRef.current = token;
      const baseState =
        typeof window.history.state === 'object' && window.history.state !== null
          ? window.history.state
          : {};
      window.history.pushState(
        { ...baseState, [HISTORY_TOKEN_KEY]: token },
        '',
        window.location.href
      );
    }
    pushedHistoryRef.current = true;
    closedByPopstateRef.current = false;

    const handlePopState = () => {
      if (!pushedHistoryRef.current || !activeTokenRef.current) return;
      if (readHistoryToken() !== activeTokenRef.current) {
        closedByPopstateRef.current = true;
        pushedHistoryRef.current = false;
        activeTokenRef.current = null;
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      const tokenToPop = activeTokenRef.current;
      const shouldPop = pushedHistoryRef.current && !closedByPopstateRef.current && Boolean(tokenToPop);
      pushedHistoryRef.current = false;
      activeTokenRef.current = null;

      if (shouldPop && tokenToPop) {
        pendingHistoryBackTimer = window.setTimeout(() => {
          pendingHistoryBackTimer = null;
          if (readHistoryToken() === tokenToPop) {
            window.history.back();
          }
        }, 0);
      }
    };
  }, [isOpened]);

  // Keyboard shortcuts: ←/→ step, Z zoom 1:1, I toggle Details
  useEffect(() => {
    if (!previewItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft' && tag !== 'VIDEO' && previewableCount > 1) {
        e.preventDefault();
        onStep(-1);
      } else if (e.key === 'ArrowRight' && tag !== 'VIDEO' && previewableCount > 1) {
        e.preventDefault();
        onStep(1);
      } else if ((e.key === 'z' || e.key === 'Z') && canZoomImage) {
        e.preventDefault();
        setZoomed((curr) => !curr);
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        setDetailsOpen((curr) => {
          const next = !curr;
          if (next) setChromeHidden(false);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canZoomImage, onStep, previewItem, previewableCount]);

  const handleCopyText = useCallback(async () => {
    if (!previewText) return;
    try {
      await navigator.clipboard.writeText(previewText);
      setCopiedText(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedText(false);
      }, 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  }, [previewText]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (zoomed || e.touches.length !== 1) {
        touchStartRef.current = null;
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('video, iframe')) {
        touchStartRef.current = null;
        return;
      }
      const scrollablePre = targetEl?.closest('pre');
      if (scrollablePre && scrollablePre.scrollHeight > scrollablePre.clientHeight) {
        touchStartRef.current = null;
        return;
      }
      const touch = e.touches[0];
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [zoomed]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || zoomed || e.changedTouches.length !== 1) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.3 && previewableCount > 1) {
        onStep(dx < 0 ? 1 : -1);
      } else if (dy > 96 && dy > Math.abs(dx) * 1.4) {
        onClose();
      }
    },
    [onClose, onStep, previewableCount, zoomed]
  );

  const handleTouchCancel = useCallback(() => {
    touchStartRef.current = null;
  }, []);

  const filmstripItems = useMemo(() => {
    if (!previewableItems || previewableItems.length <= 1 || previewIndex < 0) return [];
    return getWindowedFilmstrip(previewableItems, previewIndex, 7);
  }, [previewIndex, previewableItems]);

  const computedDims =
    mediaDims ||
    (pKind === 'text' && previewText ? `${previewText.split('\n').length} lines` : '—');
  const encryptionLabel =
    previewItem?.meta.formatVersion === 2
      ? 'HKDF v2 Stream · 16 MB frames'
      : 'AES-256-GCM · Local WMK';
  const qualityLabel = isSwStream
    ? 'Streamed original'
    : isLink
      ? 'External embed'
      : 'Original quality';
  const createdLabel = previewItem
    ? `${getDateGroupLabel(previewItem.raw.created_at)}, ${formatTime(previewItem.raw.created_at)}`
    : '';

  return (
    <Modal.Root
      opened={isOpened}
      onClose={onClose}
      fullScreen
      padding={0}
      trapFocus
      lockScroll
      returnFocus
      classNames={{
        root: styles.darkroomModalRoot,
        inner: styles.darkroomModalInner,
        content: styles.darkroomModalContent,
        body: styles.darkroomModalBody,
      }}
    >
      <Modal.Content aria-label={displayName}>
        <Modal.Body>
          {previewItem && (
            <div
              className={styles.darkroomShell}
              data-chrome-hidden={chromeHidden ? 'true' : 'false'}
            >
              {/* Zone 1: Quiet Floating Top Identity Bar */}
              <header className={styles.darkroomTopBar} aria-hidden={chromeHidden}>
                <div className={styles.darkroomIdentity}>
                  <span
                    className={styles.darkroomDeviceDot}
                    style={{ backgroundColor: resolvedDotColor }}
                    aria-hidden="true"
                  />
                  <div className={styles.darkroomTitleGroup}>
                    <div className={styles.darkroomTitle} title={displayName}>
                      {displayName}
                    </div>
                    <div className={styles.darkroomSubtitle}>{subtitleText}</div>
                  </div>
                </div>

                <div className={styles.darkroomTopActions}>
                  <button
                    type="button"
                    className={`${styles.darkroomIconBtn} ${styles.darkroomMobileOnlyBtn} ${
                      chromeHidden ? styles.darkroomBtnActive : ''
                    }`}
                    aria-label={chromeHidden ? 'Show controls' : 'Hide controls'}
                    title={chromeHidden ? 'Show controls' : 'Hide controls'}
                    onClick={() => setChromeHidden((curr) => !curr)}
                  >
                    {chromeHidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                  </button>

                  <button
                    type="button"
                    className={`${styles.darkroomPillBtn} ${detailsOpen ? styles.darkroomBtnActive : ''}`}
                    aria-label="Toggle file details"
                    aria-expanded={detailsOpen}
                    title="Details (I)"
                    onClick={() =>
                      setDetailsOpen((curr) => {
                        const next = !curr;
                        if (next) setChromeHidden(false);
                        return next;
                      })
                    }
                  >
                    <Info size={15} aria-hidden="true" />
                    <span className={styles.darkroomBtnLabelDesktop}>Details</span>
                  </button>

                  <button
                    type="button"
                    className={styles.darkroomIconBtn}
                    aria-label="Close modal"
                    title="Close (Esc)"
                    onClick={onClose}
                  >
                    <X size={17} aria-hidden="true" />
                  </button>
                </div>
              </header>

              {/* Zone 2: Edge-to-Edge Darkroom Stage + Slide-over Details Inspector */}
              <div className={styles.darkroomMain}>
                <div
                  className={styles.darkroomStage}
                  onTouchStart={handleTouchStart}
                  onTouchEnd={handleTouchEnd}
                  onTouchCancel={handleTouchCancel}
                >
                  {previewableCount > 1 && (
                    <button
                      type="button"
                      className={`${styles.darkroomEdgeNav} ${styles.darkroomEdgeNavPrev}`}
                      title="Previous (←)"
                      aria-label="Previous item"
                      aria-hidden={chromeHidden}
                      onClick={() => onStep(-1)}
                    >
                      <ChevronLeft size={18} aria-hidden="true" />
                    </button>
                  )}

                  {previewLoading ? (
                    <div className={styles.darkroomStateCard}>
                      <Loader color="#5eead4" size="md" />
                      <span>Decrypting preview…</span>
                    </div>
                  ) : isLink ? (
                    externalLinkPreviews && linkInfo?.youtubeEmbedUrl ? (
                      <iframe
                        src={linkInfo.youtubeEmbedUrl}
                        title={previewItem.bodyText || 'YouTube preview'}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className={styles.darkroomEmbedFrame}
                      />
                    ) : (
                      <div className={styles.darkroomStateCard}>
                        <span>Link preview is unavailable. Use Open to view the link.</span>
                      </div>
                    )
                  ) : isTooLargeToPreview ? (
                    <div className={styles.darkroomStateCard}>
                      <span>
                        File is too large for in-app preview ({formatBytes(previewItem.raw.size_bytes)}).
                        Use Save to download it.
                      </span>
                    </div>
                  ) : mediaError ? (
                    <div className={styles.darkroomStateCard}>
                      <span>Preview unavailable. Use Save to download the file.</span>
                    </div>
                  ) : pKind === 'text' ? (
                    previewText !== null ? (
                      <div className={styles.darkroomCodeCard}>
                        <div className={styles.darkroomCodeHeader}>
                          <span className={styles.darkroomCodeFile}>{displayName}</span>
                          <span className={styles.darkroomCodeMeta}>
                            {previewItem.meta.mimeType || 'text/plain'}
                          </span>
                        </div>
                        <pre className={styles.darkroomCode}>{previewText}</pre>
                      </div>
                    ) : (
                      <div className={styles.darkroomStateCard}>
                        <span>Preview unavailable. Use Save to download the file.</span>
                      </div>
                    )
                  ) : !url ? (
                    <div className={styles.darkroomStateCard}>
                      <span>Preview unavailable. Use Save to download the file.</span>
                    </div>
                  ) : pKind === 'image' ? (
                    <div
                      className={`${styles.darkroomImageScroll} ${
                        zoomed ? styles.darkroomImageScrollZoomed : ''
                      }`}
                    >
                      <img
                        src={url}
                        alt={displayName}
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          if (img.naturalWidth && img.naturalHeight) {
                            setMediaDims(`${img.naturalWidth} × ${img.naturalHeight}`);
                          }
                        }}
                        onError={() => {
                          setZoomed(false);
                          setMediaError(true);
                        }}
                        onClick={() => setZoomed((curr) => !curr)}
                        className={`${styles.darkroomImage} ${
                          zoomed ? styles.darkroomImageZoomed : ''
                        }`}
                      />
                    </div>
                  ) : pKind === 'video' ? (
                    <video
                      key={`${url}:${streamAttempt}`}
                      src={url}
                      controls
                      playsInline
                      className={styles.darkroomVideo}
                      onLoadedMetadata={(e) => {
                        const vid = e.currentTarget;
                        if (vid.videoWidth && vid.videoHeight) {
                          setMediaDims(`${vid.videoWidth} × ${vid.videoHeight}`);
                        }
                      }}
                      onError={() => {
                        if (
                          isSwStream &&
                          onRetryStream &&
                          !retriedStreamIdsRef.current.has(previewItem.raw.id)
                        ) {
                          retriedStreamIdsRef.current.add(previewItem.raw.id);
                          setStreamAttempt((n) => n + 1);
                          onRetryStream(previewItem);
                        } else {
                          setMediaError(true);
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
                      className={styles.darkroomPdfFrame}
                    />
                  ) : (
                    <div className={styles.darkroomStateCard}>
                      <span>Preview unavailable for this file type. Use Save to download it.</span>
                    </div>
                  )}

                  {previewableCount > 1 && (
                    <button
                      type="button"
                      className={`${styles.darkroomEdgeNav} ${styles.darkroomEdgeNavNext}`}
                      title="Next (→)"
                      aria-label="Next item"
                      aria-hidden={chromeHidden}
                      onClick={() => onStep(1)}
                    >
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {detailsOpen && (
                  <aside className={styles.darkroomDetails} aria-label="File details">
                    <div className={styles.darkroomSheetHandle} aria-hidden="true" />
                    <div className={styles.darkroomDetailsHeader}>
                      <span className={styles.darkroomDetailsTitle}>File details</span>
                      <button
                        type="button"
                        className={styles.darkroomIconBtn}
                        aria-label="Close details"
                        onClick={() => setDetailsOpen(false)}
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>

                    <div className={styles.darkroomDetailsOrigin}>
                      <span
                        className={styles.darkroomDeviceDot}
                        style={{ backgroundColor: resolvedDotColor }}
                        aria-hidden="true"
                      />
                      <div className={styles.darkroomDetailsOriginText}>
                        <div className={styles.darkroomDetailsDevice}>{resolvedSender}</div>
                        <div className={styles.darkroomDetailsTime}>{createdLabel}</div>
                      </div>
                    </div>

                    <div className={styles.darkroomSpecGrid}>
                      <div className={styles.darkroomSpecCell}>
                        <span className={styles.darkroomSpecLabel}>Size</span>
                        <span className={styles.darkroomSpecValue}>
                          {isLink ? '—' : formatBytes(previewItem.raw.size_bytes)}
                        </span>
                      </div>
                      <div className={styles.darkroomSpecCell}>
                        <span className={styles.darkroomSpecLabel}>
                          {pKind === 'text' ? 'Length' : 'Dimensions'}
                        </span>
                        <span className={styles.darkroomSpecValue}>{computedDims}</span>
                      </div>
                      <div className={styles.darkroomSpecCell}>
                        <span className={styles.darkroomSpecLabel}>Type</span>
                        <span
                          className={styles.darkroomSpecValue}
                          title={previewItem.meta.mimeType || ''}
                        >
                          {previewItem.meta.mimeType || previewItem.raw.kind}
                        </span>
                      </div>
                      <div className={styles.darkroomSpecCell}>
                        <span className={styles.darkroomSpecLabel}>Quality</span>
                        <span className={`${styles.darkroomSpecValue} ${styles.darkroomSpecMint}`}>
                          {qualityLabel}
                        </span>
                      </div>
                    </div>

                    <div className={styles.darkroomSecurityBadge}>
                      <Lock size={13} aria-hidden="true" />
                      <span>{encryptionLabel}</span>
                    </div>
                  </aside>
                )}
              </div>

              {/* Restore chrome pill when hidden on mobile */}
              {chromeHidden && (
                <button
                  type="button"
                  className={styles.darkroomRestorePill}
                  onClick={() => setChromeHidden(false)}
                >
                  <Eye size={14} aria-hidden="true" />
                  <span>Show controls</span>
                </button>
              )}

              {/* Zone 3: Floating Frosted Capsule Action Dock */}
              <div className={styles.darkroomDockWrap} aria-hidden={chromeHidden}>
                <div className={styles.darkroomDock}>
                  <div className={styles.darkroomDockScroll}>
                    {filmstripItems.length > 1 && onSelectPreview && (
                      <div
                        role="group"
                        className={styles.darkroomFilmstrip}
                        aria-label="Preview queue"
                      >
                        {filmstripItems.map(({ item, index }) => {
                          const thumbUrl = previewUrls[item.raw.id];
                          const isImageThumb =
                            item.raw.kind !== 'link' &&
                            getPreviewKind(item) === 'image' &&
                            Boolean(thumbUrl) &&
                            !thumbUrl.startsWith('/sw-preview/');
                          const isActive = index === previewIndex;
                          return (
                            <button
                              key={item.raw.id}
                              type="button"
                              className={`${styles.darkroomThumbBtn} ${
                                isActive ? styles.darkroomThumbActive : ''
                              }`}
                              title={item.meta.fileName || item.meta.title || `Item ${index + 1}`}
                              aria-label={`Preview ${item.meta.fileName || item.meta.title || index + 1}`}
                              aria-current={isActive ? 'true' : undefined}
                              onClick={() => onSelectPreview(item)}
                            >
                              {isImageThumb ? (
                                <img src={thumbUrl} alt="" className={styles.darkroomThumbImg} />
                              ) : (
                                renderFilmstripIcon(item)
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {previewableCount > 1 && (
                      <div className={styles.darkroomMobileNav}>
                        <button
                          type="button"
                          className={styles.darkroomIconBtn}
                          title="Previous (←)"
                          aria-label="Previous item"
                          onClick={() => onStep(-1)}
                        >
                          <ChevronLeft size={16} aria-hidden="true" />
                        </button>
                        <span className={styles.darkroomCounter}>
                          {previewIndex + 1} / {previewableCount}
                        </span>
                        <button
                          type="button"
                          className={styles.darkroomIconBtn}
                          title="Next (→)"
                          aria-label="Next item"
                          onClick={() => onStep(1)}
                        >
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    {canZoomImage && (
                      <button
                        type="button"
                        className={`${styles.darkroomPillBtn} ${zoomed ? styles.darkroomBtnActive : ''}`}
                        aria-pressed={zoomed}
                        aria-label={zoomed ? 'Fit image to screen' : 'Zoom image 1:1'}
                        title={zoomed ? 'Fit to screen (Z)' : 'Zoom 1:1 (Z)'}
                        onClick={() => setZoomed((curr) => !curr)}
                      >
                        {zoomed ? (
                          <Minimize2 size={14} aria-hidden="true" />
                        ) : (
                          <Maximize2 size={14} aria-hidden="true" />
                        )}
                        <span>{zoomed ? 'Fit' : '1:1'}</span>
                      </button>
                    )}

                    {pKind === 'image' && url && !mediaError && (
                      <button
                        type="button"
                        className={styles.darkroomPillBtn}
                        onClick={() => onCopyImage(previewItem)}
                      >
                        {copiedImageId === previewItem.raw.id ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        <span>
                          {copiedImageId === previewItem.raw.id ? (
                            'Copied'
                          ) : (
                            <>
                              Copy<span className={styles.darkroomBtnLabelDesktop}> image</span>
                            </>
                          )}
                        </span>
                      </button>
                    )}

                    {pKind === 'text' && Boolean(previewText) && (
                      <button
                        type="button"
                        className={styles.darkroomPillBtn}
                        onClick={() => void handleCopyText()}
                      >
                        {copiedText ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        <span>
                          {copiedText ? (
                            'Copied'
                          ) : (
                            <>
                              Copy<span className={styles.darkroomBtnLabelDesktop}> text</span>
                            </>
                          )}
                        </span>
                      </button>
                    )}

                    {openHref && (
                      <a
                        href={openHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${styles.darkroomPillBtn} ${styles.darkroomOpenLink}`}
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                        <span>Open</span>
                      </a>
                    )}
                  </div>

                  {!isLink && (
                    <button
                      type="button"
                      className={styles.darkroomSaveBtn}
                      disabled={downloadingId === previewItem.raw.id}
                      onClick={() => onDownload(previewItem)}
                    >
                      <ArrowDownToLine size={15} strokeWidth={2.2} aria-hidden="true" />
                      <span>{downloadingId === previewItem.raw.id ? 'Saving…' : 'Save'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}
