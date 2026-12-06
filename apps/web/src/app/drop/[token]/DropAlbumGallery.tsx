'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  FileArchive,
  FileText,
  Flame,
  ShieldAlert,
} from 'lucide-react';
import type { DropLinkPublicPayload } from '@/lib/mvp/constants';
import {
  importRawAesKey,
  type DropAlbumItemManifest,
  type DropAlbumManifest,
  type DropLinkMeta,
} from '@/lib/mvp/drop-crypto';
import {
  deduplicateZipPath,
  formatBytes,
  formatExpiryRemaining,
  getFileExtension,
  getLinkPreviewInfo,
  isSafeExternalOpenMime,
  isSafeImageThumbDataUrl,
  splitFileNameParts,
  ZIP32_MAX_BYTES,
  type DecryptedFeedItem,
} from '@/lib/mvp/feed-selectors';
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import {
  registerDropDownloadStream,
  unregisterVideoStream,
} from '@/lib/mvp/sw-preview-client';
import { mapWithConcurrency } from '@/lib/mvp/workspace-blobs';
import { buildZipBlobAsync, sanitizeZipSegment, type ZipEntryInput } from '@/lib/mvp/zip';
import {
  DropGoneError,
  resolveDropDownloadUrl,
  triggerBlobDownload,
  type GoneReason,
} from './drop-recipient-utils';
import styles from './DropPage.module.css';

const ALBUM_ZIP_FETCH_CONCURRENCY = 3;

interface DropAlbumGalleryProps {
  token: string;
  payload: DropLinkPublicPayload;
  meta: DropLinkMeta;
  albumManifest: DropAlbumManifest;
  burnCompleted: boolean;
  copiedKey: string | null;
  onCopyText: (copyId: string, text: string) => Promise<void>;
  onDownloadCountChanged: (newCount?: number) => void;
  onExpiredOrRevoked: (reason?: GoneReason) => void;
}

function buildSyntheticAlbumItem(
  token: string,
  entry: DropAlbumItemManifest,
  expiresAt: string | null
): DecryptedFeedItem {
  return {
    raw: {
      id: `drop:${token}:${entry.index}`,
      workspace_id: '',
      kind: entry.kind,
      encrypted_meta: '',
      encrypted_body: null,
      blob_key: entry.formatVersion === 0 ? null : `drop:${token}:${entry.index}`,
      size_bytes: entry.sizeBytes,
      chunk_count: entry.totalChunks ?? 1,
      expires_at: expiresAt,
      created_at: '',
    },
    meta: {
      title: entry.title,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      formatVersion: entry.formatVersion === 0 ? undefined : entry.formatVersion,
      totalChunks: entry.totalChunks,
    },
    bodyText: entry.bodyText ?? null,
  };
}

