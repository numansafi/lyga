'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Copy, FileText, Film, Image as ImageIcon, Lock, ShieldCheck } from 'lucide-react';
import { decryptTryDropFragment, type TryDropPayload } from '@/lib/try-drop-crypto';
import { initAnalytics, trackEvent } from '@/lib/analytics';
import styles from './TryDrop.module.css';

type DecryptState = 'loading' | 'ready' | 'invalid';

function LygaMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="48 48 160 178" fill="none" aria-hidden="true">
      <path
        stroke="currentColor"
        strokeWidth="25"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M64 94L92 66v116h100l-28 28"
      />
    </svg>
  );
}

function renderFileBadgeIcon(title: string) {
  const lower = title.toLowerCase();
  if (lower.endsWith('.mov') || lower.endsWith('.mp4') || lower.endsWith('.webm')) {
    return <Film size={16} aria-hidden="true" />;
  }
  if (
    lower.endsWith('.heic') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp')
  ) {
    return <ImageIcon size={16} aria-hidden="true" />;
  }
  return <FileText size={16} aria-hidden="true" />;
}

export function TryDropClient() {
  const [status, setStatus] = useState<DecryptState>('loading');
  const [payload, setPayload] = useState<TryDropPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    initAnalytics();
    trackEvent('try_viewed');
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const runDecrypt = async () => {
      if (window.location.hash === '#demo') {
        if (cancelled) return;
        setPayload({
          kind: 'file',
          title: 'IMG_4092.MOV',
          meta: '1.40 GB · Shared from Lyga live demo',
        });
        setStatus('ready');
        return;
      }
      const result = await decryptTryDropFragment(window.location.hash);
      if (cancelled) return;
      if (result) {
        setPayload(result);
        setStatus('ready');
      } else {
        setPayload(null);
        setStatus('invalid');
      }
    };

    void runDecrypt();

    const handleHashChange = () => {
      void runDecrypt();
    };
    window.addEventListener('hashchange', handleHashChange);

    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  const handleCopyText = () => {
    if (!payload) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(payload.title).catch(() => undefined);
    }
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1500);
  };

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.header}>
          <div className={styles.brand}>
            <LygaMark className={styles.logo} />
            <div className={styles.brandText}>
              <span className={styles.brandName}>My Lyga</span>
              <span className={styles.encryptedPill}>
                <span className={styles.mintDot} aria-hidden="true" />
                <span>Encrypted</span>
              </span>
            </div>
          </div>
        </div>

        <div className={styles.body}>
          {status === 'loading' ? (
            <div className={styles.stateBox}>
              <Lock size={18} className={styles.mintIcon} aria-hidden="true" />
              <p className={styles.stateText}>Decrypting on your device…</p>
            </div>
          ) : null}

          {status === 'ready' && payload ? (
            <>
              <div className={styles.dayPillWrap}>
                <span className={styles.dayPill}>
                  <Lock size={11} aria-hidden="true" />
                  <span>Decrypted locally on this device</span>
                </span>
              </div>

              <div className={styles.bubble}>
                <div className={styles.bubbleMeta}>Zero servers saw this</div>
                {payload.kind === 'file' ? (
                  <div className={styles.fileCard}>
                    <span className={styles.fileBadge} aria-hidden="true">
                      {renderFileBadgeIcon(payload.title)}
                    </span>
                    <span className={styles.fileCopy}>
                      <span className={styles.payloadTitle}>{payload.title}</span>
                      {payload.meta ? <span className={styles.payloadMeta}>{payload.meta}</span> : null}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className={styles.payloadTitle}>{payload.title}</div>
                    {payload.meta ? <div className={styles.payloadMeta}>{payload.meta}</div> : null}
                  </>
                )}

                <div className={styles.bubbleActions}>
                  <button type="button" className={styles.copyBtn} onClick={handleCopyText}>
                    {copied ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy text'}</span>
                  </button>
                </div>
              </div>

              <div className={styles.ctaGroup}>
                <Link href="/login?mode=signup" className={styles.primaryCta}>
                  <span>Open your free workspace</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/" className={styles.secondaryLink}>
                  Back to uselyga.com
                </Link>
              </div>
            </>
          ) : null}

          {status === 'invalid' ? (
            <div className={styles.invalidBox}>
              <h1 className={styles.invalidTitle}>Missing decryption key</h1>
              <p className={styles.invalidText}>
                This demo link is missing its local decryption key.
              </p>
              <Link href="/" className={styles.primaryCta}>
                <span>Try the live QR drop</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>

        <div className={styles.footer}>
          <ShieldCheck size={13} className={styles.mintIcon} aria-hidden="true" />
          <span>Encrypted &amp; decrypted in your browser · AES-256-GCM</span>
        </div>
      </div>
    </main>
  );
}
