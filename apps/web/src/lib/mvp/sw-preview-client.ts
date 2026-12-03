'use client';

import { MULTIPART_PART_PLAIN_BYTES } from '@/lib/mvp/constants';
import { deriveFileKey } from '@/lib/mvp/crypto';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';

const SW_SCRIPT_PATH = '/sw-preview.js';
const SW_READY_TIMEOUT_MS = 1500;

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
    const timer = setTimeout(() => resolve(false), 1000);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    try {
      worker.postMessage(message, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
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
  const worker = await ensurePreviewServiceWorker();
  if (!worker) return null;

  const fileKey = await deriveFileKey(hkdfKey, item.raw.blob_key);
  const totalChunks =
    item.meta.totalChunks ??
    item.raw.chunk_count ??
    Math.max(1, Math.ceil(item.raw.size_bytes / MULTIPART_PART_PLAIN_BYTES));

  const ok = await postSwMessage(worker, {
    type: 'REGISTER_STREAM',
    itemId: item.raw.id,
    totalPlainBytes: item.meta.sizeBytes ?? item.raw.size_bytes,
    totalChunks,
    mimeType: options.mimeType,
    disposition: options.disposition,
    fileName: options.fileName,
    fileKey,
  });

  return ok
    ? `/sw-preview/${encodeURIComponent(item.raw.id)}${options.query ?? ''}`
    : null;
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
