'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { Check, Sparkles } from 'lucide-react';
import { PLANS } from '@/lib/pricingplan';
import styles from '@/app/app/Workspace.module.css';

const DARK_MODAL_CLASSNAMES = {
  content: styles.darkModalContent,
  header: styles.darkModalHeader,
  title: styles.darkModalTitle,
  close: styles.darkModalClose,
  body: styles.darkModalBody,
};

export function FeedbackModal({
  opened,
  submitting,
  onClose,
  onSubmit,
}: {
  opened: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (category: 'bug' | 'idea' | 'other', text: string) => Promise<boolean>;
}) {
  const [category, setCategory] = useState<'bug' | 'idea' | 'other'>('idea');
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleSubmit = () => {
    if (submitting || !text.trim()) return;
    void onSubmit(category, text).then((ok) => {
      if (!ok) return;
      setSent(true);
      setText('');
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
          <textarea
            className={styles.modalTextarea}
            aria-label="Feedback message"
            rows={4}
            maxLength={2000}
            placeholder="Tell us what's working, what broke, or what you'd love next…"
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitting && text.trim()) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryBtn} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={submitting || !text.trim()}
              onClick={handleSubmit}
            >
              {submitting ? 'Sending…' : 'Send feedback'}
            </button>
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
  onClose,
  onContinue,
}: {
  opened: boolean;
  onClose: () => void;
  onContinue: (interval: 'monthly' | 'yearly') => void;
}) {
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('yearly');

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Upgrade to Lyga Pro"
      centered
      classNames={DARK_MODAL_CLASSNAMES}
      closeButtonProps={{ 'aria-label': 'Close modal' }}
    >
      <div className={styles.modalStack}>
        <div className={styles.feedbackPills} role="group" aria-label="Billing interval">
          <button
            type="button"
            aria-pressed={interval === 'yearly'}
            className={`${styles.feedbackPill} ${
              interval === 'yearly' ? styles.feedbackPillActive : ''
            }`}
            onClick={() => setInterval('yearly')}
          >
            Yearly · {PLANS.pro.yearlyMonthlyLabel}/mo ({PLANS.pro.yearlySaveLabel})
          </button>
          <button
            type="button"
            aria-pressed={interval === 'monthly'}
            className={`${styles.feedbackPill} ${
              interval === 'monthly' ? styles.feedbackPillActive : ''
            }`}
            onClick={() => setInterval('monthly')}
          >
            Monthly · {PLANS.pro.priceLabel}/mo
          </button>
        </div>

        <ul className={styles.proFeatureList}>
          <li>
            <Check size={14} aria-hidden="true" />
            <span>{PLANS.pro.maxFileLabel} max per file (original quality)</span>
          </li>
          <li>
            <Check size={14} aria-hidden="true" />
            <span>{PLANS.pro.maxStorageLabel} encrypted storage</span>
          </li>
          <li>
            <Check size={14} aria-hidden="true" />
            <span>Files never auto-expire</span>
          </li>
          <li>
            <Check size={14} aria-hidden="true" />
            <span>Up to {PLANS.pro.maxDevices} paired devices</span>
          </li>
        </ul>

        <div className={styles.modalActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              onClose();
              onContinue(interval);
            }}
          >
            <Sparkles size={13} className={styles.inlineBtnIcon} aria-hidden="true" />
            <span>Continue to checkout →</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
