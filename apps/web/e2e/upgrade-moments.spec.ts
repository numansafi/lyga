import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const E2E_MVP_PATH = path.join(os.tmpdir(), 'lyga-e2e-data', 'mvp.json');

interface PageGuards {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: number[];
  assertClean: () => void;
}

function attachPageGuards(page: Page): PageGuards {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: number[] = [];

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(res.status());
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    assertClean: () => {
      expect(pageErrors, 'Uncaught page errors').toEqual([]);
      expect(consoleErrors, 'Unexpected console.error messages').toEqual([]);
      expect(serverErrors, 'HTTP >= 500 server responses').toEqual([]);
    },
  };
}

async function signInLocalDev(page: Page, guards: PageGuards, email: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
    ),
    page.goto('/login'),
  ]);
  const authRes = await page.request.post('/api/auth/session', {
    data: { devEmail: email },
  });
  expect(authRes.status()).toBe(200);
  guards.consoleErrors.length = 0;
}

async function openAppAndGetWorkspaceId(page: Page): Promise<string> {
  const [wsRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/mvp/workspace' &&
        res.request().method() === 'GET' &&
        res.status() === 200
    ),
    page.goto('/app'),
  ]);
  const wsBody = (await wsRes.json()) as { workspace?: { id?: string } };
  const workspaceId = wsBody.workspace?.id ?? '';
  expect(workspaceId).toBeTruthy();
  await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
  return workspaceId;
}

async function uploadFileStub(page: Page, fileName: string): Promise<void> {
  const fileInput = page.locator('input[type="file"]').first();
  const [urlRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/mvp/upload-url')),
    fileInput.setInputFiles({
      name: fileName,
      mimeType: 'video/quicktime',
      buffer: Buffer.from('ftypqt  0000', 'utf8'),
    }),
  ]);
  expect(urlRes.status()).toBe(200);
  await expect(page.getByRole('button', { name: `Preview ${fileName}` })).toBeVisible({
    timeout: 15_000,
  });
}

