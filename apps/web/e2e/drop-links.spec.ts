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
  // Clear expected 401 console error from unauthenticated /login session probe
  guards.consoleErrors.length = 0;
}

async function openAppAndUpgradeToPro(page: Page): Promise<{ workspaceId: string; wmk: string }> {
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
  let wmk: string | null = null;
  await expect
    .poll(async () => {
      wmk = await readWorkspaceWmkFromIndexedDb(page, workspaceId!);
      return Boolean(wmk);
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
  expect(target, `Workspace ${workspaceId} missing in ${E2E_MVP_PATH}`).toBeTruthy();
  target!.plan = 'pro';
  target!.max_devices = PLANS.pro.maxDevices;
  target!.storage_limit_bytes = PLANS.pro.maxStorageBytes;
  await fs.writeFile(E2E_MVP_PATH, JSON.stringify(data, null, 2), 'utf8');

  await Promise.all([
    page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/mvp/drop-links' && res.status() === 200
    ),
    page.reload(),
  ]);
  await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
  return { workspaceId: workspaceId!, wmk: wmk! };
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

async function sendTextNote(page: Page, text: string): Promise<void> {
  const composer = page.getByLabel('Send a note, link, or file');
  await expect(composer).toBeVisible();
  await composer.fill(text);
  const sendBtn = page.getByRole('button', { name: 'Send message' });
  await expect(sendBtn).toBeEnabled();
  const [saveRes] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
    ),
    sendBtn.click(),
  ]);
  expect(saveRes.status()).toBe(200);
  await expect(page.getByText(text)).toBeVisible();
}

async function uploadFileInComposer(
  page: Page,
  file: { name: string; mimeType: string; content: string }
): Promise<void> {
  const [saveRes] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
    ),
    page.locator('input[type="file"]').first().setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: Buffer.from(file.content, 'utf8'),
    }),
  ]);
  expect(saveRes.status()).toBe(200);
  await expect(page.getByText(file.name)).toBeVisible();
}

async function openShareModalForItemDesktop(page: Page, itemText: string): Promise<void> {
  const cluster = page.locator('[class*="bubbleCluster"]', { hasText: itemText }).first();
  await cluster.scrollIntoViewIfNeeded();
  await cluster.hover();
  await cluster.getByRole('button', { name: 'Share', exact: true }).click({ force: true });
}

