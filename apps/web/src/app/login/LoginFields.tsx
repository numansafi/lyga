'use client';

import type { ReactNode, RefObject } from 'react';
import dynamic from 'next/dynamic';
import { Loader } from '@mantine/core';
import { Lock, RefreshCw, X } from 'lucide-react';
import styles from './Login.module.css';

const SKELETON_FINDERS: Array<[number, number]> = [
  [0, 0],
  [18, 0],
  [0, 18],
];

const SKELETON_MODULES: Array<[number, number, number?]> = [
  [8, 1, 2], [11, 1, 1], [13, 1, 3], [8, 3, 1], [10, 3, 2], [14, 3, 2],
  [9, 5, 3], [13, 5, 1], [15, 5, 1], [1, 8, 2], [4, 8, 2], [7, 8, 1],
  [17, 8, 2], [20, 8, 3], [2, 10, 1], [5, 10, 2], [18, 10, 2], [22, 10, 2],
  [1, 12, 3], [5, 12, 1], [19, 12, 2], [22, 12, 1], [2, 14, 2], [6, 14, 1],
  [17, 14, 3], [21, 14, 2], [1, 16, 1], [4, 16, 2], [8, 17, 2], [12, 17, 3],
  [17, 17, 2], [21, 17, 2], [9, 19, 1], [11, 19, 2], [15, 19, 2], [19, 19, 1],
  [22, 19, 2], [8, 21, 3], [13, 21, 2], [17, 21, 2], [21, 21, 3], [9, 23, 2],
  [14, 23, 1], [18, 23, 3], [22, 23, 1],
];

function QrLoadingFallback() {
  return (
    <div className={styles.qrPlaceholder} role="status" aria-label="Loading QR code">
      <svg
        width={204}
        height={204}
        viewBox="-1.5 -1.5 28 28"
        className={styles.qrSkeleton}
        aria-hidden="true"
        shapeRendering="geometricPrecision"
      >
        {SKELETON_FINDERS.map(([fx, fy]) => (
          <g key={`sf-${fx}-${fy}`}>
            <rect
              x={fx + 0.5}
              y={fy + 0.5}
              width={6}
              height={6}
              rx={1.7}
              fill="none"
              stroke="rgba(14, 78, 73, 0.22)"
              strokeWidth={1}
            />
            <rect
              x={fx + 2}
              y={fy + 2}
              width={3}
              height={3}
              rx={0.9}
              fill="rgba(14, 78, 73, 0.18)"
            />
          </g>
        ))}

        {SKELETON_MODULES.map(([x, y, span = 1]) => (
          <rect
            key={`sm-${x}-${y}`}
            x={x + 0.08}
            y={y + 0.08}
            width={span - 0.16}
            height={0.84}
            rx={0.42}
            fill="rgba(14, 78, 73, 0.14)"
          />
        ))}

        <rect
          x={9.25}
          y={9.25}
          width={6.5}
          height={6.5}
          rx={1.82}
          fill="#ffffff"
          stroke="rgba(204, 251, 241, 0.9)"
          strokeWidth={0.35}
        />
        <g transform="translate(9.38, 9.16) scale(0.024375)">
          <path
            d="M64 94L92 66v116h100l-28 28"
            fill="none"
            stroke="rgba(17, 94, 89, 0.3)"
            strokeWidth={28}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
}

const LygaQrCode = dynamic(
  () => import('@/components/LygaQrCode').then((m) => m.LygaQrCode),
  { ssr: false, loading: () => <QrLoadingFallback /> }
);

/** Map raw Supabase auth provider errors into plain-language recovery copy. */
export function formatAuthError(raw: string | undefined | null, fallback: string): string {
  const msg = raw?.trim() ?? '';
  if (!msg) return fallback;
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Try again or reset your password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link we sent you before signing in.';
  }
  if (lower.includes('already registered') || lower.includes('already exists')) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (lower.includes('token has expired') || lower.includes('otp_expired') || lower.includes('invalid token')) {
    return 'That link is invalid or expired. Request a new one and try again.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('security purposes')) {
    return 'Too many attempts right now. Wait a moment and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Could not reach the sign-in service. Check your connection and try again.';
  }
  return msg;
}

interface AuthEmailFieldProps {
  id: string;
  label?: string;
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  error?: string;
  autoComplete?: string;
  onChangeValue: (value: string) => void;
  onBlur: () => void;
}

