'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Loader } from '@mantine/core';
import { Lock } from 'lucide-react';
import { getWorkspacePath } from '@/lib/hosts';
import { importWorkspaceKey } from '@/lib/mvp/crypto';
import {
  detectDeviceName,
  getOrCreateBrowserInstanceId,
  getStoredBrowserInstanceId,
  getStoredDeviceId,
  setStoredBrowserInstanceId,
  setStoredDeviceId,
} from '@/lib/mvp/device-label';
import {
  getDeviceIdentityBackup,
  saveDeviceIdentityBackup,
  saveWorkspaceKey,
  setSharedDeviceMode,
} from '@/lib/mvp/key-store';
import styles from './Pair.module.css';

export default function PairPage() {
  const router = useRouter();
  const [status, setStatus] = useState<'pairing' | 'error'>('pairing');
  const [errorMsg, setErrorMsg] = useState('');
  const parsedParamsRef = useRef<{ code: string; wmk: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function runPair() {
      try {
        if (!parsedParamsRef.current) {
          const params = new URLSearchParams(window.location.search);
          const code = params.get('code')?.trim() ?? '';
          const hash = window.location.hash.replace(/^#/, '');
          const hashParams = new URLSearchParams(hash);
          const wmk = hashParams.get('wmk')?.trim() ?? '';
          parsedParamsRef.current = { code, wmk };

          if (window.location.hash || window.location.search) {
            window.history.replaceState(null, '', '/pair');
          }
        }

        const { code, wmk } = parsedParamsRef.current;

        if (!code || !wmk) {
          if (!active) return;
          setStatus('error');
          setErrorMsg('Missing pairing code or encryption key in URL.');
          return;
        }

        try {
          await importWorkspaceKey(wmk);
        } catch {
          if (!active) return;
          setStatus('error');
          setErrorMsg('The encryption key in this pairing link is invalid or corrupted.');
          return;
        }

        const label = detectDeviceName();
        let knownDeviceId = getStoredDeviceId();
        let clientId = getStoredBrowserInstanceId();
        if (!knownDeviceId || !clientId) {
          const backup = await getDeviceIdentityBackup();
          if (!knownDeviceId && backup.deviceId) {
            knownDeviceId = backup.deviceId;
            setStoredDeviceId(backup.deviceId);
          }
          if (!clientId && backup.browserInstanceId) {
            clientId = backup.browserInstanceId;
            setStoredBrowserInstanceId(backup.browserInstanceId);
          }
        }
        if (!clientId) {
          clientId = getOrCreateBrowserInstanceId();
        }

        const res = await fetch('/api/mvp/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            label,
            ...(knownDeviceId ? { deviceId: knownDeviceId } : {}),
            ...(clientId ? { clientId } : {}),
          }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { error?: string } | null;
          if (!active) return;
          setStatus('error');
          setErrorMsg(err?.error ?? 'Unable to pair this device.');
          return;
        }

        const data = (await res.json()) as { workspaceId: string; deviceId?: string };
        setSharedDeviceMode(false);
        if (data.deviceId) {
          setStoredDeviceId(data.deviceId);
        }
        await Promise.all([
          saveWorkspaceKey(data.workspaceId, wmk),
          saveDeviceIdentityBackup(data.deviceId ?? knownDeviceId, clientId),
        ]);
        try {
          window.sessionStorage.setItem('lyga:notify-peer-paired', data.workspaceId);
        } catch {
          // Ignore storage restrictions (e.g. Safari private mode)
        }
        if (!active) return;
        router.replace(getWorkspacePath());
      } catch {
        if (!active) return;
        setStatus('error');
        setErrorMsg('Unable to pair this device. Check your connection and try again.');
      }
    }

    void runPair();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <span className={styles.badge}>
          <Lock size={12} aria-hidden="true" />
          End-to-End Encrypted
        </span>

        {status === 'pairing' ? (
          <>
            <Loader color="spruce" size="md" />
            <h1 className={styles.title}>Connecting to your feed…</h1>
            <p className={styles.desc}>
              Saving your encryption key locally on this device. Nothing leaves your device unencrypted.
            </p>
          </>
        ) : (
          <>
            <h1 className={styles.title}>Could not connect</h1>
            <p className={styles.desc}>{errorMsg}</p>
            <Button component={Link} href="/login" fullWidth>
              Back to sign in
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
