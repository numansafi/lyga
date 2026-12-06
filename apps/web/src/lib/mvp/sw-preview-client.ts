'use client';

import { MULTIPART_PART_PLAIN_BYTES } from './constants.ts';
import { deriveFileKey } from './crypto.ts';
import type { DropLinkMeta } from './drop-crypto.ts';
import type { DecryptedFeedItem } from './feed-selectors.ts';

const SW_SCRIPT_PATH = '/sw-preview.js';
const SW_READY_TIMEOUT_MS = 1500;
const SW_DOWNLOAD_ENDPOINT_RE =
  /^\/api\/(?:mvp\/download-url\?id=[A-Za-z0-9_-]+|drop\/[A-Za-z0-9_-]{16,64}\/download-url(?:\?(?:(?:itemIndex=\d+|purpose=(?:preview|download)|refresh=1|grant=[A-Za-z0-9._-]+)(?:&(?:itemIndex=\d+|purpose=(?:preview|download)|refresh=1|grant=[A-Za-z0-9._-]+))*)?)?)$/;

export function isAllowedSwDownloadEndpoint(endpoint: string): boolean {
  return typeof endpoint === 'string' && SW_DOWNLOAD_ENDPOINT_RE.test(endpoint);
}

async function waitForController(timeoutMs: number): Promise<ServiceWorker | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (navigator.serviceWorker.controller) {
    return navigator.serviceWorker.controller;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (worker: ServiceWorker | null) => {
      if (settled) return;
      settled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      clearTimeout(timer);
      resolve(worker);
    };
    const onControllerChange = () => {
      finish(navigator.serviceWorker.controller);
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    const timer = setTimeout(() => {
      finish(navigator.serviceWorker.controller);
    }, timeoutMs);
  });
}

async function ensurePreviewServiceWorker(): Promise<ServiceWorker | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register(SW_SCRIPT_PATH, { scope: '/' });
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) {
      return navigator.serviceWorker.controller;
    }
    if (registration.active) {
      return await waitForController(SW_READY_TIMEOUT_MS);
    }
    return null;
  } catch {
    return null;
  }
}

async function postSwMessage(worker: ServiceWorker, message: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const closePorts = () => {
      try {
        channel.port1.close();
        channel.port2.close();
      } catch {
        // ignore close errors
      }
    };
    const timer = setTimeout(() => {
      closePorts();
      resolve(false);
    }, 1000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      const ok =
        event.data && typeof event.data === 'object' && 'ok' in event.data
          ? Boolean((event.data as { ok?: unknown }).ok)
          : true;
      closePorts();
      resolve(ok);
    };
    try {
      worker.postMessage(message, [channel.port2]);
    } catch {
      clearTimeout(timer);
      closePorts();
      resolve(false);
    }
  });
}

async function postRegisterStream(params: {
  streamId: string;
  totalPlainBytes: number;
  totalChunks: number;
  mimeType: string;
  disposition: 'inline' | 'attachment';
  fileName?: string;
  fileKey: CryptoKey;
  downloadUrlEndpoint?: string;
  query?: string;
}): Promise<string | null> {
  if (params.downloadUrlEndpoint && !isAllowedSwDownloadEndpoint(params.downloadUrlEndpoint)) {
    return null;
  }
  const worker = await ensurePreviewServiceWorker();
  if (!worker) return null;

  const ok = await postSwMessage(worker, {
    type: 'REGISTER_STREAM',
    itemId: params.streamId,
    totalPlainBytes: params.totalPlainBytes,
    totalChunks: Math.max(1, params.totalChunks),
    mimeType: params.mimeType,
    disposition: params.disposition,
    fileName: params.fileName,
    fileKey: params.fileKey,
    ...(params.downloadUrlEndpoint ? { downloadUrlEndpoint: params.downloadUrlEndpoint } : {}),
  });

  return ok
    ? `/sw-preview/${encodeURIComponent(params.streamId)}${params.query ?? ''}`
    : null;
}

