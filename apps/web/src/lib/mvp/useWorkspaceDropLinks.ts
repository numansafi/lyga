'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { PLANS } from '@/lib/pricingplan';
import type { DropLinkSummary } from '@/lib/mvp/constants';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { resolveShareUrlForActiveDropLink } from '@/lib/mvp/drop-client';
import { deleteLocalDropKey } from '@/lib/mvp/key-store';
import { MAX_DROP_ALBUM_ITEMS } from '@/lib/mvp/drop-policy';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';

export interface UseWorkspaceDropLinksParams {
  workspacePlan: string | undefined;
  hkdfKey: CryptoKey | null;
  items: DecryptedFeedItem[];
  openProUpgrade: (ctx: UpgradeContext | null) => void;
  setErrorMsg: (msg: string | null) => void;
  setInfoMsg: (msg: string | null) => void;
  notifyPeers: () => void;
}

export function useWorkspaceDropLinks({
  workspacePlan,
  hkdfKey,
  items,
  openProUpgrade,
  setErrorMsg,
  setInfoMsg,
  notifyPeers,
}: UseWorkspaceDropLinksParams) {
  const [dropLinks, setDropLinks] = useState<DropLinkSummary[]>([]);
  const [shareItemTarget, setShareItemTarget] = useState<DecryptedFeedItem | null>(null);
  const [shareAlbumTarget, setShareAlbumTarget] = useState<DecryptedFeedItem[] | null>(null);

  const dropLinksRef = useRef(dropLinks);
  dropLinksRef.current = dropLinks;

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
      if (workspacePlan !== 'pro' && sizeBytes > PLANS.free.maxFileBytes) {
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
    [openProUpgrade, workspacePlan]
  );

  const handleShareAlbum = useCallback(
    (chosen: DecryptedFeedItem[]) => {
      if (chosen.length === 0) return;
      if (chosen.length === 1) {
        handleShareItem(chosen[0]);
        return;
      }
      if (workspacePlan !== 'pro') {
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
    },
    [handleShareItem, openProUpgrade, setInfoMsg, workspacePlan]
  );

  const handleRevokeDropLink = useCallback(
    async (dropLinkId: string) => {
      setErrorMsg(null);
      const target = dropLinksRef.current.find((d) => d.id === dropLinkId);
      try {
        const res = await workspaceFetch(`/api/mvp/drop-links/${encodeURIComponent(dropLinkId)}`, {
          method: 'DELETE',
        });
        if (!res.ok && res.status !== 404) {
          const err = (await res.json().catch(() => null)) as { error?: string } | null;
          setErrorMsg(err?.error ?? 'Unable to revoke drop link.');
          return;
        }
        setDropLinks((curr) => curr.filter((d) => d.id !== dropLinkId));
        if (target) {
          await deleteLocalDropKey(target.token).catch(() => undefined);
        }
        notifyPeers();
      } catch {
        setErrorMsg('Unable to revoke drop link.');
      }
    },
    [notifyPeers, setErrorMsg]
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
    [hkdfKey, items, setErrorMsg, setInfoMsg]
  );

  return {
    dropLinks,
    setDropLinks,
    shareItemTarget,
    setShareItemTarget,
    shareAlbumTarget,
    setShareAlbumTarget,
    loadDropLinks,
    activeDropLinkItemIds,
    activeShareItemDropLinks,
    handleShareItem,
    handleShareAlbum,
    handleRevokeDropLink,
    onCopyDropLink,
  };
}
