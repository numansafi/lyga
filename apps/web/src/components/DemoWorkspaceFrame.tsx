'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { CreateDropLinkModal } from '@/components/mvp/CreateDropLinkModal';
import { WorkspaceCategoryView } from '@/components/mvp/WorkspaceCategoryView';
import { WorkspaceComposer } from '@/components/mvp/WorkspaceComposer';
import { WorkspaceHeader } from '@/components/mvp/WorkspaceHeader';
import { WorkspaceAccountMenu, WorkspaceRailPanel } from '@/components/mvp/WorkspaceRailPanel';
import { WorkspaceStream } from '@/components/mvp/WorkspaceStream';
import type { DropLinkSummary } from '@/lib/mvp/constants';
import { encryptTryDropPayload } from '@/lib/try-drop-crypto';
import {
  buildCategoryGroups,
  buildDeviceOptions,
  computeVaultBreakdown,
  countFeedKinds,
  formatStorageBytes,
  toJpegFileName,
  type DecryptedFeedItem,
  type TabFilter,
} from '@/lib/mvp/feed-selectors';
import type { FolderSyncConfig } from '@/lib/mvp/folder-sync-store';
import type { FolderSyncApi } from '@/lib/mvp/useFolderAutoSave';
import {
  WorkspaceStoreProvider,
  type ComposerUploadStatus,
  type WorkspaceCategorySlice,
  type WorkspaceComposerSlice,
  type WorkspaceRailSlice,
  type WorkspaceStreamSlice,
} from '@/lib/mvp/workspace-client-store';
import wsStyles from '@/app/app/Workspace.module.css';

export interface DemoSharedState {
  items: DecryptedFeedItem[];
  setItems: Dispatch<SetStateAction<DecryptedFeedItem[]>>;
  pinnedIds: string[];
  setPinnedIds: Dispatch<SetStateAction<string[]>>;
  devices: Array<{ id: string; label: string }>;
  setDevices: Dispatch<SetStateAction<Array<{ id: string; label: string }>>>;
  previewUrls: Record<string, string>;
  setPreviewUrls: Dispatch<SetStateAction<Record<string, string>>>;
  dropLinks: DropLinkSummary[];
  folderConfig: FolderSyncConfig | null;
  setFolderConfig: Dispatch<SetStateAction<FolderSyncConfig | null>>;
  pairUrl: string;
  onSendText: (text: string, originDeviceId: string, originLabel: string) => Promise<boolean>;
  onSendFiles: (files: FileList | null, originDeviceId: string, originLabel: string) => void;
  onSendSampleAttachment: (
    preset: 'image' | 'video' | 'file',
    originDeviceId: string,
    originLabel: string
  ) => void;
  onConvertHeic: (item: DecryptedFeedItem) => void;
  onShareItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  onToast: (msg: string) => void;
  onResetDemo?: () => void;
  previewRequest?: { id: string; target: 'phone' | 'browser'; seq: number } | null;
  onPreviewOpened?: () => void;
  dropLinkUrls?: Record<string, string>;
  onCreateDemoDropLink?: (args: {
    item: DecryptedFeedItem;
    expiry: '1h' | '24h' | '7d' | 'never';
    maxDownloads: number | null;
    passcode: string | null;
  }) => Promise<{ dropLink: DropLinkSummary; shareUrl: string }>;
  onCreatedDropLink?: (dropLink: DropLinkSummary, shareUrl: string) => void;
  onUpdateDropLink?: (dropLink: DropLinkSummary) => void;
  onRevokeDropLink?: (dropLinkId: string) => Promise<void>;
  shareRequest?: { item: DecryptedFeedItem; target: 'phone' | 'browser'; seq: number } | null;
  onShareOpened?: () => void;
}

interface DemoWorkspaceFrameProps {
  perspective: 'phone' | 'browser';
  showRail?: boolean;
  filter: TabFilter;
  onSelectFilter: (next: TabFilter) => void;
  showQr: boolean;
  setShowQr: Dispatch<SetStateAction<boolean>>;
  shared: DemoSharedState;
}

