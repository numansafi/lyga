'use client';

import { memo } from 'react';
import { FolderDown, FolderSync, RefreshCw, X } from 'lucide-react';
import { useWorkspaceFolderSync } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

export const DesktopFolderSyncCard = memo(function DesktopFolderSyncCard({
  plan,
}: {
  plan: 'free' | 'pro';
}) {
  const folderSync = useWorkspaceFolderSync();

  if (!folderSync.supported) {
    return null;
  }

  const { config, autoSaveState } = folderSync;

  return (
    <section className={styles.railSection} aria-label="Save to folder">
      {!config ? (
        <button
          type="button"
          className={styles.folderPickBtn}
          onClick={() => void folderSync.pickFolder()}
        >
          <span className={styles.folderPickLeft}>
            <FolderSync size={14} aria-hidden="true" />
            <span className={styles.folderPickText}>
              <span className={styles.folderPickTitle}>Save to folder</span>
              <span className={styles.folderPickSub}>Pick a local folder</span>
            </span>
          </span>
          {plan !== 'pro' && <span className={styles.folderProPill}>Pro</span>}
        </button>
      ) : config.permission !== 'granted' ? (
        <div className={styles.folderCard}>
          <div className={styles.folderHeader}>
            <span className={styles.folderTitleWrap}>
              <FolderDown size={14} aria-hidden="true" />
              <span className={styles.folderName} title={config.folderName}>
                {config.folderName}
              </span>
            </span>
            <button
              type="button"
              className={styles.folderLinkBtn}
              onClick={() => void folderSync.disconnectFolder()}
            >
              Remove
            </button>
          </div>
          <div className={styles.folderReconnectRow}>
            <button
              type="button"
              className={styles.folderReconnectBtn}
              onClick={() => void folderSync.reconnectFolder()}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Reconnect folder</span>
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.folderCard}>
          <div className={styles.folderHeader}>
            <span className={styles.folderTitleWrap}>
              <span className={styles.folderStatusDot} aria-hidden="true" />
              <span className={styles.folderName} title={config.folderName}>
                {config.folderName}
              </span>
            </span>
            <span className={styles.folderHeaderActions}>
              <button
                type="button"
                className={styles.folderLinkBtn}
                onClick={() => void folderSync.pickFolder()}
              >
                Change
              </button>
              <button
                type="button"
                className={styles.folderLinkBtn}
                onClick={() => void folderSync.disconnectFolder()}
              >
                Disconnect
              </button>
            </span>
          </div>

          <label className={styles.folderToggleRow}>
            <input
              type="checkbox"
              checked={config.autoSaveIncoming}
              onChange={(e) => void folderSync.setAutoSaveIncoming(e.currentTarget.checked)}
            />
            <span className={styles.folderToggleCopy}>
              <span className={styles.folderToggleLabel}>Auto-save incoming drops</span>
              <span className={styles.folderToggleSub}>
                Saves new files from your other devices while this tab is open.
              </span>
            </span>
          </label>

          {config.autoSaveIncoming && (
            <label className={`${styles.folderToggleRow} ${styles.folderToggleNested}`}>
              <input
                type="checkbox"
                checked={config.autoConvertHeicToJpg}
                onChange={(e) => void folderSync.setAutoConvertHeicToJpg(e.currentTarget.checked)}
              />
              <span className={styles.folderToggleCopy}>
                <span className={styles.folderToggleLabel}>Convert HEIC → JPG automatically</span>
              </span>
            </label>
          )}

          {autoSaveState.status === 'saving' && autoSaveState.activeFileName && (
            <div className={styles.folderProgressRow}>
              <span className={styles.folderProgressText} title={autoSaveState.activeFileName}>
                Saving {autoSaveState.activeFileName} ({autoSaveState.progressPct}%)…
              </span>
              <button
                type="button"
                className={styles.folderCancelBtn}
                aria-label="Cancel folder save"
                onClick={folderSync.cancelActiveSave}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          )}

          {autoSaveState.status === 'error' && autoSaveState.error && (
            <div className={styles.folderErrorText} role="status">
              {autoSaveState.error}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