test.describe('Encrypted Public Drop Links (#key=)', () => {
  test('Starter Free Taste allows 1 active 24h Drop Link and gates 7d / 2nd link via ProUpgradeModal + 403 pro_required', async ({
    page,
    browser,
  }) => {
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-starter');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();

    const noteText = `Starter note ${Date.now()}`;
    await sendTextNote(page, noteText);
    await uploadFileInComposer(page, {
      name: 'starter-note.txt',
      mimeType: 'text/plain',
      content: 'Starter text file payload',
    });

    // 1. Starter opens CreateDropLinkModal and creates their 1 allowed 24h link
    await openShareModalForItemDesktop(page, 'starter-note.txt');
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();
    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const starterUrl = (await urlDisplay.getAttribute('title')) ?? '';
    expect(starterUrl).toMatch(/^https?:\/\/.+\/drop\/[A-Za-z0-9_-]+#key=/);
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // Incognito recipient can download Starter's 1 free Drop Link
    const incog = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const incogPage = await incog.newPage();
    await incogPage.goto(starterUrl);
    await expect(incogPage.getByRole('heading', { level: 1 })).toHaveText('starter-note.txt');
    await incog.close();

    // 2. Trying a 2nd Drop Link on Free shows the 1-link limit & opens ProUpgradeModal
    await openShareModalForItemDesktop(page, noteText);
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Free includes 1 active 24h share link')).toBeVisible();
    await dialog.getByRole('button', { name: 'Upgrade to Pro' }).click();
    await expect(
      page.getByRole('dialog').getByText('Free includes 1 active 24h share link')
    ).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const directPostRes = await page.request.post('/api/mvp/drop-links', {
      data: {
        itemId: '00000000-0000-4000-8000-000000000000',
        token: 'starter_blocked_token_1234',
        expiry: '7d',
        formatVersion: 0,
        encryptedMeta: 'dummy',
      },
    });
    expect(directPostRes.status()).toBe(403);
    const errBody = (await directPostRes.json()) as { code?: string; proReason?: string };
    expect(errBody.code).toBe('pro_required');
    expect(errBody.proReason).toBe('free_expiry_cap');

    guards.assertClean();
  });

  test('Pro Drop Link lifecycle: file + code drop, incognito download, missing key, count, revoke, and 410', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-pro');

    await page.setViewportSize({ width: 1440, height: 900 });
    const { wmk } = await openAppAndUpgradeToPro(page);

    const fileContent = 'Lyga Pro Drop Link Content 123';
    await uploadFileInComposer(page, {
      name: 'deliverable.txt',
      mimeType: 'text/plain',
      content: fileContent,
    });

    const codeNote = 'const secret = 42;';
    await sendTextNote(page, codeNote);

    // 1. Create Drop Link for deliverable.txt with 7 days expiry
    await openShareModalForItemDesktop(page, 'deliverable.txt');
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '7d' }).click();
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();

    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const fileShareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    expect(fileShareUrl).toMatch(/^https?:\/\/.+\/drop\/[A-Za-z0-9_-]+#key=[A-Za-z0-9_-]+$/);

    const parsedFileUrl = new URL(fileShareUrl);
    const fileKeyParam = new URLSearchParams(parsedFileUrl.hash.slice(1)).get('key');
    expect(fileKeyParam).toBeTruthy();
    expect(fileKeyParam).not.toBe(wmk);

    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // 2. Create Drop Link for code/text item
    await openShareModalForItemDesktop(page, codeNote);
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();
    const codeUrlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(codeUrlDisplay).toBeVisible();
    const codeShareUrl = (await codeUrlDisplay.getAttribute('title')) ?? '';
    expect(codeShareUrl).toMatch(/^https?:\/\/.+\/drop\/[A-Za-z0-9_-]+#key=[A-Za-z0-9_-]+$/);
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // 3. Fresh incognito context (no cookies, no IndexedDB)
    const incogContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const incogPage = await incogContext.newPage();
    const incogGuards = attachPageGuards(incogPage);

    const dropToken = parsedFileUrl.pathname.split('/').pop()!;
    const [docRes, apiRes] = await Promise.all([
      incogPage.waitForResponse(
        (res) =>
          res.request().resourceType() === 'document' &&
          new URL(res.url()).pathname === parsedFileUrl.pathname
      ),
      incogPage.waitForResponse(
        (res) => new URL(res.url()).pathname === `/api/drop/${dropToken}`
      ),
      incogPage.goto(fileShareUrl),
    ]);

    expect(docRes.headers()['referrer-policy']).toBe('no-referrer');
    expect(docRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
    expect(apiRes.headers()['referrer-policy']).toBe('no-referrer');
    expect(apiRes.headers()['x-robots-tag']).toBe('noindex, nofollow');

    await expect(
      incogPage.getByRole('heading', { level: 1, name: /deliverable\s*\.txt/ })
    ).toBeVisible();
    await expect(
      incogPage.getByRole('heading', { level: 1 })
    ).toHaveText('deliverable.txt');
    await expect(incogPage.getByText('End-to-end encrypted')).toBeVisible();

    const downloadBtn = incogPage.getByRole('button', { name: /Download/i });
    await expect(downloadBtn).toBeVisible();
    const [download] = await Promise.all([
      incogPage.waitForEvent('download'),
      downloadBtn.click(),
    ]);
    expect(download.suggestedFilename()).toBe('deliverable.txt');
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const downloadedBytes = await fs.readFile(downloadedPath!, 'utf8');
    expect(downloadedBytes).toBe(fileContent);

    // 4. Open code/text Drop Link in incognito
    await incogPage.goto(codeShareUrl);
    await expect(incogPage.locator('pre', { hasText: codeNote })).toBeVisible();

    // 5. Open /drop/[token] without #key= or with wrong 32-byte #key= in incognito
    await incogPage.goto(`${parsedFileUrl.origin}${parsedFileUrl.pathname}`);
    await expect(incogPage.getByRole('heading', { level: 1, name: 'Decryption key missing' })).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toHaveCount(0);

    const wrongKey = Buffer.alloc(32, 0xaa).toString('base64url');
    await incogPage.goto(`${parsedFileUrl.origin}${parsedFileUrl.pathname}#key=${wrongKey}`);
    await expect(incogPage.getByRole('heading', { level: 1, name: 'Unable to decrypt' })).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toHaveCount(0);

    // 6. Back on Pro /app: reload, check Shared links download count (1 download), and Revoke
    await Promise.all([
      page.waitForResponse(
        (res) => new URL(res.url()).pathname === '/api/mvp/drop-links' && res.status() === 200
      ),
      page.reload(),
    ]);
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();

    const sharedLinksToggle = page.getByRole('button', { name: /^Shared links/i });
    await expect(sharedLinksToggle).toBeVisible();
    if ((await sharedLinksToggle.getAttribute('aria-expanded')) !== 'true') {
      await sharedLinksToggle.click();
    }
    await expect(sharedLinksToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('1 download')).toBeVisible();

    // Open All shared links slide-over sheet, adjust timing, search, and revoke
    await page.getByRole('button', { name: /View all 2 shared links/i }).click();
    const sheetDialog = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: 'All shared links' }) });
    await expect(sheetDialog).toBeVisible();

    await sheetDialog.getByRole('button', { name: /Adjust timing for deliverable\.txt/i }).click();
    const [patchRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/mvp/drop-links/') && res.request().method() === 'PATCH'
      ),
      sheetDialog.getByRole('button', { name: '1h', exact: true }).click(),
    ]);
    expect(patchRes.status()).toBe(200);

    await sheetDialog.getByLabel('Search shared links').fill('deliverable');
    const revokeBtn = sheetDialog.getByRole('button', { name: 'Revoke link for deliverable.txt' });
    await expect(revokeBtn).toBeVisible();
    const [revokeRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/mvp/drop-links/') && res.request().method() === 'DELETE'
      ),
      revokeBtn.click(),
    ]);
    expect(revokeRes.status()).toBe(200);
    await expect(
      sheetDialog.getByRole('button', { name: 'Revoke link for deliverable.txt' })
    ).toHaveCount(0);
    await sheetDialog.getByRole('button', { name: 'Close shared links' }).click();
    await expect(sheetDialog).toHaveCount(0);

    // 7. Reload /drop/[token]#key=... in incognito and verify 410 expired/revoked state
    incogGuards.setAllowExpected410(true);
    const [goneApiRes] = await Promise.all([
      incogPage.waitForResponse((res) => new URL(res.url()).pathname === `/api/drop/${dropToken}`),
      incogPage.goto(fileShareUrl),
    ]);
    expect(goneApiRes.status()).toBe(410);
    await expect(
      incogPage.getByRole('heading', { level: 1, name: 'Link expired or revoked' })
    ).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toHaveCount(0);

    incogGuards.assertClean();
    await incogContext.close();
    guards.assertClean();
  });

  test('Active-content XSS guardrail (.svg file blocks inline rendering and script execution)', async ({
    page,
    browser,
  }) => {
    const guards = attachPageGuards(page);
    await signInLocalDev(page, guards, 'e2e-drop-svg');

    await page.setViewportSize({ width: 1440, height: 900 });
    await openAppAndUpgradeToPro(page);

    const svgPayload = '<svg xmlns="http://www.w3.org/2000/svg"><script>window.__xss=1</script></svg>';
    await uploadFileInComposer(page, {
      name: 'payload.svg',
      mimeType: 'image/svg+xml',
      content: svgPayload,
    });

    await openShareModalForItemDesktop(page, 'payload.svg');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Create & copy link' }).click();
    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const svgShareUrl = (await urlDisplay.getAttribute('title')) ?? '';
    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();

    const incogContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const incogPage = await incogContext.newPage();
    const incogGuards = attachPageGuards(incogPage);

    await incogPage.goto(svgShareUrl);
    await expect(
      incogPage.getByRole('heading', { level: 1, name: /payload\s*\.svg/ })
    ).toBeVisible();
    await expect(incogPage.getByRole('heading', { level: 1 })).toHaveText('payload.svg');
    await expect(
      incogPage.getByText('Preview disabled for active web files. Download to open locally.')
    ).toBeVisible();
    await expect(incogPage.getByRole('button', { name: /Download/i })).toBeVisible();

    const xssCheck = await incogPage.evaluate(() => ({
      iframeCount: document.querySelectorAll('iframe').length,
      svgScriptCount: document.querySelectorAll('svg script').length,
      previewSvgCount: document.querySelectorAll('[class*="previewSection"] svg').length,
      xssFlag: (window as { __xss?: unknown }).__xss,
    }));
    expect(xssCheck.iframeCount).toBe(0);
    expect(xssCheck.svgScriptCount).toBe(0);
    expect(xssCheck.previewSvgCount).toBe(0);
    expect(xssCheck.xssFlag).toBeUndefined();

    incogGuards.assertClean();
    await incogContext.close();
    guards.assertClean();
  });

  test('Mobile viewport (390×844, touch): zero horizontal overflow and >=44px primary buttons on /app and /drop/[token]', async ({
    browser,
  }) => {
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    const mobileGuards = attachPageGuards(mobilePage);

    await signInLocalDev(mobilePage, mobileGuards, 'e2e-drop-mobile');
    await openAppAndUpgradeToPro(mobilePage);

    await uploadFileInComposer(mobilePage, {
      name: 'mobile-drop.txt',
      mimeType: 'text/plain',
      content: 'Mobile E2EE drop payload',
    });

    const appOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(appOverflow).toBe(false);

    // Swipe left on the mobile bubble to reveal Share link in the touch action tray
    const row = mobilePage
      .getByText('mobile-drop.txt')
      .locator('xpath=ancestor::*[.//*[@aria-label="Delete message"]][1]');
    const tray = row.locator('[aria-label="Delete message"]').locator('xpath=..');
    const fg = mobilePage
      .getByText('mobile-drop.txt')
      .locator('xpath=ancestor::div[./preceding-sibling::div[.//*[@aria-label="Delete message"]]][1]');

    await fg.evaluate((el) => {
      const makeTouch = (x: number, y: number) =>
        new Touch({
          identifier: 1,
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
    await tray.getByRole('button', { name: 'Share', exact: true }).click();

    const dialog = mobilePage.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const createBtn = dialog.getByRole('button', { name: 'Create & copy link' });
    await expect(createBtn).toBeVisible();
    const createBtnBox = await createBtn.boundingBox();
    expect(createBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    const modalOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(modalOverflow).toBe(false);

    // Verify 16px input font-size on mobile when Custom duration is opened
    await dialog.getByRole('button', { name: 'Custom' }).click();
    const customInput = dialog.getByLabel('Custom expiration duration');
    await expect(customInput).toBeVisible();
    const customFontSize = await customInput.evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize)
    );
    expect(customFontSize).toBeGreaterThanOrEqual(16);
    await dialog.getByRole('button', { name: '24h' }).click();

    await createBtn.click();
    const urlDisplay = dialog.getByLabel('Shareable encrypted link');
    await expect(urlDisplay).toBeVisible();
    const mobileShareUrl = (await urlDisplay.getAttribute('title')) ?? '';

    await dialog.getByRole('button', { name: 'Close modal', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // Shared links sheet on mobile: opens above the workspace screen, no overflow, 16px/44px, Escape closes only the sheet
    await mobilePage.getByRole('button', { name: 'Open workspace devices and storage' }).click();
    const wsScreen = mobilePage.getByRole('dialog', {
      name: 'Workspace and devices',
      includeHidden: true,
    });
    await expect(wsScreen).toHaveAttribute('data-open', 'true');
    await wsScreen.getByRole('button', { name: /View all 1 shared links/i }).click();
    const mobileSheet = mobilePage
      .getByRole('dialog')
      .filter({ has: mobilePage.getByRole('heading', { name: 'All shared links' }) });
    await expect(mobileSheet).toBeVisible();

    const sheetSearch = mobileSheet.getByLabel('Search shared links');
    const searchFont = await sheetSearch.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(searchFont).toBeGreaterThanOrEqual(16);
    const closeBox = await mobileSheet.getByRole('button', { name: 'Close shared links' }).boundingBox();
    expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await mobilePage.waitForTimeout(250);
    const sheetBox = await mobileSheet.boundingBox();
    expect(Math.round(sheetBox?.width ?? 0)).toBeLessThanOrEqual(390);
    const sheetOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(sheetOverflow).toBe(false);

    await mobilePage.keyboard.press('Escape');
    await expect(mobileSheet).toHaveCount(0);
    await expect(wsScreen).toHaveAttribute('data-open', 'true');

    // Open mobile incognito context to verify /drop/[token]#key= layout & >=44px primary CTA
    const mobileIncogContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobileIncogPage = await mobileIncogContext.newPage();
    const mobileIncogGuards = attachPageGuards(mobileIncogPage);

    await mobileIncogPage.goto(mobileShareUrl);
    await expect(
      mobileIncogPage.getByRole('heading', { level: 1, name: /mobile-drop\s*\.txt/ })
    ).toBeVisible();
    await expect(
      mobileIncogPage.getByRole('heading', { level: 1 })
    ).toHaveText('mobile-drop.txt');

    const dropOverflow = await mobileIncogPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(dropOverflow).toBe(false);

    const dropDownloadBtn = mobileIncogPage.getByRole('button', { name: /Download/i });
    await expect(dropDownloadBtn).toBeVisible();
    const dropBtnBox = await dropDownloadBtn.boundingBox();
    expect(dropBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    mobileIncogGuards.assertClean();
    await mobileIncogContext.close();
    mobileGuards.assertClean();
    await mobileContext.close();
  });
});
