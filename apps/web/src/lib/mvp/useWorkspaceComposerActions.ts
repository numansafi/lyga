'use client';

import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { PLANS } from '@/lib/pricingplan';
import {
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
  stage: 'Preparing' | 'Encrypting' | 'Uploading' | 'Saving';
  pct: number;
}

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
  const uploadXhrRef = useRef<XMLHttpRequest | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadingRef = useRef(false);
  const sendingTextRef = useRef(false);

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
      loadWorkspace,
      notifyPeers,
      markLocalMutation,
      onSeedLocalPreview,
      onRequirePro,
    } = argsRef.current;
    if (!cryptoKey || !hkdfKey || !fileList || fileList.length === 0 || sending || uploadingRef.current) return;
    setErrorMsg(null);

    let uploadedAny = false;
    let runningUsedBytes = usedBytes;
    uploadCancelledRef.current = false;
    uploadingRef.current = true;
    setSending(true);
    try {
      for (const file of Array.from(fileList)) {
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
          break;
        }
        if (runningUsedBytes + file.size > maxStorageBytes) {
          if (!isProPlan && onRequirePro) {
            onRequirePro({
              reason: 'storage',
              usedBytes: runningUsedBytes,
              maxBytes: maxStorageBytes,
              fileName: file.name,
              fileBytes: file.size,
            });
          } else {
            setErrorMsg(`Vault storage limit (${PLANS.pro.maxStorageLabel}) reached.`);
          }
          break;
        }

        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Preparing',
          pct: 5,
        });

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

        if (file.size > MULTIPART_THRESHOLD_BYTES && hkdfKey && workspace) {
          uploadCancelledRef.current = false;
          const abortController = new AbortController();
          uploadAbortRef.current = abortController;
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
                  stage: pct >= 96 ? 'Saving' : 'Uploading',
                  pct,
                });
              },
            }
          );
          uploadAbortRef.current = null;
          if (mpResult.ok) {
            onSeedLocalPreview?.(mpResult.item, file, meta);
            runningUsedBytes += file.size;
            uploadedAny = true;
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
              usedBytes: runningUsedBytes,
              maxBytes: maxStorageBytes,
              fileName: file.name,
              fileBytes: file.size,
            });
          } else {
            setErrorMsg(mpResult.error);
          }
          break;
        }

        const singlePartMeta: DecryptedItemMeta = {
          ...meta,
          formatVersion: 2,
          totalChunks: 1,
        };

        const [prepRes, encryptedMeta] = await Promise.all([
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
        ]);

        if (!prepRes.ok) {
          if (prepRes.status === 401) break;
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
              usedBytes: runningUsedBytes,
              maxBytes: maxStorageBytes,
              fileName: file.name,
              fileBytes: file.size,
            });
          } else {
            setErrorMsg(err?.error ?? 'Upload limit reached.');
          }
          break;
        }

        const { blobKey, uploadUrl } = (await prepRes.json()) as {
          blobKey: string;
          uploadUrl: string;
        };

        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Encrypting',
          pct: 15,
        });

        const [fileKey, plainBuf] = await Promise.all([
          deriveFileKey(hkdfKey, blobKey),
          file.arrayBuffer(),
        ]);
        const frame = await encryptFileFrameV2(fileKey, plainBuf, 0, 1);
        const blob = new Blob([frame as Uint8Array<ArrayBuffer>], {
          type: 'application/octet-stream',
        });
        const chunkCount = 1;

        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Encrypting',
          pct: 50,
        });

        if (uploadCancelledRef.current) {
          setInfoMsg('Upload cancelled.');
          break;
        }

        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Uploading',
          pct: 50,
        });

        const putOk = await new Promise<boolean>((resolve) => {
          const xhr = new XMLHttpRequest();
          uploadXhrRef.current = xhr;
          xhr.open('PUT', uploadUrl);
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              const frac = ev.loaded / ev.total;
              setUploadStatus({
                fileName: file.name,
                sizeBytes: file.size,
                stage: 'Uploading',
                pct: Math.min(90, 50 + Math.round(frac * 40)),
              });
            }
          };
          xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
          xhr.onerror = () => resolve(false);
          xhr.onabort = () => resolve(false);
          xhr.send(blob);
        });
        uploadXhrRef.current = null;

        if (uploadCancelledRef.current) {
          setInfoMsg('Upload cancelled.');
          break;
        }
        if (!putOk) {
          setErrorMsg('Failed to upload encrypted file.');
          break;
        }
        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Saving',
          pct: 92,
        });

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
          if (saveRes.status === 401) break;
          const err = (await saveRes.json().catch(() => null)) as { error?: string } | null;
          setErrorMsg(err?.error ?? 'Unable to save file.');
          break;
        }

        const savePayload = (await saveRes.json().catch(() => null)) as {
          item?: FeedItemRecord;
        } | null;
        if (savePayload?.item) {
          onSeedLocalPreview?.(savePayload.item, file, singlePartMeta);
        }

        runningUsedBytes += file.size;
        uploadedAny = true;
        trackEvent('item_sent', { kind });
        setUploadStatus({
          fileName: file.name,
          sizeBytes: file.size,
          stage: 'Saving',
          pct: 100,
        });
      }
    } catch {
      if (!uploadCancelledRef.current) {
        setErrorMsg('Unable to upload file. Check your connection and try again.');
      }
    } finally {
      if (uploadedAny) {
        markLocalMutation?.();
        await loadWorkspace().catch(() => undefined);
        notifyPeers?.();
      }
      uploadingRef.current = false;
      uploadXhrRef.current = null;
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
    uploadXhrRef.current?.abort();
    uploadAbortRef.current?.abort();
  }, []);

  return {
    handleSendText,
    handleSendFiles,
    cancelUpload,
  };
}
