'use client';

import dynamic from 'next/dynamic';
import type { DropLinkSummary, WorkspaceRecord } from '@/lib/mvp/constants';
import type { DropPolicyFailureReason } from '@/lib/mvp/drop-policy';
import type { DecryptedFeedItem } from '@/lib/mvp/feed-selectors';
import type { SupportedCurrency } from '@/lib/pricingplan';
import type { UpgradeContext } from '@/lib/mvp/upgrade-context';

const WorkspacePreviewModal = dynamic(
  () => import('@/components/mvp/WorkspacePreviewModal').then((m) => m.WorkspacePreviewModal),
  { ssr: false }
);
const FeedbackModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.FeedbackModal),
  { ssr: false }
);
const ClearFeedModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ClearFeedModal),
  { ssr: false }
);
const ExportZipModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ExportZipModal),
  { ssr: false }
);
const DeleteAccountModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.DeleteAccountModal),
  { ssr: false }
);
export const ProUpgradeModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.ProUpgradeModal),
  { ssr: false }
);
const EditItemModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.EditItemModal),
  { ssr: false }
);
const SettingsModal = dynamic(
  () => import('@/components/mvp/WorkspaceModals').then((m) => m.SettingsModal),
  { ssr: false }
);
const CreateDropLinkModal = dynamic(
  () => import('@/components/mvp/CreateDropLinkModal').then((m) => m.CreateDropLinkModal),
  { ssr: false }
);

export interface WorkspaceModalsHostProps {
  settingsModalOpen: boolean;
  onCloseSettings: () => void;
  userEmail: string | null;
  workspacePlan: WorkspaceRecord['plan'] | undefined;
  storageSummary: string;
  workspaceId: string | undefined;
  pairUrl: string;
  recoveryCopied: boolean;
  recoveryBackedUp: boolean;
  onCopyRecoveryLink: () => void;
  itemsCount: number;
  exportingZip: boolean;
  onExportZipFromSettings: () => void;
  onOpenClearFeed: () => void;
  onOpenDeleteAccount: () => void;

  feedbackOpen: boolean;
  feedbackSubmitting: boolean;
  onCloseFeedback: () => void;
  onSubmitFeedback: (
    category: 'bug' | 'idea' | 'other',
    text: string,
    files: File[]
  ) => Promise<boolean>;

  clearFeedOpen: boolean;
  clearingFeed: boolean;
  onCloseClearFeed: () => void;
  onConfirmClearFeed: () => void;

  exportZipOpen: boolean;
  items: DecryptedFeedItem[];
  onRequireProHeic: () => void;
  onCloseExportZip: () => void;
  onExportZip: (
    selectedItems: DecryptedFeedItem[],
    options?: { convertHeicToJpg?: boolean }
  ) => Promise<boolean>;

  deleteAccountOpen: boolean;
  deletingAccount: boolean;
  onCloseDeleteAccount: () => void;
  onConfirmDeleteAccount: () => void;

  upgradeModalOpen: boolean;
  upgradeContext: UpgradeContext | null;
  onCloseUpgrade: () => void;
  onStartCheckout: (interval: 'monthly' | 'yearly', currency?: SupportedCurrency) => void;

  shareItemTarget: DecryptedFeedItem | null;
  shareAlbumTarget: DecryptedFeedItem[] | null;
  activeShareItemDropLinks: DropLinkSummary[];
  dropLinks: DropLinkSummary[];
  cryptoKey: CryptoKey | null;
  hkdfKey: CryptoKey | null;
  onCloseShareModal: () => void;
  onDropLinkCreated: (dropLink: DropLinkSummary) => void;
  onDropLinkUpdated: (dropLink: DropLinkSummary) => void;
  onRevokeDropLink: (dropLinkId: string) => Promise<void>;
  onRequireProDropLink: (proReason?: DropPolicyFailureReason) => void;

  previewItem: DecryptedFeedItem | null;
  previewText: string | null;
  previewLoading: boolean;
  previewUpgrading: boolean;
  previewUrls: Record<string, string>;
  previewableCount: number;
  previewIndex: number;
  senderLabel: string;
  senderDotColor: string;
  copiedImageId: string | null;
  downloadingId: string | null;
  convertingId: string | null;
  onClosePreview: () => void;
  onStepPreview: (delta: -1 | 1) => void;
  onCopyImage: (item: DecryptedFeedItem) => void;
  onDownload: (item: DecryptedFeedItem) => void;
  folderName: string | null;
  onSaveToFolder: (item: DecryptedFeedItem) => void;
  onDownloadAsJpg: (item: DecryptedFeedItem) => void;
  onShareFromPreview: (item: DecryptedFeedItem) => void;
  onRetryStream: (item: DecryptedFeedItem) => void;

  editingItem: DecryptedFeedItem | null;
  savingEdit: boolean;
  onCloseEditItem: () => void;
  onSaveEdit: (draft: string) => void;
}