async function registerStreamWithOptions(
  item: DecryptedFeedItem,
  hkdfKey: CryptoKey,
  options: {
    disposition: 'inline' | 'attachment';
    mimeType: string;
    fileName?: string;
    query?: string;
  }
): Promise<string | null> {
  if (item.meta.formatVersion !== 2 || !item.raw.blob_key) return null;

  const fileKey = await deriveFileKey(hkdfKey, item.raw.blob_key);
  const totalChunks =
    item.meta.totalChunks ??
    item.raw.chunk_count ??
    Math.max(1, Math.ceil(item.raw.size_bytes / MULTIPART_PART_PLAIN_BYTES));

  return postRegisterStream({
    streamId: item.raw.id,
    totalPlainBytes: item.meta.sizeBytes ?? item.raw.size_bytes,
    totalChunks,
    mimeType: options.mimeType,
    disposition: options.disposition,
    fileName: options.fileName,
    fileKey,
    query: options.query,
  });
}

export async function registerVideoStream(
  item: DecryptedFeedItem,
  hkdfKey: CryptoKey
): Promise<string | null> {
  return registerStreamWithOptions(item, hkdfKey, {
    disposition: 'inline',
    mimeType: item.meta.mimeType || 'video/mp4',
  });
}

export async function registerV2DownloadStream(
  item: DecryptedFeedItem,
  hkdfKey: CryptoKey
): Promise<string | null> {
  return registerStreamWithOptions(item, hkdfKey, {
    disposition: 'attachment',
    mimeType: item.meta.mimeType || 'application/octet-stream',
    fileName: item.meta.fileName || item.meta.title || 'lyga-download',
    query: '?download=1',
  });
}

async function registerDropStreamWithOptions(
  token: string,
  fileKey: CryptoKey,
  meta: DropLinkMeta,
  totalChunks: number,
  options: {
    streamPrefix: 'drop-preview' | 'drop-dl';
    itemIndex?: number;
    disposition: 'inline' | 'attachment';
    mimeType: string;
    fileName?: string;
    query?: string;
    downloadUrlQuery?: string;
  }
): Promise<string | null> {
  const streamId =
    options.itemIndex !== undefined
      ? `${options.streamPrefix}:${token}:${options.itemIndex}`
      : `${options.streamPrefix}:${token}`;
  return postRegisterStream({
    streamId,
    totalPlainBytes: meta.sizeBytes ?? 0,
    totalChunks,
    mimeType: options.mimeType,
    disposition: options.disposition,
    fileName: options.fileName,
    fileKey,
    downloadUrlEndpoint: `/api/drop/${token}/download-url${options.downloadUrlQuery ?? ''}`,
    query: options.query,
  });
}

export async function registerDropVideoStream(
  token: string,
  fileKey: CryptoKey,
  meta: DropLinkMeta,
  totalChunks: number,
  options?: { itemIndex?: number }
): Promise<string | null> {
  const sp = new URLSearchParams();
  sp.set('purpose', 'preview');
  if (options?.itemIndex !== undefined) {
    sp.set('itemIndex', String(options.itemIndex));
  }
  sp.set('refresh', '1');
  return registerDropStreamWithOptions(token, fileKey, meta, totalChunks, {
    streamPrefix: 'drop-preview',
    itemIndex: options?.itemIndex,
    disposition: 'inline',
    mimeType: meta.mimeType || 'video/mp4',
    downloadUrlQuery: `?${sp.toString()}`,
  });
}

export async function registerDropDownloadStream(
  token: string,
  fileKey: CryptoKey,
  meta: DropLinkMeta,
  totalChunks: number,
  options?: { itemIndex?: number; grant?: string }
): Promise<string | null> {
  const sp = new URLSearchParams();
  if (options?.itemIndex !== undefined) sp.set('itemIndex', String(options.itemIndex));
  sp.set('refresh', '1');
  if (options?.grant) {
    sp.set('grant', options.grant);
  }
  const qs = sp.toString();
  return registerDropStreamWithOptions(token, fileKey, meta, totalChunks, {
    streamPrefix: 'drop-dl',
    itemIndex: options?.itemIndex,
    disposition: 'attachment',
    mimeType: meta.mimeType || 'application/octet-stream',
    fileName: meta.fileName || meta.title || 'lyga-download',
    query: '?download=1',
    downloadUrlQuery: `?${qs}`,
  });
}

export async function unregisterVideoStream(itemId: string): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker.controller;
  if (!worker) return;
  await postSwMessage(worker, { type: 'UNREGISTER_STREAM', itemId });
}

export async function clearVideoStreams(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker.controller;
  if (!worker) return;
  await postSwMessage(worker, { type: 'CLEAR_STREAMS' });
}
