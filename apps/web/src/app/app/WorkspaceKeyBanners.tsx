'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import type { WorkspaceRecord } from '@/lib/mvp/constants';
import {
  decryptWmkFromApproval,
  deriveShortVerificationCode,
  encryptWmkForPublicKey,
  generateApprovalKeyPair,
  generateWorkspaceKey,
  unwrapWorkspaceKey,
  wrapWorkspaceKey,
  type WrappedWorkspaceKey,
} from '@/lib/mvp/crypto';
import { workspaceFetch } from '@/lib/mvp/client-auth';
import { getWorkspaceKey, saveWorkspaceKey } from '@/lib/mvp/key-store';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import type { WorkspaceRealtimeStatus } from '@/lib/mvp/workspace-realtime';
import styles from './Workspace.module.css';

async function verifyAndWrapWithAccountPassword(
  wmk: string,
  password: string,
  workspaceId: string
): Promise<WrappedWorkspaceKey> {
  const supabase = getSupabaseBrowser();
  if (supabase) {
    const { data: userData } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (!email) {
      throw new Error(
        'Sign in with your email and password first to verify your account password before syncing.'
      );
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error('Incorrect Lyga password. Enter your current account password.');
    }
  }
  return wrapWorkspaceKey(wmk, password, workspaceId, 'password');
}

interface PendingApprovalItem {
  id: string;
  requesterLabel: string;
  publicKeyB64: string;
  verificationCode: string;
  expiresAt: number;
}

export type UnlockSource = 'password' | 'device' | 'link' | 'reset';

interface UnlockBannerProps {
  workspace: WorkspaceRecord;
  myDeviceName: string;
  recoveryDraft: string;
  setRecoveryDraft: (v: string) => void;
  unlockingKey: boolean;
  onUnlockWithLink: (e: FormEvent) => Promise<void>;
  onUnlocked: (source?: UnlockSource) => Promise<void>;
  onApprovalRequested?: () => void;
  setErrorMsg: (msg: string | null) => void;
  setInfoMsg: (msg: string | null) => void;
}

