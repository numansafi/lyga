'use client';

import {
  createContext,
  useContext,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { DropLinkSummary } from '@/lib/mvp/constants';
import type { DecryptedFeedItem, DeviceOption, TabFilter } from '@/lib/mvp/feed-selectors';
import type { WorkspaceAccountMenuProps } from '@/components/mvp/WorkspaceRailPanel';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';
import type { FolderSyncApi } from '@/lib/mvp/useFolderAutoSave';

export interface WorkspaceCategorySlice {
  filter: TabFilter;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  deviceFilter: string;
  setDeviceFilter: (v: string) => void;
  sortBy: 'newest' | 'oldest' | 'largest';
  setSortBy: (v: 'newest' | 'oldest' | 'largest') => void;
  mediaView: 'grid' | 'list';
  setMediaView: (v: 'grid' | 'list') => void;
  categoryGroups: Array<{ label: string; items: DecryptedFeedItem[] }>;
  selectedIds: string[];
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  toggleSelect: (id: string) => void;
  deviceOptions: DeviceOption[];
  deviceOptionMap: Map<string, DeviceOption>;
  deviceId: string | null;
  myDeviceName: string;
  previewUrls: Record<string, string>;
  onRequestThumbnail: (item: DecryptedFeedItem) => void;
  onPrefetchPreview?: (item: DecryptedFeedItem, options?: { immediate?: boolean }) => void;
  onCancelPrefetchPreview?: (itemId: string) => void;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  setPins: (ids: readonly string[], pinned: boolean) => void;
  downloadingId: string | null;
  convertingId: string | null;
  exportingZip: boolean;
  copiedId: string | null;
  onCopyText: (id: string, value: string) => void;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onDownloadAsJpg: (item: DecryptedFeedItem) => void;
  connectedFolderName?: string | null;
  onSaveToFolder?: (item: DecryptedFeedItem) => void;
  onBulkSaveToFolder?: () => void;
  onBulkDownload: () => void;
  onBulkExportZip: () => void;
  onBulkShareAlbum?: () => void;
  onBulkDelete: () => void;
  onClearCategory?: (category: 'media' | 'file' | 'link' | 'text') => Promise<void> | void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  activeDropLinkItemIds: ReadonlySet<string>;
  onShareItem: (item: DecryptedFeedItem) => void;
  onTriggerUpload: () => void;
  uploadDisabled?: boolean;
  externalLinkPreviews: boolean;
}

export interface WorkspaceStreamSlice {
  chronologicalItems: DecryptedFeedItem[];
  deviceId: string | null;
  activeDevices: Array<{ id: string; label: string }>;
  myDeviceName: string;
  deviceOptionMap: Map<string, DeviceOption>;
  peerColorMap: Map<string, string>;
  previewUrls: Record<string, string>;
  onPrefetchPreview?: (item: DecryptedFeedItem, options?: { immediate?: boolean }) => void;
  onCancelPrefetchPreview?: (itemId: string) => void;
  onPrefetchDownloadUrls?: (itemIds: readonly string[]) => void;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  setPins: (ids: readonly string[], pinned: boolean) => void;
  copiedId: string | null;
  onCopyText: (id: string, value: string) => void;
  selectedBubbleId: string | null;
  setSelectedBubbleId: Dispatch<SetStateAction<string | null>>;
  downloadingId: string | null;
  convertingId: string | null;
  onPreview: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  onDownloadAsJpg: (item: DecryptedFeedItem) => void;
  connectedFolderName?: string | null;
  onSaveToFolder?: (item: DecryptedFeedItem) => void;
  onEditItem: (item: DecryptedFeedItem) => void;
  onDeleteItem: (id: string) => void;
  activeDropLinkItemIds: ReadonlySet<string>;
  onShareItem: (item: DecryptedFeedItem) => void;
  isPro: boolean;
  onRequireProExpiry?: (item: DecryptedFeedItem) => void;
  onTriggerUpload?: () => void;
  onTriggerPair?: () => void;
  emptyCta?: { label: string; href?: string; onClick?: () => void };
  showQr?: boolean;
  isDecrypting?: boolean;
  externalLinkPreviews: boolean;
  bottomRef: RefObject<HTMLDivElement | null>;
}

export interface ComposerUploadStatus {
  fileName: string;
  sizeBytes: number;
  stage: 'Preparing' | 'Encrypting' | 'Uploading' | 'Saving';
  pct: number;
}

export interface WorkspaceComposerSlice {
  filter: TabFilter;
  sending: boolean;
  uploadStatus: ComposerUploadStatus | null;
  attachMenuOpen: boolean;
  setAttachMenuOpen: Dispatch<SetStateAction<boolean>>;
  attachMenuWrapRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  mediaInputRef: RefObject<HTMLInputElement | null>;
  cameraInputRef: RefObject<HTMLInputElement | null>;
  docsInputRef: RefObject<HTMLInputElement | null>;
  onSendText: (text: string) => Promise<boolean>;
  onSendFiles: (files: FileList | null) => void;
  onCancelUpload: () => void;
  demoAttachOptions?: readonly {
    id: string;
    label: string;
    kind: 'image' | 'video' | 'file';
    onSelect: () => void;
  }[];
  demoPlaceholder?: string;
}

export interface WorkspaceRailSlice {
  desktopMenuProps: WorkspaceAccountMenuProps;
  usedBytes: number;
  workspaceLimits: {
    plan: 'free' | 'pro';
    maxStorageBytes: number;
    expiryDays: number | null;
  };
  vaultBreakdown: {
    mediaBytes: number;
    mediaCount: number;
    fileBytes: number;
    fileCount: number;
    linkBytes: number;
    linkCount: number;
    noteBytes: number;
    noteCount: number;
  };
  onSelectFilter: (filter: TabFilter) => void;
  onClearCategory?: (category: 'media' | 'file' | 'link' | 'text') => void;
  devices: Array<{ id: string; label: string }>;
  deviceId: string | null;
  deviceOptionMap: Map<string, DeviceOption>;
  myDeviceName: string;
  setMyDeviceName: (name: string) => void;
  setDevices: Dispatch<SetStateAction<Array<{ id: string; label: string }>>>;
  confirmDisconnectId: string | null;
  setConfirmDisconnectId: Dispatch<SetStateAction<string | null>>;
  onRemoveDevice: (id: string) => void;
  showQr: boolean;
  setShowQr: Dispatch<SetStateAction<boolean>>;
  pairUrl: string;
  pairCopied: boolean;
  onCopyPairUrl: () => void;
  qrModalOpen: boolean;
  onCloseQrModal: () => void;
  dropLinks: DropLinkSummary[];
  items: DecryptedFeedItem[];
  onCopyDropLink: (dropLink: DropLinkSummary) => Promise<boolean>;
  onUpdatedDropLink: (dropLink: DropLinkSummary) => void;
  onRevokeDropLink: (dropLinkId: string) => Promise<void>;
  onRequirePro: (context?: UpgradeContext) => void;
  isCompactViewport: boolean;
  mobilePairBtnRef: RefObject<HTMLButtonElement | null>;
  withinPortal?: boolean;
}

const CategoryContext = createContext<WorkspaceCategorySlice | null>(null);
const StreamContext = createContext<WorkspaceStreamSlice | null>(null);
const ComposerContext = createContext<WorkspaceComposerSlice | null>(null);
const RailContext = createContext<WorkspaceRailSlice | null>(null);
const FolderSyncContext = createContext<FolderSyncApi | null>(null);

export function WorkspaceStoreProvider({
  category,
  stream,
  composer,
  rail,
  folderSync,
  children,
}: {
  category: WorkspaceCategorySlice;
  stream: WorkspaceStreamSlice;
  composer: WorkspaceComposerSlice;
  rail: WorkspaceRailSlice;
  folderSync: FolderSyncApi;
  children: ReactNode;
}) {
  return (
    <CategoryContext.Provider value={category}>
      <StreamContext.Provider value={stream}>
        <ComposerContext.Provider value={composer}>
          <RailContext.Provider value={rail}>
            <FolderSyncContext.Provider value={folderSync}>{children}</FolderSyncContext.Provider>
          </RailContext.Provider>
        </ComposerContext.Provider>
      </StreamContext.Provider>
    </CategoryContext.Provider>
  );
}

export function useWorkspaceCategory(): WorkspaceCategorySlice {
  const ctx = useContext(CategoryContext);
  if (!ctx) throw new Error('useWorkspaceCategory must be used inside WorkspaceStoreProvider');
  return ctx;
}

export function useWorkspaceStream(): WorkspaceStreamSlice {
  const ctx = useContext(StreamContext);
  if (!ctx) throw new Error('useWorkspaceStream must be used inside WorkspaceStoreProvider');
  return ctx;
}

export function useWorkspaceComposer(): WorkspaceComposerSlice {
  const ctx = useContext(ComposerContext);
  if (!ctx) throw new Error('useWorkspaceComposer must be used inside WorkspaceStoreProvider');
  return ctx;
}

export function useWorkspaceRail(): WorkspaceRailSlice {
  const ctx = useContext(RailContext);
  if (!ctx) throw new Error('useWorkspaceRail must be used inside WorkspaceStoreProvider');
  return ctx;
}

export function useWorkspaceFolderSync(): FolderSyncApi {
  const ctx = useContext(FolderSyncContext);
  if (!ctx) throw new Error('useWorkspaceFolderSync must be used inside WorkspaceStoreProvider');
  return ctx;
}
