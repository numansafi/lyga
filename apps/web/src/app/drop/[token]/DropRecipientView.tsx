'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { DropLinkPublicPayload } from '@/lib/mvp/constants';
import { decryptFileChunked } from '@/lib/mvp/crypto';
import {
  decryptAlbumManifest,
  decryptDropBody,
  decryptDropMeta,
  importRawAesKey,
  parseDropKeyFromHash,
  unwrapDropKeyWithPasscode,
  type DropAlbumManifest,
  type DropLinkMeta,
} from '@/lib/mvp/drop-crypto';
import {
  formatBytes,
  formatExpiryRemaining,
  getFileExtension,
  getLinkPreviewInfo,
  getPreviewKind,
  getPreviewSizeLimit,
  isSafeExternalOpenMime,
  sanitizePreviewBlobMime,
  splitFileNameParts,
  type DecryptedFeedItem,
} from '@/lib/mvp/feed-selectors';
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import {
  registerDropDownloadStream,
  registerDropVideoStream,
  unregisterVideoStream,
} from '@/lib/mvp/sw-preview-client';
import { convertHeicIfNeeded } from '@/lib/mvp/workspace-blobs';
import { DropAlbumGallery } from './DropAlbumGallery';
import { DropPasscodeGate } from './DropPasscodeGate';
import {
  DropGoneError,
  resolveDropDownloadUrl,
  triggerBlobDownload,
  type GoneReason,
} from './drop-recipient-utils';
import styles from './DropPage.module.css';

interface DropRecipientViewProps {
  token: string;
}

type DropViewState =
  | { status: 'loading' }
  | { status: 'missing_key' }
  | { status: 'expired_or_revoked'; reason?: GoneReason }
  | { status: 'not_found' }
  | { status: 'wrong_key' }
  | {
      status: 'needs_passcode';
      payload: DropLinkPublicPayload;
      urlSecret: string;
      unlocking: boolean;
      error?: string;
    }
  | {
      status: 'ready';
      payload: DropLinkPublicPayload;
      meta: DropLinkMeta;
      bodyText: string | null;
      albumManifest: DropAlbumManifest | null;
      key: CryptoKey;
    };

type PreviewState =
  | { kind: 'none'; reason?: 'active_web' | 'too_large' | 'unsupported' | 'unavailable' | 'limited' }
  | { kind: 'loading' }
  | { kind: 'image'; url: string; fallbackError?: boolean }
  | { kind: 'video'; url: string; isSwStream: boolean }
  | { kind: 'pdf'; url: string }
  | { kind: 'audio'; url: string }
  | { kind: 'text'; text: string; truncated: boolean };

const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'weba']);
const MAX_TEXT_PREVIEW_CHARS = 50_000;

function isAudioAsset(mimeType?: string | null, fileName?: string | null): boolean {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('audio/')) return true;
  const ext = getFileExtension(fileName ?? undefined);
  return AUDIO_EXTS.has(ext);
}

function buildSyntheticItem(
  payload: DropLinkPublicPayload,
  meta: DropLinkMeta,
  bodyText: string | null
): DecryptedFeedItem {
  const sizeBytes = meta.sizeBytes ?? payload.sizeBytes;
  const totalChunks = meta.totalChunks ?? payload.chunkCount;
  return {
    raw: {
      id: `drop:${payload.token}`,
      workspace_id: '',
      kind: payload.kind === 'album' ? 'file' : payload.kind,
      encrypted_meta: payload.encryptedMeta,
      encrypted_body: payload.encryptedBody,
      blob_key: payload.formatVersion === 0 ? null : `drop:${payload.token}`,
      size_bytes: sizeBytes,
      chunk_count: totalChunks,
      expires_at: payload.expiresAt,
      created_at: '',
    },
    meta: {
      title: meta.title,
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      sizeBytes,
      formatVersion: payload.formatVersion === 0 ? undefined : payload.formatVersion,
      totalChunks,
    },
    bodyText,
  };
}

function LygaLogoMark() {
  return (
    <svg width="24" height="24" viewBox="48 48 160 178" fill="none" aria-hidden="true">
      <path
        stroke="#115E59"
        strokeWidth="28"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M64 94L92 66v116h100l-28 28"
      />
    </svg>
  );
}

