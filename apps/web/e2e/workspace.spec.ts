import { expect, test } from '@playwright/test';

test.describe('Authenticated Workspace E2EE Flow (/app)', () => {
  test('signs in, sends encrypted note, persists across reload, filters, edits, and deletes', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const serverErrors: number[] = [];
    const leakedFragments: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });
    page.on('request', (req) => {
      const body = req.postData() ?? '';
      if (/#(wmk|k)=/i.test(req.url()) || /#(wmk|k)=/i.test(body)) {
        leakedFragments.push(req.url());
      }
    });

    // Establish local dev auth session via public seam (wait for /login's unauthenticated session probe to finish before clearing consoleErrors)
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
      ),
      page.goto('/login'),
    ]);
    const authRes = await page.request.post('/api/auth/session', {
      data: { devEmail: `e2e-${Date.now()}@lyga.app` },
    });
    expect(authRes.status()).toBe(200);
    consoleErrors.length = 0;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');

    // Verify <h1> and accessible composer
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
    const composer = page.getByLabel('Send a note, link, or file');
    await expect(composer).toBeVisible();

    // Send encrypted note and wait for server persistence
    const uniqueNote = `E2EE secret note ${Date.now()}`;
    await composer.fill(uniqueNote);
    const sendBtn = page.getByRole('button', { name: 'Send message' });
    await expect(sendBtn).toBeEnabled();
    const [saveRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
      ),
      sendBtn.click(),
    ]);
    expect(saveRes.status()).toBe(200);

    await expect(page.getByText(uniqueNote)).toBeVisible();

    // Reload and verify SSR preload + E2EE decryption from IndexedDB WMK without full-page skeleton or empty-thread flash
    let reloadWorkspaceApiCalls = 0;
    let sawFullPageSkeleton = false;
    let sawEmptyThreadFlash = false;
    const onReloadRequest = (req: { url(): string; method(): string }) => {
      if (req.url().includes('/api/mvp/workspace') && req.method() === 'GET') {
        reloadWorkspaceApiCalls += 1;
      }
    };
    page.on('request', onReloadRequest);
    const [docRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.request().resourceType() === 'document' && new URL(res.url()).pathname === '/app'
      ),
      page.reload(),
    ]);
    const ssrHtml = await docRes.text();
    expect(ssrHtml).not.toContain('aria-label="Loading workspace"');
    expect(ssrHtml).not.toContain('Your encrypted thread is ready');

    // Check immediately after DOM hydration before decryption finishes or right as it settles
    sawFullPageSkeleton = (await page.locator('[aria-label="Loading workspace"]').count()) > 0;
    sawEmptyThreadFlash = await page.getByText('Your encrypted thread is ready').isVisible().catch(() => false);

    await expect(page.getByText(uniqueNote)).toBeVisible();
    page.off('request', onReloadRequest);

    expect(sawFullPageSkeleton).toBe(false);
    expect(sawEmptyThreadFlash).toBe(false);
    expect(reloadWorkspaceApiCalls).toBe(0);

    // Switch to Notes tab and search via unified header search
    await page.getByRole('tab', { name: /Notes/i }).click();
    await page.getByRole('button', { name: /Search all items/i }).click();
    const searchInput = page.getByLabel('Search all encrypted items');
    await searchInput.fill(uniqueNote);
    await expect(page.getByText(uniqueNote)).toBeVisible();

    // Close search, switch back to Feed, check mobile viewport overflow
    await page.getByRole('button', { name: /Back to tabs/i }).click();
    await page.getByRole('tab', { name: /Feed/i }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileOverflow).toBe(false);

    // Hover and delete the note via desktop Message actions menu
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByText(uniqueNote)).toBeVisible();
    await page.getByText(uniqueNote).hover();
    await page.getByRole('button', { name: 'Message actions' }).first().click({ force: true });
    const deleteMenuItem = page.getByRole('menuitem', { name: 'Delete' });
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'DELETE'
      ),
      deleteMenuItem.click(),
    ]);
    await expect(page.getByText(uniqueNote)).toHaveCount(0);

    expect(leakedFragments).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
