'use client';

import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import styles from './DropPage.module.css';

interface DropPasscodeGateProps {
  isAlbum: boolean;
  itemCount: number;
  maxDownloads: number | null;
  unlocking: boolean;
  error?: string;
  onUnlock: (passcode: string) => Promise<void>;
}

export function DropPasscodeGate({
  isAlbum,
  itemCount,
  maxDownloads,
  unlocking,
  error,
  onUnlock,
}: DropPasscodeGateProps) {
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (unlocking) return;
    const clean = passcodeInput.trim();
    if (!clean) {
      setLocalError('Enter the passcode to unlock this link.');
      return;
    }
    setLocalError(null);
    await onUnlock(clean);
  };

  const displayError = localError ?? error;

  return (
    <section className={styles.card} aria-live="polite">
      <div className={styles.cardHeader}>
        <div className={styles.fileBadge} aria-hidden="true">
          <KeyRound size={20} />
        </div>
        <div className={styles.headerMeta}>
          <h1 className={styles.title}>
            <span className={styles.titleStem}>Passcode required</span>
          </h1>
          <div className={styles.metaRow}>
            <span>{isAlbum && itemCount > 1 ? `${itemCount} encrypted items` : 'Encrypted drop'}</span>
            {maxDownloads === 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className={styles.burnPill}>One-time link</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Zero-knowledge unlock</span>
          </div>
        </div>
      </div>

      <p className={styles.passcodeHelp}>
        Enter the sender&apos;s passcode to unlock this link in your browser. The passcode is never
        sent to Lyga&apos;s servers.
      </p>

      <form onSubmit={(e) => void handleSubmit(e)} className={styles.passcodeForm}>
        <div className={styles.passcodeInputRow}>
          <input
            type={showPasscode ? 'text' : 'password'}
            value={passcodeInput}
            disabled={unlocking}
            autoComplete="off"
            autoFocus
            data-ph-no-capture="true"
            aria-label="Enter passcode"
            placeholder="Enter passcode…"
            onChange={(e) => {
              setPasscodeInput(e.currentTarget.value);
              if (localError) setLocalError(null);
            }}
            className={`${styles.passcodeInput} ph-no-capture`}
          />
          <button
            type="button"
            aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
            onClick={() => setShowPasscode((v) => !v)}
            className={styles.passcodeToggleBtn}
          >
            {showPasscode ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        </div>

        {displayError && (
          <p className={styles.errorText} role="alert">
            {displayError}
          </p>
        )}

        <button type="submit" disabled={unlocking} className={styles.primaryBtn}>
          <Lock size={17} aria-hidden="true" />
          <span>{unlocking ? 'Unlocking…' : 'Unlock drop'}</span>
        </button>
      </form>
    </section>
  );
}