export function WorkspaceModalsHost({
  settingsModalOpen,
  onCloseSettings,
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
  onExportZipFromSettings,
  onOpenClearFeed,
  onOpenDeleteAccount,
  feedbackOpen,
  feedbackSubmitting,
  onCloseFeedback,
  onSubmitFeedback,
  clearFeedOpen,
  clearingFeed,
  onCloseClearFeed,
  onConfirmClearFeed,
  exportZipOpen,
  items,
  onRequireProHeic,
  onCloseExportZip,
  onExportZip,
  deleteAccountOpen,
  deletingAccount,
  onCloseDeleteAccount,
  onConfirmDeleteAccount,
  upgradeModalOpen,
  upgradeContext,
  onCloseUpgrade,
  onStartCheckout,
  shareItemTarget,
  shareAlbumTarget,
  activeShareItemDropLinks,
  dropLinks,
  cryptoKey,
  hkdfKey,
  onCloseShareModal,
  onDropLinkCreated,
  onDropLinkUpdated,
  onRevokeDropLink,
  onRequireProDropLink,
  previewItem,
  previewText,
  previewLoading,
  previewUpgrading,
  previewUrls,
  previewableCount,
  previewIndex,
  senderLabel,
  senderDotColor,
  copiedImageId,
  downloadingId,
  convertingId,
  onClosePreview,
  onStepPreview,
  onCopyImage,
  onDownload,
  folderName,
  onSaveToFolder,
  onDownloadAsJpg,
  onShareFromPreview,
  onRetryStream,
  editingItem,
  savingEdit,
  onCloseEditItem,
  onSaveEdit,
}: WorkspaceModalsHostProps) {
  return (
    <>
      {settingsModalOpen && (
        <SettingsModal
          opened={settingsModalOpen}
          onClose={onCloseSettings}
          userEmail={userEmail}
          workspacePlan={workspacePlan}
          storageSummary={storageSummary}
          workspaceId={workspaceId}
          pairUrl={pairUrl}
          recoveryCopied={recoveryCopied}
          recoveryBackedUp={recoveryBackedUp}
          onCopyRecoveryLink={onCopyRecoveryLink}
          itemsCount={itemsCount}
          exportingZip={exportingZip}
          onExportZip={onExportZipFromSettings}
          onOpenClearFeed={onOpenClearFeed}
          onOpenDeleteAccount={onOpenDeleteAccount}
        />
      )}

      {feedbackOpen && (
        <FeedbackModal
          opened={feedbackOpen}
          submitting={feedbackSubmitting}
          onClose={onCloseFeedback}
          onSubmit={onSubmitFeedback}
        />
      )}

      {clearFeedOpen && (
        <ClearFeedModal
          opened={clearFeedOpen}
          itemCount={items.length}
          clearing={clearingFeed}
          onClose={onCloseClearFeed}
          onConfirm={onConfirmClearFeed}
        />
      )}

      {exportZipOpen && (
        <ExportZipModal
          opened={exportZipOpen}
          items={items}
          exporting={exportingZip}
          isPro={workspacePlan === 'pro'}
          onRequirePro={onRequireProHeic}
          onClose={onCloseExportZip}
          onExport={onExportZip}
        />
      )}

      {deleteAccountOpen && (
        <DeleteAccountModal
          opened={deleteAccountOpen}
          deleting={deletingAccount}
          onClose={onCloseDeleteAccount}
          onConfirm={onConfirmDeleteAccount}
        />
      )}

      {upgradeModalOpen && (
        <ProUpgradeModal
          opened={upgradeModalOpen}
          context={upgradeContext}
          onClose={onCloseUpgrade}
          onContinue={onStartCheckout}
        />
      )}

      {(shareItemTarget || shareAlbumTarget) && (
        <CreateDropLinkModal
          opened={Boolean(shareItemTarget || shareAlbumTarget)}
          plan={workspacePlan === 'pro' ? 'pro' : 'free'}
          item={shareItemTarget}
          albumItems={shareAlbumTarget}
          activeDropLinks={activeShareItemDropLinks}
          allActiveDropLinks={dropLinks}
          cryptoKey={cryptoKey}
          hkdfKey={hkdfKey}
          onClose={onCloseShareModal}
          onCreated={onDropLinkCreated}
          onUpdated={onDropLinkUpdated}
          onRevoke={onRevokeDropLink}
          onRequirePro={onRequireProDropLink}
        />
      )}

      <WorkspacePreviewModal
        previewItem={previewItem}
        previewText={previewText}
        previewLoading={previewLoading}
        previewUpgrading={previewUpgrading}
        previewUrls={previewUrls}
        previewableCount={previewableCount}
        previewIndex={previewIndex}
        senderLabel={senderLabel}
        senderDotColor={senderDotColor}
        copiedImageId={copiedImageId}
        downloadingId={downloadingId}
        convertingId={convertingId}
        onClose={onClosePreview}
        onStep={onStepPreview}
        onCopyImage={onCopyImage}
        onDownload={onDownload}
        folderName={folderName}
        onSaveToFolder={onSaveToFolder}
        onDownloadAsJpg={onDownloadAsJpg}
        onShare={onShareFromPreview}
        onRetryStream={onRetryStream}
      />

      {editingItem && (
        <EditItemModal
          opened={Boolean(editingItem)}
          initialText={editingItem.bodyText ?? ''}
          saving={savingEdit}
          onClose={onCloseEditItem}
          onSave={onSaveEdit}
        />
      )}
    </>
  );
}
