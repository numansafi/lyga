'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Mail, QrCode } from 'lucide-react';
import { validatePasswordStrength } from '@/lib/auth-validation';
import { validateAuthEmail } from '@/lib/email-validation';
import { getWorkspacePath } from '@/lib/hosts';
import {
  generateWorkspaceKey,
  unwrapWorkspaceKey,
  wrapWorkspaceKey,
  type WrappedWorkspaceKey,
} from '@/lib/mvp/crypto';
import {
  buildDeviceAttachParams,
  setStoredDeviceId,
} from '@/lib/mvp/device-label';
import { getWorkspaceKey, saveWorkspaceKey, setSharedDeviceMode } from '@/lib/mvp/key-store';
import { useQrLoginSession } from '@/lib/mvp/use-qr-login';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import { identifyUser, initAnalytics, trackEvent } from '@/lib/analytics';
import {
  AuthEmailField,
  AuthErrorBanner,
  AuthSubmitButton,
  EncryptedBadge,
  QrUnlockPanel,
  SharedDeviceToggle,
  formatAuthError,
} from './LoginFields';
import styles from './Login.module.css';

const MobileQrScannerModal = dynamic(
  () => import('./MobileQrScannerModal').then((m) => m.MobileQrScannerModal),
  { ssr: false }
);

