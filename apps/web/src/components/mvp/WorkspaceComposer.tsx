'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';
import { Loader } from '@mantine/core';
import {
  Camera,
  FileText,
  Image as ImageIcon,
  Plus,
  UploadCloud,
} from 'lucide-react';
import { formatBytes } from '@/lib/mvp/feed-selectors';
import { useWorkspaceComposer } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

export function WorkspaceComposer() {
  const {
    filter,
    sending,
    uploadStatus,
    attachMenuOpen,
    setAttachMenuOpen,
    attachMenuWrapRef,
    textareaRef,
    fileInputRef,
    mediaInputRef,
    cameraInputRef,
    docsInputRef,
    onSendText,
    onSendFiles,
    onCancelUpload,
  } = useWorkspaceComposer();
  const [draft, setDraft] = useState('');
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);
  const attachPopoverRef = useRef<HTMLDivElement | null>(null);
  const openedByKeyboardRef = useRef(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  }, [draft, textareaRef]);

  const submitDraft = () => {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft('');
    void onSendText(text).then((sent) => {
      if (!sent) {
        setDraft((curr) => (curr ? curr : text));
      }
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const sync = () => setIsTouchDevice(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    if (!attachMenuOpen) return;
    if (!isTouchDevice && openedByKeyboardRef.current) {
      const firstItem = attachPopoverRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)'
      );
      firstItem?.focus();
    }
    openedByKeyboardRef.current = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
        attachBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachMenuOpen, isTouchDevice, setAttachMenuOpen]);

  const handleAttachAction = (action: () => void) => {
    setAttachMenuOpen(false);
    action();
  };

  const showTextComposer = filter === 'all' || filter === 'text' || filter === 'link';
  const showUploadFab = filter === 'file' || filter === 'media';
  const isCompactPill = filter === 'text' || filter === 'link';

  const renderFileInputs = (inputClassName: string) => (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={filter === 'media' ? 'image/*,video/*' : undefined}
        className={inputClassName}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          onSendFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className={inputClassName}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          onSendFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className={inputClassName}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          onSendFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={docsInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.json,.zip,.rar,.7z,.tar,.gz,.mp3,.wav,.m4a,.svg,application/*,text/*,audio/*"
        className={inputClassName}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          onSendFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
    </>
  );

  return (
    <div
      className={`${styles.composerDock} ${
        !showTextComposer && !uploadStatus ? styles.composerDockEmpty : ''
      }`}
    >
      {uploadStatus && (
        <div className={styles.uploadStatusCard} role="status" aria-live="polite">
          <div className={styles.uploadStatusTop}>
            <div className={styles.uploadStatusLeft}>
              <Loader size={14} color="#2dd4bf" />
              <span className={styles.uploadStatusName}>
                {uploadStatus.fileName} ({formatBytes(uploadStatus.sizeBytes)})
              </span>
            </div>
            <div className={styles.uploadStatusRight}>
              <span className={styles.uploadStatusMeta}>
                {uploadStatus.stage} · {uploadStatus.pct}%
              </span>
              {uploadStatus.stage !== 'Saving' && (
                <button
                  type="button"
                  className={styles.uploadCancelBtn}
                  onClick={onCancelUpload}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <div className={styles.uploadStatusTrack}>
            <div
              className={styles.uploadStatusFill}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, uploadStatus.pct / 100))})`,
              }}
            />
          </div>
        </div>
      )}

      {!showTextComposer && renderFileInputs(styles.hiddenInput)}

      {showTextComposer ? (
        <div
          className={`${styles.composerBar} ${isCompactPill ? styles.composerBarCentered : ''}`}
        >
          <div className={styles.attachMenuWrap} ref={attachMenuWrapRef}>
            {renderFileInputs(styles.anchoredFileInput)}
            {attachMenuOpen && (
              <div
                ref={attachPopoverRef}
                className={styles.attachPopover}
                role="menu"
                aria-label="Attach to My Lyga"
                onKeyDown={(e) => {
                  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
                  const items = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>(
                      '[role="menuitem"]:not(:disabled)'
                    )
                  );
                  if (items.length === 0) return;
                  e.preventDefault();
                  const idx = items.indexOf(document.activeElement as HTMLButtonElement);
                  const nextIdx =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? items.length - 1
                        : e.key === 'ArrowDown'
                          ? (idx + 1) % items.length
                          : (idx - 1 + items.length) % items.length;
                  items[nextIdx]?.focus();
                }}
              >
                {isTouchDevice ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.attachPopoverItem}
                      onClick={() => handleAttachAction(() => cameraInputRef.current?.click())}
                    >
                      <span
                        className={`${styles.attachPopoverIcon} ${styles.attachIconCamera}`}
                        aria-hidden="true"
                      >
                        <Camera size={14} />
                      </span>
                      <span>Camera</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.attachPopoverItem}
                      onClick={() => handleAttachAction(() => fileInputRef.current?.click())}
                    >
                      <span
                        className={`${styles.attachPopoverIcon} ${styles.attachIconPhotos}`}
                        aria-hidden="true"
                      >
                        <UploadCloud size={14} />
                      </span>
                      <span>Upload</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.attachPopoverItem}
                      onClick={() => handleAttachAction(() => mediaInputRef.current?.click())}
                    >
                      <span
                        className={`${styles.attachPopoverIcon} ${styles.attachIconPhotos}`}
                        aria-hidden="true"
                      >
                        <ImageIcon size={14} />
                      </span>
                      <span>Photos &amp; Videos</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.attachPopoverItem}
                      onClick={() => handleAttachAction(() => docsInputRef.current?.click())}
                    >
                      <span
                        className={`${styles.attachPopoverIcon} ${styles.attachIconFiles}`}
                        aria-hidden="true"
                      >
                        <FileText size={14} />
                      </span>
                      <span>Browse Files</span>
                    </button>
                  </>
                )}
              </div>
            )}
            <button
              ref={attachBtnRef}
              type="button"
              className={`${styles.attachBtn} ${attachMenuOpen ? styles.attachBtnOpen : ''}`}
              aria-label={attachMenuOpen ? 'Close attachment menu' : 'Open attachment menu'}
              aria-expanded={attachMenuOpen}
              aria-haspopup="menu"
              disabled={sending}
              onKeyDown={(e) => {
                if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
                  openedByKeyboardRef.current = true;
                }
              }}
              onClick={() => {
                textareaRef.current?.blur();
                setAttachMenuOpen((prev) => !prev);
              }}
            >
              <Plus size={18} />
            </button>
          </div>

          <textarea
            ref={textareaRef}
            rows={1}
            aria-label={
              filter === 'text'
                ? 'Write a note'
                : filter === 'link'
                  ? 'Paste a link'
                  : 'Send a note, link, or file'
            }
            className={styles.composerInput}
            placeholder={
              filter === 'text'
                ? 'Write a note…'
                : filter === 'link'
                  ? 'Paste a link…'
                  : 'Send a note, link, or file…'
            }
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onPaste={(e) => {
              const files: File[] = [];
              for (const item of Array.from(e.clipboardData?.items ?? [])) {
                if (item.kind === 'file') {
                  const f = item.getAsFile();
                  if (f) files.push(f);
                }
              }
              if (files.length > 0) {
                e.preventDefault();
                const dt = new DataTransfer();
                files.forEach((f) => dt.items.add(f));
                onSendFiles(dt.files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitDraft();
              }
            }}
          />

          <button
            type="button"
            className={styles.sendBtn}
            aria-label="Send message"
            disabled={sending || !draft.trim()}
            onClick={submitDraft}
          >
            <span>Send ↵</span>
          </button>
        </div>
      ) : showUploadFab ? (
        <button
          type="button"
          className={styles.mobileUploadFab}
          disabled={sending}
          aria-label={filter === 'media' ? 'Upload media' : 'Upload files'}
          onClick={() => fileInputRef.current?.click()}
        >
          <UploadCloud size={17} aria-hidden="true" />
          <span>Upload</span>
        </button>
      ) : null}
    </div>
  );
}
