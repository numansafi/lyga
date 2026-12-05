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

async function signInLocalDev(page: Page, guards: PageGuards, emailPrefix: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
    ),
    page.goto('/login'),
  ]);
  const authRes = await page.request.post('/api/auth/session', {
    data: { devEmail: `${emailPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@lyga.app` },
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

async function uploadFileStub(
  page: Page,
  fileName: string,
  mimeType: string,
  content = 'ftypheic0000'
): Promise<void> {
  const fileInput = page.locator('input[type="file"]').first();
  const [urlRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/mvp/upload-url')),
    fileInput.setInputFiles({
      name: fileName,
      mimeType,
      buffer: Buffer.from(content, 'utf8'),
    }),
  ]);
  const urlJson = await urlRes.json().catch(() => null);
  expect(urlRes.status(), `upload-url failed: ${JSON.stringify(urlJson)}`).toBe(200);
  expect(urlJson?.mode, `upload-url mode was ${JSON.stringify(urlJson)}`).toBe('local');
  await expect(page.getByRole('button', { name: `Preview ${fileName}` })).toBeVisible({
    timeout: 15_000,
  });
}

async function uploadHeicStub(page: Page, fileName = 'IMG_1042.HEIC'): Promise<void> {
  await uploadFileStub(page, fileName, 'image/heic', 'ftypheic0000');
}

async function openExportZipModal(page: Page) {
  await page.locator('button[aria-label="Account menu"]:visible').first().click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.getByRole('button', { name: /Export \(\.zip\)/i }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export to ZIP' });
  await expect(exportDialog).toBeVisible();
  return exportDialog;
}

async function upgradeWorkspaceToProInStore(workspaceId: string): Promise<void> {
  const raw = await fs.readFile(E2E_MVP_PATH, 'utf8');
  const data = JSON.parse(raw) as { workspaces: Array<{ id: string; plan?: string }> };
  const ws = data.workspaces.find((w) => w.id === workspaceId);
  expect(ws, `Workspace ${workspaceId} in ${E2E_MVP_PATH}`).toBeTruthy();
  ws!.plan = 'pro';
  await fs.writeFile(E2E_MVP_PATH, JSON.stringify(data, null, 2), 'utf8');
}

test.describe('1-click HEIC to JPG Pro feature', () => {
  test('gates Save as JPG and ZIP HEIC conversion behind ProUpgradeModal on Starter', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'heic-starter');
    await openAppAndGetWorkspaceId(page);
    await uploadHeicStub(page, 'IMG_1042.HEIC');

    // Open preview on the HEIC item and click Save as JPG -> ProUpgradeModal opens
    await page.getByRole('button', { name: 'Preview IMG_1042.HEIC' }).click();
    const previewDialog = page.getByRole('dialog', { name: 'IMG_1042.HEIC' });
    await expect(previewDialog).toBeVisible();
    await previewDialog.locator('button[title="Convert and download as JPG"]').click();

    await expect(page.getByRole('dialog', { name: 'Upgrade to Lyga Pro' })).toBeVisible();
    await expect(
      page.getByText('Convert iPhone HEIC photos to universal JPG in one click with Lyga Pro.')
    ).toBeVisible();
    await expect(page.getByText('1-click HEIC → JPG photo conversion')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await previewDialog.getByRole('button', { name: 'Close modal' }).click();

    // Open Export to ZIP via Settings and click the Pro-gated HEIC toggle
    const exportDialog = await openExportZipModal(page);
    await expect(exportDialog.getByText('Convert 1 HEIC photo to JPG')).toBeVisible();
    await exportDialog.getByText('Convert 1 HEIC photo to JPG').click();

    await expect(page.getByRole('dialog', { name: 'Upgrade to Lyga Pro' })).toBeVisible();
    guards.assertClean();
  });

  test('shows Save as JPG in preview dock, enables ZIP HEIC toggle, and handles corrupt HEIC error for Pro users', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'heic-pro');
    const workspaceId = await openAppAndGetWorkspaceId(page);
    await uploadHeicStub(page, 'IMG_2026.HEIC');

    await upgradeWorkspaceToProInStore(workspaceId);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Preview IMG_2026.HEIC' })).toBeVisible({
      timeout: 15_000,
    });

    // Open Export to ZIP and verify the Pro checkbox toggles cleanly without paywall
    const exportDialog = await openExportZipModal(page);
    const heicCheckbox = exportDialog.getByRole('checkbox', {
      name: /Convert 1 HEIC photo to JPG/i,
    });
    await expect(heicCheckbox).not.toBeChecked();
    await heicCheckbox.check();
    await expect(heicCheckbox).toBeChecked();
    await exportDialog.getByRole('button', { name: 'Cancel' }).click();

    // Open Darkroom preview modal and verify Save as JPG pill + no horizontal overflow
    await page.getByRole('button', { name: 'Preview IMG_2026.HEIC' }).click();
    const previewDialog = page.getByRole('dialog', { name: 'IMG_2026.HEIC' });
    await expect(previewDialog).toBeVisible();
    await expect(previewDialog.locator('button[title="Convert and download as JPG"]')).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasOverflow).toBe(false);

    // Clicking Save as JPG on an invalid/corrupt HEIC stub surfaces the friendly error banner cleanly
    // while keeping the primary Save button independent (not stuck on "Saving…")
    await expect(previewDialog.getByRole('button', { name: /^Save$/i })).toBeEnabled();
    await previewDialog.locator('button[title="Convert and download as JPG"]').click();
    await expect(previewDialog.getByRole('button', { name: /^Save$/i })).toBeVisible();
    await expect(
      page.getByText('Could not convert this HEIC photo to JPG. Try saving the original file.')
    ).toBeVisible({ timeout: 10_000 });
    await previewDialog.getByRole('button', { name: 'Close modal' }).click();
    guards.assertClean();
  });

  test('allows blob: Web Workers and WebAssembly under strict production CSP (no unsafe-eval)', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const cspViolations: string[] = [];
    page.on('console', (msg) => {
      if (/Content Security Policy|Refused to evaluate|unsafe-eval/i.test(msg.text())) {
        cspViolations.push(msg.text());
      }
    });

    await page.route('**/csp-heic-probe', async (route) => {
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy':
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:",
        },
        body: `<!doctype html><html><body><script>
          window.__probeResult = new Promise((resolve, reject) => {
            const code = 'self.onmessage = () => self.postMessage("ok");';
            const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
            const w = new Worker(url);
            w.onerror = (e) => reject(e.message || 'worker error');
            w.onmessage = (e) => { w.terminate(); URL.revokeObjectURL(url); resolve(e.data); };
            w.postMessage('ping');
          });
        </script></body></html>`,
      });
    });

    await page.goto('/csp-heic-probe');
    const result = await page.evaluate(() => (window as unknown as { __probeResult: Promise<string> }).__probeResult);
    expect(result).toBe('ok');
    expect(cspViolations, 'Production CSP violations').toEqual([]);
    guards.assertClean();
  });

  test('shows Save as JPG only on HEIC items across Feed/Media menus and works on 390x844 mobile', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'heic-menus-mobile');
    const workspaceId = await openAppAndGetWorkspaceId(page);
    await uploadHeicStub(page, 'IMG_3001.HEIC');
    await uploadFileStub(page, 'shot.png', 'image/png', 'not-a-heic');

    // Feed ⋯ menu on shot.png (most recent) should NOT show Save as JPG
    const actionBtns = page.getByRole('button', { name: 'Message actions' });
    await actionBtns.last().click({ force: true });
    await expect(page.getByRole('menuitem', { name: 'Share link' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Save as JPG' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Feed ⋯ menu on IMG_3001.HEIC SHOULD show Save as JPG and gate Starter behind ProUpgradeModal
    await actionBtns.first().click({ force: true });
    await expect(page.getByRole('menuitem', { name: 'Save as JPG' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Save as JPG' }).click();
    await expect(page.getByRole('dialog', { name: 'Upgrade to Lyga Pro' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Media tab ⋯ menu also shows Save as JPG for HEIC
    await page.getByRole('tab', { name: /^Media/ }).click();
    await page.getByRole('button', { name: 'More actions' }).last().click({ force: true });
    await expect(page.getByRole('menuitem', { name: 'Save as JPG' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Switch to Pro & 390x844 mobile viewport and verify preview dock + ZIP modal fit without overflow
    await upgradeWorkspaceToProInStore(workspaceId);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Preview IMG_3001.HEIC' })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole('button', { name: 'Preview IMG_3001.HEIC' }).click();
    const previewDialog = page.getByRole('dialog', { name: 'IMG_3001.HEIC' });
    await expect(previewDialog.getByRole('button', { name: 'Save as JPG' })).toBeVisible();
    await expect(previewDialog.getByRole('button', { name: /^Save$/i })).toHaveCount(1);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mobileOverflow).toBe(false);
    await previewDialog.getByRole('button', { name: 'Close modal' }).click();

    const exportDialog = await openExportZipModal(page);
    await expect(exportDialog.getByText('Convert 1 HEIC photo to JPG')).toBeVisible();
    guards.assertClean();
  });
});
