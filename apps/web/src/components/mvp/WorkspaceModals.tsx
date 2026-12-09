'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { Check, Eye, EyeOff, FileArchive, FileText, Paperclip, ShieldCheck, Sparkles, X } from 'lucide-react';
import { CipherSealAvatar } from '@/components/mvp/CipherSealAvatar';
import { type WorkspaceRecord } from '@/lib/mvp/constants';
import { wrapWorkspaceKey } from '@/lib/mvp/crypto';
import {
  EXPORT_ZIP_CATEGORIES,
  formatBytes,
  isHeicItem,
  summarizeExportSelection,
  type DecryptedFeedItem,
  type ExportZipCategory,
} from '@/lib/mvp/feed-selectors';
import { getWorkspaceKey } from '@/lib/mvp/key-store';
import {
  CURRENCY_PRICING,
  detectBrowserCurrency,
  PLANS,
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '@/lib/pricingplan';
import { validatePasswordStrength } from '@/lib/auth-validation';
import { trackEvent } from '@/lib/analytics';
import { buildUpgradePromptCopy, type UpgradeContext } from '@/lib/mvp/upgrade-context';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import styles from '@/app/app/Workspace.module.css';

const DARK_MODAL_CLASSNAMES = {
  inner: styles.darkModalInner,
  content: styles.darkModalContent,
  header: styles.darkModalHeader,
  title: styles.darkModalTitle,
  close: styles.darkModalClose,
  body: styles.darkModalBody,
};

const FEEDBACK_PLACEHOLDERS: Record<'idea' | 'bug' | 'other', string> = {
  idea: 'What would make Lyga more useful for you?',
  bug: 'What happened, and what did you expect instead?',
  other: 'Questions, billing, or anything else on your mind…',
};

const MAX_FEEDBACK_FILES = 3;
const MAX_FEEDBACK_FILE_BYTES = 5 * 1024 * 1024;

interface FeedbackAttachmentItem {
  id: string;
  file: File;
  previewUrl: string | null;
}

export function FeedbackModal({
  opened,
  submitting,
  onClose,
  onSubmit,
}: {
  opened: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (category: 'bug' | 'idea' | 'other', text: string, files: File[]) => Promise<boolean>;
}) {
  const [category, setCategory] = useState<'bug' | 'idea' | 'other'>('idea');
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<FeedbackAttachmentItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentsRef = useRef<FeedbackAttachmentItem[]>([]);
  attachmentsRef.current = attachments;

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      for (const item of attachmentsRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const clearAttachments = () => {
    for (const item of attachmentsRef.current) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    setAttachments([]);
  };

  const addFiles = (fileList: FileList | File[]) => {
    setAttachError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const currentCount = attachmentsRef.current.length;
    if (currentCount >= MAX_FEEDBACK_FILES) {
      setAttachError(`You can attach up to ${MAX_FEEDBACK_FILES} files.`);
      return;
    }

    const nextItems: FeedbackAttachmentItem[] = [];
    for (const file of incoming) {
      if (currentCount + nextItems.length >= MAX_FEEDBACK_FILES) {
        setAttachError(`Only the first ${MAX_FEEDBACK_FILES} files were added.`);
        break;
      }
      if (file.size > MAX_FEEDBACK_FILE_BYTES) {
        setAttachError(`"${file.name}" exceeds the 5 MB attachment limit.`);
        continue;
      }
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      nextItems.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
      });
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachError(null);
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const canSubmit = !submitting && (text.trim().length > 0 || attachments.length > 0);

  const handleSubmit = () => {
    if (!canSubmit) return;
    const files = attachments.map((item) => item.file);
    void onSubmit(category, text, files).then((ok) => {
      if (!ok) return;
      setSent(true);
      setText('');
      setAttachError(null);
      clearAttachments();
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 1100);
    });
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Send feedback"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      {sent ? (
        <p className={`${styles.modalConfirmCopy} ${styles.modalConfirmSuccess}`}>
          Thanks — your feedback has been sent!
        </p>
      ) : (
        <div className={styles.modalStack}>
          <div className={styles.feedbackPills} role="group" aria-label="Feedback category">
            {(
              [
                ['idea', 'Idea'],
                ['bug', 'Bug'],
                ['other', 'Other'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={category === key}
                className={`${styles.feedbackPill} ${
                  category === key ? styles.feedbackPillActive : ''
                }`}
                onClick={() => setCategory(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            className={`${styles.feedbackComposer} ${dragOver ? styles.feedbackComposerDragOver : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                addFiles(e.dataTransfer.files);
              }
            }}
          >
            <textarea
              className={styles.feedbackComposerTextarea}
              aria-label="Feedback message"
              rows={4}
              maxLength={2000}
              placeholder={FEEDBACK_PLACEHOLDERS[category]}
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              onPaste={(e) => {
                const pastedFiles: File[] = [];
                for (const item of Array.from(e.clipboardData?.items ?? [])) {
                  if (item.kind === 'file') {
                    const file = item.getAsFile();
                    if (file) pastedFiles.push(file);
                  }
                }
                if (pastedFiles.length > 0) {
                  addFiles(pastedFiles);
                }
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
            {attachments.length > 0 && (
              <div className={styles.feedbackAttachmentList}>
                {attachments.map((item) => (
                  <div key={item.id} className={styles.feedbackAttachmentChip}>
                    {item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className={styles.feedbackAttachmentThumb}
                      />
                    ) : (
                      <span className={styles.feedbackAttachmentIcon} aria-hidden="true">
                        <FileText size={14} />
                      </span>
                    )}
                    <span className={styles.feedbackAttachmentName} title={item.file.name}>
                      {item.file.name}
                    </span>
                    <span className={styles.feedbackAttachmentSize}>
                      {formatBytes(item.file.size)}
                    </span>
                    <button
                      type="button"
                      className={styles.feedbackAttachmentRemove}
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => removeAttachment(item.id)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.feedbackComposerBar}>
              <button
                type="button"
                className={styles.feedbackAttachBtn}
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting || attachments.length >= MAX_FEEDBACK_FILES}
              >
                <Paperclip size={14} aria-hidden="true" />
                <span>Attach file or screenshot</span>
              </button>
              <span className={styles.feedbackPasteHint}>Ctrl+V to paste</span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              style={{ display: 'none' }}
              accept="image/*,.pdf,.txt,.log,.json,.zip"
              className={styles.hiddenFileInput}
              onChange={(e) => {
                if (e.currentTarget.files?.length) {
                  addFiles(e.currentTarget.files);
                  e.currentTarget.value = '';
                }
              }}
            />
          </div>
          {attachError && <p className={styles.feedbackAttachError}>{attachError}</p>}
          <div className={styles.feedbackModalFoot}>
            <span className={styles.feedbackReassurance}>We read all feedback</span>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryBtn} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={!canSubmit}
                onClick={handleSubmit}
              >
                {submitting ? 'Sending…' : 'Send feedback'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function ClearFeedModal({
  opened,
  itemCount,
  clearing,
  onClose,
  onConfirm,
}: {
  opened: boolean;
  itemCount: number;
  clearing: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Clear all storage?"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        <p className={styles.modalConfirmCopy}>
          This permanently deletes{' '}
          {itemCount === 1 ? 'the 1 item' : `all ${itemCount} items`} and any encrypted
          files from your storage. Your account and paired devices stay intact.
        </p>
        <div className={styles.modalActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.dangerBtn}
            disabled={clearing}
            onClick={onConfirm}
          >
            {clearing ? 'Clearing…' : 'Clear all storage'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DeleteAccountModal({
  opened,
  deleting,
  onClose,
  onConfirm,
}: {
  opened: boolean;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [confirmText, setConfirmText] = useState('');

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Delete account"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        <p className={styles.modalConfirmCopy}>
          This permanently deletes your account, all stored items and encrypted files in your
          storage, paired devices, and local encryption keys. This cannot be undone.
        </p>
        <input
          type="text"
          className={styles.modalInput}
          aria-label="Type DELETE to confirm account deletion"
          placeholder="Type DELETE to confirm"
          value={confirmText}
          onChange={(e) => setConfirmText(e.currentTarget.value)}
        />
        <div className={styles.modalActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.dangerBtn}
            disabled={deleting || confirmText.trim().toUpperCase() !== 'DELETE'}
            onClick={onConfirm}
          >
            {deleting ? 'Deleting…' : 'Permanently delete'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EditItemModal({
  opened,
  initialText,
  saving,
  onClose,
  onSave,
}: {
  opened: boolean;
  initialText: string;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: string) => void;
}) {
  const [draft, setDraft] = useState(initialText);

  useEffect(() => {
    setDraft(initialText);
  }, [initialText]);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Edit message"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.previewModalBody}>
        <textarea
          rows={5}
          className={styles.editTextarea}
          aria-label="Edit message text"
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !saving && draft.trim()) {
              e.preventDefault();
              onSave(draft);
            }
          }}
        />
        <div className={styles.previewFooter}>
          <span className={styles.previewMetaText}>Re-encrypts for all paired devices</span>
          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryBtn} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={saving || !draft.trim()}
              onClick={() => onSave(draft)}
            >
              <span>{saving ? 'Saving…' : 'Save changes'}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ProUpgradeModal({
  opened,
  context = null,
  onClose,
  onContinue,
}: {
  opened: boolean;
  context?: UpgradeContext | null;
  onClose: () => void;
  onContinue: (interval: 'monthly' | 'yearly', currency: SupportedCurrency) => void;
}) {
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('yearly');
  const [currency, setCurrency] = useState<SupportedCurrency>('gbp');
  const copy = buildUpgradePromptCopy(context);
  const pricePlan = CURRENCY_PRICING[currency];

  useEffect(() => {
    try {
      const saved = localStorage.getItem('lyga:currency');
      if (saved === 'gbp' || saved === 'usd' || saved === 'eur') {
        setCurrency(saved);
        return;
      }
    } catch {
      // Ignore storage access errors
    }
    setCurrency(detectBrowserCurrency());
  }, []);

  const handleSelectCurrency = (next: SupportedCurrency) => {
    setCurrency(next);
    try {
      localStorage.setItem('lyga:currency', next);
    } catch {
      // Ignore storage access errors
    }
  };

  useEffect(() => {
    if (!opened) return;
    trackEvent('pro_modal_opened', { reason: copy.analyticsReason });
  }, [opened, copy.analyticsReason]);

  const handleDismiss = () => {
    trackEvent('pro_modal_dismissed', { reason: copy.analyticsReason, interval });
    onClose();
  };

  const ctaLabel = context
    ? copy.ctaLabel
    : interval === 'yearly'
      ? `Start Pro — ${pricePlan.proYearlyMonthlyLabel}/mo →`
      : `Start Pro — ${pricePlan.proMonthlyLabel}/mo →`;

  return (
    <Modal
      opened={opened}
      onClose={handleDismiss}
      title="Upgrade to Lyga Pro"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        {context ? (
          <div className={styles.proContextCallout} role="note">
            <div className={styles.proContextHeadline}>{copy.headline}</div>
            <p className={styles.proContextDetail}>{copy.detail}</p>
          </div>
        ) : (
          <p className={styles.proSubtitle}>
            {PLANS.pro.maxStorageLabel} encrypted vault · {PLANS.pro.maxFileLabel} files · never expires.
          </p>
        )}

        <div className={styles.proCurrencyRow} role="group" aria-label="Currency">
          {SUPPORTED_CURRENCIES.map((code) => {
            const item = CURRENCY_PRICING[code];
            const active = currency === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                className={`${styles.proCurrencyBtn} ${active ? styles.proCurrencyBtnActive : ''}`}
                onClick={() => handleSelectCurrency(code)}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className={styles.proPlanGrid} role="radiogroup" aria-label="Billing interval">
          <button
            type="button"
            role="radio"
            aria-checked={interval === 'yearly'}
            className={`${styles.proPlanCard} ${
              interval === 'yearly' ? styles.proPlanCardActive : ''
            }`}
            onClick={() => setInterval('yearly')}
          >
            <div className={styles.proPlanTop}>
              <span className={styles.proPlanName}>Yearly</span>
              <span className={styles.proPlanBadge}>{PLANS.pro.yearlySaveLabel}</span>
            </div>
            <div className={styles.proPlanPriceRow}>
              <span className={styles.proPlanPrice}>{pricePlan.proYearlyMonthlyLabel}</span>
              <span className={styles.proPlanUnit}>/mo</span>
            </div>
            <div className={styles.proPlanSub}>Billed {pricePlan.proYearlyTotalLabel}</div>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={interval === 'monthly'}
            className={`${styles.proPlanCard} ${
              interval === 'monthly' ? styles.proPlanCardActive : ''
            }`}
            onClick={() => setInterval('monthly')}
          >
            <div className={styles.proPlanTop}>
              <span className={styles.proPlanName}>Monthly</span>
              <span className={styles.proPlanStrike}>{pricePlan.proRegularMonthlyLabel}</span>
            </div>
            <div className={styles.proPlanPriceRow}>
              <span className={styles.proPlanPrice}>{pricePlan.proMonthlyLabel}</span>
              <span className={styles.proPlanUnit}>/mo</span>
            </div>
            <div className={styles.proPlanSub}>Founder Rate</div>
          </button>
        </div>

        <ul className={styles.proBenefitsGrid} aria-label="Included in Pro">
          <li className={styles.proBenefitItem}>
            <Check size={14} className={styles.proBenefitIcon} aria-hidden="true" />
            <span>{PLANS.pro.maxFileLabel} files · {PLANS.pro.maxStorageLabel} vault</span>
          </li>
          <li className={styles.proBenefitItem}>
            <Check size={14} className={styles.proBenefitIcon} aria-hidden="true" />
            <span>Never expires · {PLANS.pro.maxDevices} devices</span>
          </li>
          <li className={styles.proBenefitItem}>
            <Check size={14} className={styles.proBenefitIcon} aria-hidden="true" />
            <span>Auto-save to PC/Mac folder</span>
          </li>
          <li className={styles.proBenefitItem}>
            <Check size={14} className={styles.proBenefitIcon} aria-hidden="true" />
            <span>HEIC → JPG &amp; Share albums</span>
          </li>
        </ul>

        <button
          type="button"
          className={`${styles.primaryBtn} ${styles.proPrimaryFullBtn}`}
          onClick={() => {
            trackEvent('pro_checkout_clicked', {
              reason: copy.analyticsReason,
              interval,
              currency,
            });
            onClose();
            onContinue(interval, currency);
          }}
        >
          <Sparkles size={13} className={styles.inlineBtnIcon} aria-hidden="true" />
          <span>{ctaLabel}</span>
        </button>

        <div className={styles.proFooterRow}>
          <button type="button" className={styles.proCancelBtn} onClick={handleDismiss}>
            Cancel
          </button>
          <span className={styles.proReassurance}>
            Cancel anytime in 1 click · Stripe
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function SettingsModal({
  opened,
  onClose,
  userEmail,
  workspacePlan,
  storageSummary,
  workspaceId,
  pairUrl,
  recoveryCopied,
  recoveryBackedUp,
  onCopyRecoveryLink,
  itemsCount,
  exportingZip,
  onExportZip,
  onOpenClearFeed,
  onOpenDeleteAccount,
}: {
  opened: boolean;
  onClose: () => void;
  userEmail: string | null;
  workspacePlan?: WorkspaceRecord['plan'];
  storageSummary: string;
  workspaceId?: string | null;
  pairUrl: string;
  recoveryCopied: boolean;
  recoveryBackedUp: boolean;
  onCopyRecoveryLink: () => void;
  itemsCount: number;
  exportingZip: boolean;
  onExportZip: () => void;
  onOpenClearFeed: () => void;
  onOpenDeleteAccount: () => void;
}) {
  const accountInitial = (userEmail?.trim()?.[0] || 'L').toUpperCase();
  const [pwExpanded, setPwExpanded] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [updatingPw, setUpdatingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const resetPwState = () => {
    setPwExpanded(false);
    setCurrentPassword('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setPwError(null);
  };

  useEffect(() => {
    if (!opened) {
      resetPwState();
      setPwSuccess(null);
    }
  }, [opened]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Enter your current password.');
      return;
    }
    const pwStrengthError = validatePasswordStrength(password);
    if (pwStrengthError) {
      setPwError(pwStrengthError);
      return;
    }
    if (password === currentPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }
    if (confirmPassword !== password) {
      setPwError('Passwords do not match.');
      return;
    }

    const supabase = getSupabaseBrowser();
    if (!supabase) {
      setPwError('Authentication service is unavailable.');
      return;
    }

    setUpdatingPw(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setPwError('Sign in with your email and password on this browser to change your password.');
        return;
      }

      const { error } = await supabase.auth.updateUser({
        password,
        current_password: currentPassword,
      });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('auth session missing')) {
          setPwError('Sign in with your email and password on this browser to change your password.');
        } else {
          setPwError(error.message);
        }
        return;
      }

      let syncNote: string | null = null;
      if (workspaceId) {
        try {
          const localWmk = await getWorkspaceKey(workspaceId);
          if (localWmk) {
            const wrapped = await wrapWorkspaceKey(localWmk, password, workspaceId, 'password');
            const putRes = await fetch('/api/mvp/workspace/key', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(wrapped),
            });
            if (!putRes.ok) {
              syncNote = 'Password updated, but your encrypted key could not sync automatically.';
            }
          }
        } catch {
          syncNote = 'Password updated, but your encrypted key could not sync automatically.';
        }
      }

      resetPwState();
      setPwSuccess(syncNote ?? 'Password updated.');
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Settings"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        <div className={styles.settingsCard}>
          <div className={styles.settingsCardRow}>
            <div className={styles.settingsAccountIdentity}>
              <CipherSealAvatar
                seed={userEmail ?? 'lyga'}
                initial={accountInitial}
                isPro={workspacePlan === 'pro'}
                size={36}
              />
              <div className={styles.settingsTextCol}>
                <div className={styles.settingsCardTitle}>{userEmail ?? 'Signed in'}</div>
                <div className={styles.settingsCardSub}>{storageSummary}</div>
              </div>
            </div>
            <span className={styles.accountPlanPill}>
              {workspacePlan === 'pro' ? 'Pro' : 'Free'}
            </span>
          </div>
        </div>

        <div className={styles.settingsSection}>
          <div className={styles.settingsSectionLabel}>Security</div>
          <div className={styles.settingsCard}>
            <div className={styles.settingsCardRow}>
              <div className={styles.settingsTextCol}>
                <div className={styles.settingsCardTitle}>Password</div>
                <div className={styles.settingsCardSub}>••••••••••••</div>
              </div>
              <button
                type="button"
                className={styles.settingsBtnQuiet}
                onClick={() => {
                  setPwSuccess(null);
                  if (pwExpanded) {
                    resetPwState();
                  } else {
                    setPwExpanded(true);
                  }
                }}
              >
                {pwExpanded ? 'Close' : 'Change'}
              </button>
            </div>

            {pwSuccess && !pwExpanded && (
              <p className={styles.securityInlineSuccess}>{pwSuccess}</p>
            )}

            {pwExpanded && (
              <form className={styles.securityPwForm} onSubmit={(e) => void handlePasswordSubmit(e)} noValidate>
                <div className={styles.securityPwField}>
                  <label htmlFor="security-current-password" className={styles.securityPwLabel}>
                    Current password
                  </label>
                  <input
                    id="security-current-password"
                    type={showPassword ? 'text' : 'password'}
                    className={styles.modalInput}
                    placeholder="Enter current password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.currentTarget.value)}
                  />
                </div>

                <div className={styles.securityPwField}>
                  <label htmlFor="security-new-password" className={styles.securityPwLabel}>
                    New password
                  </label>
                  <div className={styles.securityPwInputWrap}>
                    <input
                      id="security-new-password"
                      type={showPassword ? 'text' : 'password'}
                      className={styles.modalInput}
                      placeholder="8+ chars, upper, lower, number, symbol"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.currentTarget.value)}
                    />
                    <button
                      type="button"
                      className={styles.securityPwToggle}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                <div className={styles.securityPwField}>
                  <label htmlFor="security-confirm-password" className={styles.securityPwLabel}>
                    Confirm password
                  </label>
                  <input
                    id="security-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    className={styles.modalInput}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                  />
                </div>

                {pwError && <p className={styles.securityInlineError}>{pwError}</p>}

                <p className={styles.settingsCardSub}>
                  Keeps your files unlockable when you sign in on a new browser.
                </p>

                <div className={styles.modalActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={resetPwState}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={styles.primaryBtn}
                    disabled={updatingPw}
                  >
                    {updatingPw ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className={styles.settingsCard}>
            <div className={styles.settingsCardHeaderRow}>
              <div className={styles.settingsCardTitle}>Recovery link</div>
              <span
                className={`${styles.securityStatusPill} ${
                  recoveryBackedUp ? styles.securityStatusPillOk : styles.securityStatusPillWarn
                }`}
              >
                {recoveryBackedUp ? 'Backed up' : 'Not backed up'}
              </span>
            </div>
            <p className={styles.settingsCardSub}>
              Your encryption key stays on this device. Save your recovery link so clearing browser data never locks your files.
            </p>
            <button
              type="button"
              className={styles.securityFullBtn}
              disabled={!pairUrl}
              onClick={onCopyRecoveryLink}
            >
              {recoveryCopied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <ShieldCheck size={14} aria-hidden="true" />
              )}
              <span>{recoveryCopied ? 'Recovery link copied' : 'Copy recovery link'}</span>
            </button>
          </div>
        </div>

        <div className={styles.settingsSection}>
          <div className={styles.settingsSectionLabel}>Data</div>
          <button
            type="button"
            className={styles.settingsActionCard}
            disabled={itemsCount === 0 || exportingZip}
            onClick={onExportZip}
          >
            <div className={styles.settingsTextCol}>
              <div className={styles.settingsCardTitle}>
                {exportingZip ? 'Exporting ZIP…' : 'Export (.zip)'}
              </div>
              <div className={styles.settingsCardSub}>
                Choose categories to decrypt and download locally.
              </div>
            </div>
            <span className={styles.settingsActionLabel}>
              {exportingZip ? 'Working…' : 'Download'}
            </span>
          </button>
        </div>

        <div className={styles.settingsSection}>
          <div className={styles.settingsDangerTitle}>Danger zone</div>
          <div className={styles.settingsDangerCard}>
            <div className={styles.settingsCardRow}>
              <div className={styles.settingsTextCol}>
                <div className={styles.settingsCardTitle}>Clear all storage</div>
                <div className={styles.settingsCardSub}>
                  Remove every item and file from your vault.
                </div>
              </div>
              <button
                type="button"
                className={styles.settingsBtnQuiet}
                disabled={itemsCount === 0}
                onClick={() => {
                  onClose();
                  onOpenClearFeed();
                }}
              >
                Clear
              </button>
            </div>
          </div>

          <div className={styles.settingsDangerCardStrong}>
            <div className={styles.settingsCardRow}>
              <div className={styles.settingsTextCol}>
                <div className={styles.settingsDangerItemTitle}>Delete account</div>
                <div className={styles.settingsCardSub}>
                  Permanently delete workspace and cancel billing.
                </div>
              </div>
              <button
                type="button"
                className={styles.settingsBtnDanger}
                onClick={() => {
                  onClose();
                  onOpenDeleteAccount();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ExportZipModal({
  opened,
  items,
  exporting,
  isPro,
  onRequirePro,
  onClose,
  onExport,
}: {
  opened: boolean;
  items: DecryptedFeedItem[];
  exporting: boolean;
  isPro: boolean;
  onRequirePro: () => void;
  onClose: () => void;
  onExport: (
    selectedItems: DecryptedFeedItem[],
    options?: { convertHeicToJpg?: boolean }
  ) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<Set<ExportZipCategory>>(() => {
    const initial = new Set<ExportZipCategory>();
    const summary = summarizeExportSelection(
      items,
      new Set<ExportZipCategory>(['text', 'media', 'link', 'file'])
    );
    for (const cat of EXPORT_ZIP_CATEGORIES) {
      if (summary.byCategory[cat.key].count > 0) {
        initial.add(cat.key);
      }
    }
    return initial;
  });
  const [convertHeic, setConvertHeic] = useState(false);

  const summary = summarizeExportSelection(items, selected);
  const heicCount = summary.selectedItems.filter(isHeicItem).length;

  const toggleCategory = (cat: ExportZipCategory) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const handleExport = () => {
    if (exporting || summary.selectedCount === 0 || summary.exceedsZipLimit) return;
    void onExport(summary.selectedItems, {
      convertHeicToJpg: isPro && convertHeic,
    }).finally(() => {
      onClose();
    });
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Export to ZIP"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        <p className={styles.modalConfirmCopy}>
          Choose which categories to include. Each category is placed in its own folder inside the ZIP.
        </p>

        <div className={styles.exportZipList} role="group" aria-label="Export categories">
          {EXPORT_ZIP_CATEGORIES.map(({ key, label }) => {
            const info = summary.byCategory[key];
            const empty = info.count === 0;
            const checked = !empty && selected.has(key);
            const countLabel = `${info.count} ${info.count === 1 ? 'item' : 'items'}`;
            const sizeLabel =
              (key === 'media' || key === 'file') && info.bytes > 0
                ? ` · ${formatBytes(info.bytes)}`
                : '';

            return (
              <label
                key={key}
                className={`${styles.exportZipRow} ${empty ? styles.exportZipRowDisabled : ''}`}
              >
                <span className={styles.exportZipRowLeft}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={empty || exporting}
                    onChange={() => toggleCategory(key)}
                  />
                  <span className={styles.exportZipLabel}>{label}</span>
                </span>
                <span className={styles.exportZipMeta}>
                  {countLabel}
                  {sizeLabel}
                </span>
              </label>
            );
          })}
        </div>

        <div className={styles.exportZipSummary}>
          <span>
            Selected: {summary.selectedCount}{' '}
            {summary.selectedCount === 1 ? 'item' : 'items'}
          </span>
          {summary.estimatedFileBytes > 0 && (
            <span>{formatBytes(summary.estimatedFileBytes)}</span>
          )}
        </div>

        {heicCount > 0 && (
          <label className={styles.exportZipRow}>
            <span className={styles.exportZipRowLeft}>
              <input
                type="checkbox"
                checked={isPro && convertHeic}
                disabled={exporting}
                onChange={(e) => {
                  if (!isPro) {
                    e.preventDefault();
                    onRequirePro();
                    return;
                  }
                  setConvertHeic(e.currentTarget.checked);
                }}
              />
              <span className={styles.exportZipLabel}>
                Convert {heicCount} HEIC {heicCount === 1 ? 'photo' : 'photos'} to JPG
              </span>
            </span>
            {!isPro && <span className={styles.accountPlanPill}>Pro</span>}
          </label>
        )}

        {summary.exceedsZipLimit && (
          <p className={styles.exportZipWarn}>
            Selection exceeds the 4 GB browser ZIP limit. Uncheck Media or Files, or select specific items in the tab instead.
          </p>
        )}

        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onClose}
            disabled={exporting}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={exporting || summary.selectedCount === 0 || summary.exceedsZipLimit}
            onClick={handleExport}
          >
            <FileArchive size={14} className={styles.inlineBtnIcon} aria-hidden="true" />
            <span>{exporting ? 'Exporting…' : 'Export ZIP'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
