'use client';

import '@mantine/core/styles.css';
import Link from 'next/link';
import { createTheme, MantineProvider } from '@mantine/core';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Check, Image as ImageIcon, Lock, MessageSquare, Monitor, Share2, Smartphone, Trash2, UploadCloud } from 'lucide-react';
import { DemoWorkspaceFrame, toJpegFileName, type DemoSharedState } from './DemoWorkspaceFrame';
import type { DropLinkSummary } from '@/lib/mvp/constants';
import { type DecryptedFeedItem, type TabFilter } from '@/lib/mvp/feed-selectors';
import type { FolderSyncConfig } from '@/lib/mvp/folder-sync-store';
import { encryptTryDropPayload } from '@/lib/try-drop-crypto';
import styles from './DualDevicePreview.module.css';

type MobileDeviceView = 'phone' | 'browser';

const demoMantineTheme = createTheme({
  fontFamily: 'var(--font-sans), -apple-system, BlinkMacSystemFont, sans-serif',
  fontFamilyMonospace: 'var(--font-mono), monospace',
  primaryColor: 'spruce',
  colors: {
    spruce: [
      '#f0fdfa',
      '#ccfbf1',
      '#99f6e4',
      '#5eead4',
      '#2dd4bf',
      '#14b8a6',
      '#115e59',
      '#0d4743',
      '#093633',
      '#042220',
    ],
  },
});

function makeItem(params: {
  id: string;
  kind: DecryptedFeedItem['raw']['kind'];
  title: string;
  bodyText?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  senderDeviceId: string;
  senderLabel: string;
  createdAt: string;
}): DecryptedFeedItem {
  return {
    raw: {
      id: params.id,
      workspace_id: 'demo-ws',
      kind: params.kind,
      encrypted_meta: 'demo',
      encrypted_body: null,
      blob_key: params.fileName ? `demo-blob-${params.id}` : null,
      size_bytes: params.fileSize ?? 0,
      chunk_count: 1,
      expires_at: null,
      created_at: params.createdAt,
    },
    meta: {
      title: params.title,
      fileName: params.fileName,
      mimeType: params.mimeType,
      senderDeviceId: params.senderDeviceId,
      senderLabel: params.senderLabel,
    },
    bodyText: params.bodyText ?? null,
  };
}

function createInitialItems(): DecryptedFeedItem[] {
  const now = Date.now();
  return [
    makeItem({
      id: 'demo-note-1',
      kind: 'text',
      title: 'Studio-5G · guest-4821',
      bodyText: 'Studio-5G · guest-4821',
      senderDeviceId: 'dev-browser',
      senderLabel: 'This browser',
      createdAt: new Date(now - 3 * 60_000).toISOString(),
    }),
    makeItem({
      id: 'demo-heic-1',
      kind: 'media',
      title: 'IMG_4091.HEIC',
      fileName: 'IMG_4091.HEIC',
      fileSize: 18 * 1024 * 1024,
      mimeType: 'image/heic',
      senderDeviceId: 'dev-phone',
      senderLabel: 'iPhone',
      createdAt: new Date(now - 2 * 60_000).toISOString(),
    }),
    makeItem({
      id: 'demo-video-1',
      kind: 'media',
      title: 'IMG_4092.MOV',
      fileName: 'IMG_4092.MOV',
      fileSize: 1.4 * 1024 * 1024 * 1024,
      mimeType: 'video/quicktime',
      senderDeviceId: 'dev-phone',
      senderLabel: 'iPhone',
      createdAt: new Date(now - 60_000).toISOString(),
    }),
  ];
}

const INITIAL_PREVIEW_URLS: Record<string, string> = {
  'demo-heic-1': '/demo/preview-photo.svg',
  'demo-video-1': '/demo/preview-video.webm',
};

