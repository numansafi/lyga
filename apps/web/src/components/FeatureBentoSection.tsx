'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  Eye,
  FolderDown,
  Share2,
} from 'lucide-react';
import { DemoFileBadge } from './WorkspaceDemo';
import styles from './FeatureBentoSection.module.css';

const SHARED_LINK_ROWS = [
  {
    id: 'link-deck',
    title: 'Q3_Pitch_Deck.pdf',
    expiry: '23h left',
    downloads: 0,
    badge: null as string | null,
  },
  {
    id: 'link-album',
    title: 'Shoot_Album',
    expiry: '7d left',
    downloads: 2,
    badge: '3 items',
  },
] as const;

const MEDIA_TILES = [
  {
    id: 'tile-video',
    title: 'IMG_4092.MOV',
    ext: 'MOV',
    tone: 'video' as const,
    shared: true,
  },
  {
    id: 'tile-heic',
    title: 'Studio_Shot.HEIC',
    ext: 'HEIC',
    tone: 'image' as const,
    shared: false,
  },
] as const;

export function FeatureBentoSection() {
  const [heicConverted, setHeicConverted] = useState(false);
  const [autoSaveOn, setAutoSaveOn] = useState(true);
  const [savingToFolder, setSavingToFolder] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedTiles, setSelectedTiles] = useState<string[]>(['tile-video', 'tile-heic']);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);

  const timersRef = useRef<Set<number>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const triggerFolderSave = () => {
    setSavingToFolder(true);
    setSavedOnce(false);
    scheduleTimeout(() => {
      setSavingToFolder(false);
      setSavedOnce(true);
    }, 950);
  };

  const handleBulkAction = (action: 'pin' | 'save' | 'share') => {
    if (selectedTiles.length === 0) return;
    const count = selectedTiles.length;
    if (action === 'pin') setBulkStatus(`Pinned ${count} ${count === 1 ? 'item' : 'items'}`);
    else if (action === 'save') setBulkStatus(`Saved ${count} ${count === 1 ? 'file' : 'files'} to Lyga`);
    else setBulkStatus(count >= 2 ? `Shared album link copied (${count} items)` : 'Encrypted link copied');
    scheduleTimeout(() => setBulkStatus(null), 2200);
  };

  return (
    <section className={styles.section} aria-labelledby="bento-features-title">
      <div className={styles.sectionHeader}>
        <h2 id="bento-features-title" className={styles.title}>
          Everything built into My Lyga
        </h2>
        <p className={styles.subtitle}>
          No desktop install, no compression, no extra tools.
        </p>
      </div>

      <div className={styles.grid}>
        {/* 1. Save .HEIC as .JPG locally */}
        <article className={styles.card}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>Save .HEIC as .JPG locally</h3>
            <p className={styles.cardDesc}>
              Convert phone .HEIC photos into standard .JPG files right in your browser — nothing leaves your device.
            </p>
          </div>

          <div className={styles.vignette}>
            <div className={styles.heicStage}>
              <div className={styles.bubbleCard}>
                <div className={styles.bubbleMeta}>
                  <span className={styles.senderSky}>My Phone</span>
                  <span className={styles.metaMuted}>· Just now</span>
                </div>
                <div className={styles.attachmentRow}>
                  <DemoFileBadge ext="HEIC" tone="image" />
                  <div className={styles.attachmentMeta}>
                    <div className={styles.attachmentName}>Studio_Shot.HEIC</div>
                    <div className={styles.attachmentSub}>12.8 MB · Never expires</div>
                  </div>
                </div>
              </div>

              <div className={styles.contextMenuCard} aria-label="Message actions example">
                <button
                  type="button"
                  className={styles.menuRowBtn}
                  onClick={() => setHeicConverted(false)}
                >
                  <Eye size={13} aria-hidden="true" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  className={styles.menuRowBtn}
                  onClick={() => setHeicConverted(false)}
                >
                  <FolderDown size={13} aria-hidden="true" />
                  <span>Save to Lyga</span>
                </button>
                <button
                  type="button"
                  className={`${styles.menuRowBtn} ${styles.menuRowAction}`}
                  onClick={() => setHeicConverted(true)}
                >
                  <ArrowDownToLine size={13} aria-hidden="true" />
                  <span>Save as JPG</span>
                </button>
              </div>
            </div>

            <div
              className={`${styles.vignetteStatusBar} ${
                heicConverted ? styles.vignetteStatusDone : ''
              }`}
              role="status"
            >
              {heicConverted ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  <span>Saved Studio_Shot.jpg · 100% local</span>
                </>
              ) : (
                <span>Click Save as JPG to try local conversion</span>
              )}
            </div>
          </div>
        </article>

        {/* 2. Auto-save to a PC folder */}
        <article className={styles.card}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>Auto-save to a PC folder</h3>
            <p className={styles.cardDesc}>
              Link any local folder on your computer to save incoming files straight to disk automatically or in one click.
            </p>
          </div>

          <div className={styles.vignette}>
            <div className={styles.railSurface}>
              <div className={styles.folderTopRow}>
                <span className={styles.folderIdentity}>
                  <span
                    className={`${styles.folderDot} ${autoSaveOn ? '' : styles.folderDotOff}`}
                    aria-hidden="true"
                  />
                  <span className={styles.folderName}>Lyga</span>
                </span>
                <span className={styles.folderActions}>
                  <span>Change</span>
                  <span>Remove</span>
                </span>
              </div>

              {savingToFolder ? (
                <div>
                  <div className={styles.folderTopRow}>
                    <span className={styles.folderName} style={{ color: '#2dd4bf', fontSize: 11.5 }}>
                      Saving IMG_4092.MOV · 100%
                    </span>
                  </div>
                  <div className={styles.progressTrack} style={{ marginTop: 6 }}>
                    <div className={styles.progressFill} />
                  </div>
                </div>
              ) : (
                <div className={styles.folderTopRow}>
                  <span style={{ fontSize: 12, color: '#9bb5af' }}>Auto-save</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSaveOn}
                    aria-label="Toggle auto-save to PC folder"
                    className={styles.switchBtn}
                    onClick={() => setAutoSaveOn((prev) => !prev)}
                  />
                </div>
              )}
            </div>

            <div className={styles.saveFileTriggerRow}>
              <div className={styles.attachmentRow}>
                <DemoFileBadge ext="MOV" tone="video" />
                <div className={styles.attachmentMeta}>
                  <div className={styles.attachmentName}>IMG_4092.MOV</div>
                  <div className={styles.attachmentSub}>1.4 GB · 4K 60fps</div>
                </div>
              </div>
              <button type="button" className={styles.pillBtn} onClick={triggerFolderSave}>
                {savedOnce ? (
                  <>
                    <Check size={13} aria-hidden="true" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <FolderDown size={13} aria-hidden="true" />
                    <span>Save to folder</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </article>

        {/* 3. Encrypted Shared links */}
        <article className={styles.card}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>Encrypted Shared links</h3>
            <p className={styles.cardDesc}>
              Turn any file or album into an encrypted link with an expiry timer — recipients need no account.
            </p>
          </div>

          <div className={styles.vignette}>
            <div className={styles.railSurface}>
              <div className={styles.sharedHeadRow}>
                <span className={styles.sharedHeadTitle}>
                  <Share2 size={13} aria-hidden="true" />
                  <span>Shared links</span>
                  <span className={styles.sharedCountPill}>{SHARED_LINK_ROWS.length}</span>
                </span>
                <span style={{ fontSize: 11.5, color: '#9bb5af' }}>
                  All ({SHARED_LINK_ROWS.length}) →
                </span>
              </div>

              {SHARED_LINK_ROWS.map((row) => {
                const isCopied = copiedId === row.id;
                return (
                  <div key={row.id} className={styles.sharedRow}>
                    <div className={styles.sharedRowInfo}>
                      <div className={styles.sharedRowTitle}>{row.title}</div>
                      <div className={styles.sharedRowMeta}>
                        <span>{row.expiry}</span>
                        <span aria-hidden="true">·</span>
                        <span className={styles.sharedStat}>
                          <Download size={11} aria-hidden="true" />
                          <span>{row.downloads}</span>
                        </span>
                        {row.badge && (
                          <span className={styles.sharedBadgeInline}>{row.badge}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`${styles.copyBtn} ${isCopied ? styles.copyBtnCopied : ''}`}
                      onClick={() => {
                        setCopiedId(row.id);
                        scheduleTimeout(() => {
                          setCopiedId((curr) => (curr === row.id ? null : curr));
                        }, 1600);
                      }}
                    >
                      {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </article>

        {/* 4. Media grid & Bulk actions */}
        <article className={styles.card}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>Media grid &amp; Bulk actions</h3>
            <p className={styles.cardDesc}>
              Switch between Media, Files, Links, or Notes, select multiple items, and batch-save or share an album.
            </p>
          </div>

          <div className={styles.vignette}>
            <div className={styles.mediaTileGrid}>
              {MEDIA_TILES.map((tile) => {
                const selected = selectedTiles.includes(tile.id);
                return (
                  <button
                    key={tile.id}
                    type="button"
                    aria-pressed={selected}
                    className={`${styles.mediaTileBtn} ${
                      selected ? styles.mediaTileSelected : ''
                    }`}
                    onClick={() =>
                      setSelectedTiles((prev) =>
                        prev.includes(tile.id)
                          ? prev.filter((id) => id !== tile.id)
                          : [...prev, tile.id]
                      )
                    }
                  >
                    <span
                      className={`${styles.tileCheck} ${selected ? styles.tileCheckActive : ''}`}
                      aria-hidden="true"
                    >
                      {selected && <Check size={10} strokeWidth={3} />}
                    </span>
                    {tile.shared && <span className={styles.tileSharedTag}>Shared</span>}
                    <span className={styles.tilePreviewSurface}>
                      <DemoFileBadge ext={tile.ext} tone={tile.tone} large />
                    </span>
                    <span className={styles.tileLabelBar}>{tile.title}</span>
                  </button>
                );
              })}
            </div>

            <div className={styles.bulkBar}>
              <span className={styles.bulkCount}>
                {bulkStatus ?? `${selectedTiles.length} selected`}
              </span>
              <div className={styles.bulkBtns}>
                <button
                  type="button"
                  className={styles.bulkChip}
                  disabled={selectedTiles.length === 0}
                  onClick={() => handleBulkAction('pin')}
                >
                  Pin
                </button>
                <button
                  type="button"
                  className={styles.bulkChip}
                  disabled={selectedTiles.length === 0}
                  onClick={() => handleBulkAction('save')}
                >
                  Save {selectedTiles.length > 0 ? `${selectedTiles.length} ` : ''}to Lyga
                </button>
                <button
                  type="button"
                  className={styles.bulkChip}
                  disabled={selectedTiles.length === 0}
                  onClick={() => handleBulkAction('share')}
                >
                  {selectedTiles.length >= 2 ? 'Share album' : 'Share'}
                </button>
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