export function DropAlbumGallery({
  token,
  payload,
  meta,
  albumManifest,
  burnCompleted,
  copiedKey,
  onCopyText,
  onDownloadCountChanged,
  onExpiredOrRevoked,
}: DropAlbumGalleryProps) {
  const [downloadingIndex, setDownloadingIndex] = useState<number | null>(null);
  const [zipDownloading, setZipDownloading] = useState(false);
  const [zipProgress, setZipProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const registeredSwDownloadsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const registered = registeredSwDownloadsRef.current;
    return () => {
      for (const idx of registered) {
        void unregisterVideoStream(`drop-dl:${token}:${idx}`);
      }
      registered.clear();
    };
  }, [token]);

  const survivingAlbumItems = useMemo(() => {
    const availableSet = new Set((payload.items ?? []).map((it) => it.index));
    if (availableSet.size === 0) return albumManifest.items;
    return albumManifest.items.filter((entry) => availableSet.has(entry.index));
  }, [albumManifest.items, payload.items]);

  const fetchDecryptedAlbumFileBlob = useCallback(
    async (
      entry: DropAlbumItemManifest,
      options: { grant?: string; refresh?: boolean }
    ): Promise<{ blob: Blob; grant?: string; downloadCount?: number }> => {
      if (!entry.fileKeyB64) {
        throw new Error('Missing file encryption key.');
      }
      const itemKey = await importRawAesKey(entry.fileKeyB64);

      if (entry.formatVersion === 2) {
        const syn = buildSyntheticAlbumItem(token, entry, payload.expiresAt);
        let activeGrant = options.grant;
        let usedFirst = false;
        const firstResolved = await resolveDropDownloadUrl(token, {
          purpose: 'download',
          itemIndex: entry.index,
          grant: activeGrant,
          refresh: Boolean(options.refresh),
        });
        if (firstResolved.grant) activeGrant = firstResolved.grant;

        const res = await downloadV2Streamed(null, syn, {
          saveToDisk: false,
          overrideFileKey: itemKey,
          resolveDownloadUrl: async (refresh) => {
            if (!refresh && !usedFirst) {
              usedFirst = true;
              return firstResolved.downloadUrl;
            }
            const next = await resolveDropDownloadUrl(token, {
              purpose: 'download',
              itemIndex: entry.index,
              refresh: true,
              grant: activeGrant,
            });
            if (next.grant) activeGrant = next.grant;
            return next.downloadUrl;
          },
        });
        if (res.streamedToDisk) {
          throw new Error('Unexpected disk stream in memory fetch.');
        }
        return { blob: res.blob, grant: activeGrant, downloadCount: firstResolved.downloadCount };
      }

      throw new Error('Unsupported album item format.');
    },
    [payload.expiresAt, token]
  );

  const handleDownloadAlbumItem = useCallback(
    async (entry: DropAlbumItemManifest) => {
      if (downloadingIndex !== null || zipDownloading || burnCompleted || entry.formatVersion === 0) {
        return;
      }
      const fileName = entry.fileName || entry.title || `item-${entry.index + 1}`;
      setDownloadingIndex(entry.index);
      setDownloadError(null);
      try {
        const totalChunks = entry.totalChunks ?? 1;
        if (entry.formatVersion === 2 && totalChunks > 1) {
          if (!entry.fileKeyB64) {
            throw new Error('Missing file encryption key.');
          }
          const itemKey = await importRawAesKey(entry.fileKeyB64);
          const syn = buildSyntheticAlbumItem(token, entry, payload.expiresAt);
          const firstResolved = await resolveDropDownloadUrl(token, {
            purpose: 'download',
            itemIndex: entry.index,
          });
          let activeGrant = firstResolved.grant;
          let usedFirst = false;

          const result = await downloadV2Streamed(null, syn, {
            saveToDisk: true,
            overrideFileKey: itemKey,
            resolveDownloadUrl: async (refresh) => {
              if (!refresh && !usedFirst) {
                usedFirst = true;
                return firstResolved.downloadUrl;
              }
              const next = await resolveDropDownloadUrl(token, {
                purpose: 'download',
                itemIndex: entry.index,
                refresh: true,
                grant: activeGrant,
              });
              if (next.grant) activeGrant = next.grant;
              return next.downloadUrl;
            },
            streamRegistration: {
              registerSwStream: async () => {
                const swUrl = await registerDropDownloadStream(
                  token,
                  itemKey,
                  {
                    title: entry.title,
                    fileName: entry.fileName,
                    mimeType: entry.mimeType,
                    sizeBytes: entry.sizeBytes,
                    formatVersion: entry.formatVersion,
                    totalChunks,
                  },
                  totalChunks,
                  {
                    itemIndex: entry.index,
                    ...(activeGrant ? { grant: activeGrant } : {}),
                  }
                );
                if (swUrl) registeredSwDownloadsRef.current.add(entry.index);
                return swUrl;
              },
            },
          });
          if (!result.streamedToDisk) {
            triggerBlobDownload(result.blob, fileName);
          }
          onDownloadCountChanged(firstResolved.downloadCount);
        } else {
          const res = await fetchDecryptedAlbumFileBlob(entry, {});
          triggerBlobDownload(res.blob, fileName);
          onDownloadCountChanged(res.downloadCount);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (err instanceof DropGoneError) {
          onExpiredOrRevoked(err.reason);
          return;
        }
        setDownloadError(err instanceof Error ? err.message : 'Unable to download file.');
      } finally {
        setDownloadingIndex(null);
      }
    },
    [
      burnCompleted,
      downloadingIndex,
      fetchDecryptedAlbumFileBlob,
      onDownloadCountChanged,
      onExpiredOrRevoked,
      payload.expiresAt,
      token,
      zipDownloading,
    ]
  );

  const handleDownloadAlbumZip = useCallback(async () => {
    if (zipDownloading || downloadingIndex !== null || burnCompleted) {
      return;
    }
    setZipDownloading(true);
    setZipProgress(5);
    setDownloadError(null);

    try {
      const fileEntries = survivingAlbumItems.filter(
        (entry) => entry.formatVersion === 2
      );
      const textEntries = survivingAlbumItems.filter((entry) => entry.formatVersion === 0);

      let sharedGrant: string | undefined;
      let latestDownloadCount: number | undefined;
      const preDownloaded = new Map<number, Blob>();

      if (fileEntries.length > 0) {
        const firstRes = await fetchDecryptedAlbumFileBlob(fileEntries[0], {});
        preDownloaded.set(fileEntries[0].index, firstRes.blob);
        sharedGrant = firstRes.grant;
        latestDownloadCount = firstRes.downloadCount;
      }

      let doneCount = preDownloaded.size;
      const totalFiles = Math.max(1, fileEntries.length);
      setZipProgress(Math.round((doneCount / totalFiles) * 80));

      const zipFileInputs = await mapWithConcurrency(
        fileEntries,
        ALBUM_ZIP_FETCH_CONCURRENCY,
        async (entry): Promise<ZipEntryInput> => {
          const cached = preDownloaded.get(entry.index);
          let plainBlob: Blob;
          if (cached) {
            plainBlob = cached;
          } else {
            const res = await fetchDecryptedAlbumFileBlob(entry, {
              grant: sharedGrant,
              refresh: true,
            });
            plainBlob = res.blob;
            doneCount += 1;
            setZipProgress(Math.min(90, Math.round((doneCount / totalFiles) * 85)));
          }
          const rawName = entry.fileName || entry.title || `item-${entry.index + 1}.bin`;
          const sanitized = sanitizeZipSegment(rawName.replace(/\//g, '_'));
          const safeName =
            sanitized && sanitized !== '.' && sanitized !== '..'
              ? sanitized
              : `item-${entry.index + 1}.bin`;
          return {
            name: safeName,
            data: new Uint8Array(await plainBlob.arrayBuffer()),
          };
        }
      );

      const usedPaths = new Set<string>();
      const allZipInputs: ZipEntryInput[] = zipFileInputs.map((entry) => ({
        ...entry,
        name: deduplicateZipPath(entry.name, usedPaths),
      }));

      if (textEntries.length > 0) {
        const notesText = textEntries
          .map((t) => `[${t.title}]\n${t.bodyText ?? ''}`)
          .join('\n\n---\n\n');
        allZipInputs.push({
          name: deduplicateZipPath('notes-and-links.txt', usedPaths),
          data: new TextEncoder().encode(notesText),
        });
      }

      setZipProgress(95);
      const zipBlob = await buildZipBlobAsync(allZipInputs);
      const rawTitle = (albumManifest.title || '').trim();
      const isDefaultAlbumTitle =
        !rawTitle ||
        /^\d+\s+(items|files|photos(?:\s*&\s*videos)?|videos|media)\s*·\s*/i.test(rawTitle);
      const archiveDate = new Date().toISOString().slice(0, 10);
      const cleanedTitle = isDefaultAlbumTitle
        ? `lyga-${archiveDate}`
        : rawTitle
            .replace(/·/g, '-')
            .replace(/&/g, 'and')
            .replace(/[^a-zA-Z0-9._ -]+/g, '-')
            .replace(/\s+/g, ' ')
            .replace(/^[.\s-]+|[.\s-]+$/g, '');
      const baseArchiveName = sanitizeZipSegment(cleanedTitle || `lyga-${archiveDate}`).trim();
      triggerBlobDownload(zipBlob, `${baseArchiveName || `lyga-${archiveDate}`}.zip`);
      onDownloadCountChanged(latestDownloadCount);
    } catch (err) {
      if (err instanceof DropGoneError) {
        onExpiredOrRevoked(err.reason);
        return;
      }
      setDownloadError(err instanceof Error ? err.message : 'Unable to build album ZIP.');
    } finally {
      setZipDownloading(false);
      setZipProgress(null);
    }
  }, [
    albumManifest.title,
    burnCompleted,
    downloadingIndex,
    fetchDecryptedAlbumFileBlob,
    onDownloadCountChanged,
    onExpiredOrRevoked,
    survivingAlbumItems,
    zipDownloading,
  ]);

  const expiry = payload.expiresAt ? formatExpiryRemaining(payload.expiresAt) : null;
  const isBurnOnce = payload.maxDownloads === 1;
  const remaining =
    payload.maxDownloads !== null
      ? Math.max(0, payload.maxDownloads - payload.downloadCount)
      : null;
  const totalFileBytes = survivingAlbumItems.reduce(
    (sum, it) => sum + (it.kind === 'media' || it.kind === 'file' ? it.sizeBytes : 0),
    0
  );
  const hasFiles = survivingAlbumItems.some(
    (it) => it.formatVersion === 2
  );
  const exceedsZipLimit = totalFileBytes > ZIP32_MAX_BYTES;

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.fileBadge} aria-hidden="true">
          <FileArchive size={20} />
        </div>
        <div className={styles.headerMeta}>
          <h1 className={styles.title} title={albumManifest.title || meta.title}>
            <span className={styles.titleStem}>{albumManifest.title || meta.title}</span>
          </h1>
          <div className={styles.metaRow}>
            <span>{survivingAlbumItems.length} items</span>
            {totalFileBytes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(totalFileBytes)}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={expiry?.urgent ? styles.expiryUrgent : styles.expiryBadge}>
              {expiry ? expiry.label : "Doesn't expire"}
            </span>
            {remaining !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className={styles.burnPill}>
                  {isBurnOnce
                    ? burnCompleted
                      ? 'Expired after download'
                      : 'One-time link'
                    : `${remaining} of ${payload.maxDownloads} downloads left`}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {isBurnOnce && !burnCompleted && (
        <div className={styles.burnBanner} role="status">
          <Flame size={16} aria-hidden="true" />
          <span>
            One-time link — this link expires permanently after you download. Use{' '}
            <strong>Download all (.zip)</strong> to save every file at once.
          </span>
        </div>
      )}

      {burnCompleted && (
        <div className={styles.burnDoneBanner} role="status">
          <Check size={16} aria-hidden="true" />
          <span>Downloaded — this one-time link has now expired.</span>
        </div>
      )}

      <div className={styles.albumGrid}>
        {survivingAlbumItems.map((entry) => {
          const safeThumb = isSafeImageThumbDataUrl(entry.thumbDataUrl) ? entry.thumbDataUrl : null;
          const isFileEntry = entry.formatVersion === 1 || entry.formatVersion === 2;
          const entryName = entry.fileName || entry.title || `Item ${entry.index + 1}`;
          const { stem, ext } = isFileEntry
            ? splitFileNameParts(entryName)
            : { stem: entryName, ext: '' };
          const isActiveWeb = isFileEntry && !isSafeExternalOpenMime(entry.mimeType, entryName);
          const linkInfo =
            entry.formatVersion === 0 && entry.kind === 'link' && entry.bodyText
              ? getLinkPreviewInfo(entry.bodyText.trim())
              : null;
          const isDownloadingThis = downloadingIndex === entry.index;
          const copyKey = `album-${entry.index}`;

          return (
            <div key={`${entry.itemId}-${entry.index}`} className={styles.albumItemRow}>
              <div className={styles.albumThumbBox} aria-hidden="true">
                {safeThumb ? (
                  <img src={safeThumb} alt="" loading="lazy" className={styles.albumThumbImg} />
                ) : isFileEntry ? (
                  <span className={styles.fileExtBadge}>
                    {(getFileExtension(entryName) || 'FILE').slice(0, 5).toUpperCase()}
                  </span>
                ) : (
                  <FileText size={16} />
                )}
              </div>

              <div className={styles.albumItemMeta}>
                <div className={styles.albumItemName} title={entryName}>
                  <span className={styles.titleStem}>{stem}</span>
                  {ext && <span className={styles.titleExt}>{ext}</span>}
                </div>
                <div className={styles.albumItemSub}>
                  <span>
                    {isFileEntry
                      ? formatBytes(entry.sizeBytes)
                      : entry.kind === 'link' && linkInfo
                        ? linkInfo.hostname
                        : entry.kind === 'code'
                          ? 'Code snippet'
                          : 'Note'}
                  </span>
                  {isActiveWeb && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={styles.albumGuardBadge}>
                        <ShieldAlert size={11} aria-hidden="true" />
                        <span>Download only</span>
                      </span>
                    </>
                  )}
                </div>
                {entry.formatVersion === 0 && entry.bodyText && (
                  <p className={styles.albumTextSnippet}>{entry.bodyText}</p>
                )}
              </div>

              <div className={styles.albumItemActions}>
                {isFileEntry ? (
                  <button
                    type="button"
                    disabled={zipDownloading || downloadingIndex !== null || burnCompleted}
                    aria-label={`Download ${entryName}`}
                    onClick={() => void handleDownloadAlbumItem(entry)}
                    className={styles.albumActionBtn}
                  >
                    <ArrowDownToLine size={14} aria-hidden="true" />
                    <span>{isDownloadingThis ? 'Saving…' : 'Save'}</span>
                  </button>
                ) : linkInfo ? (
                  <a
                    href={linkInfo.safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.albumActionBtn}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Open</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onCopyText(copyKey, entry.bodyText ?? '')}
                    className={styles.albumActionBtn}
                  >
                    {copiedKey === copyKey ? (
                      <Check size={14} aria-hidden="true" />
                    ) : (
                      <Copy size={14} aria-hidden="true" />
                    )}
                    <span>{copiedKey === copyKey ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {exceedsZipLimit && (
        <div className={styles.previewNotice}>
          <span>Album exceeds 4 GB browser ZIP limit — download files individually above.</span>
        </div>
      )}

      {downloadError && (
        <p className={styles.errorText} role="alert">
          {downloadError}
        </p>
      )}

      {zipDownloading && zipProgress !== null && (
        <div className={styles.progressWrap} aria-live="polite">
          <div className={styles.progressTrack}>
            <div
              className={styles.progressFill}
              style={{
                transform: `scaleX(${Math.max(0.04, Math.min(1, zipProgress / 100))})`,
              }}
            />
          </div>
          <span className={styles.progressLabel}>Preparing encrypted ZIP… {zipProgress}%</span>
        </div>
      )}

      {hasFiles && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={exceedsZipLimit || zipDownloading || downloadingIndex !== null || burnCompleted}
            onClick={() => void handleDownloadAlbumZip()}
          >
            <FileArchive size={18} aria-hidden="true" />
            <span>
              {zipDownloading
                ? `Zipping… ${zipProgress ?? 0}%`
                : burnCompleted
                  ? 'Link expired after download'
                  : 'Download all (.zip)'}
            </span>
          </button>
        </div>
      )}
    </section>
  );
}
