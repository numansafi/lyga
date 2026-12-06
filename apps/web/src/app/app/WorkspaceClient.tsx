'use client';

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { AlertCircle, Info, Lock, Search, Trash2, UploadCloud, X } from 'lucide-react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import { PLANS } from '@/lib/pricingplan';
import {
  getWorkspaceLimits,
  resolveDeviceColorSlot,
  type DropLinkSummary,
  type WorkspaceRecord,
} from '@/lib/mvp/constants';
import { resolveShareUrlForActiveDropLink } from '@/lib/mvp/drop-client';
import { MAX_DROP_ALBUM_ITEMS } from '@/lib/mvp/drop-policy';
import {
  detectDeviceName,
  getExternalLinkPreviewsEnabled,
  getOrCreateBrowserInstanceId,
  setExternalLinkPreviewsEnabled,
  setStoredDeviceId,
} from '@/lib/mvp/device-label';
import {
  buildCategoryGroups,
  buildDeviceOptions,
  computeVaultBreakdown,
  countFeedKinds,
  formatStorageBytes,
  parseTabFilter,
  type DecryptedFeedItem,
  type TabFilter,
} from '@/lib/mvp/feed-selectors';
import { useWorkspaceActions } from '@/lib/mvp/useWorkspaceActions';
import { useWorkspaceComposerActions } from '@/lib/mvp/useWorkspaceComposerActions';
import { useWorkspacePreview } from '@/lib/mvp/useWorkspacePreview';
import { useFolderAutoSave } from '@/lib/mvp/useFolderAutoSave';
import { clearFolderSyncStorage } from '@/lib/mvp/folder-sync-store';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import {
  clearSharedDeviceSessionState,
  deleteWorkspaceKey,
  isSharedDeviceMode,
  setSharedDeviceMode,
} from '@/lib/mvp/key-store';
import { clearVideoStreams } from '@/lib/mvp/sw-preview-client';
import { clearWorkspacePreviewCache } from '@/lib/mvp/preview-blob-cache';
import {
  useWorkspaceSync,
  type DeviceLimitState,
  type WorkspaceDeviceSummary,
} from '@/lib/mvp/useWorkspaceSync';
import type { InitialWorkspacePayload } from '@/lib/mvp/workspace-snapshot';
import { WorkspaceStoreProvider } from '@/lib/mvp/workspace-client-store';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { WorkspaceCategoryView } from '@/components/mvp/WorkspaceCategoryView';
import { WorkspaceComposer } from '@/components/mvp/WorkspaceComposer';
import { WorkspaceHeader } from '@/components/mvp/WorkspaceHeader';
import { WorkspaceAccountMenu, WorkspaceRailPanel } from '@/components/mvp/WorkspaceRailPanel';
import { WorkspaceStream } from '@/components/mvp/WorkspaceStream';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';
import {
  WORKSPACE_THEME_STORAGE_KEY,
  getWorkspaceThemeBackground,
  parseWorkspaceTheme,
  type WorkspaceTheme,
} from '@/lib/mvp/workspace-theme';
import {
  WorkspaceKeySetupAndApproveBanners,
  WorkspaceKeyUnlockBanner,
} from './WorkspaceKeyBanners';
import styles from './Workspace.module.css';

const WorkspacePreviewModal = dynamic(
  () => import('@/components/mvp/WorkspacePreviewModal').then((m) => m.WorkspacePreviewModal),
  { ssr: false }
);
const FeedbackModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.FeedbackModal),
  { ssr: false }
);
const ClearFeedModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ClearFeedModal),
  { ssr: false }
);
const ExportZipModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ExportZipModal),
  { ssr: false }
);
const DeleteAccountModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.DeleteAccountModal),
  { ssr: false }
);
const ProUpgradeModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ProUpgradeModal),
  { ssr: false }
);
const EditItemModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.EditItemModal),
  { ssr: false }
);
const SettingsModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.SettingsModal),
  { ssr: false }
);
const SecurityModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.SecurityModal),
  { ssr: false }
);
const CreateDropLinkModal = dynamic(
  () => import('@/components/mvp/CreateDropLinkModal').then((m) => m.CreateDropLinkModal),
  { ssr: false }
);

interface WorkspaceClientProps {
  initialPayload?: InitialWorkspacePayload | null;
}

