import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

test.describe('Landing Page (/)', () => {
  for (const vp of VIEWPORTS) {
    test(`renders cleanly with zero overflow or errors on ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      const serverErrors: number[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));
      page.on('response', (res) => {
        if (res.status() >= 500) serverErrors.push(res.status());
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      await expect(
        page.getByRole('heading', { name: /DM yourself the important stuff/i })
      ).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);
      expect(consoleErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    });
  }

  test('comparison tabs, FAQ accordion, and hero CTA work end-to-end', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Comparison tabs
    const emailTab = page.getByRole('tab', { name: /vs\. Email/i });
    await emailTab.click();
    await expect(emailTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Lost in your inbox')).toBeVisible();

    const appsTab = page.getByRole('tab', { name: /vs\. Sharing apps/i });
    await appsTab.click();
    await expect(appsTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Gone after one transfer')).toBeVisible();

    // FAQ accordion
    const autoSaveFaq = page.getByRole('button', {
      name: /How does Desktop Folder Auto-Save work/i,
    });
    await autoSaveFaq.click();
    await expect(autoSaveFaq).toHaveAttribute('aria-expanded', 'true');

    // Yearly pricing toggle shows £45 /year without duplicate /year
    await page.getByRole('button', { name: /Yearly \(Save 25%\)/i }).click();
    await expect(page.getByText(/£45 \/year \(£3\.75\/mo/i)).toBeVisible();

    // Hero CTA navigates to /login
    await page.getByRole('button', { name: 'Get started free →' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Header Log in button navigates to /login
    await page.goto('/');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('interactive phone and browser preview syncs items and shares #key= links', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const phoneView = page.getByRole('region', { name: 'Phone view' });
    const browserView = page.getByRole('region', { name: 'Browser view' });

    await expect(phoneView).toBeVisible();
    await expect(browserView).toBeVisible();

    // Category tabs in Browser show seeded items
    await browserView.getByRole('tab', { name: /Notes/i }).click();
    await expect(browserView.getByText('Studio-5G · guest-4821').first()).toBeVisible();
    await browserView.getByRole('tab', { name: /Media/i }).click();
    await expect(browserView.getByText('IMG_4091.HEIC').first()).toBeVisible();
    await browserView.getByRole('tab', { name: /Feed/i }).click();

    // Send note from browser composer -> appears in phone
    const browserInput = browserView.getByLabel('Send a note, link, or file');
    await browserInput.fill('Check cut v3');
    await browserInput.press('Enter');
    await expect(phoneView.getByText('Check cut v3').first()).toBeVisible();

    // Share link opens scoped modal inside browser frame
    await page.getByRole('button', { name: 'Share link', exact: true }).click();
    await expect(browserView.getByRole('button', { name: /Create & copy link/i })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
