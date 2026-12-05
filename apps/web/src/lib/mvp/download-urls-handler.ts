import { createDownloadUrl } from './blob-store.ts';
import { getItemBlobKeysForDevice } from './workspace-store.ts';
import type { ItemBlobKeysBatchResult } from './adapters/workspace-repository.types.ts';

export const MAX_DOWNLOAD_URL_BATCH_IDS = 50;

export interface BatchDownloadUrlsDeps {
  getBlobKeys?: (
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ) => Promise<ItemBlobKeysBatchResult>;
  signUrl?: (blobKey: string) => Promise<{ url: string; mode: string }>;
}

export interface BatchDownloadUrlsResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export async function handleBatchDownloadUrls(
  workspaceId: string,
  deviceId: string,
  rawBody: unknown,
  deps: BatchDownloadUrlsDeps = {}
): Promise<BatchDownloadUrlsResult> {
  const body = rawBody as { ids?: unknown } | null;
  if (!body || !Array.isArray(body.ids)) {
    return { status: 400, body: { error: 'Item IDs array is required.' } };
  }

  const ids = Array.from(
    new Set(
      body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );
  if (ids.length === 0) {
    return { status: 400, body: { error: 'At least one item ID is required.' } };
  }
  if (ids.length > MAX_DOWNLOAD_URL_BATCH_IDS) {
    return {
      status: 400,
      body: {
        error: `Cannot request more than ${MAX_DOWNLOAD_URL_BATCH_IDS} download URLs at once.`,
      },
    };
  }

  const getBlobKeys = deps.getBlobKeys ?? getItemBlobKeysForDevice;
  const signUrl = deps.signUrl ?? createDownloadUrl;

  const found = await getBlobKeys(workspaceId, deviceId, ids);
  if (!found.ok) {
    return { status: 401, body: { error: 'Unauthorized device.' } };
  }

  const entries = await Promise.all(
    Object.entries(found.blobKeys).map(async ([itemId, blobKey]) => {
      const target = await signUrl(blobKey);
      return [itemId, { downloadUrl: target.url, mode: target.mode }] as const;
    })
  );

  return {
    status: 200,
    body: { urls: Object.fromEntries(entries) },
    headers: { 'Cache-Control': 'private, no-store' },
  };
}
