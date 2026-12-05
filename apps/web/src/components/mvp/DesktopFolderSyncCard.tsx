'use client';

import { memo } from 'react';
import { FolderDown, FolderSync, X } from 'lucide-react';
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
            <span className={styles.folderIconBadge} aria-hidden="true">
              <FolderSync size={14} />
            </span>
            <span className={styles.folderPickText}>
              <span className={styles.folderPickTitle}>Save to folder</span>
              <span className={styles.folderPickSub}>Auto-save to your PC</span>
            </span>
          </span>
          {plan !== 'pro' ? (
            <span className={styles.folderProPill}>Pro</span>
          ) : (
            <span className={styles.folderChoosePill}>Choose</span>
          )}
        </button>
      ) : config.permission !== 'granted' ? (
        <div className={styles.folderCard}>
          <div className={styles.folderHeader}>
            <span className={styles.folderPill}>
              <span
                className={`${styles.folderStatusDot} ${styles.folderStatusDotWarn}`}
                aria-hidden="true"
              />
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
          <button
            type="button"
            className={styles.folderReconnectBtn}
            onClick={() => void folderSync.reconnectFolder()}
          >
            <FolderDown size={13} aria-hidden="true" />
            <span>Reconnect folder</span>
          </button>
        </div>
      ) : (
        <div className={styles.folderCard}>
          <div className={styles.folderHeader}>
            <span className={styles.folderPill}>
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
                Unlink
              </button>
            </span>
          </div>

          <div className={styles.folderSwitchRow}>
            <span className={styles.folderToggleLabel}>Auto-save new files</span>
            <button
              type="button"
              role="switch"
              aria-checked={config.autoSaveIncoming}
              aria-label="Auto-save new files"
              className={styles.folderSwitch}
              onClick={() => void folderSync.setAutoSaveIncoming(!config.autoSaveIncoming)}
            />
          </div>

          {config.autoSaveIncoming && (
            <div className={styles.folderSwitchRow}>
              <span className={styles.folderToggleLabel}>Save HEIC photos as JPG</span>
              <button
                type="button"
                role="switch"
                aria-checked={config.autoConvertHeicToJpg}
                aria-label="Save HEIC photos as JPG"
                className={styles.folderSwitch}
                onClick={() => void folderSync.setAutoConvertHeicToJpg(!config.autoConvertHeicToJpg)}
              />
            </div>
          )}

          {autoSaveState.status === 'saving' && autoSaveState.activeFileName && (
            <>
              <div className={styles.folderProgressRow}>
                <span className={styles.folderProgressText} title={autoSaveState.activeFileName}>
                  Saving {autoSaveState.activeFileName} · {autoSaveState.progressPct}%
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
              <div className={styles.folderProgressLine} aria-hidden="true">
                <div
                  className={styles.folderProgressFill}
                  style={{ width: `${Math.max(4, Math.min(100, autoSaveState.progressPct))}%` }}
                />
              </div>
            </>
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
