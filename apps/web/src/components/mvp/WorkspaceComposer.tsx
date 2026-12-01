'use client';

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { Loader } from '@mantine/core';
import {
  Camera,
  ClipboardPaste,
  FileText,
  Image as ImageIcon,
  Plus,
  UploadCloud,
} from 'lucide-react';
import { formatBytes, type TabFilter } from '@/lib/mvp/feed-selectors';
import styles from '@/app/app/Workspace.module.css';

interface UploadStatus {
  fileName: string;
  sizeBytes: number;
  stage: 'Preparing' | 'Encrypting' | 'Uploading' | 'Saving';
  pct: number;
}

interface WorkspaceComposerProps {
  filter: TabFilter;
  sending: boolean;
  draft: string;
  setDraft: (v: string) => void;
  uploadStatus: UploadStatus | null;
  attachMenuOpen: boolean;
  setAttachMenuOpen: Dispatch<SetStateAction<boolean>>;
  attachMenuWrapRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  mediaInputRef: RefObject<HTMLInputElement | null>;
  cameraInputRef: RefObject<HTMLInputElement | null>;
  docsInputRef: RefObject<HTMLInputElement | null>;
  onSendText: () => void;
  onSendFiles: (files: FileList | null) => void;
  onPasteFromClipboard: () => void;
  onCancelUpload: () => void;
}

export function WorkspaceComposer({
  filter,
  sending,
  draft,
  setDraft,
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
  onPasteFromClipboard,
  onCancelUpload,
}: WorkspaceComposerProps) {
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);
  const attachPopoverRef = useRef<HTMLDivElement | null>(null);
  const openedByKeyboardRef = useRef(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [pasteShortcut, setPasteShortcut] = useState('Ctrl+V');

  useEffect(() => {
    if (typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)) {
      setPasteShortcut('⌘V');
    }
  }, []);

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

  const mobileTiles = [
    {
      key: 'photos',
      title: 'Photos',
      subtitle: 'Library',
      iconClass: styles.attachIconPhotos,
      icon: <ImageIcon size={18} />,
      onSelect: () => mediaInputRef.current?.click(),
    },
    {
      key: 'camera',
      title: 'Camera',
      subtitle: 'Capture',
      iconClass: styles.attachIconCamera,
      icon: <Camera size={18} />,
      onSelect: () => cameraInputRef.current?.click(),
    },
    {
      key: 'files',
      title: 'Files',
      subtitle: 'Documents',
      iconClass: styles.attachIconFiles,
      icon: <FileText size={18} />,
      onSelect: () => docsInputRef.current?.click(),
    },
    {
      key: 'paste',
      title: 'Paste',
      subtitle: 'Clipboard',
      iconClass: styles.attachIconPaste,
      icon: <ClipboardPaste size={18} />,
      onSelect: onPasteFromClipboard,
    },
  ];

  return (
    <div className={styles.composerDock}>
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
            <div className={styles.uploadStatusFill} style={{ width: `${uploadStatus.pct}%` }} />
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={filter === 'media' ? 'image/*,video/*' : undefined}
        className={styles.hiddenInput}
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
        className={styles.hiddenInput}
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
        className={styles.hiddenInput}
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
        className={styles.hiddenInput}
        onChange={(e) => {
          onSendFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />

      {filter === 'all' || filter === 'text' || filter === 'link' ? (
        <div className={styles.composerBar}>
          <div className={styles.attachMenuWrap} ref={attachMenuWrapRef}>
            {!isTouchDevice && attachMenuOpen && (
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
                    <ImageIcon size={16} />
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
                    <FileText size={16} />
                  </span>
                  <span>Browse Files</span>
                </button>
                <div className={styles.attachPopoverDivider} role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className={`${styles.attachPopoverItem} ${styles.attachPopoverItemSplit}`}
                  onClick={() => handleAttachAction(onPasteFromClipboard)}
                >
                  <span className={styles.attachPopoverLeft}>
                    <span
                      className={`${styles.attachPopoverIcon} ${styles.attachIconPaste}`}
                      aria-hidden="true"
                    >
                      <ClipboardPaste size={16} />
                    </span>
                    <span>Paste</span>
                  </span>
                  <kbd className={styles.attachShortcutBadge}>{pasteShortcut}</kbd>
                </button>
              </div>
            )}
            {isTouchDevice && attachMenuOpen && (
              <>
                <div
                  className={styles.attachSheetBackdrop}
                  aria-hidden="true"
                  onClick={() => setAttachMenuOpen(false)}
                />
                <div
                  className={styles.attachSheet}
                  role="menu"
                  aria-label="Attach to My Lyga"
                >
                  <div className={styles.attachSheetHandle} aria-hidden="true" />
                  <div className={styles.attachBentoGrid}>
                    {mobileTiles.map((tile) => (
                      <button
                        key={tile.key}
                        type="button"
                        role="menuitem"
                        className={styles.attachBentoTile}
                        onClick={() => handleAttachAction(tile.onSelect)}
                      >
                        <span
                          className={`${styles.attachBentoIcon} ${tile.iconClass}`}
                          aria-hidden="true"
                        >
                          {tile.icon}
                        </span>
                        <span className={styles.attachBentoText}>
                          <span className={styles.attachBentoTitle}>{tile.title}</span>
                          <span className={styles.attachBentoSub}>{tile.subtitle}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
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
                onSendText();
              }
            }}
          />

          <button
            type="button"
            className={styles.sendBtn}
            aria-label="Send message"
            disabled={sending || !draft.trim()}
            onClick={onSendText}
          >
            <span>Send ↵</span>
          </button>
        </div>
      ) : filter === 'file' || filter === 'media' ? (
        <div className={styles.uploadDockBar}>
          <span className={styles.uploadDockText}>
            Add {filter === 'media' ? 'photos or 4K videos' : 'files'} to encrypt &amp; upload
          </span>
          <button
            type="button"
            className={styles.uploadDockBtn}
            disabled={sending}
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadCloud size={15} aria-hidden="true" />
            <span>{filter === 'media' ? 'Upload Media' : 'Upload Files'}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