export function DualDevicePreview() {
  const [items, setItems] = useState<DecryptedFeedItem[]>(createInitialItems);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [devices, setDevices] = useState([
    { id: 'dev-browser', label: 'This browser' },
    { id: 'dev-phone', label: 'iPhone' },
  ]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>(INITIAL_PREVIEW_URLS);
  const [dropLinks, setDropLinks] = useState<DropLinkSummary[]>([]);
  const [dropLinkUrls, setDropLinkUrls] = useState<Record<string, string>>({});
  const [folderConfig, setFolderConfig] = useState<FolderSyncConfig | null>(null);
  const [phoneFilter, setPhoneFilter] = useState<TabFilter>('all');
  const [browserFilter, setBrowserFilter] = useState<TabFilter>('all');
  const [phoneShowQr, setPhoneShowQr] = useState(false);
  const [browserShowQr, setBrowserShowQr] = useState(false);
  const [mobileView, setMobileView] = useState<MobileDeviceView>('phone');
  const [unreadOnOther, setUnreadOnOther] = useState<MobileDeviceView | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [latestTryUrl, setLatestTryUrl] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [previewRequest, setPreviewRequest] = useState<{
    id: string;
    target: 'phone' | 'browser';
    seq: number;
  } | null>(null);
  const [shareRequest, setShareRequest] = useState<{
    item: DecryptedFeedItem;
    target: 'phone' | 'browser';
    seq: number;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const counterRef = useRef(1);
  const previewSeqRef = useRef(0);
  const shareSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const simulatedDropTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (simulatedDropTimerRef.current !== null) {
        window.clearTimeout(simulatedDropTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const latest = items[items.length - 1];
    void encryptTryDropPayload({
      kind: latest?.meta.fileName ? 'file' : 'note',
      title: latest?.meta.fileName || latest?.bodyText || 'Studio-5G · guest-4821',
      meta: latest?.raw.size_bytes ? 'Full-resolution · AES-256-GCM' : 'Encrypted note',
    })
      .then((res) => {
        if (cancelled) return;
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://uselyga.com';
        setLatestTryUrl(`${origin}/try#${res.fragment}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [items]);

  const markOtherUnread = useCallback(
    (originDeviceId: string) => {
      const target: MobileDeviceView = originDeviceId === 'dev-phone' ? 'browser' : 'phone';
      if (mobileView !== target) {
        setUnreadOnOther(target);
      }
    },
    [mobileView]
  );

  const syncOtherDeviceTab = useCallback(
    (originDeviceId: string, itemKind: DecryptedFeedItem['raw']['kind']) => {
      const matchingTab: TabFilter =
        itemKind === 'text'
          ? 'text'
          : itemKind === 'link'
            ? 'link'
            : itemKind === 'media'
              ? 'media'
              : 'file';
      if (originDeviceId === 'dev-phone') {
        setBrowserFilter((curr) => (curr === 'all' || curr === matchingTab ? curr : 'all'));
      } else {
        setPhoneFilter((curr) => (curr === 'all' || curr === matchingTab ? curr : 'all'));
      }
    },
    []
  );

  const onSendText = useCallback(
    async (text: string, originDeviceId: string, originLabel: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      const isUrl = /^https?:\/\/|^[a-z0-9-]+\.[a-z]{2,}/i.test(trimmed);
      const id = `demo-item-${counterRef.current++}`;
      const created = makeItem({
        id,
        kind: isUrl ? 'link' : 'text',
        title: trimmed,
        bodyText: trimmed,
        senderDeviceId: originDeviceId,
        senderLabel: originLabel,
        createdAt: new Date().toISOString(),
      });
      setItems((prev) => [...prev.slice(-11), created]);
      setHasInteracted(true);
      syncOtherDeviceTab(originDeviceId, created.raw.kind);
      markOtherUnread(originDeviceId);
      return true;
    },
    [markOtherUnread, syncOtherDeviceTab]
  );

  const onSendFiles = useCallback(
    (files: FileList | null, originDeviceId: string, originLabel: string) => {
      if (!files || files.length === 0) return;
      const dropped = Array.from(files).slice(0, 5);
      const createdItems: DecryptedFeedItem[] = [];
      const newPreviewUrls: Record<string, string> = {};

      for (const file of dropped) {
        const id = `demo-file-${counterRef.current++}`;
        const isMedia =
          file.type.startsWith('image/') ||
          file.type.startsWith('video/') ||
          /\.(heic|heif|mov|mp4|jpg|jpeg|png|webp)$/i.test(file.name);
        const created = makeItem({
          id,
          kind: isMedia ? 'media' : 'file',
          title: file.name,
          fileName: file.name,
          fileSize: file.size || 1024 * 1024,
          mimeType: file.type || 'application/octet-stream',
          senderDeviceId: originDeviceId,
          senderLabel: originLabel,
          createdAt: new Date().toISOString(),
        });
        if (file.type.startsWith('image/')) {
          newPreviewUrls[id] = URL.createObjectURL(file);
        }
        createdItems.push(created);
      }

      if (Object.keys(newPreviewUrls).length > 0) {
        setPreviewUrls((prev) => ({ ...prev, ...newPreviewUrls }));
      }
      setItems((prev) => [...prev, ...createdItems].slice(-12));
      setHasInteracted(true);
      const lastItem = createdItems[createdItems.length - 1];
      if (lastItem) {
        syncOtherDeviceTab(originDeviceId, lastItem.raw.kind);
      }
      markOtherUnread(originDeviceId);
      showToast(
        createdItems.length === 1
          ? 'Encrypted & synced to both devices'
          : `${createdItems.length} files encrypted & synced`
      );
    },
    [markOtherUnread, showToast, syncOtherDeviceTab]
  );

  const onSendSampleAttachment = useCallback(
    (preset: 'image' | 'video' | 'file', originDeviceId: string, originLabel: string) => {
      const id = `demo-sample-${counterRef.current++}`;
      const sample =
        preset === 'image'
          ? {
              kind: 'media' as const,
              fileName: 'IMG_4821.HEIC',
              fileSize: 16.4 * 1024 * 1024,
              mimeType: 'image/heic',
              previewUrl: '/demo/preview-photo.svg',
            }
          : preset === 'video'
            ? {
                kind: 'media' as const,
                fileName: 'SUNRISE_04.MOV',
                fileSize: 1.28 * 1024 * 1024 * 1024,
                mimeType: 'video/quicktime',
                previewUrl: '/demo/preview-video.webm',
              }
            : {
                kind: 'file' as const,
                fileName: 'design-spec.zip',
                fileSize: 248 * 1024 * 1024,
                mimeType: 'application/zip',
                previewUrl: undefined,
              };
      const created = makeItem({
        id,
        kind: sample.kind,
        title: sample.fileName,
        fileName: sample.fileName,
        fileSize: sample.fileSize,
        mimeType: sample.mimeType,
        senderDeviceId: originDeviceId,
        senderLabel: originLabel,
        createdAt: new Date().toISOString(),
      });
      if (sample.previewUrl) {
        setPreviewUrls((prev) => ({ ...prev, [id]: sample.previewUrl! }));
      }
      setItems((prev) => [...prev.slice(-11), created]);
      setHasInteracted(true);
      syncOtherDeviceTab(originDeviceId, created.raw.kind);
      markOtherUnread(originDeviceId);
    },
    [markOtherUnread, syncOtherDeviceTab]
  );

  const onConvertHeic = useCallback(
    (target: DecryptedFeedItem) => {
      const nextName = toJpegFileName(target.meta.fileName || target.meta.title);
      setItems((prev) =>
        prev.map((item) =>
          item.raw.id === target.raw.id
            ? {
                ...item,
                meta: {
                  ...item.meta,
                  title: nextName,
                  fileName: nextName,
                  mimeType: 'image/jpeg',
                },
              }
            : item
        )
      );
      showToast(`Converted ${target.meta.fileName || target.meta.title} → ${nextName}`);
    },
    [showToast]
  );

  const onCreateDemoDropLink = useCallback(
    async ({
      item: target,
      expiry,
      maxDownloads,
      passcode,
    }: {
      item: DecryptedFeedItem;
      expiry: '1h' | '24h' | '7d' | 'never';
      maxDownloads: number | null;
      passcode: string | null;
    }) => {
      const res = await encryptTryDropPayload({
        kind: target.meta.fileName ? 'file' : 'note',
        title: target.meta.fileName || target.bodyText || target.meta.title,
        meta: target.raw.size_bytes ? 'AES-256-GCM encrypted' : undefined,
      });
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://uselyga.com';
      const shareUrl = `${origin}/try#${res.fragment}`;
      const presetMs =
        expiry === '1h'
          ? 3600_000
          : expiry === '24h'
            ? 86400_000
            : expiry === '7d'
              ? 7 * 86400_000
              : null;
      const dropLink: DropLinkSummary = {
        id: `drop-${target.raw.id}-${Date.now()}`,
        itemId: target.raw.id,
        token: res.keyPreview.slice(0, 6) || 'd8f2',
        kind: target.raw.kind === 'media' ? 'media' : 'file',
        formatVersion: 2,
        encryptedMeta: target.meta.title,
        sizeBytes: target.raw.size_bytes,
        downloadCount: 0,
        maxDownloads,
        hasPasscode: Boolean(passcode),
        expiresAt: presetMs === null ? null : new Date(Date.now() + presetMs).toISOString(),
        createdAt: new Date().toISOString(),
      };
      return { dropLink, shareUrl };
    },
    []
  );

  const onCreatedDropLink = useCallback((dropLink: DropLinkSummary, shareUrl: string) => {
    setHasInteracted(true);
    setLatestTryUrl(shareUrl);
    setDropLinkUrls((prev) => ({ ...prev, [dropLink.id]: shareUrl }));
    setDropLinks((prev) => [dropLink, ...prev]);
  }, []);

  const onUpdateDropLink = useCallback((updated: DropLinkSummary) => {
    setDropLinks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }, []);

  const onRevokeDropLink = useCallback(async (dropLinkId: string) => {
    setDropLinks((prev) => prev.filter((d) => d.id !== dropLinkId));
    setDropLinkUrls((prev) => {
      const next = { ...prev };
      delete next[dropLinkId];
      return next;
    });
  }, []);

  const onShareItem = useCallback(
    (target: DecryptedFeedItem) => {
      setHasInteracted(true);
      void encryptTryDropPayload({
        kind: target.meta.fileName ? 'file' : 'note',
        title: target.meta.fileName || target.bodyText || target.meta.title,
        meta: target.raw.size_bytes ? 'AES-256-GCM encrypted' : undefined,
      })
        .then((res) => {
          const origin = typeof window !== 'undefined' ? window.location.origin : 'https://uselyga.com';
          const url = `${origin}/try#${res.fragment}`;
          setLatestTryUrl(url);
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            void navigator.clipboard.writeText(url).catch(() => undefined);
          }
          setDropLinks((prev) => [
            {
              id: `drop-${target.raw.id}`,
              itemId: target.raw.id,
              token: res.keyPreview.slice(0, 6) || 'd8f2',
              kind: target.raw.kind === 'media' ? 'media' : 'file',
              formatVersion: 2,
              encryptedMeta: target.meta.title,
              sizeBytes: target.raw.size_bytes,
              downloadCount: 0,
              expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
              createdAt: new Date().toISOString(),
            },
            ...prev.filter((d) => d.itemId !== target.raw.id),
          ]);
          showToast('Encrypted link copied — anyone can open without signing in');
        })
        .catch(() => undefined);
    },
    [showToast]
  );

  const onDeleteItem = useCallback(
    (id: string) => {
      setItems((prev) => prev.filter((item) => item.raw.id !== id));
      showToast('Deleted from feed');
    },
    [showToast]
  );

  const handleBrowserDragOver = (e: DragEvent<HTMLElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleBrowserDragLeave = (e: DragEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingFile(false);
  };

  const handleBrowserDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    if (simulatedDropTimerRef.current !== null) {
      window.clearTimeout(simulatedDropTimerRef.current);
      simulatedDropTimerRef.current = null;
    }
    setIsDraggingFile(false);
    if (e.dataTransfer?.files?.length) {
      onSendFiles(e.dataTransfer.files, 'dev-browser', 'This browser');
    }
  };

  const handleSimulatedFileDrop = useCallback(() => {
    setHasInteracted(true);
    if (simulatedDropTimerRef.current !== null) {
      window.clearTimeout(simulatedDropTimerRef.current);
    }
    setIsDraggingFile(true);
    simulatedDropTimerRef.current = window.setTimeout(() => {
      simulatedDropTimerRef.current = null;
      setIsDraggingFile(false);
      onSendSampleAttachment('file', 'dev-browser', 'This browser');
      showToast('Encrypted & synced to both devices');
    }, 600);
  }, [onSendSampleAttachment, showToast]);

  const onResetDemo = useCallback(() => {
    setItems(createInitialItems());
    setPreviewUrls((prev) => ({ ...prev, ...INITIAL_PREVIEW_URLS }));
    setPhoneFilter('all');
    setBrowserFilter('all');
    setHasInteracted(true);
    showToast('Starter thread restored');
  }, [showToast]);

  const shared: DemoSharedState = useMemo(
    () => ({
      items,
      setItems,
      pinnedIds,
      setPinnedIds,
      devices,
      setDevices,
      previewUrls,
      setPreviewUrls,
      dropLinks,
      folderConfig,
      setFolderConfig,
      pairUrl: latestTryUrl || 'https://uselyga.com/try',
      onSendText,
      onSendFiles,
      onSendSampleAttachment,
      onConvertHeic,
      onShareItem,
      onDeleteItem,
      onToast: showToast,
      onResetDemo,
      previewRequest,
      onPreviewOpened: () => setHasInteracted(true),
      dropLinkUrls,
      onCreateDemoDropLink,
      onCreatedDropLink,
      onUpdateDropLink,
      onRevokeDropLink,
      shareRequest,
      onShareOpened: () => setHasInteracted(true),
    }),
    [
      items,
      pinnedIds,
      devices,
      previewUrls,
      dropLinks,
      dropLinkUrls,
      folderConfig,
      latestTryUrl,
      onSendText,
      onSendFiles,
      onSendSampleAttachment,
      onConvertHeic,
      onShareItem,
      onDeleteItem,
      showToast,
      onResetDemo,
      onCreateDemoDropLink,
      onCreatedDropLink,
      onUpdateDropLink,
      onRevokeDropLink,
      previewRequest,
      shareRequest,
    ]
  );

  const switchMobileView = (view: MobileDeviceView) => {
    setMobileView(view);
    if (unreadOnOther === view) {
      setUnreadOnOther(null);
    }
  };

  return (
    <MantineProvider theme={demoMantineTheme} forceColorScheme="dark">
      <div
        ref={rootRef}
        className={styles.root}
        data-demo-untouched={!hasInteracted ? 'true' : 'false'}
        aria-label="Interactive phone and browser preview"
      >
        {toast && (
          <div className={styles.toastRow}>
            <span className={styles.toast} role="status" aria-live="polite">
              <Check size={12} aria-hidden="true" />
              <span>{toast}</span>
            </span>
          </div>
        )}

        <div className={styles.demoLiveBanner}>
          <span className={styles.demoLiveDot} aria-hidden="true" />
          <span>
            <strong>Interactive preview</strong> — type in either screen, switch tabs, or drag a file here
          </span>
        </div>

        {/* Mobile device switcher (< 860px) */}
        <div className={styles.mobileSwitchWrap}>
          <div className={styles.mobileSwitch} role="tablist" aria-label="Preview device">
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'phone'}
              className={`${styles.mobileTab} ${
                mobileView === 'phone' ? styles.mobileTabActive : ''
              }`}
              onClick={() => switchMobileView('phone')}
            >
              <Smartphone size={15} aria-hidden="true" />
              <span>Phone</span>
              {unreadOnOther === 'phone' && (
                <span className={styles.unreadDot} aria-label="New item" />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'browser'}
              className={`${styles.mobileTab} ${
                mobileView === 'browser' ? styles.mobileTabActive : ''
              }`}
              onClick={() => switchMobileView('browser')}
            >
              <Monitor size={15} aria-hidden="true" />
              <span>Computer</span>
              {unreadOnOther === 'browser' && (
                <span className={styles.unreadDot} aria-label="New item" />
              )}
            </button>
          </div>
        </div>

        {/* Staggered overlapping iPhone + Browser running real /app components */}
        <div className={styles.stage}>
          {/* PHONE FRAME */}
          <section
            className={`${styles.phoneChassis} ${
              mobileView !== 'phone' ? styles.hiddenOnMobile : ''
            }`}
            aria-label="Phone view"
          >
            <div className={styles.phoneScreen}>
              <div className={styles.iosStatusBar} aria-hidden="true">
                <span className={styles.iosTime}>9:41</span>
                <div className={styles.dynamicIsland}>
                  <span className={styles.islandCamera} />
                </div>
                <div className={styles.iosIndicators}>
                  <span className={styles.iosSignal}>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className={styles.iosBattery}>
                    <span className={styles.iosBatteryFill} />
                  </span>
                </div>
              </div>

              <div className={styles.phoneViewport}>
                <DemoWorkspaceFrame
                  perspective="phone"
                  showRail={false}
                  filter={phoneFilter}
                  onSelectFilter={setPhoneFilter}
                  showQr={phoneShowQr}
                  setShowQr={setPhoneShowQr}
                  shared={shared}
                />
              </div>

              <div className={styles.iosHomeIndicatorWrap} aria-hidden="true">
                <div className={styles.iosHomeIndicator} />
              </div>
            </div>
          </section>

          {/* BROWSER FRAME */}
          <section
            className={`${styles.browserFrame} ${
              mobileView !== 'browser' ? styles.hiddenOnMobile : ''
            } ${isDraggingFile ? styles.browserFrameDragging : ''}`}
            aria-label="Browser view"
            onDragOver={handleBrowserDragOver}
            onDragLeave={handleBrowserDragLeave}
            onDrop={handleBrowserDrop}
          >
            <div className={styles.browserChrome}>
              <div className={styles.trafficLights} aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className={styles.addressBar}>
                <Lock size={10} className={styles.accentIcon} aria-hidden="true" />
                <span className={styles.addressUrl}>app.uselyga.com</span>
              </div>
              <span className={styles.pairedStatus}>
                <span className={styles.liveDot} aria-hidden="true" />
                <span>2 paired</span>
              </span>
            </div>

            <div className={styles.browserViewport}>
              {isDraggingFile && (
                <div className={styles.dropOverlay} aria-hidden="true">
                  <div className={styles.dropOverlayInner}>
                    <UploadCloud size={30} />
                    <span>Drop files to encrypt &amp; send</span>
                  </div>
                </div>
              )}

              <DemoWorkspaceFrame
                perspective="browser"
                showRail
                filter={browserFilter}
                onSelectFilter={setBrowserFilter}
                showQr={browserShowQr}
                setShowQr={setBrowserShowQr}
                shared={shared}
              />
            </div>
          </section>
        </div>

        <div className={styles.demoGuideBar} aria-label="Interactive preview controls">
          <span className={styles.demoGuideHint}>
            <span className={styles.demoLiveDot} aria-hidden="true" />
            <span>Live demo</span>
          </span>
          <div className={styles.demoGuidePills}>
            <button
              type="button"
              className={styles.demoGuideBtn}
              onClick={() =>
                void onSendText('Studio Wi-Fi: Lyga-Guest-5G', 'dev-phone', 'iPhone')
              }
            >
              <MessageSquare size={12} aria-hidden="true" />
              <span>Note</span>
            </button>
            <button
              type="button"
              className={styles.demoGuideBtn}
              onClick={() => onSendSampleAttachment('image', 'dev-phone', 'iPhone')}
            >
              <ImageIcon size={12} aria-hidden="true" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              className={styles.demoGuideBtn}
              onClick={handleSimulatedFileDrop}
            >
              <UploadCloud size={12} aria-hidden="true" />
              <span>Drop file</span>
            </button>
            <button
              type="button"
              className={styles.demoGuideBtn}
              onClick={() => {
                setHasInteracted(true);
                const target =
                  items[items.length - 1] ??
                  makeItem({
                    id: `demo-share-${counterRef.current++}`,
                    kind: 'media',
                    title: 'IMG_4092.MOV',
                    fileName: 'IMG_4092.MOV',
                    fileSize: 1.4 * 1024 * 1024 * 1024,
                    mimeType: 'video/quicktime',
                    senderDeviceId: 'dev-phone',
                    senderLabel: 'iPhone',
                    createdAt: new Date().toISOString(),
                  });
                if (items.length === 0) {
                  setItems([target]);
                }
                const isNarrow = typeof window !== 'undefined' && window.innerWidth < 860;
                const frameTarget: 'phone' | 'browser' = isNarrow ? mobileView : 'browser';
                setShareRequest({
                  item: target,
                  target: frameTarget,
                  seq: ++shareSeqRef.current,
                });
              }}
            >
              <Share2 size={12} aria-hidden="true" />
              <span>Share link</span>
            </button>
            {items.length > 0 && (
              <button
                type="button"
                className={styles.demoGuideBtnMuted}
                onClick={() => {
                  setItems([]);
                  setPinnedIds([]);
                  setDropLinks([]);
                  setHasInteracted(true);
                  showToast('Feed cleared');
                }}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
          {hasInteracted && (
            <Link href="/login" className={styles.demoGuideCta}>
              <span>Pair your devices →</span>
            </Link>
          )}
        </div>
      </div>
    </MantineProvider>
  );
}
