import { expect, test } from '@playwright/test';

test.describe('1-Tap Device Approval E2EE Flow', () => {
  test('unlocks a second browser via 1-tap ECDH device approval', async ({ browser }) => {
    test.setTimeout(60_000);
    const email = `e2e-approve-${Date.now()}@lyga.app`;

    const context1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await context1.newPage();
    await page1.goto('/login');
    const auth1 = await page1.request.post('/api/auth/session', { data: { devEmail: email } });
    expect(auth1.status()).toBe(200);
    await page1.goto('/app');

    const secretNote = `ECDH-approved note ${Date.now()}`;
    await page1.getByLabel('Send a note, link, or file').fill(secretNote);
    await page1.getByRole('button', { name: 'Send message' }).click();
    await expect(page1.getByText(secretNote)).toBeVisible();

    // Browser 2 (fresh IndexedDB) requests 1-Tap ECDH approval
    const context2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await context2.newPage();
    await page2.goto('/login');
    const auth2 = await page2.request.post('/api/auth/session', { data: { devEmail: email } });
    expect(auth2.status()).toBe(200);
    await page2.goto('/app');

    await page2.getByRole('button', { name: 'Approve from paired device' }).click();
    await expect(page2.getByText(/Waiting for approval on your other device/i)).toBeVisible();

    // Browser 1 sees the live approval banner and approves
    const approveBtn = page1.getByRole('button', { name: 'Approve' });
    await expect(approveBtn).toBeVisible({ timeout: 10_000 });
    await approveBtn.click();

    // Browser 2 unlocks automatically and decrypts the note
    await expect(page2.getByText(secretNote)).toBeVisible({ timeout: 10_000 });

    await context2.close();
    await context1.close();
  });

  test('syncs add, edit, and immediate-flush single delete across two devices', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const email = `e2e-sync-delta-${Date.now()}@lyga.app`;

    const context1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await context1.newPage();
    await page1.goto('/login');
    expect((await page1.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(
      200
    );
    await page1.goto('/app');
    await expect(page1.getByLabel('Send a note, link, or file')).toBeVisible();

    const context2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await context2.newPage();
    await page2.goto('/login');
    expect((await page2.request.post('/api/auth/session', { data: { devEmail: email } })).status()).toBe(
      200
    );
    await page2.goto('/app');

    await page2.getByRole('button', { name: 'Approve from paired device' }).click();
    const approveBtn = page1.getByRole('button', { name: 'Approve' });
    await expect(approveBtn).toBeVisible({ timeout: 10_000 });
    await approveBtn.click();
    await expect(page2.getByLabel('Send a note, link, or file')).toBeVisible({ timeout: 10_000 });

    // 1. Add note on Device 1 -> appears on Device 2
    const addedNote = `Sync add ${Date.now()}`;
    await page1.getByLabel('Send a note, link, or file').fill(addedNote);
    await Promise.all([
      page1.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
      ),
      page1.getByRole('button', { name: 'Send message' }).click(),
    ]);
    await expect(page1.getByText(addedNote)).toBeVisible();
    await page2.bringToFront();
    await page2.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page2.getByText(addedNote)).toBeVisible({ timeout: 10_000 });

    // 2. Edit note on Device 1 -> updates on Device 2
    await page1.bringToFront();
    await page1.getByText(addedNote).hover();
    await page1.getByRole('button', { name: 'Message actions' }).first().click({ force: true });
    await page1.getByRole('menuitem', { name: 'Edit' }).click();
    const editedNote = `Sync edited ${Date.now()}`;
    await page1.getByLabel('Edit message text').fill(editedNote);
    await Promise.all([
      page1.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'PATCH'
      ),
      page1.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    await expect(page1.getByText(editedNote)).toBeVisible();
    await page2.bringToFront();
    await page2.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page2.getByText(editedNote)).toBeVisible({ timeout: 10_000 });
    await expect(page2.getByText(addedNote)).toHaveCount(0);

    // 3. Single delete on Device 1 + Undo restores it and prevents server DELETE
    await page1.bringToFront();
    await page1.getByText(editedNote).hover();
    await page1.getByRole('button', { name: 'Message actions' }).first().click({ force: true });
    await page1.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page1.getByText(`Deleted "${editedNote}"`)).toBeVisible();
    await page1.getByRole('button', { name: 'Undo' }).click();
    await expect(page1.getByText(editedNote)).toBeVisible();
    await page1.waitForTimeout(3300);
    await expect(page1.getByText(editedNote)).toBeVisible();

    // 4. Single delete on Device 1 + dismiss Undo toast -> flushes DELETE immediately & updates Device 2
    await page1.getByText(editedNote).hover();
    await page1.getByRole('button', { name: 'Message actions' }).first().click({ force: true });
    await page1.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page1.getByText(`Deleted "${editedNote}"`)).toBeVisible();

    await Promise.all([
      page1.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'DELETE'
      ),
      page1.getByRole('button', { name: 'Dismiss notification' }).click(),
    ]);
    await expect(page1.getByText(editedNote)).toHaveCount(0);

    await page2.bringToFront();
    await page2.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page2.getByText(editedNote)).toHaveCount(0, { timeout: 10_000 });

    // 5. Single delete on Device 1 + immediate reload (pagehide keepalive flush) keeps item deleted
    const reloadNote = `Sync keepalive ${Date.now()}`;
    await page1.bringToFront();
    await page1.getByLabel('Send a note, link, or file').fill(reloadNote);
    await Promise.all([
      page1.waitForResponse(
        (res) => res.url().includes('/api/mvp/items') && res.request().method() === 'POST'
      ),
      page1.getByRole('button', { name: 'Send message' }).click(),
    ]);
    await expect(page1.getByText(reloadNote)).toBeVisible();

    await page1.getByText(reloadNote).hover();
    await page1.getByRole('button', { name: 'Message actions' }).first().click({ force: true });
    await page1.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page1.getByText(`Deleted "${reloadNote}"`)).toBeVisible();
    await page1.reload();
    await expect(page1.getByText(reloadNote)).toHaveCount(0);
    await expect
      .poll(async () => {
        const res = await page1.request.get('/api/mvp/workspace');
        const data = (await res.json()) as { items?: unknown[] };
        return data.items?.length ?? -1;
      })
      .toBe(0);

    await context2.close();
    await context1.close();
  });
});
