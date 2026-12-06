'use client';

import { useEffect, useState } from 'react';
import type { DropLinkSummary } from '@/lib/mvp/constants';
import { resolveDropLinkSummaryTitle } from '@/lib/mvp/drop-client';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';

/**
 * Resolves decrypted album titles for multi-item Drop Links when keys exist locally.
 * Lives outside `drop-client.ts` so Node `--test` suites can import `drop-client.ts` without React.
 */
export function useResolvedAlbumTitles(
  dropLinks: readonly DropLinkSummary[],
  itemById: ReadonlyMap<string, DecryptedFeedItem>,
  enabled = true
): Map<string, string> {
  const [resolvedTitles, setResolvedTitles] = useState<Map<string, string>>(() => new Map());

  useEffect(() => {
    if (!enabled) return;
    const albums = dropLinks.filter((dl) => (dl.itemCount ?? 1) > 1 || dl.kind === 'album');
    if (albums.length === 0) return;

    let cancelled = false;
    void Promise.all(
      albums.map(async (dl) => [dl.id, await resolveDropLinkSummaryTitle(dl, itemById)] as const)
    ).then((entries) => {
      if (cancelled) return;
      setResolvedTitles((prev) => {
        const next = new Map(prev);
        for (const [id, title] of entries) {
          next.set(id, title);
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [dropLinks, itemById, enabled]);

  return resolvedTitles;
}
