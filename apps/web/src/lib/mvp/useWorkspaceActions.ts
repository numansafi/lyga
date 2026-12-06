'use client';

import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type FormEvent,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { DropLinkSummary, FeedItemRecord, WorkspaceRecord } from '@/lib/mvp/constants';
import {
  buildItemFieldAad,
  classifyTextKind,
  encryptString,
  importWorkspaceKey,
  type DecryptedItemMeta,
} from '@/lib/mvp/crypto';
import { pruneDropLinksForItems } from '@/lib/mvp/drop-client';
import { downloadV2Streamed } from '@/lib/mvp/multipart-client';
import { toJpegFileName, type DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import type { ExportZipOptions } from '@/lib/mvp/workspace-blobs';
import type { WorkspaceBroadcastInput } from '@/lib/mvp/workspace-realtime';
import type { WorkspaceDeviceSummary } from '@/lib/mvp/useWorkspaceSync';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { clearFolderSyncStorage } from '@/lib/mvp/folder-sync-store';
import {
  clearSharedDeviceSessionState,
  deleteLocalDropKey,
  deleteWorkspaceKey,
  saveWorkspaceKey,
} from '@/lib/mvp/key-store';
import {
  clearWorkspacePreviewCache,
  deleteCachedPreviewBlob,
} from '@/lib/mvp/preview-blob-cache';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

const UNDO_DELETE_MS = 3000;

function cleanupDeletedItemsSideEffects(
  targets: readonly DecryptedFeedItem[],
  deletedIds: ReadonlySet<string>,
  removedDropLinks: readonly DropLinkSummary[]
): void {
  for (const item of targets) {
    if (item.raw.blob_key) {
      void deleteCachedPreviewBlob(item.raw.blob_key);
    }
  }
  for (const dl of removedDropLinks) {
    if (isDropLinkFullyRemoved(dl, deletedIds)) {
      void deleteLocalDropKey(dl.token).catch(() => undefined);
    }
  }
}

function isDropLinkFullyRemoved(dl: DropLinkSummary, deletedIds: ReadonlySet<string>): boolean {
  if (dl.itemId) return deletedIds.has(dl.itemId);
  const ids = dl.itemIds ?? [];
  return ids.length === 0 || ids.every((id) => deletedIds.has(id));
}

function restorePrunedDropLinks(
  curr: readonly DropLinkSummary[],
  removedDropLinks: readonly DropLinkSummary[]
): DropLinkSummary[] {
  const restoredById = new Map(removedDropLinks.map((d) => [d.id, d]));
  const updated = curr.map((d) => restoredById.get(d.id) ?? d);
  const existingIds = new Set(updated.map((d) => d.id));
  const missing = removedDropLinks.filter((d) => !existingIds.has(d.id));
  return missing.length > 0 ? [...missing, ...updated] : updated;
}

interface UseWorkspaceActionsArgs {
  router: AppRouterInstance;
  workspace: WorkspaceRecord | null;
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  items: DecryptedFeedItem[];
  setItems: Dispatch<SetStateAction<DecryptedFeedItem[]>>;
  devices: WorkspaceDeviceSummary[];
  setDevices: Dispatch<SetStateAction<WorkspaceDeviceSummary[]>>;
  deviceCount: number;
  setDeviceCount: Dispatch<SetStateAction<number>>;
  deviceFilter: string;
  setDeviceFilter: Dispatch<SetStateAction<string>>;
  setUsedBytes: Dispatch<SetStateAction<number>>;
  selectedIds: string[];
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  setPinnedIds: Dispatch<SetStateAction<string[]>>;
  editingItem: DecryptedFeedItem | null;
  setEditingItem: Dispatch<SetStateAction<DecryptedFeedItem | null>>;
  setSavingEdit: Dispatch<SetStateAction<boolean>>;
  exportingZip: boolean;
  setExportingZip: Dispatch<SetStateAction<boolean>>;
  setAccountMenuOpen: Dispatch<SetStateAction<boolean>>;
  setClearingFeed: Dispatch<SetStateAction<boolean>>;
  setClearFeedOpen: Dispatch<SetStateAction<boolean>>;
  setFeedbackSubmitting: Dispatch<SetStateAction<boolean>>;
  setDeletingAccount: Dispatch<SetStateAction<boolean>>;
  setDownloadingId: Dispatch<SetStateAction<string | null>>;
  setConvertingId?: Dispatch<SetStateAction<string | null>>;
  setCopiedImageId: Dispatch<SetStateAction<string | null>>;
  recoveryDraft: string;
  setRecoveryDraft: Dispatch<SetStateAction<string>>;
  setUnlockingKey: Dispatch<SetStateAction<boolean>>;
  setMissingKey: Dispatch<SetStateAction<boolean>>;
  setNeedsPasswordSync?: Dispatch<SetStateAction<boolean>>;
  setUndoDelete: Dispatch<SetStateAction<{ id: string; label: string } | null>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  setInfoMsg: Dispatch<SetStateAction<string | null>>;
  setPreviewUrls: Dispatch<SetStateAction<Record<string, string>>>;
  previewUrlsRef: MutableRefObject<Record<string, string>>;
  decryptedCacheRef: MutableRefObject<Map<string, DecryptedFeedItem>>;
  pendingDeleteRef: MutableRefObject<{
    id: string;
    item: DecryptedFeedItem;
    timer: number;
    removedDropLinks?: DropLinkSummary[];
  } | null>;
  inFlightDeleteIdsRef?: MutableRefObject<Set<string>>;
  dropLinks?: DropLinkSummary[];
  setDropLinks?: Dispatch<SetStateAction<DropLinkSummary[]>>;
  fetchDecryptedPlainBlob: (item: DecryptedFeedItem) => Promise<Blob | null>;
  getDecryptedBlobUrl: (item: DecryptedFeedItem) => Promise<string | null>;
  loadWorkspace: () => Promise<void>;
  notifyPeers?: (event?: WorkspaceBroadcastInput) => void;
  markLocalMutation?: () => void;
  onRequirePro?: (reason: 'heic_convert') => void;
}

export function useWorkspaceActions({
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
  dropLinks = [],
  setDropLinks,
  fetchDecryptedPlainBlob,
  getDecryptedBlobUrl,
  loadWorkspace,
  notifyPeers,
  markLocalMutation,
  onRequirePro,
}: UseWorkspaceActionsArgs) {
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);
  const handleStartCheckout = async (interval: 'monthly' | 'yearly' = 'yearly') => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interval }),
      });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error ?? 'Unable to start Stripe checkout.');
        return;
      }
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Unable to start Stripe checkout.');
    }
  };

  const handleManageBilling = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/billing/portal', { method: 'POST' });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error ?? 'Unable to open billing portal.');
        return;
      }
      window.location.assign(data.url);
    } catch {
      setErrorMsg('Unable to open billing portal.');
    }
  };

  const handleExportZip = async (
    targetItems: DecryptedFeedItem[] = items,
    options?: ExportZipOptions
  ): Promise<boolean> => {
    if (!cryptoKey || targetItems.length === 0 || exportingZip) return false;
    const convertHeicToJpg = Boolean(options?.convertHeicToJpg && workspace?.plan === 'pro');
    setAccountMenuOpen(false);
    setExportingZip(true);
    setErrorMsg(null);
    try {
      const { exportItemsToZip } = await import('@/lib/mvp/workspace-blobs');
      const result = await exportItemsToZip(cryptoKey, targetItems, hkdfKey, { convertHeicToJpg });
      if (!result.ok) {
        setErrorMsg(result.error);
        return false;
      }
      return true;
    } catch {
      setErrorMsg('Failed to export workspace ZIP.');
      return false;
    } finally {
      setExportingZip(false);
    }
  };

  const handleClearFeed = async () => {
    setClearingFeed(true);
    setErrorMsg(null);
    try {
      const res = await workspaceFetch('/api/mvp/items?all=true', { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg('Unable to clear feed.');
        return;
      }
      if (pendingDeleteRef.current) {
        window.clearTimeout(pendingDeleteRef.current.timer);
        pendingDeleteRef.current = null;
        setUndoDelete(null);
      }
      for (const url of Object.values(previewUrlsRef.current)) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      }
      previewUrlsRef.current = {};
      decryptedCacheRef.current.clear();
      void clearWorkspacePreviewCache(workspace?.id);
      markLocalMutation?.();
      setPreviewUrls({});
      setItems([]);
      setUsedBytes(0);
      setSelectedIds([]);
      setPinnedIds([]);
      for (const dl of dropLinks) {
        void deleteLocalDropKey(dl.token).catch(() => undefined);
      }
      setDropLinks?.([]);
      setClearFeedOpen(false);
      notifyPeers?.();
    } catch {
      setErrorMsg('Unable to clear feed.');
    } finally {
      setClearingFeed(false);
    }
  };

  const handleSubmitFeedback = async (
    category: 'bug' | 'idea' | 'other',
    rawMessage: string,
    files: File[] = []
  ): Promise<boolean> => {
    const trimmed = rawMessage.trim();
    if (!trimmed && files.length === 0) return false;
    setFeedbackSubmitting(true);
    setErrorMsg(null);
    try {
      let res: Response;
      if (files.length > 0) {
        const formData = new FormData();
        formData.set('category', category);
        formData.set('message', trimmed);
        for (const file of files) {
          formData.append('files', file);
        }
        res = await workspaceFetch('/api/mvp/feedback', {
          method: 'POST',
          body: formData,
        });
      } else {
        res = await workspaceFetch('/api/mvp/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category, message: trimmed }),
        });
      }
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(payload?.error || 'Unable to send feedback.');
        return false;
      }
      return true;
    } catch {
      setErrorMsg('Unable to send feedback.');
      return false;
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setErrorMsg(null);
    try {
      const res = await workspaceFetch('/api/mvp/workspace', { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg('Unable to delete account.');
        return;
      }
      if (workspace?.id) {
        await deleteWorkspaceKey(workspace.id);
        await clearWorkspacePreviewCache(workspace.id).catch(() => undefined);
        await clearFolderSyncStorage(workspace.id).catch(() => undefined);
      }
      for (const dl of dropLinks) {
        await deleteLocalDropKey(dl.token).catch(() => undefined);
      }
      setDropLinks?.([]);
      await clearSharedDeviceSessionState().catch(() => undefined);
      await getSupabaseBrowser()?.auth.signOut().catch(() => undefined);
      router.replace('/login');
    } catch {
      setErrorMsg('Unable to delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleDownload = async (item: DecryptedFeedItem) => {
    if (!cryptoKey || !item.raw.blob_key) return;
    setDownloadingId(item.raw.id);
    setErrorMsg(null);
    try {
      if (item.meta.formatVersion !== 2 || !hkdfKey) {
        setErrorMsg('Failed to decrypt downloaded file.');
        return;
      }
      const totalChunks = item.meta.totalChunks ?? item.raw.chunk_count;
      const streamed = await downloadV2Streamed(hkdfKey, item, {
        saveToDisk: totalChunks > 1,
      });
      if (streamed.streamedToDisk) {
        return;
      }
      const plainBlob = streamed.blob;
      const objectUrl = URL.createObjectURL(plainBlob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = item.meta.fileName || 'lyga-download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMsg('Failed to decrypt downloaded file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAsJpg = async (item: DecryptedFeedItem) => {
    if (!cryptoKey || !item.raw.blob_key) return;
    if (workspace?.plan !== 'pro') {
      onRequirePro?.('heic_convert');
      return;
    }
    const setBusy = setConvertingId ?? setDownloadingId;
    setBusy(item.raw.id);
    setErrorMsg(null);
    try {
      let jpgBlob: Blob | null = null;
      const cachedPreviewUrl = previewUrlsRef.current[item.raw.id];
      if (cachedPreviewUrl?.startsWith('blob:')) {
        try {
          const cachedRes = await fetch(cachedPreviewUrl);
          const candidate = await cachedRes.blob();
          if (candidate.type === 'image/jpeg' && candidate.size > 0) {
            jpgBlob = candidate;
          }
        } catch {
          // Ignore stale preview URL and fall back to fresh decrypt + convert
        }
      }

      if (!jpgBlob) {
        const plainBlob = await fetchDecryptedPlainBlob(item);
        if (!plainBlob) {
          setErrorMsg('Failed to decrypt downloaded file.');
          return;
        }
        const { convertHeicBlobToJpeg } = await import('@/lib/mvp/workspace-blobs');
        jpgBlob = await convertHeicBlobToJpeg(plainBlob);
      }

      const objectUrl = URL.createObjectURL(jpgBlob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = toJpegFileName(item.meta.fileName || item.meta.title);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMsg('Could not convert this HEIC photo to JPG. Try saving the original file.');
    } finally {
      setBusy(null);
    }
  };

  const handleCopyImage = async (item: DecryptedFeedItem) => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      setErrorMsg('Clipboard image copy is not supported in this browser — use Save instead.');
      return;
    }
    try {
      const pngBlobPromise = (async () => {
        const url = await getDecryptedBlobUrl(item);
        if (!url) throw new Error('Image unavailable');
        const img = new Image();
        img.src = url;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image load error'));
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.drawImage(img, 0, 0);
        const pngBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
        if (!pngBlob) throw new Error('Clipboard image not supported');
        return pngBlob;
      })();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlobPromise })]);
      setCopiedImageId(item.raw.id);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedImageId(null), 1400);
    } catch {
      setErrorMsg('Clipboard image copy is not supported in this browser — use Save instead.');
    }
  };

  const handleSaveEdit = async (draftText: string) => {
    if (!cryptoKey || !editingItem) return;
    const text = draftText.trim();
    if (!text) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const kind = classifyTextKind(text);
      const nextMeta: DecryptedItemMeta = {
        ...editingItem.meta,
        title: text.split('\n')[0].slice(0, 80),
      };
      const [encryptedMeta, encryptedBody] = await Promise.all([
        encryptString(
          cryptoKey,
          JSON.stringify(nextMeta),
          buildItemFieldAad(editingItem.raw.workspace_id, 'meta')
        ),
        encryptString(
          cryptoKey,
          text,
          buildItemFieldAad(editingItem.raw.workspace_id, 'body')
        ),
      ]);
      const res = await workspaceFetch('/api/mvp/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingItem.raw.id,
          kind,
          encryptedMeta,
          encryptedBody,
        }),
      });
      if (!res.ok) {
        setErrorMsg('Unable to save changes.');
        return;
      }
      const payload = (await res.json()) as { item?: FeedItemRecord };
      const updatedRaw = payload.item ?? {
        ...editingItem.raw,
        kind,
        encrypted_meta: encryptedMeta,
        encrypted_body: encryptedBody,
      };
      const updatedDecrypted: DecryptedFeedItem = {
        raw: updatedRaw,
        meta: nextMeta,
        bodyText: text,
      };
      decryptedCacheRef.current.set(updatedRaw.id, updatedDecrypted);
      markLocalMutation?.();
      setItems((curr) => curr.map((it) => (it.raw.id === updatedRaw.id ? updatedDecrypted : it)));
      setEditingItem(null);
      notifyPeers?.({ op: 'upsert', item: updatedRaw });
    } catch {
      setErrorMsg('Unable to save changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleSelect = useCallback(
    (id: string) => {
      setSelectedIds((curr) => (curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id]));
    },
    [setSelectedIds]
  );

  const performServerDelete = async (
    id: string,
    target?: DecryptedFeedItem,
    removedDropLinks: DropLinkSummary[] = [],
    options?: { keepalive?: boolean }
  ) => {
    let errorMessage = 'Unable to delete item.';
    inFlightDeleteIdsRef?.current.add(id);
    try {
      const res = await workspaceFetch(`/api/mvp/items?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        ...(options?.keepalive ? { keepalive: true } : {}),
      });
      const deletedSet = new Set([id]);
      if (res.status === 404) {
        markLocalMutation?.();
        cleanupDeletedItemsSideEffects(target ? [target] : [], deletedSet, removedDropLinks);
        notifyPeers?.({ op: 'delete', ids: [id] });
        return;
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        if (err?.error) errorMessage = err.error;
        throw new Error(errorMessage);
      }
      markLocalMutation?.();
      cleanupDeletedItemsSideEffects(target ? [target] : [], deletedSet, removedDropLinks);
      notifyPeers?.({ op: 'delete', ids: [id] });
    } catch {
      if (target) {
        setItems((curr) =>
          curr.some((it) => it.raw.id === id)
            ? curr
            : [...curr, target].sort((a, b) => b.raw.created_at.localeCompare(a.raw.created_at))
        );
        if (target.raw.size_bytes) {
          setUsedBytes((curr) => curr + Number(target.raw.size_bytes || 0));
        }
      }
      if (removedDropLinks.length > 0) {
        setDropLinks?.((curr) => restorePrunedDropLinks(curr, removedDropLinks));
      }
      setErrorMsg(errorMessage);
    } finally {
      inFlightDeleteIdsRef?.current.delete(id);
    }
  };

  const deleteItemsByIds = async (rawIds: string[]) => {
    if (rawIds.length === 0) return;
    setErrorMsg(null);
    const targets = Array.from(new Set(rawIds));
    const targetSet = new Set(targets);
    setSelectedIds((curr) => curr.filter((id) => !targetSet.has(id)));
    markLocalMutation?.();
    const targetItems = items.filter((it) => targetSet.has(it.raw.id));
    const removedDropLinks = dropLinks.filter((dl) =>
      dl.itemId ? targetSet.has(dl.itemId) : (dl.itemIds ?? []).some((id) => targetSet.has(id))
    );
    setItems((curr) => curr.filter((it) => !targetSet.has(it.raw.id)));
    if (removedDropLinks.length > 0) {
      setDropLinks?.((curr) => pruneDropLinksForItems(curr, targetSet));
    }
    const removedBytes = targetItems.reduce((sum, it) => sum + Number(it.raw.size_bytes || 0), 0);
    if (removedBytes > 0) {
      setUsedBytes((curr) => Math.max(0, curr - removedBytes));
    }
    const revokedIds: string[] = [];
    for (const id of targets) {
      decryptedCacheRef.current.delete(id);
      const cachedUrl = previewUrlsRef.current[id];
      if (cachedUrl) {
        if (cachedUrl.startsWith('blob:')) URL.revokeObjectURL(cachedUrl);
        delete previewUrlsRef.current[id];
        revokedIds.push(id);
      }
    }
    if (revokedIds.length > 0) {
      setPreviewUrls((curr) => {
        const next = { ...curr };
        for (const id of revokedIds) delete next[id];
        return next;
      });
    }
    for (const id of targets) inFlightDeleteIdsRef?.current.add(id);
    try {
      const res = await workspaceFetch('/api/mvp/items', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targets }),
      });
      if (!res.ok) {
        throw new Error('Unable to delete selected items.');
      }
      markLocalMutation?.();
      cleanupDeletedItemsSideEffects(targetItems, targetSet, removedDropLinks);
      notifyPeers?.({ op: 'delete', ids: targets });
    } catch {
      setItems((curr) => {
        const existing = new Set(curr.map((it) => it.raw.id));
        const restored = targetItems.filter((it) => !existing.has(it.raw.id));
        return restored.length > 0
          ? [...curr, ...restored].sort((a, b) => b.raw.created_at.localeCompare(a.raw.created_at))
          : curr;
      });
      if (removedDropLinks.length > 0) {
        setDropLinks?.((curr) => restorePrunedDropLinks(curr, removedDropLinks));
      }
      if (removedBytes > 0) {
        setUsedBytes((curr) => curr + removedBytes);
      }
      setErrorMsg('Unable to delete selected items.');
    } finally {
      for (const id of targets) inFlightDeleteIdsRef?.current.delete(id);
    }
  };

  const handleBulkDelete = async () => {
    await deleteItemsByIds(selectedIds);
  };

  const handleClearCategory = async (category: 'media' | 'file' | 'link' | 'text') => {
    const matchingIds = items
      .filter((it) => {
        if (category === 'media') return it.raw.kind === 'media';
        if (category === 'file') return it.raw.kind === 'file';
        if (category === 'link') return it.raw.kind === 'link';
        return it.raw.kind !== 'media' && it.raw.kind !== 'file' && it.raw.kind !== 'link';
      })
      .map((it) => it.raw.id);
    await deleteItemsByIds(matchingIds);
  };

  const handleBulkDownload = async () => {
    const fileItems = items.filter(
      (it) => selectedIds.includes(it.raw.id) && (it.raw.kind === 'media' || it.raw.kind === 'file')
    );
    for (const it of fileItems) {
      await handleDownload(it);
    }
    setSelectedIds([]);
  };

  const handleBulkExportZip = async () => {
    const selectedSet = new Set(selectedIds);
    const targetItems = items.filter((it) => selectedSet.has(it.raw.id));
    if (targetItems.length === 0) return;
    const ok = await handleExportZip(targetItems);
    if (ok) {
      setSelectedIds([]);
    }
  };

  const performServerDeleteRef = useRef(performServerDelete);
  performServerDeleteRef.current = performServerDelete;

  const flushPendingDelete = useCallback(
    (options?: { keepalive?: boolean }) => {
      const pending = pendingDeleteRef.current;
      if (!pending) return;
      window.clearTimeout(pending.timer);
      pendingDeleteRef.current = null;
      setUndoDelete(null);
      void performServerDeleteRef.current(
        pending.id,
        pending.item,
        pending.removedDropLinks,
        options
      );
    },
    [pendingDeleteRef, setUndoDelete]
  );

  const handleDelete = (id: string) => {
    const target = items.find((it) => it.raw.id === id);
    if (!target) return;
    setErrorMsg(null);

    if (pendingDeleteRef.current) {
      flushPendingDelete();
    }

    const removedDropLinks = dropLinks.filter(
      (dl) => dl.itemId === id || (dl.itemIds?.includes(id) ?? false)
    );
    markLocalMutation?.();
    setItems((curr) => curr.filter((it) => it.raw.id !== id));
    if (removedDropLinks.length > 0) {
      setDropLinks?.((curr) => pruneDropLinksForItems(curr, [id]));
    }
    if (target.raw.size_bytes) {
      setUsedBytes((curr) => Math.max(0, curr - Number(target.raw.size_bytes || 0)));
    }
    const cachedBlobUrl = previewUrlsRef.current[id];
    if (cachedBlobUrl) {
      if (cachedBlobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(cachedBlobUrl);
      }
      delete previewUrlsRef.current[id];
      setPreviewUrls((curr) => {
        const next = { ...curr };
        delete next[id];
        return next;
      });
    }

    const label = target.meta.fileName || target.meta.title || 'Item';
    const timer = window.setTimeout(() => {
      if (pendingDeleteRef.current?.id === id) {
        pendingDeleteRef.current = null;
        setUndoDelete(null);
      }
      void performServerDelete(id, target, removedDropLinks);
    }, UNDO_DELETE_MS);

    pendingDeleteRef.current = { id, item: target, timer, removedDropLinks };
    setUndoDelete({ id, label });
  };

  const handleUndoDelete = () => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setUndoDelete(null);
    setItems((curr) =>
      curr.some((it) => it.raw.id === pending.id)
        ? curr
        : [...curr, pending.item].sort((a, b) => b.raw.created_at.localeCompare(a.raw.created_at))
    );
    if (pending.removedDropLinks && pending.removedDropLinks.length > 0) {
      const restoredLinks = pending.removedDropLinks;
      setDropLinks?.((curr) => restorePrunedDropLinks(curr, restoredLinks));
    }
    if (pending.item.raw.size_bytes) {
      setUsedBytes((curr) => curr + Number(pending.item.raw.size_bytes || 0));
    }
  };

  const handleUnlockWithLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    const raw = recoveryDraft.trim();
    if (!raw) return;
    setUnlockingKey(true);
    setErrorMsg(null);
    try {
      let candidate = raw;
      if (raw.includes('#')) {
        const hash = raw.split('#')[1] ?? '';
        const hashParams = new URLSearchParams(hash);
        candidate = hashParams.get('wmk') ?? hashParams.get('k') ?? raw;
      }
      await importWorkspaceKey(candidate);
      await saveWorkspaceKey(workspace.id, candidate);
      setRecoveryDraft('');
      setMissingKey(false);
      setNeedsPasswordSync?.(true);
      setInfoMsg('Workspace unlocked.');
      await loadWorkspace();
    } catch {
      setErrorMsg(
        'Invalid recovery link or key. Copy the full backup recovery link from a paired device.'
      );
    } finally {
      setUnlockingKey(false);
    }
  };

  const handleRemoveDevice = async (targetDeviceId: string) => {
    setErrorMsg(null);
    const prevDevices = devices;
    const prevCount = deviceCount;
    const nextDevices = prevDevices.filter((d) => d.id !== targetDeviceId);

    setDevices(nextDevices);
    setDeviceCount(nextDevices.length);
    if (deviceFilter === targetDeviceId) {
      setDeviceFilter('all');
    }

    try {
      const res = await workspaceFetch(`/api/mvp/devices?id=${encodeURIComponent(targetDeviceId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setDevices(prevDevices);
        setDeviceCount(prevCount);
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to remove device.');
      }
    } catch {
      setDevices(prevDevices);
      setDeviceCount(prevCount);
      setErrorMsg('Unable to remove device.');
    }
  };

  const handleRevokeDropLink = async (dropLinkId: string) => {
    setErrorMsg(null);
    const target = dropLinks.find((d) => d.id === dropLinkId);
    try {
      const res = await workspaceFetch(`/api/mvp/drop-links/${encodeURIComponent(dropLinkId)}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 404) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to revoke drop link.');
        return;
      }
      setDropLinks?.((curr) => curr.filter((d) => d.id !== dropLinkId));
      if (target) {
        await deleteLocalDropKey(target.token).catch(() => undefined);
      }
      notifyPeers?.();
    } catch {
      setErrorMsg('Unable to revoke drop link.');
    }
  };

  return {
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
  };
}