export function DemoWorkspaceFrame({
  perspective,
  showRail = false,
  filter,
  onSelectFilter,
  showQr,
  setShowQr,
  shared,
}: DemoWorkspaceFrameProps) {
  const isPhone = perspective === 'phone';
  const deviceId = isPhone ? 'dev-phone' : 'dev-browser';
  const myDeviceName = isPhone ? 'iPhone' : 'This browser';

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [shareModalItem, setShareModalItem] = useState<DecryptedFeedItem | null>(null);
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'largest'>('newest');
  const [mediaView, setMediaView] = useState<'grid' | 'list'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);
  const [pairCopied, setPairCopied] = useState(false);
  const [uploadStatus] = useState<ComposerUploadStatus | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const attachMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docsInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const mobilePairBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const scrollToFeedBottom = () => {
      const parent = bottomRef.current?.parentElement ?? null;
      const streamList = parent?.querySelector<HTMLElement>("[class*='streamFadeIn']");
      if (streamList && streamList.scrollHeight > streamList.clientHeight) {
        streamList.scrollTop = streamList.scrollHeight;
      }
      let node = parent;
      while (node && node !== document.body && node !== document.documentElement) {
        const overflowY = window.getComputedStyle(node).overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
          node.scrollTop = node.scrollHeight;
          break;
        }
        node = node.parentElement;
      }
    };
    scrollToFeedBottom();
    const raf = window.requestAnimationFrame(scrollToFeedBottom);
    const t1 = window.setTimeout(scrollToFeedBottom, 80);
    const t2 = window.setTimeout(scrollToFeedBottom, 220);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [shared.items.length, filter]);

  const counts = useMemo(() => countFeedKinds(shared.items), [shared.items]);

  const deviceOptions = useMemo(
    () => buildDeviceOptions(shared.devices, shared.items, deviceId, myDeviceName),
    [shared.devices, shared.items, deviceId, myDeviceName]
  );

  const deviceOptionMap = useMemo(
    () => new Map(deviceOptions.map((opt) => [opt.id, opt])),
    [deviceOptions]
  );

  const peerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of deviceOptions) {
      map.set(opt.id, opt.dotColor);
    }
    return map;
  }, [deviceOptions]);

  const vaultBreakdown = useMemo(() => computeVaultBreakdown(shared.items), [shared.items]);
  const usedBytes =
    vaultBreakdown.mediaBytes +
    vaultBreakdown.fileBytes +
    vaultBreakdown.linkBytes +
    vaultBreakdown.noteBytes;

  const activeDropLinkItemIds = useMemo(
    () => new Set(shared.dropLinks.map((d) => d.itemId).filter((id): id is string => Boolean(id))),
    [shared.dropLinks]
  );

  const categoryGroups = useMemo(
    () =>
      buildCategoryGroups({
        items: shared.items,
        filter,
        searchQuery,
        deviceFilter,
        sortBy,
        deviceId,
        pinnedIds: shared.pinnedIds,
      }),
    [shared.items, filter, searchQuery, deviceFilter, sortBy, deviceId, shared.pinnedIds]
  );

  const togglePin = useCallback(
    (id: string) => {
      shared.setPinnedIds((prev) =>
        prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
      );
    },
    [shared]
  );

  const setPins = useCallback(
    (ids: readonly string[], pinned: boolean) => {
      shared.setPinnedIds((prev) => {
        const set = new Set(prev);
        for (const id of ids) {
          if (pinned) set.add(id);
          else set.delete(id);
        }
        return Array.from(set);
      });
    },
    [shared]
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const onCopyText = useCallback(
    (id: string, value: string) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(value).catch(() => undefined);
      }
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
      shared.onToast('Copied to clipboard');
    },
    [shared]
  );

  const onDownload = useCallback(
    (item: DecryptedFeedItem) => {
      setDownloadingId(item.raw.id);
      window.setTimeout(() => setDownloadingId(null), 450);
      shared.onToast(`Saved ${item.meta.fileName || item.meta.title} (full quality)`);
    },
    [shared]
  );

  const onDownloadAsJpg = useCallback(
    (item: DecryptedFeedItem) => {
      setConvertingId(item.raw.id);
      window.setTimeout(() => {
        setConvertingId(null);
        shared.onConvertHeic(item);
      }, 300);
    },
    [shared]
  );

  const [previewItem, setPreviewItem] = useState<DecryptedFeedItem | null>(null);

  useEffect(() => {
    if (!shared.previewRequest || shared.previewRequest.target !== perspective) return;
    const targetItem = shared.items.find((entry) => entry.raw.id === shared.previewRequest?.id);
    if (targetItem && shared.previewUrls[targetItem.raw.id]) {
      setPreviewItem(targetItem);
    }
  }, [shared.previewRequest, shared.items, shared.previewUrls, perspective]);

  const onPreview = useCallback(
    (item: DecryptedFeedItem) => {
      shared.onPreviewOpened?.();
      if (shared.previewUrls[item.raw.id]) {
        setPreviewItem(item);
        return;
      }
      shared.onToast(`Previewing ${item.meta.fileName || item.meta.title}`);
    },
    [shared]
  );

  const onEditItem = useCallback(
    (item: DecryptedFeedItem) => {
      shared.onToast(`Editing "${item.meta.title}"`);
    },
    [shared]
  );

  const onSaveToFolder = useCallback(
    (item: DecryptedFeedItem) => {
      const folder = shared.folderConfig?.folderName || 'Lyga';
      shared.onToast(`Saved ${item.meta.fileName || item.meta.title} to ${folder}`);
    },
    [shared]
  );

  const onSendText = useCallback(
    (text: string) => shared.onSendText(text, deviceId, myDeviceName),
    [shared, deviceId, myDeviceName]
  );

  const onSendFiles = useCallback(
    (files: FileList | null) => shared.onSendFiles(files, deviceId, myDeviceName),
    [shared, deviceId, myDeviceName]
  );

  const handledShareSeqRef = useRef<number>(0);
  useEffect(() => {
    const req = shared.shareRequest;
    if (!req || req.target !== perspective || req.seq === handledShareSeqRef.current) return;
    handledShareSeqRef.current = req.seq;
    setShareModalItem(req.item);
    shared.onShareOpened?.();
  }, [perspective, shared]);

  const activeShareItemDropLinks = useMemo(
    () =>
      shareModalItem
        ? shared.dropLinks.filter((d) => d.itemId === shareModalItem.raw.id)
        : [],
    [shareModalItem, shared.dropLinks]
  );

  const openShareModal = useCallback(
    (target: DecryptedFeedItem) => {
      setShareModalItem(target);
      shared.onShareOpened?.();
    },
    [shared]
  );

  const categorySlice: WorkspaceCategorySlice = useMemo(
    () => ({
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
      previewUrls: shared.previewUrls,
      onRequestThumbnail: () => undefined,
      pinnedIds: shared.pinnedIds,
      togglePin,
      setPins,
      downloadingId,
      convertingId,
      exportingZip: false,
      copiedId,
      onCopyText,
      onPreview,
      onDownload,
      onDownloadAsJpg,
      connectedFolderName: shared.folderConfig?.folderName ?? null,
      onSaveToFolder,
      onBulkSaveToFolder: () => shared.onToast('Saved selected files to folder'),
      onBulkDownload: () => shared.onToast('Downloading selected files'),
      onBulkExportZip: () => shared.onToast('Exporting encrypted ZIP'),
      onBulkShareAlbum: () => shared.onToast('Created encrypted album link'),
      onBulkDelete: () => {
        for (const id of selectedIds) shared.onDeleteItem(id);
        setSelectedIds([]);
      },
      onEditItem,
      onDeleteItem: shared.onDeleteItem,
      activeDropLinkItemIds,
      onShareItem: openShareModal,
      onTriggerUpload: () => fileInputRef.current?.click(),
      externalLinkPreviews: true,
    }),
    [
      filter,
      searchQuery,
      deviceFilter,
      sortBy,
      mediaView,
      categoryGroups,
      selectedIds,
      toggleSelect,
      deviceOptions,
      deviceOptionMap,
      deviceId,
      myDeviceName,
      shared,
      togglePin,
      setPins,
      downloadingId,
      convertingId,
      copiedId,
      onCopyText,
      onPreview,
      onDownload,
      onDownloadAsJpg,
      onSaveToFolder,
      onEditItem,
      activeDropLinkItemIds,
    ]
  );

  const streamSlice: WorkspaceStreamSlice = useMemo(
    () => ({
      chronologicalItems: shared.items,
      deviceId,
      activeDevices: shared.devices,
      myDeviceName,
      deviceOptionMap,
      peerColorMap,
      previewUrls: shared.previewUrls,
      pinnedIds: shared.pinnedIds,
      togglePin,
      setPins,
      copiedId,
      onCopyText,
      selectedBubbleId,
      setSelectedBubbleId,
      downloadingId,
      convertingId,
      onPreview,
      onDownload,
      onDownloadAsJpg,
      connectedFolderName: shared.folderConfig?.folderName ?? null,
      onSaveToFolder,
      onEditItem,
      onDeleteItem: shared.onDeleteItem,
      activeDropLinkItemIds,
      onShareItem: openShareModal,
      isPro: true,
      emptyCta: shared.onResetDemo
        ? { label: 'Get started', onClick: shared.onResetDemo }
        : { label: 'Get started', href: '/login' },
      onTriggerPair: () => setShowQr(true),
      showQr,
      isDecrypting: false,
      externalLinkPreviews: true,
      bottomRef,
    }),
    [
      shared,
      deviceId,
      myDeviceName,
      deviceOptionMap,
      peerColorMap,
      togglePin,
      setPins,
      copiedId,
      onCopyText,
      selectedBubbleId,
      downloadingId,
      convertingId,
      onPreview,
      onDownload,
      onDownloadAsJpg,
      onSaveToFolder,
      onEditItem,
      activeDropLinkItemIds,
      setShowQr,
      showQr,
    ]
  );

  const composerSlice: WorkspaceComposerSlice = useMemo(
    () => ({
      filter,
      sending: false,
      uploadStatus,
      attachMenuOpen,
      setAttachMenuOpen,
      attachMenuWrapRef,
      textareaRef,
      fileInputRef,
      mediaInputRef,
      cameraInputRef,
      docsInputRef,
      onSendText,
      onSendFiles,
      onCancelUpload: () => undefined,
      demoAttachOptions: [
        {
          id: 'sample-image',
          label: 'IMG_4821.HEIC',
          kind: 'image',
          onSelect: () => shared.onSendSampleAttachment('image', deviceId, myDeviceName),
        },
        {
          id: 'sample-video',
          label: 'SUNRISE_04.MOV',
          kind: 'video',
          onSelect: () => shared.onSendSampleAttachment('video', deviceId, myDeviceName),
        },
        {
          id: 'sample-file',
          label: 'design-spec.zip',
          kind: 'file',
          onSelect: () => shared.onSendSampleAttachment('file', deviceId, myDeviceName),
        },
      ],
      demoPlaceholder: isPhone
        ? 'Type anything or tap + — it’s live…'
        : 'Type a note, paste a link, or drag a file here…',
    }),
    [filter, uploadStatus, attachMenuOpen, onSendText, onSendFiles, shared, deviceId, myDeviceName, isPhone]
  );

  const desktopMenuProps = useMemo(
    () => ({
      menuRef,
      showLabel: !isPhone,
      accountMenuOpen,
      setAccountMenuOpen,
      userEmail: 'you@uselyga.com',
      workspacePlan: 'pro' as const,
      storageSummary: `${formatStorageBytes(usedBytes)} / 100 GB`,
      recoveryBackedUp: true,
      deferredInstallPrompt: null,
      onInstallPwa: () => undefined,
      pairUrl: shared.pairUrl,
      recoveryCopied: false,
      onCopyRecoveryLink: () => shared.onToast('Recovery link copied'),
      itemsCount: shared.items.length,
      exportingZip: false,
      onExportZip: () => shared.onToast('Exporting workspace ZIP'),
      onOpenSettings: () => shared.onToast('Workspace settings'),
      onOpenFeedback: () => shared.onToast('Feedback'),
      onManageBilling: () => shared.onToast('Billing'),
      onOpenUpgradeModal: () => shared.onToast('Pro plan'),
      onSignOut: () => shared.onToast('Sign out'),
      externalLinkPreviews: true,
      workspaceTheme: 'dark' as const,
    }),
    [isPhone, accountMenuOpen, usedBytes, shared]
  );

  const railSlice: WorkspaceRailSlice = useMemo(
    () => ({
      desktopMenuProps,
      usedBytes,
      workspaceLimits: {
        plan: 'pro',
        maxStorageBytes: 100 * 1024 * 1024 * 1024,
        expiryDays: null,
      },
      vaultBreakdown,
      onSelectFilter,
      devices: shared.devices,
      deviceId,
      deviceOptionMap,
      myDeviceName,
      setMyDeviceName: (name: string) => {
        shared.setDevices((prev) =>
          prev.map((d) => (d.id === deviceId ? { ...d, label: name } : d))
        );
      },
      setDevices: shared.setDevices,
      confirmDisconnectId,
      setConfirmDisconnectId,
      onRemoveDevice: (id: string) => {
        shared.setDevices((prev) => prev.filter((d) => d.id !== id));
      },
      showQr,
      setShowQr,
      pairUrl: shared.pairUrl,
      pairCopied,
      onCopyPairUrl: () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(shared.pairUrl).catch(() => undefined);
        }
        setPairCopied(true);
        window.setTimeout(() => setPairCopied(false), 1800);
        shared.onToast('Pairing link copied');
      },
      qrModalOpen: false,
      onCloseQrModal: () => undefined,
      dropLinks: shared.dropLinks,
      items: shared.items,
      onCopyDropLink: async (drop) => {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://uselyga.com';
        const matched = shared.items.find((entry) => entry.raw.id === drop.itemId);
        let url = `${origin}/try#demo`;
        try {
          const encrypted = await encryptTryDropPayload({
            kind: matched?.meta.fileName ? 'file' : 'note',
            title: matched?.meta.fileName || matched?.bodyText || drop.encryptedMeta || 'Shared demo item',
            meta: matched?.raw.size_bytes
              ? `${formatStorageBytes(matched.raw.size_bytes)} · AES-256-GCM`
              : 'Encrypted demo item',
          });
          url = `${origin}/try#${encrypted.fragment}`;
        } catch {
          // Fallback to #demo if WebCrypto is unavailable.
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(url).catch(() => undefined);
        }
        shared.onToast(`Copied link for ${drop.token}`);
        return true;
      },
      onUpdatedDropLink: shared.onUpdateDropLink ?? (() => undefined),
      onRevokeDropLink: shared.onRevokeDropLink ?? (async () => undefined),
      onRequirePro: () => shared.onToast('Pro feature'),
      isCompactViewport: isPhone,
      mobilePairBtnRef,
      withinPortal: false,
    }),
    [
      desktopMenuProps,
      usedBytes,
      vaultBreakdown,
      onSelectFilter,
      shared,
      deviceId,
      deviceOptionMap,
      myDeviceName,
      confirmDisconnectId,
      showQr,
      setShowQr,
      pairCopied,
      isPhone,
    ]
  );

  const folderSyncApi: FolderSyncApi = useMemo(
    () => ({
      supported: true,
      config: shared.folderConfig,
      autoSaveState: {
        status: 'idle',
        activeItemId: null,
        activeFileName: null,
        progressPct: 0,
        queuedCount: 0,
        error: null,
        errorReason: null,
      },
      pickFolder: async () => {
        shared.setFolderConfig({
          folderName: 'Lyga',
          autoSaveIncoming: true,
          permission: 'granted',
          enabledAtIso: new Date().toISOString(),
        });
        shared.onToast('Folder sync enabled (Lyga)');
      },
      reconnectFolder: async () => undefined,
      disconnectFolder: async () => {
        shared.setFolderConfig(null);
        shared.onToast('Folder sync disconnected');
      },
      setAutoSaveIncoming: async (enabled: boolean) => {
        shared.setFolderConfig((prev) =>
          prev ? { ...prev, autoSaveIncoming: enabled } : null
        );
      },
      cancelActiveSave: () => undefined,
      saveItemToFolder: async (item) => {
        shared.onToast(`Saved ${item.meta.fileName || item.meta.title} to Lyga`);
        return true;
      },
      saveItemsToFolder: async () => undefined,
    }),
    [shared]
  );

  const chatPane = (
    <div className={wsStyles.chatPane}>
      <WorkspaceHeader
        totalItems={shared.items.length}
        counts={counts}
        filter={filter}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        searchInputRef={searchInputRef}
        onSearchQueryChange={setSearchQuery}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onCloseSearch={() => {
          setSearchOpen(false);
          setSearchQuery('');
        }}
        onSelectFilter={onSelectFilter}
        onOpenDevicesModal={() => setShowQr((v) => !v)}
        mobileAccountMenu={<WorkspaceAccountMenu {...desktopMenuProps} showLabel={false} />}
      />

      {filter === 'all' ? <WorkspaceStream /> : <WorkspaceCategoryView />}

      <WorkspaceComposer />
    </div>
  );

  return (
    <WorkspaceStoreProvider
      category={categorySlice}
      stream={streamSlice}
      composer={composerSlice}
      rail={railSlice}
      folderSync={folderSyncApi}
    >
      {showRail ? (
        <div className={wsStyles.appShell}>
          {chatPane}
          <WorkspaceRailPanel />
        </div>
      ) : (
        chatPane
      )}
      {previewItem && shared.previewUrls[previewItem.raw.id] ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewItem.meta.fileName || previewItem.meta.title}`}
          onClick={() => setPreviewItem(null)}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 50,
            background: 'rgba(6, 10, 9, 0.9)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            gap: 10,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 460,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              background: '#0d1312',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 12,
              padding: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 12,
                color: '#f2f5f4',
                fontWeight: 600,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {previewItem.meta.fileName || previewItem.meta.title}
              </span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close preview"
                style={{
                  border: 0,
                  background: 'rgba(255,255,255,0.08)',
                  color: '#f2f5f4',
                  borderRadius: 6,
                  padding: '3px 8px',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
            {/\.(mp4|webm)$/i.test(shared.previewUrls[previewItem.raw.id]) ? (
              <video
                src={shared.previewUrls[previewItem.raw.id]}
                poster="/demo/preview-video-poster.jpg"
                controls
                autoPlay
                loop
                muted
                playsInline
                style={{ width: '100%', maxHeight: 380, borderRadius: 8, background: '#000' }}
              />
            ) : (
              <img
                src={shared.previewUrls[previewItem.raw.id]}
                alt={previewItem.meta.fileName || previewItem.meta.title}
                style={{
                  width: '100%',
                  maxHeight: 380,
                  objectFit: 'contain',
                  borderRadius: 8,
                  background: '#060a09',
                }}
              />
            )}
          </div>
        </div>
      ) : null}
      {shareModalItem ? (
        <CreateDropLinkModal
          opened
          plan="pro"
          item={shareModalItem}
          activeDropLinks={activeShareItemDropLinks}
          allActiveDropLinks={shared.dropLinks}
          cryptoKey={null}
          hkdfKey={null}
          demoShareUrls={shared.dropLinkUrls}
          onDemoCreate={shared.onCreateDemoDropLink}
          withinPortal={false}
          onClose={() => setShareModalItem(null)}
          onCreated={(dl, url) => {
            shared.onCreatedDropLink?.(dl, url);
          }}
          onUpdated={(dl) => shared.onUpdateDropLink?.(dl)}
          onRevoke={shared.onRevokeDropLink ?? (async () => undefined)}
          onRequirePro={() => shared.onToast('Pro feature')}
        />
      ) : null}
    </WorkspaceStoreProvider>
  );
}

export { toJpegFileName };
