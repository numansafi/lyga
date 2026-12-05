import { expect, test, type Locator, type Page } from '@playwright/test';
import jsQR from 'jsqr';

async function rasterizeQrSvg(locator: Locator, dim: number): Promise<string> {
  await expect(locator).toBeVisible();
  const rendered = await locator.evaluate(async (svgEl, size) => {
    const xml = new XMLSerializer().serializeToString(svgEl);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('SVG image failed to load'));
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    return {
      w: size,
      h: size,
      data: Array.from(ctx.getImageData(0, 0, size, size).data),
    };
  }, dim);

  const decoded = jsQR(new Uint8ClampedArray(rendered.data), rendered.w, rendered.h);
  expect(decoded?.data).toBeTruthy();
  return decoded!.data;
}

async function setKeepMeSignedIn(page: Page, enabled: boolean): Promise<void> {
  const sw = page.getByRole('switch', { name: 'Keep me signed in' });
  const isChecked = await sw.isChecked();
  if (isChecked !== enabled) {
    await page.locator('label', { hasText: 'Keep me signed in' }).click();
  }
  if (enabled) {
    await expect(sw).toBeChecked();
  } else {
    await expect(sw).not.toBeChecked();
  }
}

test.describe('Device Identity, Auth, QR Pairing & Shared-Device Lifecycle', () => {
  test('personal login defaults Keep me signed in ON, preserves deviceId & custom name across sign-out and QR re-login', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const email = `e2e-personal-life-${Date.now()}@example.com`;

    // 1) Phone context signs in via UI (Keep me signed in ON by default)
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const phonePage = await phoneCtx.newPage();
    await phonePage.goto('/login');
    await expect(phonePage.getByRole('switch', { name: 'Keep me signed in' })).toBeChecked();
    await phonePage.getByLabel('Local dev email').fill(email);
    await phonePage.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(phonePage).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(phonePage.getByLabel('Send a note, link, or file')).toBeVisible();

    const phoneNote = `Personal lifecycle note ${Date.now()}`;
    await phonePage.getByLabel('Send a note, link, or file').fill(phoneNote);
    await phonePage.getByRole('button', { name: 'Send message' }).click();
    await expect(phonePage.getByText(phoneNote)).toBeVisible();

    const phoneWs1 = (await (await phonePage.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string; label: string }>;
      workspace: { pair_code: string };
    };
    expect(phoneWs1.devices.length).toBe(1);

    // 2) Desktop context signs in via UI -> renames itself -> Signs out via UI -> Signs back in via UI
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopCtx.newPage();
    await desktopPage.goto('/login');
    await expect(desktopPage.getByRole('switch', { name: 'Keep me signed in' })).toBeChecked();
    await desktopPage.getByLabel('Local dev email').fill(email);
    await desktopPage.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(desktopPage).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(desktopPage.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    const desktopWs1 = (await (await desktopPage.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string; label: string }>;
    };
    const originalDesktopId = desktopWs1.deviceId;
    const originalDesktopLabel =
      desktopWs1.devices.find((d) => d.id === originalDesktopId)?.label ?? '';
    expect(originalDesktopLabel).toBeTruthy();

    await desktopPage.getByText(originalDesktopLabel).first().hover();
    await desktopPage.getByRole('button', { name: `Rename ${originalDesktopLabel}` }).click({ force: true });
    await desktopPage.getByRole('textbox', { name: 'Device name' }).fill('Studio Desktop');
    await desktopPage.getByRole('button', { name: 'Save device name' }).click();
    await expect(desktopPage.getByText('Studio Desktop')).toBeVisible();

    // Sign out via Account menu -> personal slot & custom name remain intact
    await desktopPage.getByRole('button', { name: 'Account menu' }).first().click();
    await desktopPage.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(desktopPage).toHaveURL(/\/login$/, { timeout: 15_000 });

    // Email re-login via UI reuses exact deviceId and preserves 'Studio Desktop'
    await expect(desktopPage.getByRole('switch', { name: 'Keep me signed in' })).toBeChecked();
    await desktopPage.getByLabel('Local dev email').fill(email);
    await desktopPage.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(desktopPage).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(desktopPage.getByText('2 of 2 connected', { exact: true })).toBeVisible();
    await expect(desktopPage.getByText('Studio Desktop')).toBeVisible();

    const desktopWsAfterEmail = (await (
      await desktopPage.request.get('/api/mvp/workspace')
    ).json()) as {
      deviceId: string;
      devices: Array<{ id: string; label: string }>;
    };
    expect(desktopWsAfterEmail.deviceId).toBe(originalDesktopId);
    expect(desktopWsAfterEmail.devices.length).toBe(2);

    // 3) Sign out on Desktop -> Re-login via live QR SVG scan from Phone -> same deviceId, decrypts feed
    await desktopPage.getByRole('button', { name: 'Account menu' }).first().click();
    await desktopPage.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(desktopPage).toHaveURL(/\/login$/, { timeout: 15_000 });

    const qrValue = await rasterizeQrSvg(
      desktopPage.getByRole('img', { name: 'Pair phone QR code' }),
      184
    );
    const parsedQr = new URL(qrValue);
    await phonePage.goto(`${parsedQr.pathname}${parsedQr.search}${parsedQr.hash}`);
    await phonePage.getByRole('button', { name: /Already paired\? Unlock/i }).click();
    await expect(phonePage.getByText('Browser unlocked')).toBeVisible();

    await expect(desktopPage).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(desktopPage.getByText(phoneNote)).toBeVisible({ timeout: 10_000 });
    const desktopWsAfterQr = (await (await desktopPage.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string }>;
    };
    expect(desktopWsAfterQr.deviceId).toBe(originalDesktopId);
    expect(desktopWsAfterQr.devices.length).toBe(2);

    await desktopCtx.close();
    await phoneCtx.close();
  });

  test('shared device (1/2, 2/2, multi-tab, QR login, and 401 disconnect) cleans up device row, cookies, and storage without creating duplicates', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const email = `e2e-shared-life-${Date.now()}@example.com`;

    // 1) Shared device as ONLY device (1/2) -> Sign out -> Re-login creates 1 clean device without (2)
    const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await ctx1.newPage();
    await page1.goto('/login');
    await setKeepMeSignedIn(page1, false);
    await page1.getByLabel('Local dev email').fill(email);
    await page1.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(page1).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page1.getByLabel('Send a note, link, or file')).toBeVisible();

    const firstSharedState = await page1.evaluate(() => ({
      sharedFlag: window.sessionStorage.getItem('lyga_shared_device'),
      browserId: window.localStorage.getItem('lyga_browser_id'),
    }));
    expect(firstSharedState.sharedFlag).toBe('1');
    expect(firstSharedState.browserId).toBeTruthy();

    const ws1 = (await (await page1.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string; label: string }>;
    };
    expect(ws1.devices.length).toBe(1);
    const firstLabel = ws1.devices[0]!.label;

    // 2) Open Tab 2 on the same shared browser context -> hydrates shared mode from server -> Sign out from Tab 2
    const page1Tab2 = await ctx1.newPage();
    await page1Tab2.goto('/app');
    await expect(page1Tab2.getByLabel('Send a note, link, or file')).toBeVisible();
    await expect
      .poll(() =>
        page1Tab2.evaluate(() => window.sessionStorage.getItem('lyga_shared_device'))
      )
      .toBe('1');

    await page1Tab2.getByRole('button', { name: 'Account menu' }).first().click();
    await page1Tab2.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page1Tab2).toHaveURL(/\/login$/, { timeout: 15_000 });
    const clearedTab2 = await page1Tab2.evaluate(() => ({
      browserId: window.localStorage.getItem('lyga_browser_id'),
      lastDevId: window.localStorage.getItem('lyga_last_device_id'),
      sessionLen: window.sessionStorage.length,
    }));
    expect(clearedTab2.browserId).toBeNull();
    expect(clearedTab2.lastDevId).toBeNull();
    expect(clearedTab2.sessionLen).toBe(0);
    await page1Tab2.close();

    const clearedCookies = await ctx1.cookies();
    expect(clearedCookies.some((c) => c.name === 'lyga_client_id')).toBe(false);
    expect(clearedCookies.some((c) => c.name === 'lyga_shared')).toBe(false);

    // Navigate Tab 1 back to /login and verify localStorage stays clean
    await page1.goto('/login');
    const clearedLocal = await page1.evaluate(() => ({
      browserId: window.localStorage.getItem('lyga_browser_id'),
      lastDevId: window.localStorage.getItem('lyga_last_device_id'),
    }));
    expect(clearedLocal.browserId).toBeNull();
    expect(clearedLocal.lastDevId).toBeNull();

    // Re-login on same browser as shared device -> server deleted previous row, so label has NO "(2)"
    await setKeepMeSignedIn(page1, false);
    await page1.getByLabel('Local dev email').fill(email);
    await page1.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(page1).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page1.getByLabel('Send a note, link, or file')).toBeVisible();
    const wsAfterReLogin = (await (await page1.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string; label: string }>;
    };
    expect(wsAfterReLogin.devices.length).toBe(1);
    expect(wsAfterReLogin.deviceId).not.toBe(ws1.deviceId);
    expect(wsAfterReLogin.devices[0]!.label).toBe(firstLabel);
    expect(wsAfterReLogin.devices[0]!.label).not.toMatch(/\(\d+\)$/);

    // Convert Browser 1 to personal device so it holds slot 1 cleanly
    await page1.getByRole('button', { name: 'Account menu' }).first().click();
    await page1.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page1).toHaveURL(/\/login$/, { timeout: 15_000 });

    await setKeepMeSignedIn(page1, true);
    await page1.getByLabel('Local dev email').fill(email);
    await page1.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(page1).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page1.getByLabel('Send a note, link, or file')).toBeVisible();
    const personalWs = (await (await page1.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string }>;
    };
    expect(personalWs.devices.length).toBe(1);

    // 3) Browser 2 scans QR with "Keep me signed in" OFF -> gets lyga_shared=1 + sessionStorage key -> signs out -> drops to 1/2
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await ctx2.newPage();
    await page2.goto('/login');
    await setKeepMeSignedIn(page2, false);

    const qrUrl = await rasterizeQrSvg(
      page2.getByRole('img', { name: 'Pair phone QR code' }),
      184
    );
    const parsed = new URL(qrUrl);
    await page1.goto(`${parsed.pathname}${parsed.search}${parsed.hash}`);
    await page1.getByRole('button', { name: 'Approve & Unlock' }).click();
    await expect(page1.getByText('Browser unlocked')).toBeVisible();
    await page1.getByRole('link', { name: 'Go to My Lyga' }).click();

    await expect(page2).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page2.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    const qrSharedCookies = await ctx2.cookies();
    expect(qrSharedCookies.some((c) => c.name === 'lyga_shared' && c.value === '1')).toBe(true);
    const qrSharedFlag = await page2.evaluate(() =>
      window.sessionStorage.getItem('lyga_shared_device')
    );
    expect(qrSharedFlag).toBe('1');

    // Sign out on shared QR browser -> personal browser immediately drops back to 1/2
    await page2.getByRole('button', { name: 'Account menu' }).first().click();
    await page2.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page2).toHaveURL(/\/login$/, { timeout: 15_000 });

    const p1AfterSharedSignOut = (await (
      await page1.request.get('/api/mvp/workspace')
    ).json()) as { devices: Array<{ id: string }> };
    expect(p1AfterSharedSignOut.devices.length).toBe(1);

    // 4) Remote disconnect on a shared device clears cookies + redirects to /login?disconnected=1
    await setKeepMeSignedIn(page2, false);
    await page2.getByLabel('Local dev email').fill(email);
    await page2.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(page2).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page2.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    await page1.reload();
    await expect(page1.getByText('2 of 2 connected', { exact: true })).toBeVisible();
    const removeBtn = page1.getByRole('button', { name: /^Disconnect / }).first();
    await removeBtn.click({ force: true });
    await page1.getByRole('button', { name: /^Confirm disconnect / }).first().click({ force: true });
    await expect(page1.getByRole('button', { name: /1 device/i })).toBeVisible({ timeout: 10_000 });

    // Shared device reloads -> 401 disconnected clears client_id & redirects cleanly
    await page2.reload();
    await expect(page2).toHaveURL(/\/login(?:\?disconnected=1)?$/, { timeout: 15_000 });
    const afterDisconnectCookies = await ctx2.cookies();
    expect(afterDisconnectCookies.some((c) => c.name === 'lyga_client_id')).toBe(false);

    await ctx2.close();
    await ctx1.close();
  });

  test('password-reset key lookup (/api/mvp/workspace/key) after fresh session reuses existing device without duplicates', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-pw-key-${Date.now()}@example.com`;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto('/login');
    await page.getByLabel('Local dev email').fill(email);
    await page.getByRole('button', { name: /Continue in local dev/i }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page.getByLabel('Send a note, link, or file')).toBeVisible();

    const beforeWs = (await (await page.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string }>;
    };
    const clientId = await page.evaluate(() => window.localStorage.getItem('lyga_browser_id') ?? '');
    expect(beforeWs.devices.length).toBe(1);
    expect(clientId).toBeTruthy();

    // Simulate auth session refresh (e.g., /auth/callback recovery link deletes lyga_session cookie)
    const reAuth = await page.request.post('/api/auth/session', { data: { devEmail: email } });
    expect(reAuth.status()).toBe(200);

    // /reset-password and /login call GET /api/mvp/workspace/key with deviceId + clientId + label
    const keyRes = await page.request.get(
      `/api/mvp/workspace/key?deviceId=${encodeURIComponent(beforeWs.deviceId)}&clientId=${encodeURIComponent(clientId)}&label=Desktop`
    );
    expect(keyRes.status()).toBe(200);
    const keyJson = (await keyRes.json()) as { deviceId: string };
    expect(keyJson.deviceId).toBe(beforeWs.deviceId);

    const afterWs = (await (await page.request.get('/api/mvp/workspace')).json()) as {
      deviceId: string;
      devices: Array<{ id: string }>;
    };
    expect(afterWs.deviceId).toBe(beforeWs.deviceId);
    expect(afterWs.devices.length).toBe(1);

    await ctx.close();
  });
});
