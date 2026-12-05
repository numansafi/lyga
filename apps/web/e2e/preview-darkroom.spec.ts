import { expect, test } from '@playwright/test';

// 1x1 transparent PNG
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test.describe('Darkroom Loupe Media Preview', () => {
  test('supports history Back, #wmk= preservation, keyboard controls, focus return, and mobile dock bounds', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
      ),
      page.goto('/login'),
    ]);
    const authRes = await page.request.post('/api/auth/session', {
      data: { devEmail: `e2e-preview-${Date.now()}@lyga.app` },
    });
    expect(authRes.status()).toBe(200);
    consoleErrors.length = 0;

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/app');
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();

    const initialHash = await page.evaluate(() => window.location.hash);

    // Upload an image and a text file so previewableCount === 2
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([
      {
        name: 'sample-shot.png',
        mimeType: 'image/png',
        buffer: Buffer.from(PNG_BASE64, 'base64'),
      },
      {
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Line 1\nLine 2\nEncrypted darkroom test', 'utf8'),
      },
    ]);

    const previewPngBtn = page.getByRole('button', { name: 'Preview sample-shot.png' });
    await expect(previewPngBtn).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Preview notes.txt' })).toBeVisible({
      timeout: 15000,
    });

    // 1. Open Darkroom Loupe on image and confirm StrictMode does not self-close
    await previewPngBtn.focus();
    await previewPngBtn.click();

    const dialog = page.getByRole('dialog', { name: 'sample-shot.png' });
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(250);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe(initialHash);

    // 2. Toggle Details ('I') and 1:1 Zoom ('Z')
    await page.keyboard.press('i');
    await expect(dialog.getByText('File details')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Toggle file details' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    const zoomBtn = dialog.getByRole('button', { name: /Zoom image 1:1/i });
    await expect(zoomBtn).toBeVisible();
    await page.keyboard.press('z');
    await expect(dialog.getByRole('button', { name: /Fit image to screen/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 3. Step with ArrowRight to notes.txt and close via browser Back button
    await page.keyboard.press('ArrowRight');
    const textDialog = page.getByRole('dialog', { name: 'notes.txt' });
    await expect(textDialog).toBeVisible();
    await expect(textDialog.getByText('Encrypted darkroom test')).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/app');
    expect(await page.evaluate(() => window.location.hash)).toBe(initialHash);

    // 4. Reopen and verify mobile 390x844 dock bounds + 44px touch targets + Escape focus return
    await previewPngBtn.focus();
    await previewPngBtn.click();
    await expect(dialog).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileMetrics = await dialog.evaluate((dlg) => {
      const vw = window.innerWidth;
      const buttons = Array.from(dlg.querySelectorAll('button'));
      const save = buttons.find((b) => b.textContent?.includes('Save'));
      const close = dlg.querySelector('button[aria-label="Close modal"]');
      const saveRect = save?.getBoundingClientRect() ?? null;
      const closeRect = close?.getBoundingClientRect() ?? null;
      return {
        scrollOverflow: document.documentElement.scrollWidth > vw,
        vw,
        saveRect: saveRect
          ? { left: saveRect.left, right: saveRect.right, height: saveRect.height }
          : null,
        closeRect: closeRect
          ? { left: closeRect.left, right: closeRect.right, height: closeRect.height }
          : null,
      };
    });

    expect(mobileMetrics.scrollOverflow).toBe(false);
    expect(mobileMetrics.saveRect).not.toBeNull();
    expect(mobileMetrics.saveRect!.left).toBeGreaterThanOrEqual(0);
    expect(mobileMetrics.saveRect!.right).toBeLessThanOrEqual(mobileMetrics.vw);
    expect(mobileMetrics.saveRect!.height).toBeGreaterThanOrEqual(44);
    expect(mobileMetrics.closeRect).not.toBeNull();
    expect(mobileMetrics.closeRect!.height).toBeGreaterThanOrEqual(44);

    // Escape closes and returns focus away from document.body
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(50);
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? 'BODY');
    expect(activeTag).not.toBe('BODY');

    expect(consoleErrors).toEqual([]);
  });
});