export function AuthEmailField({
  id,
  label = 'Email address',
  inputRef,
  value,
  error,
  autoComplete = 'email',
  onChangeValue,
  onBlur,
}: AuthEmailFieldProps) {
  return (
    <div className={styles.fieldGroup}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        type="email"
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${styles.input} ${error ? styles.inputError : ''}`}
        placeholder="you@example.com"
        value={value}
        onChange={(e) => onChangeValue(e.currentTarget.value)}
        onBlur={onBlur}
        required
      />
      {error && (
        <p id={`${id}-error`} className={styles.fieldError} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface AuthErrorBannerProps {
  message: string;
  onDismiss: () => void;
}

export function AuthErrorBanner({ message, onDismiss }: AuthErrorBannerProps) {
  return (
    <div className={styles.errorBanner} role="alert">
      <span>{message}</span>
      <button
        type="button"
        className={styles.bannerClose}
        aria-label="Dismiss error"
        onClick={onDismiss}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

interface QrUnlockPanelProps {
  qrUrl: string;
  qrExpired: boolean;
  qrError: string | null;
  qrPaired: boolean;
  onRetry: () => void;
}

export function QrUnlockPanel({
  qrUrl,
  qrExpired,
  qrError,
  qrPaired,
  onRetry,
}: QrUnlockPanelProps) {
  return (
    <aside className={styles.qrPanel} aria-label="Unlock with your phone">
      <div className={`${styles.qrStage} ${qrPaired ? styles.qrStagePaired : ''}`}>
        <span className={`${styles.cornerBracket} ${styles.cornerTL}`} aria-hidden="true" />
        <span className={`${styles.cornerBracket} ${styles.cornerTR}`} aria-hidden="true" />
        <span className={`${styles.cornerBracket} ${styles.cornerBL}`} aria-hidden="true" />
        <span className={`${styles.cornerBracket} ${styles.cornerBR}`} aria-hidden="true" />

        <div className={styles.qrFrame}>
          {qrUrl && !qrExpired && !qrError ? (
            <>
              <LygaQrCode value={qrUrl} size={204} />
              {qrPaired && (
                <div className={styles.qrScanSuccess} role="status">
                  <span>✓ Device paired</span>
                  <span className={styles.qrScanSub}>Unlocking workspace…</span>
                </div>
              )}
            </>
          ) : (
            qrExpired || qrError ? (
              <div className={styles.qrPlaceholder}>
                <div className={styles.qrRetryWrap}>
                  <p
                    className={qrError ? styles.qrErrorText : styles.qrExpiredText}
                    role={qrError ? 'alert' : 'status'}
                  >
                    {qrError ?? 'QR code expired'}
                  </p>
                  <button type="button" className={styles.qrRefreshBtn} onClick={onRetry}>
                    <RefreshCw size={16} aria-hidden="true" />
                    <span>{qrError ? 'Retry QR' : 'Refresh QR'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <QrLoadingFallback />
            )
          )}
        </div>
      </div>

      <h2 className={styles.qrTitle}>Scan with your phone</h2>
      <p className={styles.qrCopy}>
        Already signed in on your phone? Point its camera at this code to sign in here.
      </p>
    </aside>
  );
}

interface AuthSubmitButtonProps {
  loading: boolean;
  disabled: boolean;
  loadingLabel?: string;
  icon?: ReactNode;
  children: ReactNode;
}

/** Primary submit button shared by every auth form (spruce fill, white label). */
export function AuthSubmitButton({
  loading,
  disabled,
  loadingLabel,
  icon,
  children,
}: AuthSubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={disabled}
      aria-busy={loading}
      className={styles.primaryBtn}
    >
      {loading ? <Loader size={15} color="white" aria-hidden="true" /> : icon}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
      {!loading && <span aria-hidden="true">→</span>}
    </button>
  );
}

/** Encryption badge. The explanation is real text (visually hidden), not an aria-label on a generic element. */
export function EncryptedBadge() {
  return (
    <span className={styles.e2eeBadge}>
      <span className={styles.pulseDot} aria-hidden="true" />
      <Lock size={11} aria-hidden="true" />
      <span>Encrypted</span>
      <span className={styles.srOnly}>— end-to-end, keys stay on your devices</span>
    </span>
  );
}

interface SharedDeviceToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** Single-line switch for keeping the session vs. ephemeral shared-device mode. */
export function SharedDeviceToggle({ checked, onChange }: SharedDeviceToggleProps) {
  const keepSignedIn = !checked;
  return (
    <label className={styles.sharedSwitchCard} data-checked={keepSignedIn ? 'true' : 'false'}>
      <input
        type="checkbox"
        role="switch"
        className={styles.sharedSwitchInput}
        checked={keepSignedIn}
        onChange={(e) => onChange(!e.currentTarget.checked)}
      />
      <span className={styles.sharedSwitchTitle}>Keep me signed in</span>
      <span className={styles.sharedSwitchTrack} aria-hidden="true">
        <span className={styles.sharedSwitchThumb} />
      </span>
    </label>
  );
}
