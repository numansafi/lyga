'use client';

import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { PLANS } from '@/lib/pricingplan';
import {
  MULTIPART_PART_PLAIN_BYTES,
  MULTIPART_THRESHOLD_BYTES,
  type FeedItemRecord,
  type WorkspaceRecord,
} from '@/lib/mvp/constants';
import {
  buildItemFieldAad,
  classifyFileKind,
  classifyTextKind,
  deriveFileKey,
  encryptFileFrameV2,
  encryptString,
  type DecryptedItemMeta,
} from '@/lib/mvp/crypto';
import { uploadFileMultipart } from '@/lib/mvp/multipart-client';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { trackEvent } from '@/lib/analytics';
import { isRasterImageFile, type DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';
import type { WorkspaceBroadcastInput } from '@/lib/mvp/workspace-realtime';

export interface UploadStatusState {
  fileName: string;
  sizeBytes: number;
  stage: 'Preparing' | 'Encrypting' | 'Uploading' | 'Paused' | 'Saving';
  pct: number;
}

const SMALL_FILE_CONCURRENCY = 3;

interface UseWorkspaceComposerActionsArgs {
  workspace: WorkspaceRecord | null;
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  deviceId: string | null;
  myDeviceName: string;
  maxFileBytes: number;
  maxStorageBytes: number;
  usedBytes: number;
  sending: boolean;
  setSending: Dispatch<SetStateAction<boolean>>;
  setUploadStatus: Dispatch<SetStateAction<UploadStatusState | null>>;
  setAttachMenuOpen: Dispatch<SetStateAction<boolean>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  setInfoMsg: Dispatch<SetStateAction<string | null>>;
  setItems: Dispatch<SetStateAction<DecryptedFeedItem[]>>;
  decryptedCacheRef: MutableRefObject<Map<string, DecryptedFeedItem>>;
  loadWorkspace: () => Promise<void>;
  notifyPeers?: (event?: WorkspaceBroadcastInput) => void;
  markLocalMutation?: () => void;
  onSeedLocalPreview?: (item: FeedItemRecord, file: File, meta: DecryptedItemMeta) => void;
  onRequirePro?: (context: UpgradeContext) => void;
}

export function useWorkspaceComposerActions(args: UseWorkspaceComposerActionsArgs) {
  const argsRef = useRef(args);
  argsRef.current = args;

  const uploadCancelledRef = useRef(false);
  const activeUploadXhrsRef = useRef<Set<XMLHttpRequest>>(new Set());
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadingRef = useRef(false);
  const sendingTextRef = useRef(false);

  useEffect(() => {
    if (!args.sending || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!uploadingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [args.sending]);

  const handleSendFiles = useCallback(async (fileList: FileList | null) => {
    const {
      workspace,
      cryptoKey,
      hkdfKey,
      deviceId,
      myDeviceName,
      maxFileBytes,
      maxStorageBytes,
      usedBytes,
      sending,
      setSending,
      setUploadStatus,
      setErrorMsg,
      setInfoMsg,
      setItems,
      decryptedCacheRef,
      loadWorkspace,
      notifyPeers,
      markLocalMutation,
      onSeedLocalPreview,
      onRequirePro,
    } = argsRef.current;
    if (!cryptoKey || !hkdfKey || !fileList || fileList.length === 0 || sending || uploadingRef.current) return;
    setErrorMsg(null);

    let uploadedAny = false;
    let reservedUsedBytes = usedBytes;
    let confirmedUsedBytes = usedBytes;
    let stopped = false;
    uploadCancelledRef.current = false;
    uploadingRef.current = true;
    setSending(true);

    const appendOptimisticItem = (item: FeedItemRecord, itemMeta: DecryptedItemMeta) => {
      const decrypted: DecryptedFeedItem = { raw: item, meta: itemMeta, bodyText: null };
      decryptedCacheRef.current.set(item.id, decrypted);
      setItems((curr) =>
        curr.some((it) => it.raw.id === decrypted.raw.id) ? curr : [decrypted, ...curr]
      );
    };

    const validateAndReserveFile = (file: File): boolean => {
      const isProPlan = workspace?.plan === 'pro';
      if (file.size > maxFileBytes) {
        if (!isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'file_size',
            fileName: file.name,
            fileBytes: file.size,
            maxBytes: maxFileBytes,
          });
        } else {
          setErrorMsg(`${file.name} exceeds the ${PLANS.pro.maxFileLabel} per-file limit.`);
        }
        return false;
      }
      if (reservedUsedBytes + file.size > maxStorageBytes) {
        if (!isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'storage',
            usedBytes: confirmedUsedBytes,
            maxBytes: maxStorageBytes,
            fileName: file.name,
            fileBytes: file.size,
          });
        } else {
          setErrorMsg(`Vault storage limit (${PLANS.pro.maxStorageLabel}) reached.`);
        }
        return false;
      }
      reservedUsedBytes += file.size;
      return true;
    };

    const buildBaseMeta = async (file: File) => {
      const kind = classifyFileKind(file.type, file.name);
      let thumbDataUrl: string | undefined;
      if (kind === 'media' && isRasterImageFile(file.name, file.type)) {
        const { generateImageMicroThumbDataUrl } = await import('@/lib/mvp/workspace-blobs');
        thumbDataUrl = await generateImageMicroThumbDataUrl(file);
      }
      const meta: DecryptedItemMeta = {
        title: file.name,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        senderDeviceId: deviceId ?? undefined,
        senderLabel: myDeviceName,
        ...(thumbDataUrl ? { thumbDataUrl } : {}),
      };
      return { kind, meta };
    };

    const uploadSmallFile = async (
      file: File,
      reportSingleProgress: (stage: UploadStatusState['stage'], pct: number) => void
    ): Promise<boolean> => {
      const isProPlan = workspace?.plan === 'pro';
      reportSingleProgress('Preparing', 5);
      const { kind, meta } = await buildBaseMeta(file);
      const singlePartMeta: DecryptedItemMeta = {
        ...meta,
        formatVersion: 2,
        totalChunks: 1,
      };

      const [prepRes, encryptedMeta, plainBuf] = await Promise.all([
        workspaceFetch('/api/mvp/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sizeBytes: file.size }),
        }),
        encryptString(
          cryptoKey,
          JSON.stringify(singlePartMeta),
          workspace ? buildItemFieldAad(workspace.id, 'meta') : undefined
        ),
        file.arrayBuffer(),
      ]);

      if (!prepRes.ok) {
        if (prepRes.status === 401) return false;
        const err = (await prepRes.json().catch(() => null)) as {
          error?: string;
          code?: string;
        } | null;
        if (err?.code === 'FILE_TOO_LARGE' && !isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'file_size',
            fileName: file.name,
            fileBytes: file.size,
            maxBytes: maxFileBytes,
          });
        } else if (err?.code === 'STORAGE_FULL' && !isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'storage',
            usedBytes: confirmedUsedBytes,
            maxBytes: maxStorageBytes,
            fileName: file.name,
            fileBytes: file.size,
          });
        } else {
          setErrorMsg(err?.error ?? 'Upload limit reached.');
        }
        return false;
      }

      if (stopped || uploadCancelledRef.current) {
        if (uploadCancelledRef.current) setInfoMsg('Upload cancelled.');
        return false;
      }

      const { blobKey, uploadUrl } = (await prepRes.json()) as {
        blobKey: string;
        uploadUrl: string;
      };

      reportSingleProgress('Encrypting', 25);

      const fileKey = await deriveFileKey(hkdfKey, blobKey);
      const frame = await encryptFileFrameV2(fileKey, plainBuf, 0, 1);
      const blob = new Blob([frame as Uint8Array<ArrayBuffer>], {
        type: 'application/octet-stream',
      });
      const chunkCount = 1;

      if (stopped || uploadCancelledRef.current) {
        if (uploadCancelledRef.current) setInfoMsg('Upload cancelled.');
        return false;
      }

      reportSingleProgress('Uploading', 50);

      const putOk = await new Promise<boolean>((resolve) => {
        const xhr = new XMLHttpRequest();
        activeUploadXhrsRef.current.add(xhr);
        const finish = (ok: boolean) => {
          activeUploadXhrsRef.current.delete(xhr);
          resolve(ok);
        };
        xhr.open('PUT', uploadUrl);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const frac = ev.loaded / ev.total;
            reportSingleProgress('Uploading', Math.min(90, 50 + Math.round(frac * 40)));
          }
        };
        xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300);
        xhr.onerror = () => finish(false);
        xhr.onabort = () => finish(false);
        xhr.send(blob);
      });

      if (stopped || uploadCancelledRef.current) {
        if (uploadCancelledRef.current) setInfoMsg('Upload cancelled.');
        return false;
      }
      if (!putOk) {
        setErrorMsg('Failed to upload encrypted file.');
        return false;
      }

      reportSingleProgress('Saving', 92);

      const saveRes = await workspaceFetch('/api/mvp/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          encryptedMeta,
          encryptedBody: null,
          blobKey,
          sizeBytes: file.size,
          chunkCount,
        }),
      });

      if (!saveRes.ok) {
        if (saveRes.status === 401) return false;
        const err = (await saveRes.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to save file.');
        return false;
      }

      const savePayload = (await saveRes.json().catch(() => null)) as {
        item?: FeedItemRecord;
      } | null;
      if (savePayload?.item) {
        onSeedLocalPreview?.(savePayload.item, file, singlePartMeta);
        appendOptimisticItem(savePayload.item, singlePartMeta);
        notifyPeers?.({ op: 'upsert', item: savePayload.item });
      }

      confirmedUsedBytes += file.size;
      uploadedAny = true;
      trackEvent('item_sent', { kind });
      reportSingleProgress('Saving', 100);
      return true;
    };

    try {
      const files = Array.from(fileList);
      const smallFiles: File[] = [];
      const largeFiles: File[] = [];
      for (const file of files) {
        if (!validateAndReserveFile(file)) {
          stopped = true;
          break;
        }
        if (file.size > MULTIPART_THRESHOLD_BYTES && hkdfKey && workspace) {
          largeFiles.push(file);
        } else {
          smallFiles.push(file);
        }
      }

      // Upload small files concurrently (up to SMALL_FILE_CONCURRENCY)
      if (!stopped && smallFiles.length > 0) {
        if (smallFiles.length === 1) {
          const file = smallFiles[0];
          const ok = await uploadSmallFile(file, (stage, pct) => {
            setUploadStatus({ fileName: file.name, sizeBytes: file.size, stage, pct });
          });
          if (!ok) stopped = true;
        } else {
          const totalSmallBytes = smallFiles.reduce((sum, f) => sum + f.size, 0);
          const perFilePct = new Array<number>(smallFiles.length).fill(0);
          const perFileStage = new Array<UploadStatusState['stage']>(smallFiles.length).fill('Preparing');
          const updateBatchStatus = () => {
            const weightedPct = Math.round(
              perFilePct.reduce((sum, pct, i) => sum + pct * smallFiles[i].size, 0) /
                Math.max(1, totalSmallBytes)
            );
            const batchStage: UploadStatusState['stage'] = perFileStage.every((s) => s === 'Saving')
              ? 'Saving'
              : perFileStage.some((s) => s === 'Uploading')
                ? 'Uploading'
                : perFileStage.some((s) => s === 'Encrypting')
                  ? 'Encrypting'
                  : 'Preparing';
            setUploadStatus({
              fileName: `${smallFiles.length} files`,
              sizeBytes: totalSmallBytes,
              stage: batchStage,
              pct: Math.min(100, Math.max(1, weightedPct)),
            });
          };
          let smallIdx = 0;
          const smallConcurrency = Math.min(SMALL_FILE_CONCURRENCY, smallFiles.length);
          const runSmallWorker = async () => {
            while (!stopped && !uploadCancelledRef.current) {
              const i = smallIdx++;
              if (i >= smallFiles.length) return;
              const ok = await uploadSmallFile(smallFiles[i], (stage, pct) => {
                perFilePct[i] = pct;
                perFileStage[i] = stage;
                updateBatchStatus();
              });
              if (!ok) {
                stopped = true;
                return;
              }
            }
          };
          await Promise.all(Array.from({ length: smallConcurrency }, () => runSmallWorker()));
        }
      }

      // Upload large multipart files sequentially (each already uses adaptive parallel chunks)
      for (const file of largeFiles) {
        if (stopped || uploadCancelledRef.current || !workspace) break;
        const isProPlan = workspace.plan === 'pro';
        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Preparing',
          pct: 5,
        });
        const { kind, meta } = await buildBaseMeta(file);
        if (uploadCancelledRef.current) {
          setInfoMsg('Upload cancelled.');
          break;
        }
        const totalChunks = Math.max(1, Math.ceil(file.size / MULTIPART_PART_PLAIN_BYTES));
        const v2Meta: DecryptedItemMeta = {
          ...meta,
          formatVersion: 2,
          totalChunks,
        };

        const abortController = new AbortController();
        uploadAbortRef.current = abortController;
        let isPaused = false;
        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Uploading',
          pct: 1,
        });
        const mpResult = await uploadFileMultipart(
          workspace.id,
          file,
          cryptoKey,
          hkdfKey,
          meta,
          kind,
          {
            signal: abortController.signal,
            onProgress: (pct) => {
              setUploadStatus({
                fileName: file.name,
                sizeBytes: file.size,
                stage: isPaused ? 'Paused' : pct >= 96 ? 'Saving' : 'Uploading',
                pct,
              });
            },
            onPauseChange: (pauseReason) => {
              isPaused = pauseReason !== null;
              setUploadStatus((prev) =>
                prev
                  ? { ...prev, stage: isPaused ? 'Paused' : prev.pct >= 96 ? 'Saving' : 'Uploading' }
                  : prev
              );
            },
          }
        );
        uploadAbortRef.current = null;
        if (mpResult.ok) {
          onSeedLocalPreview?.(mpResult.item, file, v2Meta);
          appendOptimisticItem(mpResult.item, v2Meta);
          notifyPeers?.({ op: 'upsert', item: mpResult.item });
          confirmedUsedBytes += file.size;
          uploadedAny = true;
          trackEvent('item_sent', { kind });
          continue;
        }
        if (mpResult.cancelled || uploadCancelledRef.current) {
          setInfoMsg('Upload cancelled.');
        } else if (mpResult.code === 'FILE_TOO_LARGE' && !isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'file_size',
            fileName: file.name,
            fileBytes: file.size,
            maxBytes: maxFileBytes,
          });
        } else if (mpResult.code === 'STORAGE_FULL' && !isProPlan && onRequirePro) {
          onRequirePro({
            reason: 'storage',
            usedBytes: confirmedUsedBytes,
            maxBytes: maxStorageBytes,
            fileName: file.name,
            fileBytes: file.size,
          });
        } else {
          setErrorMsg(mpResult.error);
        }
        break;
      }
    } catch {
      if (!uploadCancelledRef.current) {
        setErrorMsg('Unable to upload file. Check your connection and try again.');
      }
    } finally {
      if (uploadedAny) {
        markLocalMutation?.();
        void loadWorkspace().catch(() => undefined);
      }
      uploadingRef.current = false;
      activeUploadXhrsRef.current.clear();
      uploadAbortRef.current = null;
      setSending(false);
      setUploadStatus(null);
    }
  }, []);

  const handleSendText = useCallback(async (rawText: string): Promise<boolean> => {
    const {
      workspace,
      cryptoKey,
      deviceId,
      myDeviceName,
      setSending,
      setErrorMsg,
      setItems,
      decryptedCacheRef,
      loadWorkspace,
      notifyPeers,
      markLocalMutation,
    } = argsRef.current;
    const text = rawText.trim();
    if (!cryptoKey || !text || sendingTextRef.current) return false;
    sendingTextRef.current = true;
    setErrorMsg(null);
    if (!uploadingRef.current) {
      setSending(true);
    }
    try {
      const kind = classifyTextKind(text);
      const meta: DecryptedItemMeta = {
        title: text.split('\n')[0].slice(0, 80),
        senderDeviceId: deviceId ?? undefined,
        senderLabel: myDeviceName,
      };
      const [encryptedMeta, encryptedBody] = await Promise.all([
        encryptString(
          cryptoKey,
          JSON.stringify(meta),
          workspace ? buildItemFieldAad(workspace.id, 'meta') : undefined
        ),
        encryptString(
          cryptoKey,
          text,
          workspace ? buildItemFieldAad(workspace.id, 'body') : undefined
        ),
      ]);

      const res = await workspaceFetch('/api/mvp/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          encryptedMeta,
          encryptedBody,
          sizeBytes: 0,
          chunkCount: 0,
        }),
      });

      if (!res.ok) {
        if (res.status === 401) return true;
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to send message.');
        return false;
      }

      const payload = (await res.json()) as { item?: FeedItemRecord };
      trackEvent('item_sent', { kind });
      markLocalMutation?.();
      if (payload.item) {
        const decrypted: DecryptedFeedItem = { raw: payload.item, meta, bodyText: text };
        decryptedCacheRef.current.set(payload.item.id, decrypted);
        setItems((curr) =>
          curr.some((it) => it.raw.id === decrypted.raw.id) ? curr : [decrypted, ...curr]
        );
      } else {
        await loadWorkspace();
      }
      notifyPeers?.(payload.item ? { op: 'upsert', item: payload.item } : undefined);
      return true;
    } catch {
      setErrorMsg('Unable to send message. Check your connection and try again.');
      return false;
    } finally {
      sendingTextRef.current = false;
      if (!uploadingRef.current) {
        setSending(false);
      }
    }
  }, []);

  const cancelUpload = useCallback(() => {
    uploadCancelledRef.current = true;
    for (const xhr of activeUploadXhrsRef.current) {
      xhr.abort();
    }
    activeUploadXhrsRef.current.clear();
    uploadAbortRef.current?.abort();
  }, []);

  return {
    handleSendText,
    handleSendFiles,
    cancelUpload,
  };
}
