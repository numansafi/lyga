import { expect, test } from '@playwright/test';
import jsQR from 'jsqr';

test.describe('Multi-Device QR, Replacement & Disconnect Guards', () => {
  test('replaces a device at 2-device limit via /qr-approve and redirects disconnected browser on 401', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-qr-replace-${Date.now()}@lyga.app`;

    // Context 1: Phone (primary device)
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const phonePage = await phoneCtx.newPage();
    await phonePage.goto('/login');
    const auth1 = await phonePage.request.post('/api/auth/session', { data: { devEmail: email } });
    expect(auth1.status()).toBe(200);
    await phonePage.goto('/app');
    await expect(phonePage.getByLabel('Send a note, link, or file')).toBeVisible();

    // Context 2: Desktop (2nd device, hits 2/2 limit)
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopCtx.newPage();
    await desktopPage.goto('/login');
    const auth2 = await desktopPage.request.post('/api/auth/session', { data: { devEmail: email } });
    expect(auth2.status()).toBe(200);
    await desktopPage.goto('/app');
    await expect(desktopPage.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    // Same-browser QR re-login at 2/2: Desktop clears cookies (keeps lyga_browser_id), scans QR,
    // and Phone taps "Already paired this browser? Unlock without replacing"
    await desktopPage.request.delete('/api/auth/session');
    const desktopQrStart = await desktopPage.request.post('/api/mvp/qr-login');
    expect(desktopQrStart.status()).toBe(200);
    const desktopChallenge = (await desktopQrStart.json()) as { id: string; secret: string };
    const desktopQrKey = await desktopPage.evaluate(() => {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    });
    const desktopClientId = await desktopPage.evaluate(
      () => window.localStorage.getItem('lyga_browser_id') ?? ''
    );
    await phonePage.goto(
      `/qr-approve?id=${encodeURIComponent(desktopChallenge.id)}#k=${encodeURIComponent(desktopQrKey)}`
    );
    await phonePage
      .getByRole('button', { name: /Already paired\? Unlock/i })
      .click();
    await expect(phonePage.getByText('Browser unlocked')).toBeVisible();
    const sameBrowserPoll = await desktopPage.request.get(
      `/api/mvp/qr-login?id=${encodeURIComponent(desktopChallenge.id)}&secret=${encodeURIComponent(desktopChallenge.secret)}&label=Desktop&clientId=${encodeURIComponent(desktopClientId)}`
    );
    expect(sameBrowserPoll.status()).toBe(200);
    expect(((await sameBrowserPoll.json()) as { status: string }).status).toBe('approved');
    await desktopPage.goto('/app');
    await expect(desktopPage.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    // Context 3: Incognito / 3rd browser starts a QR login challenge with a 32-byte AES-GCM key
    const incognitoCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const incognitoPage = await incognitoCtx.newPage();
    await incognitoPage.goto('/login');
    const qrKeyB64Url = await incognitoPage.evaluate(() => {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    });
    const qrStart = await incognitoPage.request.post('/api/mvp/qr-login');
    expect(qrStart.status()).toBe(200);
    const { id: challengeId, secret } = (await qrStart.json()) as { id: string; secret: string };

    // Attempting to replace with an expired/nonexistent challenge returns 410 and keeps all 2 devices
    const expiredApprove = await phonePage.request.post('/api/mvp/qr-login/approve', {
      data: {
        id: 'expired-challenge-id',
        encryptedWmk: 'dummy',
        replaceDeviceId: 'nonexistent',
      },
    });
    expect(expiredApprove.status()).toBe(410);

    // Phone opens /qr-approve UI and sees 2/2 device replacement options with zero horizontal overflow
    await phonePage.goto(
      `/qr-approve?id=${encodeURIComponent(challengeId)}#k=${encodeURIComponent(qrKeyB64Url)}`
    );
    await expect(phonePage.getByText(/2 of 2 devices are already paired/i)).toBeVisible();
    const mobileOverflow = await phonePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileOverflow).toBe(false);
    await phonePage.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await phonePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(tabletOverflow).toBe(false);
    await phonePage.setViewportSize({ width: 390, height: 844 });
    const replaceBtn = phonePage.getByRole('button', { name: 'Replace & Unlock' }).first();
    await expect(replaceBtn).toBeVisible();
    await replaceBtn.click();
    await expect(phonePage.getByText('Browser unlocked')).toBeVisible();

    // Incognito polls /api/mvp/qr-login and succeeds into the freed slot
    const pollRes = await incognitoPage.request.get(
      `/api/mvp/qr-login?id=${encodeURIComponent(challengeId)}&secret=${encodeURIComponent(secret)}&label=Incognito`
    );
    expect(pollRes.status()).toBe(200);
    const pollData = (await pollRes.json()) as { status: string };
    expect(pollData.status).toBe('approved');

    // Replaced Desktop browser redirects to /login?disconnected=1 (via Realtime/poll refresh or on its next /api/mvp/* action)
    const approveBtn = desktopPage.getByRole('button', {
      name: 'Approve from paired device',
    });
    if (await approveBtn.isVisible().catch(() => false)) {
      await approveBtn.click();
    }
    await expect(desktopPage).toHaveURL(/\/login\?disconnected=1/, { timeout: 10_000 });

    await incognitoCtx.close();
    await desktopCtx.close();
    await phoneCtx.close();
  });

  test('reuses device slot on email re-login via lyga_browser_id and shows Replace & Continue at 2-device limit for 3rd browser', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-email-limit-${Date.now()}@lyga.app`;

    // Browser 1 signs in
    const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await ctx1.newPage();
    await page1.goto('/login');
    expect((await page1.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(200);
    await page1.goto('/app');
    await expect(page1.getByLabel('Send a note, link, or file')).toBeVisible();

    // Browser 2 signs in (reaches 2 of 2 devices)
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await ctx2.newPage();
    await page2.goto('/login');
    expect((await page2.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(200);
    await page2.goto('/app');
    await expect(page2.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    // Browser 1 signs out (clears cookies, keeps lyga_browser_id in localStorage) and signs back in
    await page1.request.delete('/api/auth/session');
    expect((await page1.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(200);
    await page1.goto('/app');
    await expect(page1.getByText('2 of 2 connected', { exact: true })).toBeVisible();

    // Browser 3 (fresh Incognito) signs in via email at 2/2 -> sees Replace & Continue prompt
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page3 = await ctx3.newPage();
    await page3.goto('/login');
    expect((await page3.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(200);
    await page3.goto('/app');
    await expect(page3.getByText(/2 of 2 devices paired/i)).toBeVisible();

    const replaceBtn = page3.getByRole('button', { name: 'Replace & Continue' }).first();
    await replaceBtn.click();
    await expect(page3.getByText(/2 of 2 devices paired/i)).toBeHidden({ timeout: 10_000 });
    await expect(page3.getByText('2 of 2 connected', { exact: true })).toBeVisible({
      timeout: 10_000,
    });
    // Current device ("This device") is always placed at the top of the device list
    const firstDeviceRowText = await page3
      .getByLabel('Workspace devices and pairing')
      .locator('button[aria-label^="Rename "]')
      .first()
      .evaluate((btn) => btn.parentElement?.parentElement?.textContent ?? '');
    expect(firstDeviceRowText).toContain('This device');

    // Replaced Browser 1's session now returns 401 on protected workspace APIs
    const itemsRes = await page1.request.post('/api/mvp/items', {
      data: { kind: 'text', encryptedMeta: 'dummy' },
    });
    expect(itemsRes.status()).toBe(401);

    await ctx3.close();
    await ctx2.close();
    await ctx1.close();
  });

  test('reuses same device on email sign-in -> sign-out -> QR pair even if localStorage is cleared', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-qr-relogin-${Date.now()}@lyga.app`;

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/login');
    expect((await page.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(200);
    await page.goto('/app');
    await expect(page.getByLabel('Send a note, link, or file')).toBeVisible();

    const wsRes = await page.request.get('/api/mvp/workspace');
    expect(wsRes.status()).toBe(200);
    const wsData = (await wsRes.json()) as {
      workspace: { pair_code: string };
      devices: Array<{ id: string; label: string }>;
      deviceId: string;
    };
    expect(wsData.devices.length).toBe(1);

    // Sign out and wipe localStorage (simulating iOS Safari storage eviction) while keeping HttpOnly lyga_client_id
    await page.request.delete('/api/auth/session');
    await page.evaluate(() => window.localStorage.clear());

    const validWmk = Buffer.alloc(32, 7).toString('base64url');
    await page.goto(`/pair?code=${encodeURIComponent(wsData.workspace.pair_code)}#wmk=${validWmk}`);
    await expect(page).toHaveURL(/\/app$/, { timeout: 10_000 });

    const afterWsRes = await page.request.get('/api/mvp/workspace');
    expect(afterWsRes.status()).toBe(200);
    const afterWsData = (await afterWsRes.json()) as {
      devices: Array<{ id: string; label: string }>;
      deviceId: string;
    };
    expect(afterWsData.devices.length).toBe(1);
    expect(afterWsData.deviceId).toBe(wsData.deviceId);

    await ctx.close();
  });

  test('renders scannable QR SVG on /login and reuses device by deviceId via /api/mvp/qr-login', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-qr-svg-${Date.now()}@lyga.app`;

    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopCtx.newPage();
    await desktopPage.goto('/login');

    const rasterizeSvgLocator = async (
      locator: ReturnType<typeof desktopPage.getByRole>,
      size: number
    ) => {
      await expect(locator).toBeVisible();
      return locator.evaluate(async (svgEl, dim) => {
        const xml = new XMLSerializer().serializeToString(svgEl);
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('SVG image failed to load'));
        });
        const canvas = document.createElement('canvas');
        canvas.width = dim;
        canvas.height = dim;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas context unavailable');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, dim, dim);
        ctx.drawImage(img, 0, 0, dim, dim);
        return {
          w: dim,
          h: dim,
          data: Array.from(ctx.getImageData(0, 0, dim, dim).data),
        };
      }, size);
    };

    const rendered = await rasterizeSvgLocator(
      desktopPage.getByRole('img', { name: 'Pair phone QR code' }),
      184
    );
    const decoded = jsQR(new Uint8ClampedArray(rendered.data), rendered.w, rendered.h);
    expect(decoded?.data).toMatch(/\/qr-approve\?id=[a-f0-9]+#k=/);

    // Seed workspace and verify /app Pair QR SVG also decodes cleanly via jsQR
    expect(
      (await desktopPage.request.post('/api/auth/session', { data: { devEmail: email } })).status()
    ).toBe(200);
    await desktopPage.goto('/app');
    const pairRendered = await rasterizeSvgLocator(
      desktopPage.getByRole('img', { name: 'Pair phone QR code' }),
      200
    );
    const decodedPair = jsQR(new Uint8ClampedArray(pairRendered.data), pairRendered.w, pairRendered.h);
    expect(decodedPair?.data).toMatch(/\/pair\?code=[A-Za-z0-9]+#wmk=/);
    const wsRes = await desktopPage.request.get('/api/mvp/workspace');
    expect(wsRes.status()).toBe(200);
    const wsData = (await wsRes.json()) as {
      devices: Array<{ id: string }>;
      deviceId: string;
    };
    expect(wsData.devices.length).toBe(1);

    const qrStart = await desktopPage.request.post('/api/mvp/qr-login');
    expect(qrStart.status()).toBe(200);
    const { id: challengeId, secret } = (await qrStart.json()) as { id: string; secret: string };
    const approveRes = await desktopPage.request.post('/api/mvp/qr-login/approve', {
      data: { id: challengeId, encryptedWmk: 'dummy-enc-wmk' },
    });
    expect(approveRes.status()).toBe(200);

    // Clear cookies and claim challenge with explicit deviceId + rotated clientId
    await desktopPage.request.delete('/api/auth/session');
    const pollRes = await desktopPage.request.get(
      `/api/mvp/qr-login?id=${encodeURIComponent(challengeId)}&secret=${encodeURIComponent(secret)}&label=Windows%20PC%20%C2%B7%20Edge&deviceId=${encodeURIComponent(wsData.deviceId)}&clientId=rotated_client_id_12345`
    );
    expect(pollRes.status()).toBe(200);
    const pollJson = (await pollRes.json()) as { status: string; deviceId?: string };
    expect(pollJson.status).toBe('approved');
    expect(pollJson.deviceId).toBe(wsData.deviceId);

    await desktopCtx.close();
  });
});
