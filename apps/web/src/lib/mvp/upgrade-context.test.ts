import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PLANS } from '../pricingplan.ts';
import {
  buildUpgradePromptCopy,
  isExpiringWithinWindow,
  type UpgradeContext,
} from './upgrade-context.ts';

describe('upgrade-context', () => {
  it('returns default Pro overview copy when context is null', () => {
    const copy = buildUpgradePromptCopy(null);
    assert.equal(copy.analyticsReason, 'manual');
    assert.match(copy.headline, /100 GB/i);
    assert.match(copy.detail, /Lyga Pro/i);
  });

  it('formats file_size context with exact filename, file size, and Free cap', () => {
    const ctx: UpgradeContext = {
      reason: 'file_size',
      fileName: 'IMG_4821.MOV',
      fileBytes: 412 * 1024 * 1024,
      maxBytes: 250 * 1024 * 1024,
    };
    const copy = buildUpgradePromptCopy(ctx);
    assert.equal(copy.analyticsReason, 'file_size');
    assert.match(copy.headline, /IMG_4821\.MOV/);
    assert.match(copy.headline, /412\.0 MB/);
    assert.match(copy.detail, /250(\.0)? MB/);
    assert.match(copy.detail, /5 GB/);
    assert.equal(copy.ctaLabel, `Upgrade & send up to ${PLANS.pro.maxFileLabel} →`);
  });

  it('formats storage context for both near-limit and upload-blocked scenarios', () => {
    const nearLimit = buildUpgradePromptCopy({
      reason: 'storage',
      usedBytes: 850 * 1024 * 1024,
      maxBytes: 1024 * 1024 * 1024,
    });
    assert.equal(nearLimit.analyticsReason, 'storage');
    assert.match(nearLimit.headline, /850\.0 MB/);
    assert.match(nearLimit.detail, /100 GB/);
    assert.equal(nearLimit.ctaLabel, `Unlock ${PLANS.pro.maxStorageLabel} storage →`);

    const blockedFile = buildUpgradePromptCopy({
      reason: 'storage',
      usedBytes: 980 * 1024 * 1024,
      maxBytes: 1024 * 1024 * 1024,
      fileName: 'shoot.zip',
      fileBytes: 120 * 1024 * 1024,
    });
    assert.match(blockedFile.headline, /shoot\.zip/);
    assert.match(blockedFile.headline, /120\.0 MB/);
    assert.equal(blockedFile.ctaLabel, `Unlock ${PLANS.pro.maxStorageLabel} storage →`);
  });

  it('formats devices context with connected count and Pro 5-device cap', () => {
    const copy = buildUpgradePromptCopy({
      reason: 'devices',
      connectedCount: 2,
      maxDevices: 2,
    });
    assert.equal(copy.analyticsReason, 'devices');
    assert.match(copy.headline, /2 of 2/);
    assert.match(copy.detail, /5 devices/);
    assert.equal(copy.ctaLabel, `Upgrade for ${PLANS.pro.maxDevices} devices →`);
  });

  it('formats expiry context with remaining hours/minutes and filename', () => {
    const now = Date.parse('2026-12-05T12:00:00.000Z');
    const in14h = new Date(now + 14 * 60 * 60 * 1000).toISOString();
    const copy = buildUpgradePromptCopy(
      {
        reason: 'expiry',
        fileName: 'clip.mov',
        expiresAt: in14h,
      },
      now
    );
    assert.equal(copy.analyticsReason, 'expiry');
    assert.match(copy.headline, /clip\.mov/);
    assert.match(copy.headline, /14h/);
    assert.match(copy.detail, /100 GB/);
  });

  it('formats drop_link and heic_convert contexts', () => {
    const dropCopy = buildUpgradePromptCopy({ reason: 'drop_link', fileName: 'deck.pdf' });
    assert.equal(dropCopy.analyticsReason, 'drop_link');
    assert.match(dropCopy.detail, /5 GB/);

    const heicCopy = buildUpgradePromptCopy({ reason: 'heic_convert', count: 3 });
    assert.equal(heicCopy.analyticsReason, 'heic_convert');
    assert.match(heicCopy.detail, /JPG/i);
  });

  describe('isExpiringWithinWindow', () => {
    const now = Date.parse('2026-12-05T12:00:00.000Z');
    const hourMs = 60 * 60 * 1000;

    it('returns false for null, undefined, invalid, or already-expired timestamps', () => {
      assert.equal(isExpiringWithinWindow(null, now), false);
      assert.equal(isExpiringWithinWindow(undefined, now), false);
      assert.equal(isExpiringWithinWindow('not-a-date', now), false);
      assert.equal(isExpiringWithinWindow(new Date(now).toISOString(), now), false);
      assert.equal(isExpiringWithinWindow(new Date(now - 1000).toISOString(), now), false);
    });

    it('returns true when remaining time is > 0 and <= 24 hours', () => {
      assert.equal(isExpiringWithinWindow(new Date(now + 1000).toISOString(), now), true);
      assert.equal(
        isExpiringWithinWindow(new Date(now + 23 * hourMs + 59 * 60 * 1000).toISOString(), now),
        true
      );
      assert.equal(isExpiringWithinWindow(new Date(now + 24 * hourMs).toISOString(), now), true);
    });

    it('returns false when remaining time is > 24 hours', () => {
      assert.equal(
        isExpiringWithinWindow(new Date(now + 24 * hourMs + 60 * 1000).toISOString(), now),
        false
      );
    });
  });

  it('formats folder_sync context cleanly', () => {
    const copy = buildUpgradePromptCopy({ reason: 'folder_sync' });
    assert.equal(copy.analyticsReason, 'folder_sync');
    assert.match(copy.headline, /folder/i);
    assert.match(copy.detail, /local folder/i);
    assert.match(copy.ctaLabel, /Save to Folder/i);
  });

  it('formats specific drop_link v2 proReason variants cleanly', () => {
    const active = buildUpgradePromptCopy({ reason: 'drop_link', proReason: 'free_active_limit' });
    assert.match(active.headline, /1 active 24h/i);

    const expiry = buildUpgradePromptCopy({ reason: 'drop_link', proReason: 'free_expiry_cap' });
    assert.match(expiry.detail, /24 hours/i);

    const album = buildUpgradePromptCopy({
      reason: 'drop_link',
      proReason: 'free_album',
      itemCount: 4,
    });
    assert.match(album.headline, /4 items/i);

    const burn = buildUpgradePromptCopy({ reason: 'drop_link', proReason: 'free_burn' });
    assert.match(burn.headline, /Burn-after-download/i);

    const passcode = buildUpgradePromptCopy({ reason: 'drop_link', proReason: 'free_passcode' });
    assert.match(passcode.headline, /Passcode-locked/i);

    const size = buildUpgradePromptCopy({
      reason: 'drop_link',
      proReason: 'free_size_cap',
      fileName: 'big.mov',
    });
    assert.match(size.headline, /big\.mov/);
    assert.match(size.headline, /250 MB/);
    assert.equal(size.ctaLabel, `Unlock ${PLANS.pro.maxFileLabel} Drop Links →`);
  });
});