export function DropRecipientView({ token }: DropRecipientViewProps) {
  const [state, setState] = useState<DropViewState>({ status: 'loading' });
  const [preview, setPreview] = useState<PreviewState>({ kind: 'none' });
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [burnCompleted, setBurnCompleted] = useState(false);
  const [downloadCountOverride, setDownloadCountOverride] = useState<number | null>(null);

  const rawPlainBlobRef = useRef<Blob | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const swPreviewRegisteredRef = useRef(false);
  const swDownloadRegisteredRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  const revokePreviewUrl = useCallback(() => {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const unlockWithAesKey = useCallback(
    async (payload: DropLinkPublicPayload, keyStr: string) => {
      const key = await importRawAesKey(keyStr);
      const meta = await decryptDropMeta(key, payload.encryptedMeta, token);
      const albumManifest =
        payload.isAlbum && payload.albumManifest
          ? await decryptAlbumManifest(key, payload.albumManifest, token)
          : null;
      const bodyText =
        !payload.isAlbum && payload.encryptedBody
          ? await decryptDropBody(key, payload.encryptedBody, token)
          : null;
      return { key, meta, albumManifest, bodyText };
    },
    [token]
  );

  useEffect(() => {
    let cancelled = false;

    const loadDrop = async () => {
      setState({ status: 'loading' });
      setPreview({ kind: 'none' });
      setDownloadError(null);
      setDownloadProgress(null);
      setBurnCompleted(false);
      setDownloadCountOverride(null);
      rawPlainBlobRef.current = null;
      revokePreviewUrl();

      const keyStr = parseDropKeyFromHash(window.location.hash);
      if (!keyStr) {
        if (!cancelled) setState({ status: 'missing_key' });
        return;
      }

      let res: Response;
      try {
        res = await fetch(`/api/drop/${encodeURIComponent(token)}`, { cache: 'no-store' });
      } catch {
        if (!cancelled) setState({ status: 'not_found' });
        return;
      }

      if (cancelled) return;

      if (res.status === 410) {
        const goneBody = (await res.json().catch(() => null)) as { reason?: GoneReason } | null;
        setState({ status: 'expired_or_revoked', reason: goneBody?.reason });
        return;
      }
      if (res.status === 404 || !res.ok) {
        setState({ status: 'not_found' });
        return;
      }

      let payload: DropLinkPublicPayload;
      try {
        payload = (await res.json()) as DropLinkPublicPayload;
      } catch {
        if (!cancelled) setState({ status: 'not_found' });
        return;
      }

      if (payload.hasPasscode) {
        if (!payload.passcodeWrappedKey) {
          if (!cancelled) setState({ status: 'wrong_key' });
          return;
        }
        if (!cancelled) {
          setState({
            status: 'needs_passcode',
            payload,
            urlSecret: keyStr,
            unlocking: false,
          });
        }
        return;
      }

      try {
        const { key, meta, albumManifest, bodyText } = await unlockWithAesKey(payload, keyStr);
        if (!cancelled) {
          setState({ status: 'ready', payload, meta, bodyText, albumManifest, key });
        }
      } catch {
        if (!cancelled) {
          setState({ status: 'wrong_key' });
        }
      }
    };

    void loadDrop();

    const onHashChange = () => {
      void loadDrop();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [revokePreviewUrl, token, unlockWithAesKey]);

  const handlePasscodeUnlock = useCallback(
    async (passcode: string) => {
      if (state.status !== 'needs_passcode' || state.unlocking) return;
      const { payload, urlSecret } = state;
      setState({ ...state, unlocking: true, error: undefined });
      try {
        const dropKeyB64 = await unwrapDropKeyWithPasscode(
          payload.passcodeWrappedKey!,
          urlSecret,
          passcode,
          token
        );
        const { key, meta, albumManifest, bodyText } = await unlockWithAesKey(
          payload,
          dropKeyB64
        );
        setState({ status: 'ready', payload, meta, bodyText, albumManifest, key });
      } catch {
        setState((curr) =>
          curr.status === 'needs_passcode'
            ? { ...curr, unlocking: false, error: 'Incorrect passcode. Please try again.' }
            : curr
        );
      }
    },
    [state, token, unlockWithAesKey]
  );

  const syntheticItem = useMemo(() => {
    if (state.status !== 'ready' || state.payload.isAlbum) return null;
    return buildSyntheticItem(state.payload, state.meta, state.bodyText);
  }, [state]);

  // Single-item inline preview effect (disabled on limited / burn links before explicit download)
  useEffect(() => {
    if (state.status !== 'ready' || state.payload.isAlbum || !syntheticItem) return;
    if (state.payload.formatVersion === 0) {
      setPreview({ kind: 'none' });
      return;
    }
    if (state.payload.maxDownloads !== null) {
      setPreview({ kind: 'none', reason: 'limited' });
      return;
    }

    let cancelled = false;
    const { payload, meta, key } = state;
    const displayName = meta.fileName || meta.title || 'Encrypted file';
    const sizeBytes = meta.sizeBytes ?? payload.sizeBytes;

    if (!isSafeExternalOpenMime(meta.mimeType, displayName)) {
      setPreview({ kind: 'none', reason: 'active_web' });
      return;
    }

    const pKind = getPreviewKind(syntheticItem);
    const isAudio = !pKind && isAudioAsset(meta.mimeType, displayName);
    const effectiveKind = pKind ?? (isAudio ? 'audio' : null);

    if (!effectiveKind) {
      setPreview({ kind: 'none', reason: 'unsupported' });
      return;
    }

    const maxPreviewBytes =
      effectiveKind === 'audio' ? getPreviewSizeLimit('video') : getPreviewSizeLimit(effectiveKind);

    const preparePreview = async () => {
      if (payload.formatVersion === 2 && effectiveKind === 'video') {
        setPreview({ kind: 'loading' });
        const totalChunks = payload.chunkCount || meta.totalChunks || 1;
        const swUrl = await registerDropVideoStream(token, key, { ...meta, sizeBytes }, totalChunks);
        if (cancelled) {
          if (swUrl) void unregisterVideoStream(`drop-preview:${token}`);
          return;
        }
        if (swUrl) {
          swPreviewRegisteredRef.current = true;
          setPreview({ kind: 'video', url: swUrl, isSwStream: true });
          return;
        }
        if (maxPreviewBytes !== null && sizeBytes > maxPreviewBytes) {
          setPreview({ kind: 'none', reason: 'unavailable' });
          return;
        }
      }

      if (maxPreviewBytes !== null && sizeBytes > maxPreviewBytes) {
        setPreview({ kind: 'none', reason: 'too_large' });
        return;
      }

      setPreview({ kind: 'loading' });
      try {
        let plainBlob: Blob | null = null;
        if (payload.formatVersion === 1) {
          const { downloadUrl } = await resolveDropDownloadUrl(token, {
            purpose: 'preview',
            refresh: true,
          });
          const blobRes = await fetch(downloadUrl);
          if (!blobRes.ok) {
            throw new Error('Unable to load preview.');
          }
          const encBuf = await blobRes.arrayBuffer();
          plainBlob = await decryptFileChunked(
            key,
            encBuf,
            meta.mimeType || 'application/octet-stream'
          );
        } else if (payload.formatVersion === 2) {
          const res = await downloadV2Streamed(null, syntheticItem, {
            saveToDisk: false,
            overrideFileKey: key,
            resolveDownloadUrl: async () =>
              (await resolveDropDownloadUrl(token, { purpose: 'preview', refresh: true })).downloadUrl,
          });
          plainBlob = res.streamedToDisk ? null : res.blob;
        }

        if (cancelled || !plainBlob) return;
        rawPlainBlobRef.current = plainBlob;

        if (effectiveKind === 'text') {
          const rawText = await plainBlob.text();
          if (cancelled) return;
          const truncated = rawText.length > MAX_TEXT_PREVIEW_CHARS;
          setPreview({
            kind: 'text',
            text: truncated ? rawText.slice(0, MAX_TEXT_PREVIEW_CHARS) : rawText,
            truncated,
          });
          return;
        }

        const displayBlob =
          effectiveKind === 'image' ? await convertHeicIfNeeded(plainBlob, syntheticItem) : plainBlob;
        if (cancelled) return;

        const safeMime = sanitizePreviewBlobMime(
          effectiveKind === 'audio' ? null : effectiveKind,
          displayBlob.type || meta.mimeType
        );
        const safeBlob =
          displayBlob.type === safeMime
            ? displayBlob
            : new Blob([displayBlob], { type: safeMime });
        const objectUrl = URL.createObjectURL(safeBlob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }

        revokePreviewUrl();
        previewObjectUrlRef.current = objectUrl;

        if (effectiveKind === 'image') {
          setPreview({ kind: 'image', url: objectUrl });
        } else if (effectiveKind === 'pdf') {
          setPreview({ kind: 'pdf', url: objectUrl });
        } else if (effectiveKind === 'audio') {
          setPreview({ kind: 'audio', url: objectUrl });
        } else if (effectiveKind === 'video') {
          setPreview({ kind: 'video', url: objectUrl, isSwStream: false });
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DropGoneError) {
          setState({ status: 'expired_or_revoked', reason: err.reason });
          return;
        }
        setPreview({ kind: 'none', reason: 'unavailable' });
      }
    };

    void preparePreview();

    return () => {
      cancelled = true;
      revokePreviewUrl();
      if (swPreviewRegisteredRef.current) {
        swPreviewRegisteredRef.current = false;
        void unregisterVideoStream(`drop-preview:${token}`);
      }
    };
  }, [revokePreviewUrl, state, syntheticItem, token]);

  useEffect(() => {
    return () => {
      if (swDownloadRegisteredRef.current) {
        swDownloadRegisteredRef.current = false;
        void unregisterVideoStream(`drop-dl:${token}`);
      }
    };
  }, [token]);

  const handleCopyText = useCallback(async (copyId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(copyId);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked or unavailable
    }
  }, []);

  const readyMaxDownloads = state.status === 'ready' ? state.payload.maxDownloads : null;

  const readyPayloadWithCount = useMemo(() => {
    if (state.status !== 'ready') return null;
    if (downloadCountOverride === null || downloadCountOverride === state.payload.downloadCount) {
      return state.payload;
    }
    return {
      ...state.payload,
      downloadCount: downloadCountOverride,
    };
  }, [downloadCountOverride, state]);

  const syncDownloadCountState = useCallback(
    (newCount?: number) => {
      if (typeof newCount !== 'number') return;
      setDownloadCountOverride(newCount);
      if (readyMaxDownloads !== null && newCount >= readyMaxDownloads) {
        setBurnCompleted(true);
      }
    },
    [readyMaxDownloads]
  );

  const handleDownload = useCallback(async () => {
    if (state.status !== 'ready' || !syntheticItem || downloading || burnCompleted) return;
    const { payload, meta, key } = state;
    if (payload.formatVersion === 0) return;

    const displayName = meta.fileName || meta.title || 'lyga-download';
    setDownloading(true);
    setDownloadProgress(payload.formatVersion === 2 ? 0 : null);
    setDownloadError(null);

    try {
      if (payload.formatVersion === 2) {
        const totalChunks = payload.chunkCount || meta.totalChunks || 1;
        const firstResolved = await resolveDropDownloadUrl(token, { purpose: 'download' });
        let sessionGrant = firstResolved.grant;
        let initialUrl: string | undefined = firstResolved.downloadUrl;

        const result = await downloadV2Streamed(null, syntheticItem, {
          saveToDisk: true,
          onProgress: (pct) => setDownloadProgress(pct),
          overrideFileKey: key,
          resolveDownloadUrl: async (refresh) => {
            if (!refresh && initialUrl) {
              const url = initialUrl;
              initialUrl = undefined;
              return url;
            }
            const next = await resolveDropDownloadUrl(token, {
              refresh: true,
              purpose: 'download',
              grant: sessionGrant,
            });
            if (next.grant) sessionGrant = next.grant;
            return next.downloadUrl;
          },
          streamRegistration: {
            registerSwStream: async () => {
              const swUrl = await registerDropDownloadStream(
                token,
                key,
                { ...meta, sizeBytes: meta.sizeBytes ?? payload.sizeBytes },
                totalChunks,
                sessionGrant ? { grant: sessionGrant } : undefined
              );
              if (swUrl) swDownloadRegisteredRef.current = true;
              return swUrl;
            },
          },
        });
        if (!result.streamedToDisk) {
          triggerBlobDownload(result.blob, displayName);
        }
        syncDownloadCountState(firstResolved.downloadCount);
      } else {
        const { downloadUrl, downloadCount } = await resolveDropDownloadUrl(token, {
          purpose: 'download',
        });
        if (rawPlainBlobRef.current) {
          triggerBlobDownload(rawPlainBlobRef.current, displayName);
        } else {
          const blobRes = await fetch(downloadUrl);
          if (!blobRes.ok) {
            throw new Error('Unable to download encrypted file.');
          }
          const encBuf = await blobRes.arrayBuffer();
          const plainBlob = await decryptFileChunked(
            key,
            encBuf,
            meta.mimeType || 'application/octet-stream'
          );
          rawPlainBlobRef.current = plainBlob;
          triggerBlobDownload(plainBlob, displayName);
        }
        syncDownloadCountState(downloadCount);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof DropGoneError) {
        setState({ status: 'expired_or_revoked', reason: err.reason });
        return;
      }
      setDownloadError(err instanceof Error ? err.message : 'Unable to download file.');
    } finally {
      setDownloading(false);
      setDownloadProgress(null);
    }
  }, [burnCompleted, downloading, state, syncDownloadCountState, syntheticItem, token]);

  const renderStatusCard = (
    icon: React.ReactNode,
    title: string,
    description: string,
    tone: 'neutral' | 'error' = 'neutral'
  ) => (
    <section className={styles.card} aria-live="polite">
      <div className={styles.statusWrap}>
        <div
          className={`${styles.statusIcon} ${tone === 'error' ? styles.statusIconError : ''}`}
          aria-hidden="true"
        >
          {icon}
        </div>
        <h1 className={styles.statusTitle}>{title}</h1>
        <p className={styles.statusCopy}>{description}</p>
        <Link href="/" className={styles.secondaryBtn}>
          Go to Lyga
        </Link>
      </div>
    </section>
  );

  const renderReadyCard = () => {
    if (state.status !== 'ready') return null;
    if (state.payload.isAlbum && state.albumManifest) {
      return (
        <DropAlbumGallery
          token={token}
          payload={readyPayloadWithCount ?? state.payload}
          meta={state.meta}
          albumManifest={state.albumManifest}
          burnCompleted={burnCompleted}
          copiedKey={copiedKey}
          onCopyText={handleCopyText}
          onDownloadCountChanged={syncDownloadCountState}
          onExpiredOrRevoked={(reason) => setState({ status: 'expired_or_revoked', reason })}
        />
      );
    }

    const { meta, bodyText } = state;
    const payload = readyPayloadWithCount ?? state.payload;
    const isFileDrop = payload.formatVersion === 1 || payload.formatVersion === 2;
    const displayName =
      meta.fileName ||
      meta.title ||
      (payload.kind === 'link' ? 'Shared link' : payload.kind === 'code' ? 'Code snippet' : 'Shared note');
    const { stem, ext } = isFileDrop
      ? splitFileNameParts(displayName)
      : { stem: displayName, ext: '' };
    const sizeBytes = meta.sizeBytes ?? payload.sizeBytes;
    const expiry = payload.expiresAt ? formatExpiryRemaining(payload.expiresAt) : null;
    const isBurnOnce = payload.maxDownloads === 1;
    const remaining =
      payload.maxDownloads !== null
        ? Math.max(0, payload.maxDownloads - payload.downloadCount)
        : null;
    const linkInfo =
      payload.formatVersion === 0 && payload.kind === 'link' && bodyText
        ? getLinkPreviewInfo(bodyText.trim())
        : null;
    const copyableText =
      payload.formatVersion === 0
        ? bodyText ?? ''
        : preview.kind === 'text'
          ? preview.text
          : null;

    return (
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.fileBadge} aria-hidden="true">
            {isFileDrop ? (
              <span className={styles.fileExtBadge}>
                {getFileExtension(displayName).slice(0, 5).toUpperCase()}
              </span>
            ) : (
              <FileText size={20} />
            )}
          </div>
          <div className={styles.headerMeta}>
            <h1 className={styles.title} title={displayName}>
              <span className={styles.titleStem}>{stem}</span>
              {ext && <span className={styles.titleExt}>{ext}</span>}
            </h1>
            <div className={styles.metaRow}>
              {isFileDrop && <span>{formatBytes(sizeBytes)}</span>}
              {isFileDrop && <span aria-hidden="true">·</span>}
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
              <span aria-hidden="true">·</span>
              <span>Decrypted in your browser</span>
            </div>
          </div>
        </div>

        {isBurnOnce && !burnCompleted && (
          <div className={styles.burnBanner} role="status">
            <Flame size={16} aria-hidden="true" />
            <span>One-time link — this link expires permanently after you download.</span>
          </div>
        )}

        {burnCompleted && (
          <div className={styles.burnDoneBanner} role="status">
            <Check size={16} aria-hidden="true" />
            <span>Downloaded — this one-time link has now expired.</span>
          </div>
        )}

        {payload.formatVersion === 0 && (
          <div className={styles.bodySection}>
            {linkInfo ? (
              <a
                href={linkInfo.safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.linkCard}
              >
                <div className={styles.linkMeta}>
                  <span className={styles.linkHost}>{linkInfo.hostname}</span>
                  <span className={styles.linkHref}>{linkInfo.safeHref}</span>
                </div>
                <ExternalLink size={18} className={styles.linkExternalIcon} aria-hidden="true" />
              </a>
            ) : payload.kind === 'code' ? (
              <pre className={styles.codePre}>{bodyText ?? ''}</pre>
            ) : (
              <pre className={styles.textPre}>{bodyText ?? ''}</pre>
            )}
          </div>
        )}

        {isFileDrop && (
          <div className={styles.previewSection}>
            {preview.kind === 'loading' && (
              <div className={styles.previewNotice}>
                <span className={styles.spinner} aria-hidden="true" />
                <span>Decrypting preview…</span>
              </div>
            )}

            {preview.kind === 'image' && !preview.fallbackError && (
              <div className={styles.mediaFrame}>
                <img
                  src={preview.url}
                  alt={displayName}
                  className={styles.previewImage}
                  onError={() =>
                    setPreview((curr) =>
                      curr.kind === 'image' ? { ...curr, fallbackError: true } : curr
                    )
                  }
                />
              </div>
            )}

            {preview.kind === 'image' && preview.fallbackError && (
              <div className={styles.previewNotice}>
                <span>
                  Inline preview isn&apos;t supported for this image format in your browser.
                  Download to view the original file.
                </span>
              </div>
            )}

            {preview.kind === 'video' && (
              <div className={styles.mediaFrame}>
                <video
                  key={preview.url}
                  src={preview.url}
                  controls
                  playsInline
                  preload="metadata"
                  className={styles.previewVideo}
                  onError={() => {
                    setPreview({ kind: 'none', reason: 'unavailable' });
                  }}
                />
              </div>
            )}

            {preview.kind === 'audio' && (
              <div className={styles.audioWrap}>
                <audio controls src={preview.url} className={styles.previewAudio} />
              </div>
            )}

            {preview.kind === 'pdf' && (
              <div className={styles.pdfFrameWrap}>
                <iframe src={preview.url} title={displayName} className={styles.previewPdf} />
              </div>
            )}

            {preview.kind === 'text' && (
              <div className={styles.textPreviewWrap}>
                <pre className={styles.codePre}>{preview.text}</pre>
                {preview.truncated && (
                  <p className={styles.truncatedNote}>
                    Preview truncated to first 50,000 characters. Download to view the full file.
                  </p>
                )}
              </div>
            )}

            {preview.kind === 'none' && preview.reason === 'limited' && (
              <div className={styles.previewNotice}>
                <span>
                  Inline preview is paused on download-limited links so opening the page does not
                  use a download. Click below to decrypt and save.
                </span>
              </div>
            )}

            {preview.kind === 'none' && preview.reason === 'active_web' && (
              <div className={styles.previewNotice}>
                <span>Preview disabled for active web files. Download to open locally.</span>
              </div>
            )}

            {preview.kind === 'none' && preview.reason === 'too_large' && (
              <div className={styles.previewNotice}>
                <span>
                  This file is too large for inline preview ({formatBytes(sizeBytes)}). Download
                  the full original file below.
                </span>
              </div>
            )}

            {preview.kind === 'none' && preview.reason === 'unsupported' && (
              <div className={styles.previewNotice}>
                <span>
                  No inline preview for this file type. Download the original file below.
                </span>
              </div>
            )}

            {preview.kind === 'none' && preview.reason === 'unavailable' && (
              <div className={styles.previewNotice}>
                <span>Inline preview is unavailable in this browser. Download to open locally.</span>
              </div>
            )}
          </div>
        )}

        {downloadError && (
          <p className={styles.errorText} role="alert">
            {downloadError}
          </p>
        )}

        {downloading && downloadProgress !== null && (
          <div className={styles.progressWrap} aria-live="polite">
            <div className={styles.progressTrack}>
              <div
                className={styles.progressFill}
                style={{
                  transform: `scaleX(${Math.max(0.04, Math.min(1, downloadProgress / 100))})`,
                }}
              />
            </div>
            <span className={styles.progressLabel}>
              Decrypting &amp; saving… {downloadProgress}%
            </span>
          </div>
        )}

        <div className={styles.actions}>
          {isFileDrop && (
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={downloading || burnCompleted}
              onClick={() => void handleDownload()}
            >
              <ArrowDownToLine size={18} aria-hidden="true" />
              <span>
                {burnCompleted
                  ? 'Link expired after download'
                  : downloading
                    ? downloadProgress !== null
                      ? `Downloading… ${downloadProgress}%`
                      : 'Decrypting…'
                    : isBurnOnce
                      ? `Download & unlock (${formatBytes(sizeBytes)})`
                      : `Download (${formatBytes(sizeBytes)})`}
              </span>
            </button>
          )}

          {linkInfo && (
            <a
              href={linkInfo.safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.primaryBtn}
            >
              <ExternalLink size={18} aria-hidden="true" />
              <span>Open link</span>
            </a>
          )}

          {copyableText !== null && (
            <button
              type="button"
              className={isFileDrop || linkInfo ? styles.secondaryBtn : styles.primaryBtn}
              onClick={() => void handleCopyText('single', copyableText)}
            >
              {copiedKey === 'single' ? (
                <Check size={18} aria-hidden="true" />
              ) : (
                <Copy size={18} aria-hidden="true" />
              )}
              <span>{copiedKey === 'single' ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          <LygaLogoMark />
          <span>LYGA</span>
        </Link>
        <div className={styles.encryptedPill}>
          <ShieldCheck size={14} aria-hidden="true" />
          <span>End-to-end encrypted</span>
        </div>
      </header>

      <main className={styles.main}>
        {state.status === 'loading' && (
          <section className={styles.card} aria-live="polite">
            <div className={styles.statusWrap}>
              <span className={styles.spinnerLg} aria-hidden="true" />
              <h1 className={styles.statusTitle}>Decrypting in your browser…</h1>
              <p className={styles.statusCopy}>
                Your key stays in the URL fragment and is never sent to Lyga&apos;s servers.
              </p>
            </div>
          </section>
        )}

        {state.status === 'missing_key' &&
          renderStatusCard(
            <Lock size={22} />,
            'Decryption key missing',
            'This link is missing its decryption key after #. Ask the sender to copy and share the full link.',
            'neutral'
          )}

        {state.status === 'wrong_key' &&
          renderStatusCard(
            <AlertCircle size={22} />,
            'Unable to decrypt',
            "The decryption key in this link doesn't match or the link is incomplete. Ask the sender for the full link.",
            'error'
          )}

        {state.status === 'expired_or_revoked' &&
          renderStatusCard(
            <AlertCircle size={22} />,
            state.reason === 'limit_reached'
              ? 'Download limit reached'
              : 'Link expired or revoked',
            state.reason === 'limit_reached'
              ? 'This one-time or limited drop link has reached its maximum downloads. Ask the sender to share a new link.'
              : 'This drop link is no longer available. Ask the sender to create a new one.',
            'error'
          )}

        {state.status === 'not_found' &&
          renderStatusCard(
            <AlertCircle size={22} />,
            'Drop link not found',
            "We couldn't find this drop link. Check the URL or ask the sender to share it again.",
            'error'
          )}

        {state.status === 'needs_passcode' && (
          <DropPasscodeGate
            isAlbum={state.payload.isAlbum}
            itemCount={state.payload.itemCount}
            maxDownloads={state.payload.maxDownloads}
            unlocking={state.unlocking}
            error={state.error}
            onUnlock={handlePasscodeUnlock}
          />
        )}

        {state.status === 'ready' && renderReadyCard()}
      </main>

      <footer className={styles.footer}>
        <Link href="/" className={styles.footerLink}>
          Shared with end-to-end encryption via Lyga — Send your own files free →
        </Link>
      </footer>
    </div>
  );
}
