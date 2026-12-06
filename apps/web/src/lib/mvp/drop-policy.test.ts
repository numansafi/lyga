import assert from 'node:assert/strict';
import test from 'node:test';
import { PLANS } from '../pricingplan.ts';
import {
  evaluateDropExpiryPolicy,
  evaluateDropPolicy,
  FREE_MAX_ACTIVE_DROP_LINKS,
  MAX_DROP_ALBUM_ITEMS,
  PRO_MAX_ACTIVE_DROP_LINKS,
} from './drop-policy.ts';

test('Starter Free allows 1st active single-item 1h/24h drop <= 250 MB without burn or passcode', () => {
  assert.deepEqual(
    evaluateDropPolicy({
      plan: 'free',
      activeDropLinkCount: 0,
      itemCount: 1,
      totalSizeBytes: 1024,
      expiry: '1h',
      maxDownloads: null,
      hasPasscode: false,
    }),
    { allowed: true }
  );

  assert.deepEqual(
    evaluateDropPolicy({
      plan: 'free',
      activeDropLinkCount: 0,
      itemCount: 1,
      totalSizeBytes: PLANS.free.maxFileBytes,
      expiry: '24h',
      maxDownloads: null,
      hasPasscode: false,
    }),
    { allowed: true }
  );

  assert.deepEqual(
    evaluateDropPolicy({
      plan: 'free',
      activeDropLinkCount: 0,
      itemCount: 1,
      totalSizeBytes: 512,
      expiry: { customSeconds: 86_400 },
      maxDownloads: null,
      hasPasscode: false,
    }),
    { allowed: true }
  );
});

test('Starter Free rejects 2nd active link, >24h expiry, albums, burn-after-download, passcode, and >250 MB', () => {
  const activeLimit = evaluateDropPolicy({
    plan: 'free',
    activeDropLinkCount: FREE_MAX_ACTIVE_DROP_LINKS,
    itemCount: 1,
    totalSizeBytes: 512,
    expiry: '24h',
    maxDownloads: null,
    hasPasscode: false,
  });
  assert.equal(activeLimit.allowed, false);
  if (!activeLimit.allowed) assert.equal(activeLimit.reason, 'free_active_limit');

  for (const expiry of ['7d', 'never', { customSeconds: 86_401 }] as const) {
    const res = evaluateDropPolicy({
      plan: 'free',
      activeDropLinkCount: 0,
      itemCount: 1,
      totalSizeBytes: 512,
      expiry,
      maxDownloads: null,
      hasPasscode: false,
    });
    assert.equal(res.allowed, false);
    if (!res.allowed) assert.equal(res.reason, 'free_expiry_cap');
  }

  const album = evaluateDropPolicy({
    plan: 'free',
    activeDropLinkCount: 0,
    itemCount: 2,
    totalSizeBytes: 512,
    expiry: '24h',
    maxDownloads: null,
    hasPasscode: false,
  });
  assert.equal(album.allowed, false);
  if (!album.allowed) assert.equal(album.reason, 'free_album');

  const burn = evaluateDropPolicy({
    plan: 'free',
    activeDropLinkCount: 0,
    itemCount: 1,
    totalSizeBytes: 512,
    expiry: '24h',
    maxDownloads: 1,
    hasPasscode: false,
  });
  assert.equal(burn.allowed, false);
  if (!burn.allowed) assert.equal(burn.reason, 'free_burn');

  const passcode = evaluateDropPolicy({
    plan: 'free',
    activeDropLinkCount: 0,
    itemCount: 1,
    totalSizeBytes: 512,
    expiry: '24h',
    maxDownloads: null,
    hasPasscode: true,
  });
  assert.equal(passcode.allowed, false);
  if (!passcode.allowed) assert.equal(passcode.reason, 'free_passcode');

  const sizeCap = evaluateDropPolicy({
    plan: 'free',
    activeDropLinkCount: 0,
    itemCount: 1,
    totalSizeBytes: PLANS.free.maxFileBytes + 1,
    expiry: '24h',
    maxDownloads: null,
    hasPasscode: false,
  });
  assert.equal(sizeCap.allowed, false);
  if (!sizeCap.allowed) assert.equal(sizeCap.reason, 'free_size_cap');
});

test('Pro allows unlimited (<200) links, 7d/never/custom expiry, up to 50 album items, burn caps, and passcodes', () => {
  assert.deepEqual(
    evaluateDropPolicy({
      plan: 'pro',
      activeDropLinkCount: 12,
      itemCount: MAX_DROP_ALBUM_ITEMS,
      totalSizeBytes: PLANS.pro.maxFileBytes * 3,
      expiry: 'never',
      maxDownloads: 1,
      hasPasscode: true,
    }),
    { allowed: true }
  );

  const tooManyItems = evaluateDropPolicy({
    plan: 'pro',
    activeDropLinkCount: 0,
    itemCount: MAX_DROP_ALBUM_ITEMS + 1,
    totalSizeBytes: 1024,
    expiry: '7d',
    maxDownloads: null,
    hasPasscode: false,
  });
  assert.equal(tooManyItems.allowed, false);
  if (!tooManyItems.allowed) assert.equal(tooManyItems.reason, 'album_limit');

  const activeAbuseCap = evaluateDropPolicy({
    plan: 'pro',
    activeDropLinkCount: PRO_MAX_ACTIVE_DROP_LINKS,
    itemCount: 1,
    totalSizeBytes: 1024,
    expiry: '7d',
    maxDownloads: null,
    hasPasscode: false,
  });
  assert.equal(activeAbuseCap.allowed, false);
  if (!activeAbuseCap.allowed) assert.equal(activeAbuseCap.reason, 'pro_active_limit');
});

test('evaluateDropExpiryPolicy enforces <=24h on Free and any valid expiry on Pro', () => {
  assert.deepEqual(evaluateDropExpiryPolicy('free', '1h'), { allowed: true });
  assert.deepEqual(evaluateDropExpiryPolicy('free', '24h'), { allowed: true });
  assert.equal(evaluateDropExpiryPolicy('free', '7d').allowed, false);
  assert.equal(evaluateDropExpiryPolicy('free', 'never').allowed, false);
  assert.equal(evaluateDropExpiryPolicy('free', { customSeconds: 86_401 }).allowed, false);
  assert.deepEqual(evaluateDropExpiryPolicy('pro', 'never'), { allowed: true });
});
