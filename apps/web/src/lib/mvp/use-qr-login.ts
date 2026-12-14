'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  detectDeviceName,
  getOrCreateBrowserInstanceId,
  getStoredBrowserInstanceId,
  getStoredDeviceId,
  setStoredBrowserInstanceId,
  setStoredDeviceId,
} from './device-label';
import {
  getDeviceIdentityBackup,
  saveDeviceIdentityBackup,
  saveWorkspaceKey,
  setSharedDeviceMode,
} from './key-store';
import { createEphemeralQrKey, decryptWmkFromQr } from './qr-crypto';

export function useQrLoginSession(opts: {
  enabled: boolean;
  sharedDevice?: boolean;
  onApproved: () => void;
  onError: (msg: string) => void;
}) {
  const { enabled, sharedDevice = false, onApproved, onError } = opts;
  const [qrUrl, setQrUrl] = useState('');
  const [qrExpired, setQrExpired] = useState(false);
  const [qrChallenge, setQrChallenge] = useState<{
    id: string;
    secret: string;
    qrKey: string;
  } | null>(null);
  const sessionSeqRef = useRef(0);
  const autoRenewCountRef = useRef(0);
  const sharedDeviceRef = useRef(sharedDevice);
  const onApprovedRef = useRef(onApproved);
  const onErrorRef = useRef(onError);
  sharedDeviceRef.current = sharedDevice;
  onApprovedRef.current = onApproved;
  onErrorRef.current = onError;

  const createQrSession = useCallback(async (isAutoRenew: boolean) => {
    if (!isAutoRenew) {
      autoRenewCountRef.current = 0;
    }
    const seq = ++sessionSeqRef.current;
    try {
      setQrExpired(false);
      const qrKey = createEphemeralQrKey();
      const res = await fetch('/api/mvp/qr-login', { method: 'POST' });
      if (seq !== sessionSeqRef.current) return;
      if (!res.ok) {
        setQrExpired(true);
        onErrorRef.current('Unable to start QR pairing. Refresh to try again.');
        return;
      }
      const data = (await res.json()) as { id: string; secret: string };
      if (seq !== sessionSeqRef.current) return;
      setQrChallenge({ id: data.id, secret: data.secret, qrKey });
      setQrUrl(
        `${window.location.origin}/qr-approve?id=${encodeURIComponent(data.id)}#k=${encodeURIComponent(qrKey)}`
      );
    } catch {
      if (seq !== sessionSeqRef.current) return;
      setQrExpired(true);
      onErrorRef.current('Unable to start QR pairing. Refresh to try again.');
    }
  }, []);

  const startQrSession = useCallback(() => createQrSession(false), [createQrSession]);

  useEffect(() => {
    if (enabled) {
      void startQrSession();
    }
  }, [enabled, startQrSession]);

  useEffect(() => {
    if (!enabled || !qrChallenge || qrExpired) return;
    let active = true;
    let inFlight = false;

    const pollOnce = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const label = encodeURIComponent(detectDeviceName());
        let knownDeviceId = getStoredDeviceId();
        let clientId = getStoredBrowserInstanceId();
        if (!sharedDeviceRef.current && (!knownDeviceId || !clientId)) {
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
        const deviceParam = knownDeviceId ? `&deviceId=${encodeURIComponent(knownDeviceId)}` : '';
        const clientParam = clientId ? `&clientId=${encodeURIComponent(clientId)}` : '';
        const sharedParam = `&sharedDevice=${sharedDeviceRef.current ? '1' : '0'}`;
        const res = await fetch(
          `/api/mvp/qr-login?id=${encodeURIComponent(qrChallenge.id)}&secret=${encodeURIComponent(qrChallenge.secret)}&label=${label}${deviceParam}${clientParam}${sharedParam}`,
          { cache: 'no-store' }
        );
        const data = (await res.json().catch(() => null)) as
          | { status: 'pending' | 'expired' }
          | { status: 'approved'; workspaceId: string; deviceId?: string; encryptedWmk: string }
          | { status: 'error'; error?: string }
          | null;

        if (!active || !data) return;

        if (data.status === 'expired') {
          window.clearInterval(timer);
          if (autoRenewCountRef.current < 2) {
            autoRenewCountRef.current += 1;
            void createQrSession(true);
          } else {
            setQrExpired(true);
          }
        } else if (data.status === 'error') {
          window.clearInterval(timer);
          onErrorRef.current(data.error ?? 'Could not pair device.');
          setQrExpired(true);
        } else if (data.status === 'approved') {
          window.clearInterval(timer);
          try {
            const wmk = await decryptWmkFromQr(data.encryptedWmk, qrChallenge.qrKey, qrChallenge.id);
            if (!active) return;
            setSharedDeviceMode(Boolean(sharedDeviceRef.current));
            await saveWorkspaceKey(data.workspaceId, wmk);
            if (!active) return;
            if (data.deviceId) {
              setStoredDeviceId(data.deviceId);
            }
            if (!sharedDeviceRef.current) {
              await saveDeviceIdentityBackup(data.deviceId ?? knownDeviceId, clientId);
            }
            onApprovedRef.current();
          } catch {
            if (!active) return;
            onErrorRef.current('Unable to decrypt workspace key from QR code. Refresh and try again.');
            setQrExpired(true);
          }
        }
      } catch {
        // ignore transient network poll errors
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(() => {
      void pollOnce();
    }, 4000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollOnce();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, qrChallenge, qrExpired, createQrSession]);

  return { qrUrl, qrExpired, startQrSession };
}