test.describe('Intent-triggered Pro upgrade moments', () => {
  test('opens contextual ProUpgradeModal on oversized file, 80%+ storage, and expiring file', async ({
    page,
    isMobile,
  }) => {
    const guards = attachPageGuards(page);
    const email = `upgrade-moments-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@lyga.app`;
    await signInLocalDev(page, guards, email);
    const workspaceId = await openAppAndGetWorkspaceId(page);

    // 1. Oversized file (> 250 MB) triggers pre-flight ProUpgradeModal with zero upload requests
    let uploadRequests = 0;
    page.on('request', (req) => {
      if (
        req.url().includes('/api/mvp/upload-url') ||
        req.url().includes('/api/mvp/upload-multipart/init')
      ) {
        uploadRequests += 1;
      }
    });

    await page.evaluate(() => {
      const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
      if (!input) throw new Error('Missing file input');
      const fakeBigFile = new File(['x'], 'IMG_4821.MOV', { type: 'video/quicktime' });
      Object.defineProperty(fakeBigFile, 'size', { value: 310 * 1024 * 1024 });
      const dt = new DataTransfer();
      dt.items.add(fakeBigFile);
      Object.defineProperty(input, 'files', { value: dt.files, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      delete (input as unknown as Record<string, unknown>).files;
    });

    const proDialog = page.getByRole('dialog', { name: 'Upgrade to Lyga Pro' });
    await expect(proDialog).toBeVisible();
    await expect(proDialog).toContainText('IMG_4821.MOV is 310.0 MB');
    await expect(proDialog).toContainText('Founder Rate');
    await expect(proDialog).toContainText('Cancel anytime in 1 click');
    expect(uploadRequests).toBe(0);

    await proDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(proDialog).toBeHidden();

    // 2. Upload a real small file, then update store to 85% storage + 10h expiry
    await uploadFileStub(page, 'clip_expiring.mov');

    const raw = await fs.readFile(E2E_MVP_PATH, 'utf8');
    const store = JSON.parse(raw) as {
      items: Array<{
        workspace_id: string;
        size_bytes: number;
        expires_at: string | null;
      }>;
    };
    const item = store.items.find((it) => it.workspace_id === workspaceId);
    expect(item).toBeTruthy();
    item!.size_bytes = 860 * 1024 * 1024;
    item!.expires_at = new Date(Date.now() + 10 * 60 * 60 * 1000).toISOString();
    await fs.writeFile(E2E_MVP_PATH, JSON.stringify(store, null, 2), 'utf8');

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();

    // 3. Clickable "Keep forever" on expiring-soon file
    const keepBtn = page.getByRole('button', { name: /Keep forever/i });
    await expect(keepBtn).toBeVisible();
    await keepBtn.click();
    await expect(proDialog).toBeVisible();
    await expect(proDialog).toContainText('clip_expiring.mov expires in 10h');
    await proDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(proDialog).toBeHidden();

    // 3b. Opening preview and tapping Share closes preview before opening Share link modal,
    // and choosing a Pro-only option (7d) opens ProUpgradeModal without modal stacking
    await page.getByRole('button', { name: 'Preview clip_expiring.mov' }).click();
    const previewDialog = page.getByRole('dialog', { name: 'clip_expiring.mov' });
    await expect(previewDialog).toBeVisible();
    await previewDialog.getByRole('button', { name: /Share/i }).click();
    await expect(previewDialog).toHaveCount(0);
    const shareDialog = page.getByRole('dialog').filter({ hasText: 'Link expires after' });
    await expect(shareDialog).toBeVisible();
    await shareDialog.getByRole('button', { name: '7d' }).click();
    await shareDialog.getByRole('button', { name: 'Upgrade to Pro' }).click();
    await expect(proDialog).toBeVisible();
    await proDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(proDialog).toBeHidden();
    if (await shareDialog.isVisible()) {
      await shareDialog.getByRole('button', { name: 'Close modal', exact: true }).click();
      await expect(shareDialog).toBeHidden();
    }

    // 4. 80%+ storage warning CTA
    if (isMobile) {
      await page.getByRole('button', { name: /Open workspace & devices/i }).click();
    }
    const upgradeStorageBtn = page.getByRole('button', { name: 'Upgrade (100 GB)' });
    await expect(upgradeStorageBtn).toBeVisible();
    await upgradeStorageBtn.click();
    await expect(proDialog).toBeVisible();
    await expect(proDialog).toContainText('860.0 MB');
    await proDialog.getByRole('button', { name: 'Cancel' }).click();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
    guards.assertClean();
  });

  test('shows Upgrade to Pro (5 devices) on 3rd device limit card and starts checkout', async ({
    browser,
  }) => {
    const email = `device-limit-pro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@lyga.app`;

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const ctx3 = await browser.newContext();
    try {
      const page1 = await ctx1.newPage();
      const guards1 = attachPageGuards(page1);
      await signInLocalDev(page1, guards1, email);
      await openAppAndGetWorkspaceId(page1);

      const page2 = await ctx2.newPage();
      const guards2 = attachPageGuards(page2);
      await signInLocalDev(page2, guards2, email);
      await openAppAndGetWorkspaceId(page2);

      const page3 = await ctx3.newPage();
      const guards3 = attachPageGuards(page3);
      await signInLocalDev(page3, guards3, email);

      let checkoutPayload: unknown = null;
      await page3.route('**/api/billing/checkout', async (route) => {
        checkoutPayload = route.request().postDataJSON();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ url: 'https://checkout.stripe.test/session_123' }),
        });
      });
      await page3.route('https://checkout.stripe.test/**', async (route) => {
        await route.fulfill({ status: 200, body: 'mock checkout' });
      });

      await page3.goto('/app');
      await expect(page3.getByRole('heading', { name: '2 of 2 devices paired' })).toBeVisible();

      const upgradeBtn = page3.getByRole('button', { name: /Upgrade to Pro \(5 devices\)/i });
      await expect(upgradeBtn).toBeVisible();
      await upgradeBtn.click();

      const proDialog = page3.getByRole('dialog', { name: 'Upgrade to Lyga Pro' });
      await expect(proDialog).toBeVisible();
      await expect(proDialog).toContainText('2 of 2 Free devices paired');
      const checkoutBtn = proDialog.getByRole('button', { name: /Upgrade for 5 devices/i });
      await expect(checkoutBtn).toBeVisible();
      await Promise.all([
        page3.waitForResponse((res) => res.url().includes('/api/billing/checkout')),
        checkoutBtn.click(),
      ]);
      expect(checkoutPayload).toEqual({ interval: 'yearly', currency: 'gbp' });

      const filtered = guards3.consoleErrors.filter((msg) => !msg.includes('status of 403'));
      guards3.consoleErrors.splice(0, guards3.consoleErrors.length, ...filtered);
      guards3.assertClean();
      guards1.assertClean();
      guards2.assertClean();
    } finally {
      await ctx1.close();
      await ctx2.close();
      await ctx3.close();
    }
  });
});