export function WorkspaceKeyUnlockBanner({
  workspace,
  myDeviceName,
  recoveryDraft,
  setRecoveryDraft,
  unlockingKey,
  onUnlockWithLink,
  onUnlocked,
  onApprovalRequested,
  setErrorMsg,
  setInfoMsg,
}: UnlockBannerProps) {
  const [secret, setSecret] = useState('');
  const [secretError, setSecretError] = useState<string | null>(null);
  const [unlockingSecret, setUnlockingSecret] = useState(false);
  const [showLinkFallback, setShowLinkFallback] = useState(!workspace.hasWrappedKey);
  const [showResetFallback, setShowResetFallback] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resettingWorkspace, setResettingWorkspace] = useState(false);
  const [approvalState, setApprovalState] = useState<{
    id: string;
    code: string;
  } | null>(null);
  const [requestingApproval, setRequestingApproval] = useState(false);
  const approvalPrivateKeyRef = useRef<CryptoKey | null>(null);
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  useEffect(() => {
    if (!approvalState) return;
    let active = true;
    let inFlight = false;
    const poll = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const res = await workspaceFetch(
          `/api/mvp/device-approve?id=${encodeURIComponent(approvalState.id)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          status?: 'pending' | 'approved' | 'expired';
          encryptedPayload?: string;
        };
        if (!active) return;
        if (data.status === 'expired') {
          setApprovalState(null);
          approvalPrivateKeyRef.current = null;
          setErrorMsg('Approval request expired. Try again.');
          return;
        }
        if (data.status === 'approved' && data.encryptedPayload && approvalPrivateKeyRef.current) {
          const wmk = await decryptWmkFromApproval(
            data.encryptedPayload,
            approvalPrivateKeyRef.current,
            approvalState.id
          );
          if (!active) return;
          await saveWorkspaceKey(workspace.id, wmk);
          approvalPrivateKeyRef.current = null;
          setApprovalState(null);
          setInfoMsg('Workspace unlocked from your paired device.');
          await onUnlockedRef.current('device');
        }
      } catch {
        // Keep polling until expiry or success.
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [approvalState, setErrorMsg, setInfoMsg, workspace.id]);

  const handleSecretUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!secret.trim()) return;
    setUnlockingSecret(true);
    setSecretError(null);
    setErrorMsg(null);
    try {
      const keyRes = await workspaceFetch('/api/mvp/workspace/key', { cache: 'no-store' });
      if (!keyRes.ok) {
        throw new Error('Unable to load wrapped key.');
      }
      const data = (await keyRes.json()) as { wrappedKey?: WrappedWorkspaceKey | null };
      if (!data.wrappedKey) {
        throw new Error('No wrapped key found on this account.');
      }

      const wmk = await unwrapWorkspaceKey(data.wrappedKey, secret, workspace.id);
      await saveWorkspaceKey(workspace.id, wmk);
      setSecret('');
      setSecretError(null);
      setInfoMsg('Workspace unlocked.');
      await onUnlocked('password');
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('load wrapped key') || err.message.includes('No wrapped key'))
      ) {
        setSecretError(err.message);
      } else {
        setSecretError('Incorrect Lyga password. Try again, or approve from a paired device.');
      }
    } finally {
      setUnlockingSecret(false);
    }
  };

  const handleRequestDeviceApproval = async () => {
    setRequestingApproval(true);
    setErrorMsg(null);
    try {
      const { publicKeyB64, privateKey } = await generateApprovalKeyPair();
      const verificationCode = await deriveShortVerificationCode(publicKeyB64, workspace.id);
      const res = await workspaceFetch('/api/mvp/device-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKeyB64,
          verificationCode,
          label: myDeviceName || 'New Browser',
        }),
      });
      if (!res.ok) {
        throw new Error('Unable to request device approval.');
      }
      const data = (await res.json()) as { id: string };
      approvalPrivateKeyRef.current = privateKey;
      setApprovalState({ id: data.id, code: verificationCode });
      onApprovalRequested?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to request device approval.');
    } finally {
      setRequestingApproval(false);
    }
  };

  const handleResetWorkspaceKey = async (e: FormEvent) => {
    e.preventDefault();
    if (resetConfirm.trim().toUpperCase() !== 'RESET' || resetPassword.length < 6) return;
    setResettingWorkspace(true);
    setResetError(null);
    setErrorMsg(null);
    try {
      const newWmk = await generateWorkspaceKey();
      const wrapped = await verifyAndWrapWithAccountPassword(newWmk, resetPassword, workspace.id);
      const res = await workspaceFetch('/api/mvp/workspace/key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...wrapped, reset: true }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? 'Unable to reset workspace key.');
      }
      await saveWorkspaceKey(workspace.id, newWmk);
      setResetPassword('');
      setResetConfirm('');
      setShowResetFallback(false);
      setInfoMsg('Workspace reset with a new encryption key.');
      await onUnlocked('reset');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset workspace key.');
    } finally {
      setResettingWorkspace(false);
    }
  };

  return (
    <div className={styles.recoveryBanner}>
      <div className={styles.recoveryBannerText}>
        <Lock size={14} aria-hidden="true" />
        <span>
          This device doesn&apos;t have your encryption key yet. Unlock with your{' '}
          {workspace.hasWrappedKey
            ? 'password, approve from a paired device,'
            : 'paired device'}{' '}
          or use a backup recovery link.
        </span>
      </div>

      {workspace.hasWrappedKey ? (
        <form
          className={`${styles.recoveryBannerRow} ${styles.recoveryBannerRowWrap}`}
          onSubmit={(e) => void handleSecretUnlock(e)}
          noValidate
        >
          <input
            type="password"
            aria-label="Lyga password"
            aria-invalid={Boolean(secretError)}
            aria-describedby={secretError ? 'unlock-secret-error' : undefined}
            className={styles.recoveryInput}
            placeholder="Enter your Lyga password"
            value={secret}
            onChange={(e) => {
              setSecret(e.currentTarget.value);
              if (secretError) setSecretError(null);
            }}
            autoComplete="current-password"
          />
          <button
            type="submit"
            className={styles.recoveryUnlockBtn}
            disabled={unlockingSecret || secret.length < 6}
          >
            {unlockingSecret ? 'Unlocking…' : 'Unlock'}
          </button>
          {secretError && (
            <p id="unlock-secret-error" role="alert" className={styles.inlineFieldError}>
              {secretError}
            </p>
          )}
        </form>
      ) : null}

      <div className={`${styles.recoveryBannerRow} ${styles.recoveryBannerRowWrap}`}>
        {approvalState ? (
          <div className={`${styles.recoveryBannerText} ${styles.recoveryVerifyRow}`}>
            <Smartphone size={14} aria-hidden="true" />
            <span>
              Waiting for approval on your other device — match code:{' '}
              <strong className={styles.recoveryVerifyCode}>
                {approvalState.code}
              </strong>
            </span>
            <button
              type="button"
              className={styles.recoveryUnlockBtn}
              onClick={() => {
                approvalPrivateKeyRef.current = null;
                setApprovalState(null);
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.recoveryUnlockBtn}
            disabled={requestingApproval}
            onClick={() => void handleRequestDeviceApproval()}
          >
            {requestingApproval ? 'Requesting…' : 'Approve from paired device'}
          </button>
        )}

        <button
          type="button"
          className={styles.recoverySecondaryBtn}
          onClick={() => setShowLinkFallback((v) => !v)}
        >
          {showLinkFallback ? 'Hide recovery link' : 'Use backup link'}
        </button>

        <button
          type="button"
          className={styles.recoverySecondaryBtn}
          onClick={() => {
            setShowResetFallback((v) => !v);
            setResetError(null);
          }}
        >
          {showResetFallback ? 'Cancel reset' : 'Reset encrypted data'}
        </button>
      </div>

      {showResetFallback ? (
        <form
          className={styles.recoveryDangerCard}
          onSubmit={(e) => void handleResetWorkspaceKey(e)}
          noValidate
        >
          <p className={styles.recoveryDangerText}>
            Lost your old password, paired devices, and backup link? This permanently deletes all
            existing encrypted items and creates a brand-new encryption key.
          </p>
          <div className={`${styles.recoveryBannerRow} ${styles.recoveryBannerRowWrap}`}>
            <input
              type="password"
              aria-label="Current Lyga password"
              className={styles.recoveryInput}
              placeholder="Enter your current Lyga password"
              value={resetPassword}
              onChange={(e) => {
                setResetPassword(e.currentTarget.value);
                if (resetError) setResetError(null);
              }}
              autoComplete="current-password"
            />
            <input
              type="text"
              aria-label="Type RESET to confirm"
              className={styles.recoveryInput}
              placeholder="Type RESET to confirm"
              value={resetConfirm}
              onChange={(e) => setResetConfirm(e.currentTarget.value)}
            />
            <button
              type="submit"
              className={styles.dangerBtn}
              disabled={
                resettingWorkspace ||
                resetPassword.length < 6 ||
                resetConfirm.trim().toUpperCase() !== 'RESET'
              }
            >
              {resettingWorkspace ? 'Resetting…' : 'Reset & start fresh'}
            </button>
          </div>
          {resetError && (
            <p role="alert" className={styles.inlineFieldError}>
              {resetError}
            </p>
          )}
        </form>
      ) : null}

      {showLinkFallback ? (
        <form className={styles.recoveryBannerRow} onSubmit={(e) => void onUnlockWithLink(e)}>
          <input
            type="password"
            aria-label="Backup recovery link"
            autoComplete="off"
            className={styles.recoveryInput}
            placeholder="Paste your saved recovery link"
            value={recoveryDraft}
            onChange={(e) => setRecoveryDraft(e.currentTarget.value)}
          />
          <button
            type="submit"
            className={styles.recoveryUnlockBtn}
            disabled={unlockingKey || !recoveryDraft.trim()}
          >
            {unlockingKey ? 'Unlocking…' : 'Unlock'}
          </button>
        </form>
      ) : null}

      <details className={styles.keyHelpDetails}>
        <summary>How encryption keys work</summary>
        <p>
          Your encryption key stays on your devices and is never stored unencrypted on Lyga servers.
          Unlock this device using your Lyga password, 1-tap approval from an already paired
          device, or the backup recovery link you saved.
        </p>
      </details>
    </div>
  );
}

interface SetupAndApproveProps {
  workspace: WorkspaceRecord;
  realtimeStatus: WorkspaceRealtimeStatus;
  approvalSignal: number;
  needsPasswordSync?: boolean;
  onDismissPasswordSync?: () => void;
  setErrorMsg: (msg: string | null) => void;
  setInfoMsg: (msg: string | null) => void;
}

export function WorkspaceKeySetupAndApproveBanners({
  workspace,
  realtimeStatus,
  approvalSignal,
  needsPasswordSync = false,
  onDismissPasswordSync,
  setErrorMsg,
  setInfoMsg,
}: SetupAndApproveProps) {
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalItem[]>([]);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [syncPassword, setSyncPassword] = useState('');
  const [syncingPassword, setSyncingPassword] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const lastFetchedAtRef = useRef(0);
  const prevRealtimeStatusRef = useRef<WorkspaceRealtimeStatus>(realtimeStatus);

  const fetchPendingApprovals = useCallback(async () => {
    lastFetchedAtRef.current = Date.now();
    try {
      const res = await workspaceFetch('/api/mvp/device-approve', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { pending?: PendingApprovalItem[] };
      setPendingApprovals(data.pending ?? []);
    } catch {
      // Ignore transient polling failures.
    }
  }, []);

  useEffect(() => {
    void fetchPendingApprovals();
    const onVisibility = () => {
      if (!document.hidden && Date.now() - lastFetchedAtRef.current >= 60_000) {
        void fetchPendingApprovals();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchPendingApprovals]);

  useEffect(() => {
    const prev = prevRealtimeStatusRef.current;
    prevRealtimeStatusRef.current = realtimeStatus;
    if (realtimeStatus === 'connected' && prev !== 'connected') {
      void fetchPendingApprovals();
    }
  }, [realtimeStatus, fetchPendingApprovals]);

  useEffect(() => {
    if (approvalSignal > 0) {
      void fetchPendingApprovals();
    }
  }, [approvalSignal, fetchPendingApprovals]);

  // Only fall back to periodic polling when Supabase Realtime is unavailable or disconnected
  // (e.g., local mode or blocked WebSockets). When Realtime is connected, approval requests
  // arrive instantly via `{ op: 'approval' }` broadcast with zero idle polling.
  useEffect(() => {
    if (realtimeStatus !== 'unavailable' && realtimeStatus !== 'disconnected') {
      return;
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void fetchPendingApprovals();
      }
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [realtimeStatus, fetchPendingApprovals]);

  const handleApproveDevice = async (req: PendingApprovalItem) => {
    setApprovingId(req.id);
    setErrorMsg(null);
    try {
      const wmk = await getWorkspaceKey(workspace.id);
      if (!wmk) {
        throw new Error('This device does not have the workspace key.');
      }
      const encryptedPayload = await encryptWmkForPublicKey(wmk, req.publicKeyB64, req.id);
      const res = await workspaceFetch('/api/mvp/device-approve', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: req.id, encryptedPayload }),
      });
      if (!res.ok) {
        throw new Error('Approval request expired.');
      }
      setPendingApprovals((curr) => curr.filter((item) => item.id !== req.id));
      setInfoMsg(`Approved "${req.requesterLabel}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to approve device.');
    } finally {
      setApprovingId(null);
    }
  };

  const handleSyncPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (syncPassword.length < 6) return;
    setSyncingPassword(true);
    setSyncError(null);
    setErrorMsg(null);
    try {
      const wmk = await getWorkspaceKey(workspace.id);
      if (!wmk) {
        throw new Error('This device does not have the workspace key.');
      }
      const wrapped = await verifyAndWrapWithAccountPassword(wmk, syncPassword, workspace.id);
      const res = await workspaceFetch('/api/mvp/workspace/key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wrapped),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? 'Unable to sync encryption key.');
      }
      setSyncPassword('');
      onDismissPasswordSync?.();
      setInfoMsg('Encryption key synced with your current password.');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to sync encryption key.');
    } finally {
      setSyncingPassword(false);
    }
  };

  const visibleApprovals = pendingApprovals.filter((req) => !dismissedIds.includes(req.id));
  if (!needsPasswordSync && visibleApprovals.length === 0) return null;

  return (
    <>
      {needsPasswordSync ? (
        <div className={styles.recoveryBanner}>
          <div className={styles.recoveryBannerText}>
            <Lock size={14} aria-hidden="true" />
            <span>
              Sync your encryption key with your current Lyga password so future logins unlock
              automatically.
            </span>
          </div>
          <form
            className={`${styles.recoveryBannerRow} ${styles.recoveryBannerRowWrap}`}
            onSubmit={(e) => void handleSyncPassword(e)}
            noValidate
          >
            <input
              type="password"
              aria-label="Current Lyga password"
              aria-invalid={Boolean(syncError)}
              aria-describedby={syncError ? 'sync-password-error' : undefined}
              className={styles.recoveryInput}
              placeholder="Enter your current Lyga password"
              value={syncPassword}
              onChange={(e) => {
                setSyncPassword(e.currentTarget.value);
                if (syncError) setSyncError(null);
              }}
              autoComplete="current-password"
            />
            <button
              type="submit"
              className={styles.recoveryUnlockBtn}
              disabled={syncingPassword || syncPassword.length < 6}
            >
              {syncingPassword ? 'Syncing…' : 'Sync key'}
            </button>
            <button
              type="button"
              className={styles.recoverySecondaryBtn}
              disabled={syncingPassword}
              onClick={() => {
                setSyncPassword('');
                setSyncError(null);
                onDismissPasswordSync?.();
              }}
            >
              Dismiss
            </button>
            {syncError && (
              <p id="sync-password-error" role="alert" className={styles.inlineFieldError}>
                {syncError}
              </p>
            )}
          </form>
        </div>
      ) : null}
      {visibleApprovals.map((req) => (
        <div key={req.id} className={styles.recoveryBanner}>
          <div
            className={`${styles.recoveryBannerRow} ${styles.recoveryBannerRowBetween}`}
          >
            <div className={styles.recoveryBannerText}>
              <ShieldCheck size={14} aria-hidden="true" />
              <span>
                <strong>{req.requesterLabel}</strong> wants to unlock your encrypted workspace.
                Verify match code:{' '}
                <strong className={styles.recoveryVerifyCode}>
                  {req.verificationCode}
                </strong>
              </span>
            </div>
            <div className={styles.approvalActions}>
              <button
                type="button"
                className={styles.recoverySecondaryBtn}
                disabled={approvingId === req.id}
                onClick={() => setDismissedIds((curr) => [...curr, req.id])}
              >
                Dismiss
              </button>
              <button
                type="button"
                className={styles.recoveryUnlockBtn}
                disabled={approvingId === req.id}
                onClick={() => void handleApproveDevice(req)}
              >
                <Check size={14} className={styles.inlineBtnIcon} aria-hidden="true" />
                {approvingId === req.id ? 'Approving…' : 'Approve'}
              </button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