const PASSWORD_RULES = [
  { id: 'len', label: '8+ characters', test: (p: string) => p.length >= 8 },
  { id: 'lower', label: 'Lowercase', test: (p: string) => /[a-z]/.test(p) },
  { id: 'upper', label: 'Uppercase', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'digit', label: 'Number', test: (p: string) => /\d/.test(p) },
  { id: 'symbol', label: 'Symbol', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export default function LoginPage() {
  const router = useRouter();
  const supabase = getSupabaseBrowser();
  const [isSignUp, setIsSignUp] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [secondaryLoading, setSecondaryLoading] = useState(false);
  const [sharedDevice, setSharedDevice] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [isDesktopQr, setIsDesktopQr] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrPaired, setQrPaired] = useState(false);
  const redirectTimerRef = useRef<number | null>(null);
  const showQrPanel = Boolean(!isSignUp && !pendingConfirmEmail);
  const getPostAuthPath = () => {
    if (typeof window === 'undefined') return getWorkspacePath();
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      return next;
    }
    if (params.get('plan') === 'pro') {
      const qs = new URLSearchParams();
      const currency = params.get('currency');
      const interval = params.get('interval');
      if (currency) qs.set('currency', currency);
      if (interval) qs.set('interval', interval);
      const q = qs.toString();
      return q ? `/checkout?${q}` : '/checkout';
    }
    return getWorkspacePath();
  };

  const getEmailCallbackUrl = () => {
    const postAuth = getPostAuthPath();
    if (postAuth.startsWith('/checkout')) {
      return `${window.location.origin}/auth/callback?next=${encodeURIComponent(postAuth)}`;
    }
    return `${window.location.origin}/auth/callback`;
  };

  const { qrUrl, qrExpired, startQrSession } = useQrLoginSession({
    enabled: isDesktopQr && showQrPanel,
    sharedDevice,
    onApproved: () => {
      setQrPaired(true);
      redirectTimerRef.current = window.setTimeout(() => router.replace(getPostAuthPath()), 320);
    },
    onError: (msg) => {
      if (msg.includes('2 paired devices')) {
        setErrorMsg(msg);
        setQrError('2-device limit reached');
      } else {
        setQrError(msg);
      }
    },
  });
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [requestedPlan, setRequestedPlan] = useState<'free' | 'pro' | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    initAnalytics();
    const params = new URLSearchParams(window.location.search);
    const plan = params.get('plan');
    if (plan === 'pro' || plan === 'free') {
      setRequestedPlan(plan);
    }
    if (params.get('disconnected') === '1') {
      setInfoMsg('This device was disconnected from the workspace.');
    } else if (params.get('confirmed') === '1') {
      setInfoMsg('Email confirmed! Sign in with your password to unlock your workspace.');
    } else if (params.get('mode') === 'signup') {
      setIsSignUp(true);
      trackEvent('signup_started', { plan: plan === 'pro' ? 'pro' : 'free' });
    }

    const mediaQuery = window.matchMedia('(min-width: 761px)');
    setIsDesktopQr(mediaQuery.matches);
    const onMediaChange = (e: MediaQueryListEvent) => setIsDesktopQr(e.matches);
    mediaQuery.addEventListener('change', onMediaChange);

    return () => mediaQuery.removeEventListener('change', onMediaChange);
  }, []);

  useEffect(() => {
    if (!infoMsg) return;
    const timer = window.setTimeout(() => setInfoMsg(null), 4000);
    return () => window.clearTimeout(timer);
  }, [infoMsg]);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const workspacePath = getWorkspacePath();
    router.prefetch(workspacePath);
    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    fetch('/api/auth/session', { cache: 'no-store', signal: controller.signal })
      .then((res) => {
        if (!active) return;
        if (res.ok) {
          router.replace(workspacePath);
        }
      })
      .catch(() => {
        // Stay on /login when session check fails or times out
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [router]);

  const syncWrappedKeyForPasswordAuth = async (passwordForWrap: string) => {
    try {
      const keyQuery = buildDeviceAttachParams().toString();
      const keyUrl = keyQuery ? `/api/mvp/workspace/key?${keyQuery}` : '/api/mvp/workspace/key';
      const keyRes = await fetch(keyUrl, { cache: 'no-store' });
      if (!keyRes.ok) return;
      const data = (await keyRes.json()) as {
        workspaceId?: string;
        deviceId?: string;
        hasWrappedKey?: boolean;
        hasExistingData?: boolean;
        wrappedKey?: WrappedWorkspaceKey | null;
      };
      if (!data.workspaceId) return;
      if (data.deviceId) {
        setStoredDeviceId(data.deviceId);
      }

      const localWmk = await getWorkspaceKey(data.workspaceId);
      if (data.hasWrappedKey && data.wrappedKey) {
        if (!localWmk && data.wrappedKey.kind === 'password') {
          try {
            const wmk = await unwrapWorkspaceKey(
              data.wrappedKey,
              passwordForWrap,
              data.workspaceId
            );
            await saveWorkspaceKey(data.workspaceId, wmk);
          } catch {
            // Password may have been reset without re-wrapping; /app unlock banner handles fallback.
          }
        }
        return;
      }

      if (!localWmk && data.hasExistingData) {
        return;
      }

      const wmk = localWmk || (await generateWorkspaceKey());
      if (!localWmk) {
        await saveWorkspaceKey(data.workspaceId, wmk);
      }
      const wrapped = await wrapWorkspaceKey(wmk, passwordForWrap, data.workspaceId, 'password');
      await fetch('/api/mvp/workspace/key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wrapped),
      });
    } catch {
      // Non-fatal: /app unlock flow handles recovery if key sync fails.
    }
  };

  const exchangeSession = async (accessToken: string, passwordForWrap?: string) => {
    setSharedDeviceMode(sharedDevice);
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken, sharedDevice }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(err?.error ?? 'Unable to complete sign-in.');
    }
    if (passwordForWrap) {
      await syncWrappedKeyForPasswordAuth(passwordForWrap);
    }
    router.replace(getPostAuthPath());
  };

  const handleDevLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const check = validateAuthEmail(email);
    if (!check.valid) {
      setFieldErrors({ email: check.error ?? 'Please enter a valid email address.' });
      emailInputRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setLoading(true);
    let redirecting = false;
    try {
      setSharedDeviceMode(sharedDevice);
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ devEmail: check.normalized, sharedDevice }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? 'Unable to sign in.');
        return;
      }
      redirecting = true;
      router.replace(getPostAuthPath());
    } catch {
      setErrorMsg('Unable to reach sign-in service.');
    } finally {
      if (!redirecting) {
        setLoading(false);
      }
    }
  };

  const handleEmailBlur = () => {
    if (!email.trim()) return;
    const check = validateAuthEmail(email);
    setFieldErrors((prev) => ({
      ...prev,
      email: check.valid ? undefined : (check.error ?? 'Please enter a valid email address.'),
    }));
  };

  const handlePasswordBlur = () => {
    if (!password) return;
    setFieldErrors((prev) => ({
      ...prev,
      password: isSignUp
        ? (validatePasswordStrength(password) ?? undefined)
        : password.length < 6
          ? 'Password must be at least 6 characters.'
          : undefined,
    }));
  };

  const handleForgotPassword = async () => {
    if (!supabase) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setFieldErrors({ email: 'Enter your email above to reset your password.' });
      emailInputRef.current?.focus();
      return;
    }
    const check = validateAuthEmail(email);
    if (!check.valid) {
      setFieldErrors({ email: check.error ?? 'Please enter a valid email address.' });
      emailInputRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setSecondaryLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(check.normalized, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      if (error) {
        setErrorMsg(formatAuthError(error.message, 'Unable to send password reset email.'));
        return;
      }
      setInfoMsg('If an account exists for that email, we sent a password reset link.');
    } catch {
      setErrorMsg('Unable to send password reset email.');
    } finally {
      setSecondaryLoading(false);
    }
  };

  const handlePasswordAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const check = validateAuthEmail(email);
    const nextErrors: {
      email?: string;
      password?: string;
    } = {};
    if (!check.valid) {
      nextErrors.email = check.error ?? 'Please enter a valid email address.';
    }
    if (isSignUp) {
      const pwError = validatePasswordStrength(password);
      if (pwError) nextErrors.password = pwError;
    } else if (password.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }
    if (nextErrors.email || nextErrors.password) {
      setFieldErrors(nextErrors);
      if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }
    setFieldErrors({});
    setLoading(true);
    let redirecting = false;
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: check.normalized,
          password,
          options: {
            emailRedirectTo: getEmailCallbackUrl(),
          },
        });
        if (error) {
          setErrorMsg(formatAuthError(error.message, 'Unable to create account.'));
          return;
        }
        if (data.session?.access_token && data.user?.email_confirmed_at) {
          if (data.user.id) {
            identifyUser(data.user.id, { plan: requestedPlan ?? 'free' });
          }
          trackEvent('signup_completed', { plan: requestedPlan ?? 'free' });
          await exchangeSession(data.session.access_token, password);
          redirecting = true;
        } else if (data.user?.identities && data.user.identities.length === 0) {
          setIsSignUp(false);
          setPassword('');
          setErrorMsg('An account with this email already exists. Sign in instead.');
        } else {
          if (data.user?.id) {
            identifyUser(data.user.id, { plan: requestedPlan ?? 'free' });
          }
          trackEvent('signup_completed', { plan: requestedPlan ?? 'free' });
          if (data.session) {
            await supabase.auth.signOut().catch(() => undefined);
          }
          setIsSignUp(false);
          setPassword('');
          setPendingConfirmEmail(check.normalized);
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: check.normalized,
          password,
        });
        if (error || !data.session?.access_token) {
          setErrorMsg(formatAuthError(error?.message, 'Incorrect email or password.'));
          return;
        }
        if (data.user?.id) {
          identifyUser(data.user.id);
        }
        await exchangeSession(data.session.access_token, password);
        redirecting = true;
      }
    } catch (err) {
      setErrorMsg(
        formatAuthError(err instanceof Error ? err.message : null, 'Authentication failed.')
      );
    } finally {
      if (!redirecting) {
        setLoading(false);
      }
    }
  };

  return (
    <main className={styles.page}>
      {infoMsg && (
        <div className={styles.floatingInfoToast} role="status" aria-live="polite">
          <span className={styles.floatingInfoDot} aria-hidden="true" />
          <span>{infoMsg}</span>
        </div>
      )}
      <div className={`${styles.shell} ${!showQrPanel ? styles.shellSingle : ''}`}>
        <div className={styles.card}>
          <div className={styles.topRow}>
            <Link href="/" className={styles.brand} aria-label="LYGA — Back to home">
              <svg width="24" height="24" viewBox="48 48 160 178" fill="none" aria-hidden="true">
                <path
                  stroke="#5EEAD4"
                  strokeWidth="28"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M64 94L92 66v116h100l-28 28"
                />
              </svg>
              <span>LYGA</span>
            </Link>
            <EncryptedBadge />
          </div>

          <h1 className={styles.title}>
            {pendingConfirmEmail
              ? 'Check your email'
              : supabase
                ? isSignUp
                  ? 'Create a new account'
                  : 'Sign in to Lyga'
                : 'Sign in to Lyga'}
          </h1>
          {requestedPlan === 'pro' && !pendingConfirmEmail && (
            <p className={styles.planNotice}>
              Sign in to continue with Lyga Pro (Founder Rate).
            </p>
          )}

        {pendingConfirmEmail && supabase ? (
              <form
                className={styles.form}
                onSubmit={(e) => {
                  e.preventDefault();
                  void (async () => {
                    setErrorMsg(null);
                    setSecondaryLoading(true);
                    try {
                      const { error } = await supabase.auth.resend({
                        type: 'signup',
                        email: pendingConfirmEmail,
                        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
                      });
                      if (error) {
                        setErrorMsg(formatAuthError(error.message, 'Unable to resend confirmation email.'));
                      } else {
                        setInfoMsg(`Sent a new confirmation link to ${pendingConfirmEmail}.`);
                      }
                    } catch (err) {
                      setErrorMsg(
                        formatAuthError(
                          err instanceof Error ? err.message : null,
                          'Unable to resend confirmation email.'
                        )
                      );
                    } finally {
                      setSecondaryLoading(false);
                    }
                  })();
                }}
              >
                <div className={styles.otpSubtitle}>
                  <Mail size={16} aria-hidden="true" />
                  <span>
                    We sent a confirmation link to <strong>{pendingConfirmEmail}</strong>. Open the
                    link in your email to activate your account, then sign in.
                  </span>
                </div>
                {errorMsg && <AuthErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
                <AuthSubmitButton
                  loading={secondaryLoading}
                  disabled={secondaryLoading}
                  loadingLabel="Sending…"
                >
                  Resend confirmation email
                </AuthSubmitButton>
                <div className={styles.authSwitchRow}>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    disabled={secondaryLoading}
                    onClick={() => {
                      setEmail(pendingConfirmEmail);
                      setPendingConfirmEmail(null);
                      setIsSignUp(false);
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                  >
                    Back to sign in
                  </button>
                </div>
              </form>
        ) : supabase ? (
              <form
                key={isSignUp ? 'signup' : 'signin'}
                className={styles.form}
                noValidate
                onSubmit={(e) => void handlePasswordAuth(e)}
              >
                <AuthEmailField
                  id="login-password-email"
                  inputRef={emailInputRef}
                  value={email}
                  error={fieldErrors.email}
                  onChangeValue={(value) => {
                    setEmail(value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    if (errorMsg) setErrorMsg(null);
                  }}
                  onBlur={handleEmailBlur}
                />
                <div className={styles.fieldGroup}>
                  <div className={styles.labelRow}>
                    <label htmlFor="login-password" className={styles.label}>
                      Password
                    </label>
                    {!isSignUp && (
                      <button
                        type="button"
                        className={styles.inlineLinkBtn}
                        disabled={loading || secondaryLoading}
                        onClick={() => void handleForgotPassword()}
                      >
                        {secondaryLoading ? 'Sending reset link…' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                  <div className={styles.passwordWrap}>
                    <input
                      id="login-password"
                      ref={passwordInputRef}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isSignUp ? 'new-password' : 'current-password'}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={
                        fieldErrors.password
                          ? 'login-password-error'
                          : isSignUp
                            ? 'login-password-hint'
                            : undefined
                      }
                      className={`${styles.input} ${styles.passwordInput} ${fieldErrors.password ? styles.inputError : ''}`}
                      placeholder={isSignUp ? 'Create a password' : 'Enter your password'}
                      minLength={isSignUp ? 8 : 6}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.currentTarget.value);
                        if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onBlur={handlePasswordBlur}
                      required
                    />
                    <button
                      type="button"
                      className={styles.eyeBtn}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                  {fieldErrors.password ? (
                    <p id="login-password-error" className={styles.fieldError} role="alert">
                      {fieldErrors.password}
                    </p>
                  ) : isSignUp ? (
                    password.length > 0 ? (
                      <div id="login-password-hint" className={styles.pwChecklist} aria-live="polite">
                        {PASSWORD_RULES.map((rule) => {
                          const met = rule.test(password);
                          return (
                            <span
                              key={rule.id}
                              className={`${styles.pwRule} ${met ? styles.pwRuleMet : ''}`}
                            >
                              {met ? '✓' : '•'} {rule.label}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p id="login-password-hint" className={styles.fieldHint}>
                        At least 8 characters with uppercase, lowercase, a number, and a symbol
                      </p>
                    )
                  ) : null}
                </div>
                {!isSignUp && (
                  <SharedDeviceToggle checked={sharedDevice} onChange={setSharedDevice} />
                )}
                {errorMsg && <AuthErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
                <AuthSubmitButton
                  loading={loading}
                  disabled={loading || secondaryLoading}
                  loadingLabel={isSignUp ? 'Creating account…' : 'Signing in…'}
                >
                  {isSignUp ? 'Create account' : 'Sign in'}
                </AuthSubmitButton>
                {!isSignUp && !isDesktopQr && (
                  <button
                    type="button"
                    className={styles.mobileQrScanBtn}
                    disabled={loading || secondaryLoading}
                    onClick={() => setScannerOpen(true)}
                  >
                    <QrCode size={15} aria-hidden="true" />
                    <span>Scan QR from another device</span>
                  </button>
                )}
                <div className={styles.authSwitchRow}>
                  <span className={styles.authSwitchHint}>
                    {isSignUp ? 'Already have an account?' : 'New to Lyga?'}
                  </span>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    disabled={loading}
                    onClick={() => {
                      const nextIsSignUp = !isSignUp;
                      setIsSignUp(nextIsSignUp);
                      if (nextIsSignUp) {
                        trackEvent('signup_started', { plan: requestedPlan ?? 'free' });
                      }
                      setEmail('');
                      setPassword('');
                      setShowPassword(false);
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setFieldErrors({});
                    }}
                  >
                    {isSignUp ? 'Sign in' : 'Create new account'}
                  </button>
                </div>
              </form>
        ) : (
          <form className={styles.form} noValidate onSubmit={(e) => void handleDevLogin(e)}>
            <AuthEmailField
              id="login-dev-email"
              label="Local dev email"
              inputRef={emailInputRef}
              value={email}
              error={fieldErrors.email}
              onChangeValue={(value) => {
                setEmail(value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                if (errorMsg) setErrorMsg(null);
              }}
              onBlur={handleEmailBlur}
            />
            <SharedDeviceToggle checked={sharedDevice} onChange={setSharedDevice} />
            {errorMsg && <AuthErrorBanner message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
            <AuthSubmitButton
              loading={loading}
              disabled={loading || secondaryLoading}
              loadingLabel="Signing in…"
            >
              Continue in local dev
            </AuthSubmitButton>
          </form>
        )}
        {scannerOpen && (
          <MobileQrScannerModal
            opened={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onDetected={(pairPath) => {
              setScannerOpen(false);
              router.replace(pairPath);
            }}
          />
        )}

        </div>

        {showQrPanel && (
          <QrUnlockPanel
            qrUrl={qrUrl}
            qrExpired={qrExpired}
            qrError={qrError}
            qrPaired={qrPaired}
            onRetry={() => {
              setQrError(null);
              setErrorMsg(null);
              void startQrSession();
            }}
          />
        )}
      </div>
    </main>
  );
}
