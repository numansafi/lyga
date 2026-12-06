'use client';

import { memo, useState } from 'react';
import { X } from 'lucide-react';
import { useWorkspaceFolderSync } from '@/lib/mvp/workspace-client-store';
import styles from '@/app/app/Workspace.module.css';

export const DesktopFolderSyncCard = memo(function DesktopFolderSyncCard({
  plan,
}: {
  plan: 'free' | 'pro';
}) {
  const folderSync = useWorkspaceFolderSync();
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!folderSync.supported) {
    return null;
  }

  const { config, autoSaveState } = folderSync;

  return (
    <section className={styles.railSection} aria-label="Auto-save to PC">
      {!config ? (
        <button
          type="button"
          className={styles.folderStripBtn}
          onClick={() => void folderSync.pickFolder()}
        >
          <span className={styles.folderStripRow}>
            <span className={styles.folderStripMuted}>PC folder</span>
            {plan !== 'pro' ? <span className={styles.folderProPill}>Pro</span> : null}
          </span>
          <span className={styles.folderStripRow}>
            <span className={styles.folderPickTitle}>Auto-save to PC</span>
            <span className={styles.folderChoosePill}>Choose folder</span>
          </span>
        </button>
      ) : config.permission !== 'granted' ? (
        <div className={styles.folderStrip}>
          <div className={styles.folderStripRow}>
            <span className={styles.folderStripIdentity}>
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
              className={`${styles.folderLinkBtn} ${styles.folderLinkBtnDanger}`}
              onClick={() => void folderSync.disconnectFolder()}
            >
              Remove
            </button>
          </div>
          <div className={styles.folderStripRow}>
            <span className={styles.folderPickTitle}>Reconnect to keep saving</span>
            <button
              type="button"
              className={styles.folderReconnectBtn}
              onClick={() => void folderSync.reconnectFolder()}
            >
              Reconnect
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.folderStrip}>
          <div className={styles.folderStripRow}>
            <span className={styles.folderStripIdentity}>
              <span
                className={`${styles.folderStatusDot} ${
                  config.autoSaveIncoming ? '' : styles.folderStatusDotOff
                }`}
                aria-hidden="true"
              />
              <span className={styles.folderName} title={config.folderName}>
                {config.folderName}
              </span>
            </span>
            {confirmRemove ? (
              <span className={styles.folderConfirmInline}>
                <span>Remove?</span>
                <button
                  type="button"
                  className={styles.folderConfirmYes}
                  onClick={() => {
                    setConfirmRemove(false);
                    void folderSync.disconnectFolder();
                  }}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className={styles.folderConfirmNo}
                  onClick={() => setConfirmRemove(false)}
                >
                  No
                </button>
              </span>
            ) : (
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
                  className={`${styles.folderLinkBtn} ${styles.folderLinkBtnDanger}`}
                  onClick={() => setConfirmRemove(true)}
                >
                  Remove
                </button>
              </span>
            )}
          </div>

          <div className={styles.folderStripRow}>
            {autoSaveState.status === 'saving' && autoSaveState.activeFileName ? (
              <>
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
              </>
            ) : (
              <>
                <span className={styles.folderToggleLabel}>Auto-save</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.autoSaveIncoming}
                  aria-label="Auto-save"
                  className={styles.folderSwitch}
                  onClick={() => void folderSync.setAutoSaveIncoming(!config.autoSaveIncoming)}
                />
              </>
            )}
          </div>

          {autoSaveState.status === 'saving' && autoSaveState.activeFileName && (
            <div className={styles.folderProgressLine} aria-hidden="true">
              <div
                className={styles.folderProgressFill}
                style={{ width: `${Math.max(4, Math.min(100, autoSaveState.progressPct))}%` }}
              />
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
