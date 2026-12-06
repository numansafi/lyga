import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { PLANS } from '../src/lib/pricingplan';

const E2E_MVP_PATH = path.join(os.tmpdir(), 'lyga-e2e-data', 'mvp.json');

interface PageGuards {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: number[];
  leakedFragments: string[];
  setAllowExpected410: (allow: boolean) => void;
  assertClean: () => void;
}

function attachPageGuards(page: Page): PageGuards {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: number[] = [];
  const leakedFragments: string[] = [];
  let allowExpected410 = false;

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (allowExpected410 && /410\s*\(Gone\)/i.test(text)) return;
    consoleErrors.push(text);
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(res.status());
    }
  });
  page.on('request', (req) => {
    const body = req.postData() ?? '';
    if (/#(wmk|key|k)=/i.test(req.url()) || /#(wmk|key|k)=/i.test(body)) {
      leakedFragments.push(req.url());
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    leakedFragments,
    setAllowExpected410: (allow: boolean) => {
      allowExpected410 = allow;
    },
    assertClean: () => {
      expect(leakedFragments, 'E2EE fragments leaked in network requests').toEqual([]);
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

async function readWorkspaceWmkFromIndexedDb(page: Page, workspaceId: string): Promise<string | null> {
  return page.evaluate(async (wsId) => {
    return new Promise<string | null>((resolve) => {
      const req = indexedDB.open('lyga_e2ee_keys', 1);
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('workspace_keys')) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction('workspace_keys', 'readonly');
        const getReq = tx.objectStore('workspace_keys').get(wsId);
        getReq.onsuccess = () => {
          db.close();
          resolve(typeof getReq.result === 'string' ? getReq.result : null);
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };
    });
  }, workspaceId);
}

async function openAppAndUpgradeToPro(page: Page): Promise<{ workspaceId: string }> {
  const [wsRes, dlRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/mvp/workspace' &&
        res.request().method() === 'GET' &&
        res.status() === 200
    ),
    page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/mvp/drop-links' &&
        res.request().method() === 'GET' &&
        res.status() === 200
    ),
    page.goto('/app'),
  ]);
  expect(dlRes.status()).toBe(200);
  const wsData = (await wsRes.json()) as { workspace?: { id?: string } };
  const workspaceId = wsData.workspace?.id;
  expect(workspaceId).toBeTruthy();

  await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
  await expect
    .poll(async () => Boolean(await readWorkspaceWmkFromIndexedDb(page, workspaceId!)))
    .toBe(true);

  await expect
    .poll(async () => {
      const raw = await fs.readFile(E2E_MVP_PATH, 'utf8').catch(() => '');
      if (!raw) return false;
      const data = JSON.parse(raw) as { workspaces: Array<{ id: string }> };
      return data.workspaces.some((w) => w.id === workspaceId);
    })
    .toBe(true);

  const raw = await fs.readFile(E2E_MVP_PATH, 'utf8');
  const data = JSON.parse(raw) as {
    workspaces: Array<{
      id: string;
      plan?: string;
      max_devices: number;
      storage_limit_bytes: number;
    }>;
  };
  const target = data.workspaces.find((w) => w.id === workspaceId);
  expect(target).toBeTruthy();
  target!.plan = 'pro';
  target!.max_devices = PLANS.pro.maxDevices;
  target!.storage_limit_bytes = PLANS.pro.maxStorageBytes;
  const tmpPath = `${E2E_MVP_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, E2E_MVP_PATH);

  await Promise.all([
    page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/mvp/drop-links' && res.status() === 200
    ),
    page.reload(),
  ]);
  await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
  return { workspaceId: workspaceId! };
}

async function uploadFileInComposer(
  page: Page,
  file: { name: string; mimeType: string; content: string | Buffer }
): Promise<void> {
  const buf = typeof file.content === 'string' ? Buffer.from(file.content, 'utf8') : file.content;
  const [saveRes] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
    ),
    page.locator('input[type="file"]').first().setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: buf,
    }),
  ]);
  expect(saveRes.status()).toBe(200);
  await expect(page.getByText(file.name).first()).toBeVisible();
}

async function openShareModalForItemDesktop(page: Page, itemText: string): Promise<void> {
  const cluster = page.locator('[class*="bubbleCluster"]', { hasText: itemText }).first();
  await cluster.scrollIntoViewIfNeeded();
  await cluster.hover();
  await cluster.getByRole('button', { name: 'Share link' }).click({ force: true });
}

test.describe('Drop Links v2: Burn-after-download, Passcode & Multi-File Albums', () => {
  test('Burn-after-download skips auto-preview, downloads once cleanly, then returns 410 limit_reached', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-v2-burn');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const secretContent = 'One-time confidential contract v2';
    await uploadFileInComposer(page, {
      name: 'one-time-contract.txt',
      mimeType: 'text/plain',
      content: secretContent,
    });

    await openShareModalForItemDesktop(page, 'one-time-contract.txt');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: /Security options/i }).click();
    await dialog.getByRole('button', { name: /Burn after 1/i }).click();
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const shareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await expect(dialog.getByText('Burn after 1')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    const incogGuards = attachPageGuards(incogPage);

    let preDownloadBlobRequests = 0;
    incogPage.on('request', (req) => {
      const p = new URL(req.url()).pathname;
      if (p.includes('/download-url') || p.endsWith('/blob')) {
        preDownloadBlobRequests += 1;
      }
    });

    await incogPage.goto(shareUrl);
    await expect(incogPage.getByRole('heading', { level: 1 })).toHaveText('one-time-contract.txt');
    await expect(
      incogPage.getByText('One-time link — this link expires permanently after you download.')
    ).toBeVisible();
    expect(preDownloadBlobRequests).toBe(0);

    const dlBtn = incogPage.getByRole('button', { name: /Download & unlock/i });
    const [download] = await Promise.all([incogPage.waitForEvent('download'), dlBtn.click()]);
    expect(download.suggestedFilename()).toBe('one-time-contract.txt');
    const dlPath = await download.path();
    expect(await fs.readFile(dlPath!, 'utf8')).toBe(secretContent);

    await expect(incogPage.getByText('Downloaded — this one-time link has now expired.')).toBeVisible();

    // Reloading shows 410 Download limit reached
    incogGuards.setAllowExpected410(true);
    await incogPage.reload();
    await expect(
      incogPage.getByRole('heading', { level: 1, name: 'Download limit reached' })
    ).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toHaveCount(0);

    incogGuards.assertClean();
    await incog.close();
    guards.assertClean();
  });

  test('Passcode lock requires both #key= URL and passcode client-side without server round-trip on wrong pass', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-v2-pass');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const payload = 'Zero-knowledge passcode payload 7788';
    await uploadFileInComposer(page, {
      name: 'locked-notes.txt',
      mimeType: 'text/plain',
      content: payload,
    });

    const passcode = 'spruce-pass-2026';
    const leakedPasscodes: string[] = [];
    page.on('request', (req) => {
      const body = req.postData() ?? '';
      if (body.includes(passcode) || req.url().includes(passcode)) {
        leakedPasscodes.push(req.url());
      }
    });

    await openShareModalForItemDesktop(page, 'locked-notes.txt');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Security options/i }).click();
    await dialog.getByRole('switch', { name: 'Require passcode to unlock link' }).click();
    await dialog.getByLabel('Drop link passcode').fill(passcode);
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const shareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await expect(dialog.getByText(/Passcode protected/i)).toBeVisible();
    expect(leakedPasscodes).toEqual([]);
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    const incogGuards = attachPageGuards(incogPage);

    await incogPage.goto(shareUrl);
    await expect(
      incogPage.getByRole('heading', { level: 1, name: 'Passcode required' })
    ).toBeVisible();

    let serverCallsDuringWrongPass = 0;
    const countWrongPassReq = () => {
      serverCallsDuringWrongPass += 1;
    };
    incogPage.on('request', countWrongPassReq);
    await incogPage.getByLabel('Enter passcode').fill('wrong-pass-00');
    await incogPage.getByRole('button', { name: 'Unlock drop' }).click();
    await expect(incogPage.getByText('Incorrect passcode. Please try again.')).toBeVisible();
    expect(serverCallsDuringWrongPass).toBe(0);
    incogPage.off('request', countWrongPassReq);

    await incogPage.getByLabel('Enter passcode').fill(passcode);
    await incogPage.getByRole('button', { name: 'Unlock drop' }).click();
    await expect(incogPage.getByRole('heading', { level: 1 })).toHaveText('locked-notes.txt');
    await expect(incogPage.locator('pre', { hasText: payload })).toBeVisible();

    incogGuards.assertClean();
    await incog.close();
    guards.assertClean();
  });

  test('Pro creates multi-file album Drop Link from Files bulk selection and incognito + mobile verify ZIP & responsive rules', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-v2-album');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const contentA = 'Album item alpha content';
    const contentB = 'Album item beta content';
    await page.locator('input[type="file"]').first().setInputFiles([
      {
        name: 'alpha.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(contentA, 'utf8'),
      },
      {
        name: 'beta.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(contentB, 'utf8'),
      },
    ]);
    await expect(page.getByText('alpha.txt').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('beta.txt').first()).toBeVisible({ timeout: 15_000 });

    // Switch to Files tab where bulk selection checkboxes live
    await page.getByRole('tab', { name: /Files/i }).click();
    await expect(page.getByText('alpha.txt').first()).toBeVisible();
    await expect(page.getByText('beta.txt').first()).toBeVisible();

    await page.getByRole('button', { name: 'Select alpha.txt' }).click();
    await page.getByRole('button', { name: 'Select beta.txt' }).click();

    const shareAlbumBtn = page.getByRole('button', { name: 'Share album' });
    await expect(shareAlbumBtn).toBeVisible();
    await shareAlbumBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Album title').fill('Client Bundle');
    await dialog.getByRole('button', { name: 'Create & copy album link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const albumUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    // Shared links section shows custom album title and item count badge
    const sharedLinksToggle = page.getByRole('button', { name: /^Shared links/i });
    if ((await sharedLinksToggle.getAttribute('aria-expanded')) !== 'true') {
      await sharedLinksToggle.click();
    }
    await expect(page.getByText('Client Bundle')).toBeVisible();
    await expect(page.getByText('2 items')).toBeVisible();

    // Desktop incognito opens album gallery, saves one file, and downloads full ZIP
    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    const incogGuards = attachPageGuards(incogPage);

    await incogPage.goto(albumUrl);
    await expect(incogPage.getByRole('heading', { level: 1, name: 'Client Bundle' })).toBeVisible();
    await expect(incogPage.getByText('alpha.txt')).toBeVisible();
    await expect(incogPage.getByText('beta.txt')).toBeVisible();

    const [singleDl] = await Promise.all([
      incogPage.waitForEvent('download'),
      incogPage.getByRole('button', { name: 'Download alpha.txt' }).click(),
    ]);
    expect(singleDl.suggestedFilename()).toBe('alpha.txt');
    expect(await fs.readFile((await singleDl.path())!, 'utf8')).toBe(contentA);

    const [zipDl] = await Promise.all([
      incogPage.waitForEvent('download'),
      incogPage.getByRole('button', { name: /Download all \(\.zip\)/i }).click(),
    ]);
    expect(zipDl.suggestedFilename()).toBe('Client Bundle.zip');
    const zipBytes = await fs.readFile((await zipDl.path())!);
    expect(zipBytes.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(zipBytes.toString('utf8')).toContain(contentA);
    expect(zipBytes.toString('utf8')).toContain(contentB);

    incogGuards.assertClean();
    await incog.close();

    // Mobile 390x844 touch viewport check on /drop/[token] album
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    const mobileGuards = attachPageGuards(mobilePage);

    await mobilePage.goto(albumUrl);
    await expect(mobilePage.getByRole('heading', { level: 1, name: 'Client Bundle' })).toBeVisible();
    const hasOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
    const zipBtnBox = await mobilePage
      .getByRole('button', { name: /Download all \(\.zip\)/i })
      .boundingBox();
    expect(zipBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    mobileGuards.assertClean();
    await mobileContext.close();
    guards.assertClean();
  });

  test('Mobile viewport (390×844, touch): Security options modal + passcode gate keep >=16px inputs, >=44px CTAs, and 0 overflow', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    const guards = attachPageGuards(mobilePage);

    await signInLocalDev(mobilePage, guards, 'e2e-drop-v2-mobpass');
    await openAppAndUpgradeToPro(mobilePage);

    await uploadFileInComposer(mobilePage, {
      name: 'mobile-locked.txt',
      mimeType: 'text/plain',
      content: 'Mobile passcode payload',
    });

    // Open mobile bubble action menu / tray to open Share link
    const row = mobilePage
      .getByText('mobile-locked.txt')
      .locator('xpath=ancestor::*[.//*[@aria-label="Delete message"]][1]');
    const tray = row.locator('[aria-label="Delete message"]').locator('xpath=..');
    const fg = mobilePage
      .getByText('mobile-locked.txt')
      .locator('xpath=ancestor::div[./preceding-sibling::div[.//*[@aria-label="Delete message"]]][1]');

    await fg.evaluate((el) => {
      const makeTouch = (x: number, y: number) =>
        new Touch({
          identifier: 2,
          target: el,
          clientX: x,
          clientY: y,
          screenX: x,
          screenY: y,
          pageX: x,
          pageY: y,
        });
      el.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          touches: [makeTouch(320, 300)],
          targetTouches: [makeTouch(320, 300)],
          changedTouches: [makeTouch(320, 300)],
        })
      );
      el.dispatchEvent(
        new TouchEvent('touchmove', {
          bubbles: true,
          touches: [makeTouch(140, 300)],
          targetTouches: [makeTouch(140, 300)],
          changedTouches: [makeTouch(140, 300)],
        })
      );
      el.dispatchEvent(
        new TouchEvent('touchend', {
          bubbles: true,
          touches: [],
          targetTouches: [],
          changedTouches: [makeTouch(140, 300)],
        })
      );
    });

    await mobilePage.waitForTimeout(260);
    await tray.getByRole('button', { name: 'Share link' }).click();

    const dialog = mobilePage.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Security options/i }).click();
    await dialog.getByRole('switch', { name: 'Require passcode to unlock link' }).click();

    const passInput = dialog.getByLabel('Drop link passcode');
    await expect(passInput).toBeVisible();
    const passFontSize = await passInput.evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize)
    );
    expect(passFontSize).toBeGreaterThanOrEqual(16);

    await passInput.fill('mob-pass-42');
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();
    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const shareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    const incogMob = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const incogMobPage = await incogMob.newPage();
    const incogGuards = attachPageGuards(incogMobPage);

    await incogMobPage.goto(shareUrl);
    const gateInput = incogMobPage.getByLabel('Enter passcode');
    await expect(gateInput).toBeVisible();
    const gateFont = await gateInput.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(gateFont).toBeGreaterThanOrEqual(16);

    const unlockBtn = incogMobPage.getByRole('button', { name: 'Unlock drop' });
    const unlockBox = await unlockBtn.boundingBox();
    expect(unlockBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await gateInput.fill('mob-pass-42');
    await unlockBtn.click();
    await expect(incogMobPage.getByRole('heading', { level: 1 })).toHaveText('mobile-locked.txt');

    const overflow = await incogMobPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    incogGuards.assertClean();
    await incogMob.close();
    guards.assertClean();
    await mobileContext.close();
  });

  test('Custom download cap (maxDownloads = 2) shows workspace badge, allows 2 downloads, then returns 410 limit_reached', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-v2-cap');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const secretContent = 'Capped payload';
    await uploadFileInComposer(page, {
      name: 'capped-doc.txt',
      mimeType: 'text/plain',
      content: secretContent,
    });

    await openShareModalForItemDesktop(page, 'capped-doc.txt');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: /Security options/i }).click();
    await dialog.getByRole('group', { name: 'Download limit' }).getByRole('button', { name: 'Cap' }).click();
    await dialog.getByLabel('Maximum download count').fill('2');
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const shareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await expect(dialog.getByText('0/2 downloads')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    // Right rail Shared links section reflects the 0/2 downloads badge
    const sharedLinksToggle = page.getByRole('button', { name: /^Shared links/i });
    if ((await sharedLinksToggle.getAttribute('aria-expanded')) !== 'true') {
      await sharedLinksToggle.click();
    }
    await expect(page.getByLabel('0/2 downloads')).toBeVisible();

    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    const incogGuards = attachPageGuards(incogPage);

    // Download 1 & Download 2 across fresh page loads succeed
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (attempt === 1) {
        await incogPage.goto(shareUrl);
      } else {
        await incogPage.reload();
      }
      await expect(incogPage.getByRole('heading', { level: 1 })).toHaveText('capped-doc.txt');
      const dlBtn = incogPage.getByRole('button', { name: /Download/i }).first();
      const [download] = await Promise.all([incogPage.waitForEvent('download'), dlBtn.click()]);
      expect(download.suggestedFilename()).toBe('capped-doc.txt');
      const dlPath = await download.path();
      expect(await fs.readFile(dlPath!, 'utf8')).toBe(secretContent);
    }

    // 3rd attempt (reload) returns 410 Download limit reached
    incogGuards.setAllowExpected410(true);
    await incogPage.reload();
    await expect(
      incogPage.getByRole('heading', { level: 1, name: 'Download limit reached' })
    ).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toHaveCount(0);

    incogGuards.assertClean();
    await incog.close();
    guards.assertClean();
  });

  test('Active-content XSS guardrail (.svg inside multi-file album blocks inline rendering and script execution)', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-v2-album-xss');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const svgPayload =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__lygaAlbumXss=true"><script>window.__lygaAlbumXss=true</script></svg>';
    // 1x1 transparent PNG
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    await page.locator('input[type="file"]').first().setInputFiles([
      {
        name: 'payload.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(svgPayload, 'utf8'),
      },
      {
        name: 'cover.png',
        mimeType: 'image/png',
        buffer: Buffer.from(tinyPngBase64, 'base64'),
      },
    ]);
    await expect(page.getByText('payload.svg').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('cover.png').first()).toBeVisible({ timeout: 15_000 });

    // Both image/svg+xml and image/png belong to the Media tab
    await page.getByRole('tab', { name: /Media/i }).click();
    await page.getByRole('button', { name: 'Select payload.svg' }).click();
    await page.getByRole('button', { name: 'Select cover.png' }).click();

    await page.getByRole('button', { name: 'Share album' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Album title').fill('XSS Album Check');
    await dialog.getByRole('button', { name: 'Create & copy album link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const albumUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    const incogGuards = attachPageGuards(incogPage);

    await incogPage.goto(albumUrl);
    await expect(incogPage.getByRole('heading', { level: 1, name: 'XSS Album Check' })).toBeVisible();
    await expect(incogPage.getByText('payload.svg')).toBeVisible();
    await expect(incogPage.getByText('cover.png')).toBeVisible();

    const xssCheck = await incogPage.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      const unsafeImgs = imgs.filter((img) => {
        const src = img.getAttribute('src') ?? '';
        return src.startsWith('blob:') || src.startsWith('data:image/svg');
      });
      return {
        xssFlag: (window as unknown as { __lygaAlbumXss?: boolean }).__lygaAlbumXss,
        unsafeImgCount: unsafeImgs.length,
        svgScriptCount: document.querySelectorAll('svg script').length,
        iframeOrObjectCount: document.querySelectorAll('iframe, object').length,
      };
    });
    expect(xssCheck.xssFlag).toBeUndefined();
    expect(xssCheck.unsafeImgCount).toBe(0);
    expect(xssCheck.svgScriptCount).toBe(0);
    expect(xssCheck.iframeOrObjectCount).toBe(0);

    const [svgDownload] = await Promise.all([
      incogPage.waitForEvent('download'),
      incogPage.getByRole('button', { name: 'Download payload.svg' }).click(),
    ]);
    expect(svgDownload.suggestedFilename()).toBe('payload.svg');
    const svgText = await fs.readFile((await svgDownload.path())!, 'utf8');
    expect(svgText).toContain('<svg');

    incogGuards.assertClean();
    await incog.close();
    guards.assertClean();
  });
});
