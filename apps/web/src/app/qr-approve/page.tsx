'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Loader } from '@mantine/core';
import { Check, Laptop, Lock } from 'lucide-react';
import { getWorkspacePath } from '@/lib/hosts';
import { buildDeviceAttachParams, setStoredDeviceId } from '@/lib/mvp/device-label';
import { getWorkspaceKey } from '@/lib/mvp/key-store';
import { encryptWmkForQr } from '@/lib/mvp/qr-crypto';
import styles from '../pair/Pair.module.css';

interface WorkspaceDevice {
  id: string;
  label: string;
}

interface WorkspaceResponse {
  workspace: {
    id: string;
    max_devices: number;
  };
  devices: WorkspaceDevice[];
  deviceId: string;
}

export default function QrApprovePage() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'approving' | 'approved' | 'error'>(
    'loading'
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [publicKeyB64, setPublicKeyB64] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [currentDeviceId, setCurrentDeviceId] = useState('');
  const [maxDevices, setMaxDevices] = useState(2);
  const [devices, setDevices] = useState<WorkspaceDevice[]>([]);
  const [approvingTarget, setApprovingTarget] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const params = new URLSearchParams(window.location.search);
        const id = params.get('id')?.trim() ?? '';
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const pk = hashParams.get('k')?.trim() ?? '';

        if (!id || !pk) {
          if (!active) return;
          setStatus('error');
          setErrorMsg('Invalid QR code link.');
          return;
        }

        setChallengeId(id);
        setPublicKeyB64(pk);

        const wsQuery = buildDeviceAttachParams().toString();
        const wsUrl = wsQuery ? `/api/mvp/workspace?${wsQuery}` : '/api/mvp/workspace';
        const res = await fetch(wsUrl, { cache: 'no-store' });
        if (!res.ok) {
          if (!active) return;
          setStatus('error');
          setErrorMsg('Sign in to Lyga on this phone first, then scan the QR code again.');
          return;
        }

        const data = (await res.json()) as WorkspaceResponse;
        if (!active) return;
        setWorkspaceId(data.workspace.id);
        setCurrentDeviceId(data.deviceId ?? '');
        if (data.deviceId) {
          setStoredDeviceId(data.deviceId);
        }
        setMaxDevices(data.workspace.max_devices ?? 2);
        setDevices(Array.isArray(data.devices) ? data.devices : []);
        setStatus('ready');
      } catch {
        if (!active) return;
        setStatus('error');
        setErrorMsg('Unable to verify your device right now. Check your connection and try again.');
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleApprove = async (replaceDeviceId?: string) => {
    setStatus('approving');
    setApprovingTarget(replaceDeviceId ?? 'direct');
    try {
      const wmk = await getWorkspaceKey(workspaceId);
      if (!wmk) {
        setStatus('error');
        setErrorMsg('Encryption key not found on this device. Open Lyga on this phone first.');
        return;
      }

      const encryptedWmk = await encryptWmkForQr(wmk, publicKeyB64, challengeId);
      const res = await fetch('/api/mvp/qr-login/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: challengeId,
          encryptedWmk,
          ...(replaceDeviceId ? { replaceDeviceId } : {}),
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setStatus('error');
        setErrorMsg(err?.error ?? 'Could not approve computer sign-in.');
        return;
      }

      setStatus('approved');
    } catch {
      setStatus('error');
      setErrorMsg('Unable to encrypt and send workspace key.');
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <span className={styles.badge}>
          <Lock size={12} aria-hidden="true" />
          End-to-End Encrypted
        </span>

        {status === 'loading' && (
          <>
            <Loader color="spruce" size="md" />
            <h1 className={styles.title}>Checking device…</h1>
          </>
        )}

        {(status === 'ready' || status === 'approving') && (() => {
          const replaceableDevices =
            devices.length >= maxDevices
              ? devices.filter((d) => d.id !== currentDeviceId)
              : [];

          return (
            <>
              <Laptop size={36} color="#5eead4" aria-hidden="true" />
              <h1 className={styles.title}>Unlock this device?</h1>
              <p className={styles.desc}>
                Confirm to share your encryption key with the device you scanned.
              </p>
              {replaceableDevices.length > 0 ? (
                <div className={styles.replaceBox}>
                  <p className={styles.replaceHint}>
                    {devices.length} of {maxDevices} devices are already paired. Choose a device to
                    replace so this device can connect:
                  </p>
                  {replaceableDevices.map((dev) => (
                    <div key={dev.id} className={styles.replaceRow}>
                      <span className={styles.replaceName}>{dev.label}</span>
                      <Button
                        size="xs"
                        color="spruce"
                        loading={status === 'approving' && approvingTarget === dev.id}
                        disabled={status === 'approving'}
                        onClick={() => void handleApprove(dev.id)}
                      >
                        Replace &amp; Unlock
                      </Button>
                    </div>
                  ))}
                  <Button
                    fullWidth
                    size="xs"
                    variant="subtle"
                    color="spruce"
                    loading={status === 'approving' && approvingTarget === 'direct'}
                    disabled={status === 'approving'}
                    onClick={() => void handleApprove()}
                  >
                    Already paired? Unlock
                  </Button>
                </div>
              ) : (
                <Button
                  fullWidth
                  color="spruce"
                  loading={status === 'approving' && approvingTarget === 'direct'}
                  disabled={status === 'approving'}
                  onClick={() => void handleApprove()}
                >
                  Approve &amp; Unlock
                </Button>
              )}
            </>
          );
        })()}

        {status === 'approved' && (
          <>
            <Check size={36} color="#5eead4" aria-hidden="true" />
            <h1 className={styles.title}>Device unlocked</h1>
            <p className={styles.desc}>
              Your other device is signing in now. You can close this tab or continue to your
              workspace.
            </p>
            <Button component={Link} href={getWorkspacePath()} fullWidth color="spruce">
              Go to My Lyga
            </Button>
          </>
        )}

        {status === 'error' && (
          <>
            <h1 className={styles.title}>Could not unlock</h1>
            <p className={styles.desc}>{errorMsg}</p>
            <Button component={Link} href="/login" fullWidth color="spruce">
              Sign in on this device
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