export function WorkspaceClient({ initialPayload = null }: WorkspaceClientProps) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<WorkspaceRecord | null>(
    () => initialPayload?.workspace ?? null
  );
  const [userEmail, setUserEmail] = useState<string | null>(
    () => initialPayload?.userEmail ?? null
  );
  const [deviceId, setDeviceId] = useState<string | null>(() => initialPayload?.deviceId ?? null);
  const [devices, setDevices] = useState<WorkspaceDeviceSummary[]>(
    () => initialPayload?.devices ?? []
  );
  const [deviceLimitState, setDeviceLimitState] = useState<DeviceLimitState | null>(null);
  const [replacingDeviceId, setReplacingDeviceId] = useState<string | null>(null);
  const [myDeviceName, setMyDeviceName] = useState(
    () =>
      initialPayload?.devices.find((d) => d.id === initialPayload.deviceId)?.label?.trim() ||
      'This device'
  );
  const [deviceCount, setDeviceCount] = useState(() => initialPayload?.devices.length ?? 1);
  const [usedBytes, setUsedBytes] = useState(() => initialPayload?.usedBytes ?? 0);
  const [items, setItems] = useState<DecryptedFeedItem[]>([]);
  const [isDecrypting, setIsDecrypting] = useState(() =>
    Boolean(initialPayload && initialPayload.items.length > 0)
  );
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [hkdfKey, setHkdfKey] = useState<CryptoKey | null>(null);
  const [pairUrl, setPairUrl] = useState('');
  const [filter, setFilter] = useState<TabFilter>('all');
  const [externalLinkPreviews, setExternalLinkPreviews] = useState(false);

  useIsomorphicLayoutEffect(() => {
    if (typeof initialPayload?.isSharedDevice === 'boolean') {
      setSharedDeviceMode(initialPayload.isSharedDevice);
    }
  }, [initialPayload?.isSharedDevice]);

  useEffect(() => {
    setExternalLinkPreviews(getExternalLinkPreviewsEnabled());
    try {
      const saved = parseTabFilter(window.sessionStorage.getItem('lyga:active-tab'));
      if (saved !== 'all') setFilter(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleToggleExternalLinkPreviews = useCallback(() => {
    setExternalLinkPreviews((prev) => {
      const next = !prev;
      setExternalLinkPreviewsEnabled(next);
      return next;
    });
  }, []);

  const selectFilter = useCallback((next: TabFilter) => {
    setFilter(next);
    if (next !== 'all') setAllSearchOpen(false);
    try {
      if (next === 'all') {
        window.sessionStorage.removeItem('lyga:active-tab');
      } else {
        window.sessionStorage.setItem('lyga:active-tab', next);
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'largest'>('newest');
  const [sending, setSending] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    fileName: string;
    sizeBytes: number;
    stage: 'Preparing' | 'Encrypting' | 'Uploading' | 'Saving';
    pct: number;
  } | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pairCopied, setPairCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!infoMsg) return;
    const timer = window.setTimeout(() => setInfoMsg(null), 4000);
    return () => window.clearTimeout(timer);
  }, [infoMsg]);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const mobilePairBtnRef = useRef<HTMLButtonElement | null>(null);
  const [copiedImageId, setCopiedImageId] = useState<string | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [mediaView, setMediaView] = useState<'grid' | 'list'>('list');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingItem, setEditingItem] = useState<DecryptedFeedItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(() =>
    initialPayload ? initialPayload.devices.length < 2 : true
  );
  const qrInitializedRef = useRef(Boolean(initialPayload && initialPayload.devices.length >= 2));
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [recoveryBackedUp, setRecoveryBackedUp] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [exportZipOpen, setExportZipOpen] = useState(false);
  const [clearFeedOpen, setClearFeedOpen] = useState(false);
  const [clearingFeed, setClearingFeed] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeContext, setUpgradeContext] = useState<UpgradeContext | null>(null);
  const [workspaceTheme, setWorkspaceTheme] = useState<WorkspaceTheme>('dark');
  const pinnedExpiryTipShownRef = useRef(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY);
      if (stored) {
        setWorkspaceTheme(parseWorkspaceTheme(stored));
      }
    } catch {
      // Ignore storage access failures in private/restricted browsing modes.
    }
  }, []);

  const handleSetTheme = useCallback((next: WorkspaceTheme) => {
    setWorkspaceTheme(next);
    try {
      window.localStorage.setItem(WORKSPACE_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage write failures.
    }
  }, []);

  const openProUpgrade = useCallback((ctx: UpgradeContext | null = null) => {
    setUpgradeContext(ctx);
    setUpgradeModalOpen(true);
  }, []);
  const [dropLinks, setDropLinks] = useState<DropLinkSummary[]>([]);
  const [shareItemTarget, setShareItemTarget] = useState<DecryptedFeedItem | null>(null);
  const [shareAlbumTarget, setShareAlbumTarget] = useState<DecryptedFeedItem[] | null>(null);
  const [allSearchOpen, setAllSearchOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const allSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);
  const copyTimerRef = useRef<number | null>(null);
  const recoveryTimerRef = useRef<number | null>(null);
  const pairTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (recoveryTimerRef.current !== null) window.clearTimeout(recoveryTimerRef.current);
      if (pairTimerRef.current !== null) window.clearTimeout(pairTimerRef.current);
    };
  }, []);
  const [missingKey, setMissingKey] = useState(false);
  const [needsPasswordSync, setNeedsPasswordSync] = useState(false);
  const [recoveryDraft, setRecoveryDraft] = useState('');
  const [unlockingKey, setUnlockingKey] = useState(false);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);
  const [undoDelete, setUndoDelete] = useState<{ id: string; label: string } | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docsInputRef = useRef<HTMLInputElement>(null);
  const attachMenuWrapRef = useRef<HTMLDivElement>(null);
  const accountMenuDesktopRef = useRef<HTMLDivElement>(null);
  const accountMenuMobileRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const decryptedCacheRef = useRef<Map<string, DecryptedFeedItem>>(new Map());
  const pendingDeleteRef = useRef<{
    id: string;
    item: DecryptedFeedItem;
    timer: number;
    removedDropLinks?: DropLinkSummary[];
  } | null>(null);

  const workspaceId = workspace?.id;

  const inFlightDeleteIdsRef = useRef<Set<string>>(new Set());

  const loadDropLinks = useCallback(async () => {
    try {
      const res = await workspaceFetch('/api/mvp/drop-links', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { dropLinks?: DropLinkSummary[] };
      if (Array.isArray(data.dropLinks)) {
        setDropLinks(data.dropLinks);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const { loadWorkspace, notifyPeers, markLocalMutation, isSyncing } = useWorkspaceSync({
    router,
    workspaceId,
    initialPayload,
    setWorkspace,
    setUserEmail,
    setDeviceId,
    setDevices,
    setDeviceLimitState,
    setMyDeviceName,
    setDeviceCount,
    setUsedBytes,
    setMissingKey,
    setCryptoKey,
    setHkdfKey,
    setPairUrl,
    setItems,
    setIsDecrypting,
    setErrorMsg,
    decryptedCacheRef,
    pendingDeleteRef,
    inFlightDeleteIdsRef,
    onWorkspaceHydrated: loadDropLinks,
  });

  useEffect(() => {
    if (!workspaceId) return;
    if (!qrInitializedRef.current && devices.length >= 2) {
      qrInitializedRef.current = true;
      setShowQr(false);
    }
  }, [workspaceId, devices.length]);

  useEffect(() => {
    if (!workspaceId) return;
    try {
      setRecoveryBackedUp(window.localStorage.getItem(`lyga_recovery_backed_up:${workspaceId}`) === '1');
    } catch {
      setRecoveryBackedUp(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!workspaceId) return;
    try {
      const raw = localStorage.getItem(`lyga:pinned:${workspaceId}`);
      setPinnedIds(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setPinnedIds([]);
    }
  }, [workspaceId]);

  const persistPinnedIds = useCallback(
    (next: string[]) => {
      if (!workspaceId) return;
      try {
        localStorage.setItem(`lyga:pinned:${workspaceId}`, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [workspaceId]
  );

  const maybeShowPinnedExpiryTip = useCallback(
    (newlyPinnedIds: readonly string[]) => {
      if (workspace?.plan === 'pro' || pinnedExpiryTipShownRef.current || newlyPinnedIds.length === 0) {
        return;
      }
      const idSet = new Set(newlyPinnedIds);
      const hasExpiringItem = items.some(
        (it) => idSet.has(it.raw.id) && (it.raw.kind === 'media' || it.raw.kind === 'file')
      );
      if (hasExpiringItem) {
        pinnedExpiryTipShownRef.current = true;
        setInfoMsg(`Pinned — note that files still expire after ${PLANS.free.expiryLabel} on Free.`);
      }
    },
    [items, workspace?.plan]
  );

  const togglePin = useCallback(
    (id: string) => {
      const wasPinned = pinnedIds.includes(id);
      setPinnedIds((curr) => {
        const next = curr.includes(id) ? curr.filter((x) => x !== id) : [id, ...curr];
        persistPinnedIds(next);
        return next;
      });
      if (!wasPinned) {
        maybeShowPinnedExpiryTip([id]);
      }
    },
    [maybeShowPinnedExpiryTip, persistPinnedIds, pinnedIds]
  );

  const setPins = useCallback(
    (ids: readonly string[], pinned: boolean) => {
      if (ids.length === 0) return;
      const targetSet = new Set(ids);
      const newlyPinned = pinned ? ids.filter((id) => !pinnedIds.includes(id)) : [];
      setPinnedIds((curr) => {
        const next = pinned
          ? [...ids.filter((id) => !curr.includes(id)), ...curr]
          : curr.filter((id) => !targetSet.has(id));
        persistPinnedIds(next);
        return next;
      });
      if (newlyPinned.length > 0) {
        maybeShowPinnedExpiryTip(newlyPinned);
      }
    },
    [maybeShowPinnedExpiryTip, persistPinnedIds, pinnedIds]
  );

  useEffect(() => {
    setSelectedIds([]);
    setAttachMenuOpen(false);
    if (filter !== 'all' && streamRef.current) {
      streamRef.current.scrollTop = 0;
    }
  }, [filter]);

  const newestItemId = items[0]?.raw.id ?? null;
  const prevNewestItemIdRef = useRef<string | null>(null);
  const prevFilterForScrollRef = useRef(filter);
  const flushPendingDeleteRef = useRef<(options?: { keepalive?: boolean }) => void>(() => undefined);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingDeleteRef.current({ keepalive: true });
      }
    };
    const handlePageHide = () => {
      flushPendingDeleteRef.current({ keepalive: true });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      flushPendingDeleteRef.current({ keepalive: true });
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    const switchedToAll = prevFilterForScrollRef.current !== 'all' && filter === 'all';
    prevFilterForScrollRef.current = filter;
    const isNewArrival = newestItemId !== null && newestItemId !== prevNewestItemIdRef.current;
    prevNewestItemIdRef.current = newestItemId;

    if (filter !== 'all' || (!switchedToAll && !isNewArrival)) return;
    const el = streamRef.current;
    if (!el) return;
    const toBottom = () => {
      el.scrollTop = el.scrollHeight;
    };
    toBottom();
    // Two frames + a short settle pass: content-visibility rows resolve their real height after paint.
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      toBottom();
      raf2 = window.requestAnimationFrame(toBottom);
    });
    const settle = window.setTimeout(toBottom, 120);
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(settle);
    };
  }, [newestItemId, filter]);

  useEffect(() => {
    const root = document.documentElement;
    const prevHtmlBg = root.style.backgroundColor;
    const prevBodyBg = document.body.style.backgroundColor;
    const prevHtmlOverflow = root.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevOverscroll = root.style.overscrollBehavior;

    const restoreRootStyles = () => {
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-offset-top');
      delete root.dataset.kb;
      delete root.dataset.workspaceTheme;
      root.style.backgroundColor = prevHtmlBg;
      document.body.style.backgroundColor = prevBodyBg;
      root.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      root.style.overscrollBehavior = prevOverscroll;
    };

    const themeBg = getWorkspaceThemeBackground(workspaceTheme);
    root.dataset.workspaceTheme = workspaceTheme;
    root.style.backgroundColor = themeBg;
    document.body.style.backgroundColor = themeBg;
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';

    const vv = window.visualViewport;
    if (!vv) {
      return restoreRootStyles;
    }

    let prevHeight = vv.height;
    let baselineHeight = vv.height;
    let prevWidth = vv.width;

    const syncViewport = () => {
      if (Math.abs(vv.width - prevWidth) > 10) {
        baselineHeight = vv.height;
        prevWidth = vv.width;
      } else if (vv.height > baselineHeight) {
        baselineHeight = vv.height;
      }

      root.style.setProperty('--app-height', `${vv.height}px`);
      root.style.setProperty('--app-offset-top', `${vv.offsetTop}px`);
      root.dataset.kb = vv.height < baselineHeight - 100 ? 'open' : 'closed';

      if (vv.height < prevHeight - 80 && filterRef.current === 'all') {
        requestAnimationFrame(() => {
          if (streamRef.current) {
            streamRef.current.scrollTop = streamRef.current.scrollHeight;
          }
        });
      }
      prevHeight = vv.height;
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      restoreRootStyles();
    };
  }, [workspaceTheme]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        attachMenuWrapRef.current &&
        !attachMenuWrapRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [attachMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const inDesktop = accountMenuDesktopRef.current?.contains(target);
      const inMobile = accountMenuMobileRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [accountMenuOpen]);

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 920px)');
    const sync = () => {
      setIsCompactViewport(mq.matches);
      if (!mq.matches) {
        setQrModalOpen(false);
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const isMobileWorkspaceOpen = qrModalOpen && isCompactViewport;

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (isMobileWorkspaceOpen) return;
      if (e.key === 'Escape' && allSearchOpen) {
        setAllSearchOpen(false);
        setSearchQuery('');
        return;
      }
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        if (filterRef.current === 'all') {
          setAllSearchOpen(true);
          window.setTimeout(() => allSearchInputRef.current?.focus(), 0);
        } else {
          document.querySelector<HTMLInputElement>('[data-category-search-input="true"]')?.focus();
        }
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [allSearchOpen, isMobileWorkspaceOpen]);

  const {
    previewUrls,
    setPreviewUrls,
    previewUrlsRef,
    previewItem,
    setPreviewItem,
    previewText,
    setPreviewText,
    previewLoading,
    previewUpgrading,
    fetchDecryptedPlainBlob,
    getDecryptedBlobUrl,
    requestThumbnail,
    prefetchPreview,
    cancelPrefetchPreview,
    prefetchDownloadUrls,
    seedLocalPreview,
    handlePreview,
    retryVideoStream,
    previewableItems,
    previewIndex,
    stepPreview,
  } = useWorkspacePreview({
    workspaceId: workspace?.id ?? null,
    items,
    cryptoKey,
    hkdfKey,
    externalLinkPreviews,
    setErrorMsg,
  });

  useEffect(() => {
    const liveIds = new Set(items.map((it) => it.raw.id));
    for (const cachedId of decryptedCacheRef.current.keys()) {
      if (!liveIds.has(cachedId)) {
        decryptedCacheRef.current.delete(cachedId);
      }
    }
    const staleUrlIds: string[] = [];
    for (const [id, url] of Object.entries(previewUrlsRef.current)) {
      if (!liveIds.has(id)) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        delete previewUrlsRef.current[id];
        staleUrlIds.push(id);
      }
    }
    if (staleUrlIds.length > 0) {
      setPreviewUrls((curr) => {
        const next = { ...curr };
        for (const id of staleUrlIds) delete next[id];
        return next;
      });
    }
  }, [items, previewUrlsRef, setPreviewUrls]);

  const workspaceLimits = useMemo(() => getWorkspaceLimits(workspace), [workspace]);

  const {
    handleSendText,
    handleSendFiles,
    cancelUpload,
  } = useWorkspaceComposerActions({
    workspace,
    cryptoKey,
    hkdfKey,
    deviceId,
    myDeviceName,
    maxFileBytes: workspaceLimits.maxFileBytes,
    maxStorageBytes: workspaceLimits.maxStorageBytes,
    usedBytes,
    sending,
    setSending,
    setUploadStatus,
    setAttachMenuOpen,
    setErrorMsg,
    setInfoMsg,
    setItems,
    decryptedCacheRef,
    loadWorkspace,
    notifyPeers,
    markLocalMutation,
    onSeedLocalPreview: seedLocalPreview,
    onRequirePro: openProUpgrade,
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: string }>;
        }
      );
    };
    const onInstalled = () => setDeferredInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    setAccountMenuOpen(false);
    await deferredInstallPrompt.prompt().catch(() => undefined);
    await deferredInstallPrompt.userChoice.catch(() => undefined);
    setDeferredInstallPrompt(null);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const billing = params.get('billing');
    if (billing === 'success') {
      setInfoMsg(
        `Welcome to Lyga Pro! ${PLANS.pro.maxFileLabel} uploads and ${PLANS.pro.maxStorageLabel} vault are now active.`
      );
      void loadWorkspace();
    } else if (billing === 'cancelled') {
      setInfoMsg('Checkout cancelled — no changes were made to your plan.');
    }
    if (billing) {
      params.delete('billing');
      const nextQuery = params.toString();
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [loadWorkspace]);

  const {
    handleStartCheckout,
    handleManageBilling,
    handleExportZip,
    handleClearFeed,
    handleSubmitFeedback,
    handleDeleteAccount,
    handleDownload,
    handleDownloadAsJpg,
    handleCopyImage,
    handleSaveEdit,
    toggleSelect,
    handleBulkDelete,
    handleClearCategory,
    handleBulkDownload,
    handleBulkExportZip,
    handleDelete,
    flushPendingDelete,
    handleUndoDelete,
    handleUnlockWithLink,
    handleRemoveDevice,
    handleRevokeDropLink,
  } = useWorkspaceActions({
    router,
    workspace,
    cryptoKey,
    hkdfKey,
    items,
    setItems,
    devices,
    setDevices,
    deviceCount,
    setDeviceCount,
    deviceFilter,
    setDeviceFilter,
    setUsedBytes,
    selectedIds,
    setSelectedIds,
    setPinnedIds,
    editingItem,
    setEditingItem,
    setSavingEdit,
    exportingZip,
    setExportingZip,
    setAccountMenuOpen,
    setClearingFeed,
    setClearFeedOpen,
    setFeedbackSubmitting,
    setDeletingAccount,
    setDownloadingId,
    setConvertingId,
    setCopiedImageId,
    recoveryDraft,
    setRecoveryDraft,
    setUnlockingKey,
    setMissingKey,
    setNeedsPasswordSync,
    setUndoDelete,
    setErrorMsg,
    setInfoMsg,
    setPreviewUrls,
    previewUrlsRef,
    decryptedCacheRef,
    pendingDeleteRef,
    inFlightDeleteIdsRef,
    dropLinks,
    setDropLinks,
    fetchDecryptedPlainBlob,
    getDecryptedBlobUrl,
    loadWorkspace,
    notifyPeers,
    markLocalMutation,
    onRequirePro: (reason) => {
      openProUpgrade({ reason });
    },
  });

  flushPendingDeleteRef.current = flushPendingDelete;

  const folderSync = useFolderAutoSave({
    workspaceId: workspace?.id ?? '',
    deviceId: deviceId ?? '',
    plan: workspaceLimits.plan,
    cryptoKey,
    hkdfKey,
    items,
    onRequirePro: openProUpgrade,
    onStatusToast: setInfoMsg,
  });

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const chronologicalItems = useMemo(() => {
    const q = allSearchOpen ? deferredSearchQuery.trim().toLowerCase() : '';
    const base =
      filter === 'all'
        ? q
          ? items.filter((it) => {
              const hay = `${it.meta.fileName ?? ''} ${it.meta.title ?? ''} ${it.bodyText ?? ''}`.toLowerCase();
              return hay.includes(q);
            })
          : items
        : items.filter((it) => it.raw.kind === filter);
    return [...base].reverse();
  }, [allSearchOpen, deferredSearchQuery, filter, items]);

  const copyToClipboard = useCallback((text: string, onSuccess: () => void) => {
    if (!navigator.clipboard?.writeText) {
      setErrorMsg('Clipboard access is unavailable in this browser.');
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(onSuccess)
      .catch(() => setErrorMsg('Unable to copy to clipboard.'));
  }, []);

  const latestActionsRef = useRef({
    handleInstallPwa,
    handleExportZip,
    handleManageBilling,
    handlePreview,
    handleDownload,
    handleDownloadAsJpg,
    handleBulkDownload,
    handleBulkExportZip,
    handleBulkDelete,
    handleClearCategory,
    handleDelete,
    handleRemoveDevice,
    handleRevokeDropLink,
  });
  latestActionsRef.current = {
    handleInstallPwa,
    handleExportZip,
    handleManageBilling,
    handlePreview,
    handleDownload,
    handleDownloadAsJpg,
    handleBulkDownload,
    handleBulkExportZip,
    handleBulkDelete,
    handleClearCategory,
    handleDelete,
    handleRemoveDevice,
    handleRevokeDropLink,
  };

  const activeDropLinkItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const d of dropLinks) {
      if (d.itemId) set.add(d.itemId);
      for (const id of d.itemIds ?? []) set.add(id);
    }
    return set;
  }, [dropLinks]);

  const activeShareItemDropLinks = useMemo(
    () => (shareItemTarget ? dropLinks.filter((dl) => dl.itemId === shareItemTarget.raw.id) : []),
    [dropLinks, shareItemTarget]
  );

  const handleShareItem = useCallback(
    (item: DecryptedFeedItem) => {
      const sizeBytes =
        item.raw.kind === 'media' || item.raw.kind === 'file'
          ? (item.meta.sizeBytes ?? item.raw.size_bytes ?? 0)
          : 0;
      if (workspace?.plan !== 'pro' && sizeBytes > PLANS.free.maxFileBytes) {
        openProUpgrade({
          reason: 'drop_link',
          proReason: 'free_size_cap',
          fileName: item.meta.fileName || item.meta.title,
        });
        return;
      }
      setShareAlbumTarget(null);
      setShareItemTarget(item);
    },
    [openProUpgrade, workspace?.plan]
  );

  const onRevokeDropLink = useCallback(
    (dropLinkId: string) => latestActionsRef.current.handleRevokeDropLink(dropLinkId),
    []
  );

  const onCopyDropLink = useCallback(
    async (dropLink: DropLinkSummary): Promise<boolean> => {
      const matchedItem = dropLink.itemId
        ? items.find((it) => it.raw.id === dropLink.itemId)
        : undefined;
      const url = await resolveShareUrlForActiveDropLink({
        dropLink,
        item: matchedItem,
        hkdfKey,
      }).catch(() => null);
      if (!url) {
        setInfoMsg(
          'This link key is on the device that created it — create a new link to share from here.'
        );
        return false;
      }
      if (!navigator.clipboard?.writeText) {
        setErrorMsg('Clipboard access is unavailable in this browser.');
        return false;
      }
      try {
        await navigator.clipboard.writeText(url);
        return true;
      } catch {
        setErrorMsg('Unable to copy to clipboard.');
        return false;
      }
    },
    [hkdfKey, items]
  );

  const onCopyItemText = useCallback(
    (id: string, value: string) => {
      copyToClipboard(value, () => {
        setCopiedId(id);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1200);
      });
    },
    [copyToClipboard]
  );

  const onPreviewItem = useCallback((item: DecryptedFeedItem) => {
    void latestActionsRef.current.handlePreview(item);
  }, []);

  const onDownloadItem = useCallback((item: DecryptedFeedItem) => {
    void latestActionsRef.current.handleDownload(item);
  }, []);

  const onDownloadItemAsJpg = useCallback((item: DecryptedFeedItem) => {
    void latestActionsRef.current.handleDownloadAsJpg(item);
  }, []);

  const onBulkDownloadItems = useCallback(() => {
    void latestActionsRef.current.handleBulkDownload();
  }, []);

  const onBulkExportZipItems = useCallback(() => {
    void latestActionsRef.current.handleBulkExportZip();
  }, []);

  const onBulkDeleteItems = useCallback(() => {
    void latestActionsRef.current.handleBulkDelete();
  }, []);

  const onClearCategoryCb = useCallback((category: 'media' | 'file' | 'link' | 'text') => {
    void latestActionsRef.current.handleClearCategory(category);
  }, []);

  const onEditItemModal = useCallback((item: DecryptedFeedItem) => {
    setEditingItem(item);
  }, []);

  const onDeleteItemById = useCallback((id: string) => {
    void latestActionsRef.current.handleDelete(id);
  }, []);

  const onRemoveDeviceCb = useCallback((id: string) => {
    void latestActionsRef.current.handleRemoveDevice(id);
  }, []);

  const onTriggerUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const onTriggerPair = useCallback(() => {
    setShowQr(true);
    if (typeof window !== 'undefined' && window.innerWidth <= 920) {
      setQrModalOpen(true);
    }
  }, []);

  const onCopyPairUrl = useCallback(() => {
    copyToClipboard(pairUrl, () => {
      setPairCopied(true);
      if (pairTimerRef.current !== null) window.clearTimeout(pairTimerRef.current);
      pairTimerRef.current = window.setTimeout(() => setPairCopied(false), 1800);
    });
  }, [copyToClipboard, pairUrl]);

  const onToggleAllSearch = useCallback(() => {
    setAllSearchOpen((prev) => {
      const next = !prev;
      if (!next) setSearchQuery('');
      else window.setTimeout(() => allSearchInputRef.current?.focus(), 0);
      return next;
    });
  }, []);

  const onCloseAllSearch = useCallback(() => {
    setAllSearchOpen(false);
    setSearchQuery('');
  }, []);

  const onOpenDevicesModal = useCallback(() => {
    setAccountMenuOpen(false);
    setQrModalOpen(true);
  }, []);

  const onCloseQrModal = useCallback(() => {
    setQrModalOpen(false);
  }, []);

  const summaryItems = useMemo(
    () => (items.length > 0 || !isDecrypting ? items : (initialPayload?.items ?? [])),
    [initialPayload?.items, isDecrypting, items]
  );

  const counts = useMemo(() => countFeedKinds(summaryItems), [summaryItems]);

  const peerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    const peerClasses = [styles.peer0, styles.peer1, styles.peer2, styles.peer3];

    for (const dev of devices) {
      if (dev.id !== deviceId && !map.has(dev.id)) {
        const slot = resolveDeviceColorSlot(dev.color_slot, dev.id);
        map.set(dev.id, peerClasses[slot]);
      }
    }

    for (const it of items) {
      const sid = it.meta.senderDeviceId;
      if (sid && sid !== deviceId && !map.has(sid)) {
        const slot = resolveDeviceColorSlot(null, it.meta.senderLabel || sid);
        map.set(sid, peerClasses[slot]);
      }
    }

    return map;
  }, [devices, deviceId, items]);

  const deviceOptions = useMemo(
    () => buildDeviceOptions(devices, items, deviceId, myDeviceName),
    [devices, deviceId, items, myDeviceName]
  );

  const deviceOptionMap = useMemo(
    () => new Map(deviceOptions.map((opt) => [opt.id, opt])),
    [deviceOptions]
  );

  const categoryGroups = useMemo(
    () =>
      buildCategoryGroups({
        filter,
        items,
        searchQuery: deferredSearchQuery,
        sortBy,
        deviceFilter,
        deviceId,
        pinnedIds,
      }),
    [deferredSearchQuery, deviceFilter, deviceId, filter, items, pinnedIds, sortBy]
  );

  const vaultBreakdown = useMemo(
    () => computeVaultBreakdown(summaryItems, workspaceLimits.maxStorageBytes),
    [summaryItems, workspaceLimits.maxStorageBytes]
  );
  const handleSignOut = useCallback(async () => {
    if (pendingDeleteRef.current) {
      window.clearTimeout(pendingDeleteRef.current.timer);
      pendingDeleteRef.current = null;
    }
    setDropLinks([]);
    setShareItemTarget(null);
    await clearVideoStreams().catch(() => undefined);
    await clearWorkspacePreviewCache(workspace?.id).catch(() => undefined);
    if (isSharedDeviceMode()) {
      if (workspace?.id) {
        await deleteWorkspaceKey(workspace.id).catch(() => undefined);
        await clearFolderSyncStorage(workspace.id).catch(() => undefined);
      }
      await clearSharedDeviceSessionState().catch(() => undefined);
    }
    await getSupabaseBrowser()?.auth.signOut().catch(() => undefined);
    await fetch('/api/auth/session', { method: 'DELETE' });
    router.replace('/login');
  }, [router, workspace?.id]);

  const storageSummary = useMemo(
    () => `${formatStorageBytes(usedBytes)} / ${formatStorageBytes(workspaceLimits.maxStorageBytes)}`,
    [usedBytes, workspaceLimits.maxStorageBytes]
  );

  const commonMenuProps = useMemo(
    () => ({
      accountMenuOpen,
      setAccountMenuOpen,
      userEmail,
      workspacePlan: workspace?.plan,
      storageSummary,
      recoveryBackedUp,
      deferredInstallPrompt,
      onInstallPwa: () => void latestActionsRef.current.handleInstallPwa(),
      pairUrl,
      recoveryCopied,
      onCopyRecoveryLink: () => {
        copyToClipboard(pairUrl, () => {
          setRecoveryCopied(true);
          setRecoveryBackedUp(true);
          if (workspace?.id) {
            try {
              window.localStorage.setItem(`lyga_recovery_backed_up:${workspace.id}`, '1');
            } catch {
              // ignore storage errors
            }
          }
          if (recoveryTimerRef.current !== null) window.clearTimeout(recoveryTimerRef.current);
          recoveryTimerRef.current = window.setTimeout(() => setRecoveryCopied(false), 1600);
        });
      },
      itemsCount: summaryItems.length,
      exportingZip,
      onExportZip: () => {
        setAccountMenuOpen(false);
        setExportZipOpen(true);
      },
      onOpenSettings: () => setSettingsModalOpen(true),
      onOpenSecurity: () => setSecurityModalOpen(true),
      onOpenFeedback: () => setFeedbackOpen(true),
      onManageBilling: () => void latestActionsRef.current.handleManageBilling(),
      onOpenUpgradeModal: () => openProUpgrade(null),
      onSignOut: () => {
        void handleSignOut();
      },
      onOpenClearFeed: () => setClearFeedOpen(true),
      onOpenDeleteAccount: () => setDeleteAccountOpen(true),
      externalLinkPreviews,
      onToggleExternalLinkPreviews: handleToggleExternalLinkPreviews,
      workspaceTheme,
      onSetTheme: handleSetTheme,
    }),
    [
      accountMenuOpen,
      copyToClipboard,
      deferredInstallPrompt,
      exportingZip,
      externalLinkPreviews,
      handleSetTheme,
      handleSignOut,
      handleToggleExternalLinkPreviews,
      summaryItems.length,
      pairUrl,
      recoveryBackedUp,
      recoveryCopied,
      storageSummary,
      userEmail,
      workspace?.id,
      workspace?.plan,
      workspaceTheme,
    ]
  );

  const desktopMenuProps = useMemo(
    () => ({ ...commonMenuProps, menuRef: accountMenuDesktopRef, showLabel: true }),
    [commonMenuProps]
  );

  const mobileAccountMenu = useMemo(
    () => <WorkspaceAccountMenu {...commonMenuProps} menuRef={accountMenuMobileRef} />,
    [commonMenuProps]
  );

  const handleReplaceDeviceAtLimit = async (targetDeviceId: string) => {
    setReplacingDeviceId(targetDeviceId);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/mvp/workspace/replace-device', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          replaceDeviceId: targetDeviceId,
          clientId: getOrCreateBrowserInstanceId(),
          label: detectDeviceName(),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to replace device.');
        return;
      }
      const data = (await res.json()) as { deviceId?: string };
      if (data.deviceId) {
        setStoredDeviceId(data.deviceId);
      }
      setDeviceLimitState(null);
      await loadWorkspace();
    } catch {
      setErrorMsg('Unable to replace device.');
    } finally {
      setReplacingDeviceId(null);
    }
  };

  const connectedFolderName =
    folderSync.supported &&
    workspaceLimits.plan === 'pro' &&
    folderSync.config?.permission === 'granted'
      ? folderSync.config.folderName
      : null;

  const onSaveToFolderItem = useCallback(
    (item: DecryptedFeedItem) => {
      void folderSync.saveItemToFolder(item);
    },
    [folderSync.saveItemToFolder]
  );

  const onBulkSaveToFolderItems = useCallback(() => {
    const selectedSet = new Set(selectedIds);
    const chosen = items.filter((it) => selectedSet.has(it.raw.id));
    if (chosen.length === 0) return;
    void folderSync.saveItemsToFolder(chosen);
  }, [folderSync.saveItemsToFolder, items, selectedIds]);

  const onBulkShareAlbumItems = useCallback(() => {
    const selectedSet = new Set(selectedIds);
    const chosen = items.filter((it) => selectedSet.has(it.raw.id));
    if (chosen.length === 0) return;
    if (chosen.length === 1) {
      setShareAlbumTarget(null);
      setShareItemTarget(chosen[0]);
      return;
    }
    if (workspace?.plan !== 'pro') {
      openProUpgrade({
        reason: 'drop_link',
        proReason: 'free_album',
        itemCount: chosen.length,
      });
      return;
    }
    if (chosen.length > MAX_DROP_ALBUM_ITEMS) {
      setInfoMsg(`Albums support up to ${MAX_DROP_ALBUM_ITEMS} items per link.`);
      return;
    }
    setShareItemTarget(null);
    setShareAlbumTarget(chosen);
  }, [items, openProUpgrade, selectedIds, workspace?.plan]);

  const categorySlice = useMemo(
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
      previewUrls,
      onRequestThumbnail: requestThumbnail,
      onPrefetchPreview: prefetchPreview,
      onCancelPrefetchPreview: cancelPrefetchPreview,
      pinnedIds,
      togglePin,
      setPins,
      downloadingId,
      convertingId,
      exportingZip,
      copiedId,
      onCopyText: onCopyItemText,
      onPreview: onPreviewItem,
      onDownload: onDownloadItem,
      onDownloadAsJpg: onDownloadItemAsJpg,
      connectedFolderName,
      onSaveToFolder: onSaveToFolderItem,
      onBulkSaveToFolder: onBulkSaveToFolderItems,
      onBulkDownload: onBulkDownloadItems,
      onBulkExportZip: onBulkExportZipItems,
      onBulkShareAlbum: onBulkShareAlbumItems,
      onBulkDelete: onBulkDeleteItems,
      onEditItem: onEditItemModal,
      onDeleteItem: onDeleteItemById,
      activeDropLinkItemIds,
      onShareItem: handleShareItem,
      isPro: workspace?.plan === 'pro',
      onRequireProExpiry: (item: DecryptedFeedItem) => {
        if (!item.raw.expires_at) return;
        openProUpgrade({
          reason: 'expiry',
          fileName: item.meta.fileName || item.meta.title,
          expiresAt: item.raw.expires_at,
        });
      },
      onTriggerUpload,
      uploadDisabled: sending || isOffline,
      externalLinkPreviews,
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
      previewUrls,
      requestThumbnail,
      prefetchPreview,
      cancelPrefetchPreview,
      pinnedIds,
      togglePin,
      setPins,
      downloadingId,
      convertingId,
      exportingZip,
      copiedId,
      onCopyItemText,
      onPreviewItem,
      onDownloadItem,
      onDownloadItemAsJpg,
      connectedFolderName,
      onSaveToFolderItem,
      onBulkSaveToFolderItems,
      onBulkDownloadItems,
      onBulkExportZipItems,
      onBulkShareAlbumItems,
      onBulkDeleteItems,
      onEditItemModal,
      onDeleteItemById,
      activeDropLinkItemIds,
      handleShareItem,
      workspace?.plan,
      openProUpgrade,
      onTriggerUpload,
      sending,
      isOffline,
      externalLinkPreviews,
    ]
  );

  const streamSlice = useMemo(
    () => ({
      chronologicalItems,
      deviceId,
      activeDevices: devices,
      myDeviceName,
      deviceOptionMap,
      peerColorMap,
      previewUrls,
      onPrefetchPreview: prefetchPreview,
      onCancelPrefetchPreview: cancelPrefetchPreview,
      onPrefetchDownloadUrls: prefetchDownloadUrls,
      pinnedIds,
      togglePin,
      setPins,
      copiedId,
      onCopyText: onCopyItemText,
      selectedBubbleId,
      setSelectedBubbleId,
      downloadingId,
      convertingId,
      onPreview: onPreviewItem,
      onDownload: onDownloadItem,
      onDownloadAsJpg: onDownloadItemAsJpg,
      connectedFolderName,
      onSaveToFolder: onSaveToFolderItem,
      onEditItem: onEditItemModal,
      onDeleteItem: onDeleteItemById,
      activeDropLinkItemIds,
      onShareItem: handleShareItem,
      isPro: workspace?.plan === 'pro',
      onRequireProExpiry: (item: DecryptedFeedItem) => {
        if (!item.raw.expires_at) return;
        openProUpgrade({
          reason: 'expiry',
          fileName: item.meta.fileName || item.meta.title,
          expiresAt: item.raw.expires_at,
        });
      },
      onTriggerUpload,
      onTriggerPair,
      showQr,
      isDecrypting,
      externalLinkPreviews,
      bottomRef,
    }),
    [
      chronologicalItems,
      deviceId,
      devices,
      myDeviceName,
      deviceOptionMap,
      peerColorMap,
      previewUrls,
      prefetchPreview,
      cancelPrefetchPreview,
      prefetchDownloadUrls,
      pinnedIds,
      togglePin,
      setPins,
      copiedId,
      onCopyItemText,
      selectedBubbleId,
      downloadingId,
      convertingId,
      onPreviewItem,
      onDownloadItem,
      onDownloadItemAsJpg,
      connectedFolderName,
      onSaveToFolderItem,
      onEditItemModal,
      onDeleteItemById,
      activeDropLinkItemIds,
      handleShareItem,
      workspace?.plan,
      openProUpgrade,
      onTriggerUpload,
      onTriggerPair,
      showQr,
      isDecrypting,
      externalLinkPreviews,
    ]
  );

  const onComposerSendFiles = useCallback(
    (files: FileList | null) => {
      void handleSendFiles(files);
    },
    [handleSendFiles]
  );

  const composerSlice = useMemo(
    () => ({
      filter,
      sending: sending || isOffline,
      uploadStatus,
      attachMenuOpen,
      setAttachMenuOpen,
      attachMenuWrapRef,
      textareaRef,
      fileInputRef,
      mediaInputRef,
      cameraInputRef,
      docsInputRef,
      onSendText: handleSendText,
      onSendFiles: onComposerSendFiles,
      onCancelUpload: cancelUpload,
    }),
    [
      filter,
      sending,
      isOffline,
      uploadStatus,
      attachMenuOpen,
      handleSendText,
      onComposerSendFiles,
      cancelUpload,
    ]
  );

  const railSlice = useMemo(
    () => ({
      desktopMenuProps,
      usedBytes,
      workspaceLimits,
      vaultBreakdown,
      onSelectFilter: selectFilter,
      onClearCategory: onClearCategoryCb,
      devices,
      deviceId,
      deviceOptionMap,
      myDeviceName,
      setMyDeviceName,
      setDevices,
      confirmDisconnectId,
      setConfirmDisconnectId,
      onRemoveDevice: onRemoveDeviceCb,
      showQr,
      setShowQr,
      pairUrl,
      pairCopied,
      onCopyPairUrl,
      qrModalOpen: isMobileWorkspaceOpen,
      onCloseQrModal,
      dropLinks,
      items,
      onCopyDropLink,
      onUpdatedDropLink: (dropLink: DropLinkSummary) => {
        setDropLinks((curr) =>
          curr.map((d) => (d.id === dropLink.id ? dropLink : d))
        );
        notifyPeers();
      },
      onRevokeDropLink,
      onRequirePro: (ctx?: UpgradeContext) => {
        openProUpgrade(ctx ?? { reason: 'drop_link' });
      },
      isCompactViewport,
      mobilePairBtnRef,
    }),
    [
      desktopMenuProps,
      usedBytes,
      workspaceLimits,
      vaultBreakdown,
      selectFilter,
      onClearCategoryCb,
      devices,
      deviceId,
      deviceOptionMap,
      myDeviceName,
      confirmDisconnectId,
      onRemoveDeviceCb,
      showQr,
      pairUrl,
      pairCopied,
      onCopyPairUrl,
      isMobileWorkspaceOpen,
      onCloseQrModal,
      dropLinks,
      items,
      onCopyDropLink,
      notifyPeers,
      onRevokeDropLink,
      isCompactViewport,
    ]
  );

  if (deviceLimitState) {
    return (
      <main className={styles.initialLoadingShell} aria-label="Device limit reached">
        <div className={styles.deviceLimitCard}>
          <span className={styles.deviceLimitBadge}>
            <Lock size={12} aria-hidden="true" />
            End-to-End Encrypted
          </span>
          <h1 className={styles.emptyTitle}>
            {deviceLimitState.devices.length} of {deviceLimitState.maxDevices} devices paired
          </h1>
          <p className={styles.emptyCopy}>
            Your Free plan includes {deviceLimitState.maxDevices} paired devices (separate browsers
            count too). Choose one to replace so this one can connect.
          </p>
          {errorMsg && (
            <p className={styles.inlineFieldError} role="alert">
              {errorMsg}
            </p>
          )}
          <div className={styles.deviceLimitList}>
            {deviceLimitState.devices.map((dev) => (
              <div key={dev.id} className={styles.deviceLimitRow}>
                <span className={styles.deviceLimitName}>{dev.label}</span>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={Boolean(replacingDeviceId)}
                  onClick={() => void handleReplaceDeviceAtLimit(dev.id)}
                >
                  {replacingDeviceId === dev.id ? 'Replacing…' : 'Replace & Continue'}
                </button>
              </div>
            ))}
          </div>
          {deviceLimitState.maxDevices < PLANS.pro.maxDevices && (
            <button
              type="button"
              className={styles.deviceLimitUpgradeBtn}
              disabled={Boolean(replacingDeviceId)}
              onClick={() =>
                openProUpgrade({
                  reason: 'devices',
                  connectedCount: deviceLimitState.devices.length,
                  maxDevices: deviceLimitState.maxDevices,
                })
              }
            >
              Upgrade to Pro ({PLANS.pro.maxDevices} devices)
            </button>
          )}
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={Boolean(replacingDeviceId)}
            onClick={() => {
              void handleSignOut();
            }}
          >
            Sign out
          </button>
        </div>
        {upgradeModalOpen && (
          <ProUpgradeModal
            opened={upgradeModalOpen}
            context={upgradeContext}
            onClose={() => {
              setUpgradeModalOpen(false);
              setUpgradeContext(null);
            }}
            onContinue={(interval) => void handleStartCheckout(interval)}
          />
        )}
      </main>
    );
  }

  if (!workspace && !errorMsg) {
    return (
      <main className={styles.appShell} aria-label="Loading workspace" aria-busy="true">
        <div className={styles.chatPane}>
          <header className={styles.chatHeader}>
            <div className={styles.chatIdentity}>
              <div className={`${styles.chatAvatar} ${styles.skeletonPulse}`} />
              <div className={styles.skeletonStack}>
                <div className={`${styles.skeletonBlock} ${styles.skeletonTitle}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonSub}`} />
              </div>
            </div>
            <div className={`${styles.skeletonBlock} ${styles.skeletonPills}`} />
          </header>
          <div className={styles.messageStream}>
            <div className={styles.dayPillWrap}>
              <div className={`${styles.skeletonBlock} ${styles.skeletonDayPill}`} />
            </div>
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
          <div className={styles.composerDock}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonComposer}`} />
          </div>
        </div>
        <aside className={styles.rail} aria-hidden="true">
          <div className={styles.railHeaderBar}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonAccount}`} />
          </div>
          <div className={styles.railSection}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonCard}`} />
          </div>
          <div className={styles.railHairline} />
          <div className={styles.railSection}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonStorage}`} />
          </div>
          <div className={styles.railHairline} />
          <div className={styles.railSection}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonCard}`} />
          </div>
        </aside>
      </main>
    );
  }

  if (!workspace && errorMsg) {
    return (
      <main className={styles.initialLoadingShell} aria-label="Workspace error">
        <div className={styles.errorFallbackCard}>
          <AlertCircle size={24} className={styles.floatingToastIconError} aria-hidden="true" />
          <h1 className={styles.emptyTitle}>Couldn&apos;t load your workspace</h1>
          <p className={styles.emptyCopy}>{errorMsg}</p>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              setErrorMsg(null);
              void loadWorkspace();
            }}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  return (
    <WorkspaceStoreProvider
      category={categorySlice}
      stream={streamSlice}
      composer={composerSlice}
      rail={railSlice}
      folderSync={folderSync}
    >
      <div
        className={styles.appShell}
        data-workspace-theme={workspaceTheme}
        data-workspace-open={isMobileWorkspaceOpen ? 'true' : undefined}
      >
      <main
        className={styles.chatPane}
        aria-label="Personal encrypted chat"
        aria-hidden={isMobileWorkspaceOpen}
        inert={isMobileWorkspaceOpen}
        onDragOver={(e) => {
          if (missingKey) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (missingKey) return;
          void handleSendFiles(e.dataTransfer.files);
        }}
      >
        {dragging && (
          <div className={styles.dropOverlay}>
            <div className={styles.dropOverlayInner}>
              <UploadCloud size={34} />
              <span>Drop files to encrypt &amp; send</span>
    </div>
    </div>
        )}

        <WorkspaceHeader
          totalItems={summaryItems.length}
          counts={counts}
          filter={filter}
          isSyncing={isSyncing}
          searchOpen={allSearchOpen}
          searchQuery={searchQuery}
          searchInputRef={allSearchInputRef}
          onSearchQueryChange={setSearchQuery}
          onToggleSearch={onToggleAllSearch}
          onCloseSearch={onCloseAllSearch}
          onSelectFilter={selectFilter}
          onOpenDevicesModal={onOpenDevicesModal}
          mobileAccountMenu={mobileAccountMenu}
        />

        {isOffline && (
          <div className={styles.offlineBanner} role="status" aria-live="polite">
            You&apos;re offline — sending and uploads are paused until your connection returns.
          </div>
        )}

        {(errorMsg || infoMsg || undoDelete) && (
          <div className={styles.toastAnchor}>
            <div
              key={errorMsg ?? undoDelete?.id ?? infoMsg ?? 'toast'}
              className={`${styles.floatingToast} ${
                errorMsg ? styles.floatingToastError : styles.floatingToastInfo
              }`}
              role={errorMsg ? 'alert' : 'status'}
              aria-live="polite"
            >
              {errorMsg ? (
                <AlertCircle
                  size={15}
                  className={styles.floatingToastIconError}
                  aria-hidden="true"
                />
              ) : undoDelete ? (
                <span className={styles.floatingToastIconDelete} aria-hidden="true">
                  <Trash2 size={13} />
                </span>
              ) : (
                <Info
                  size={15}
                  className={styles.floatingToastIconInfo}
                  aria-hidden="true"
                />
              )}
              <span>
                {errorMsg ?? (undoDelete ? `Deleted "${undoDelete.label}"` : infoMsg)}
              </span>
              {!errorMsg && undoDelete && (
                <button
                  type="button"
                  className={styles.toastUndoBtn}
                  onClick={handleUndoDelete}
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                className={styles.floatingToastClose}
                aria-label="Dismiss notification"
                onClick={() => {
                  if (errorMsg) {
                    setErrorMsg(null);
                  } else if (undoDelete) {
                    flushPendingDelete();
                  } else {
                    setInfoMsg(null);
                  }
                }}
              >
                <X size={14} />
              </button>
              {!errorMsg && undoDelete && (
                <div className={styles.floatingToastProgress} aria-hidden="true" />
              )}
            </div>
          </div>
        )}

        {missingKey && workspace ? (
          <WorkspaceKeyUnlockBanner
            workspace={workspace}
            myDeviceName={myDeviceName}
            recoveryDraft={recoveryDraft}
            setRecoveryDraft={setRecoveryDraft}
            unlockingKey={unlockingKey}
            onUnlockWithLink={handleUnlockWithLink}
            onUnlocked={async (source) => {
              if (source === 'device') {
                setNeedsPasswordSync(true);
              } else if (source === 'reset') {
                setNeedsPasswordSync(false);
                decryptedCacheRef.current.clear();
                setItems([]);
                setDropLinks([]);
                setShareItemTarget(null);
                void clearWorkspacePreviewCache(workspace.id);
              }
              await loadWorkspace();
            }}
            setErrorMsg={setErrorMsg}
            setInfoMsg={setInfoMsg}
          />
        ) : workspace ? (
          <WorkspaceKeySetupAndApproveBanners
            workspace={workspace}
            needsPasswordSync={needsPasswordSync}
            onDismissPasswordSync={() => setNeedsPasswordSync(false)}
            setErrorMsg={setErrorMsg}
            setInfoMsg={setInfoMsg}
          />
        ) : null}

        <div
          ref={streamRef}
          className={styles.messageStream}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedBubbleId(null);
            }
          }}
        >
          {filter !== 'all' ? <WorkspaceCategoryView /> : <WorkspaceStream />}
        </div>

        {(filter === 'all' ||
          filter === 'text' ||
          filter === 'link' ||
          filter === 'file' ||
          filter === 'media' ||
          uploadStatus !== null) && <WorkspaceComposer />}
      </main>

      <WorkspaceRailPanel />

      {settingsModalOpen && (
        <SettingsModal
          opened={settingsModalOpen}
          onClose={() => setSettingsModalOpen(false)}
          userEmail={userEmail}
          workspacePlan={workspace?.plan}
          storageSummary={storageSummary}
          externalLinkPreviews={externalLinkPreviews}
          onToggleExternalLinkPreviews={handleToggleExternalLinkPreviews}
          itemsCount={summaryItems.length}
          exportingZip={exportingZip}
          onExportZip={() => {
            setSettingsModalOpen(false);
            setExportZipOpen(true);
          }}
          onOpenClearFeed={() => setClearFeedOpen(true)}
          onOpenDeleteAccount={() => setDeleteAccountOpen(true)}
        />
      )}

      {securityModalOpen && (
        <SecurityModal
          opened={securityModalOpen}
          onClose={() => setSecurityModalOpen(false)}
          workspaceId={workspace?.id}
          pairUrl={pairUrl}
          recoveryCopied={recoveryCopied}
          recoveryBackedUp={recoveryBackedUp}
          onCopyRecoveryLink={commonMenuProps.onCopyRecoveryLink}
        />
      )}

      {feedbackOpen && (
        <FeedbackModal
          opened={feedbackOpen}
          submitting={feedbackSubmitting}
          onClose={() => setFeedbackOpen(false)}
          onSubmit={(cat, msg, files) => handleSubmitFeedback(cat, msg, files)}
        />
      )}

      {clearFeedOpen && (
        <ClearFeedModal
          opened={clearFeedOpen}
          itemCount={items.length}
          clearing={clearingFeed}
          onClose={() => setClearFeedOpen(false)}
          onConfirm={() => void handleClearFeed()}
        />
      )}

      {exportZipOpen && (
        <ExportZipModal
          opened={exportZipOpen}
          items={items}
          exporting={exportingZip}
          isPro={workspace?.plan === 'pro'}
          onRequirePro={() => {
            setExportZipOpen(false);
            openProUpgrade({ reason: 'heic_convert' });
          }}
          onClose={() => setExportZipOpen(false)}
          onExport={(selectedItems, options) =>
            latestActionsRef.current.handleExportZip(selectedItems, options)
          }
        />
      )}

      {deleteAccountOpen && (
        <DeleteAccountModal
          opened={deleteAccountOpen}
          deleting={deletingAccount}
          onClose={() => setDeleteAccountOpen(false)}
          onConfirm={() => void handleDeleteAccount()}
        />
      )}

      {upgradeModalOpen && (
        <ProUpgradeModal
          opened={upgradeModalOpen}
          context={upgradeContext}
          onClose={() => {
            setUpgradeModalOpen(false);
            setUpgradeContext(null);
          }}
          onContinue={(interval) => void handleStartCheckout(interval)}
        />
      )}

      {(shareItemTarget || shareAlbumTarget) && (
        <CreateDropLinkModal
          opened={Boolean(shareItemTarget || shareAlbumTarget)}
          plan={workspace?.plan === 'pro' ? 'pro' : 'free'}
          item={shareItemTarget}
          albumItems={shareAlbumTarget}
          activeDropLinks={activeShareItemDropLinks}
          allActiveDropLinks={dropLinks}
          cryptoKey={cryptoKey}
          hkdfKey={hkdfKey}
          onClose={() => {
            setShareItemTarget(null);
            setShareAlbumTarget(null);
          }}
          onCreated={(dropLink) => {
            setDropLinks((curr) => [dropLink, ...curr.filter((d) => d.id !== dropLink.id)]);
            if (shareAlbumTarget) {
              setSelectedIds([]);
            }
            notifyPeers();
          }}
          onUpdated={(dropLink) => {
            setDropLinks((curr) =>
              curr.map((d) => (d.id === dropLink.id ? dropLink : d))
            );
            notifyPeers();
          }}
          onRevoke={onRevokeDropLink}
          onRequirePro={(proReason) => {
            const singleItem = shareItemTarget;
            const album = shareAlbumTarget;
            setShareItemTarget(null);
            setShareAlbumTarget(null);
            openProUpgrade({
              reason: 'drop_link',
              ...(proReason ? { proReason } : {}),
              ...(album
                ? { itemCount: album.length }
                : singleItem
                  ? { fileName: singleItem.meta.fileName || singleItem.meta.title }
                  : {}),
            });
          }}
        />
      )}

      <WorkspacePreviewModal
        previewItem={previewItem}
        previewText={previewText}
        previewLoading={previewLoading}
        previewUpgrading={previewUpgrading}
        previewUrls={previewUrls}
        previewableCount={previewableItems.length}
        previewIndex={previewIndex}
        senderLabel={
          (previewItem
            ? deviceOptionMap.get(previewItem.meta.senderDeviceId ?? '')?.label ||
              previewItem.meta.senderLabel
            : undefined) || 'This device'
        }
        senderDotColor={
          (previewItem
            ? deviceOptionMap.get(previewItem.meta.senderDeviceId ?? '')?.dotColor
            : undefined) || '#5eead4'
        }
        copiedImageId={copiedImageId}
        downloadingId={downloadingId}
        convertingId={convertingId}
        externalLinkPreviews={externalLinkPreviews}
        onClose={() => {
          setPreviewItem(null);
          setPreviewText(null);
        }}
        onStep={stepPreview}
        onCopyImage={(item) => void handleCopyImage(item)}
        onDownload={(item) => void handleDownload(item)}
        folderName={
          folderSync.supported &&
          workspaceLimits.plan === 'pro' &&
          folderSync.config?.permission === 'granted'
            ? folderSync.config.folderName
            : null
        }
        onSaveToFolder={(item) => void folderSync.saveItemToFolder(item)}
        onDownloadAsJpg={(item) => {
          if (workspace?.plan !== 'pro') {
            setPreviewItem(null);
            setPreviewText(null);
          }
          void handleDownloadAsJpg(item);
        }}
        onShare={(item) => {
          if (workspace?.plan !== 'pro') {
            setPreviewItem(null);
            setPreviewText(null);
          }
          handleShareItem(item);
        }}
        onRetryStream={(item) => void retryVideoStream(item)}
      />

      {editingItem && (
        <EditItemModal
          opened={Boolean(editingItem)}
          initialText={editingItem.bodyText ?? ''}
          saving={savingEdit}
          onClose={() => setEditingItem(null)}
          onSave={(draft) => void handleSaveEdit(draft)}
        />
      )}
      </div>
    </WorkspaceStoreProvider>
  );
}
