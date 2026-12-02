import { expect, type Page, test } from '@playwright/test';

async function assertResponsiveLayout(page: Page, options?: { checkMobileInputFontSize?: boolean }) {
  const result = await page.evaluate((opts) => {
    const doc = document.documentElement;
    const viewportWidth = doc.clientWidth;
    const horizontalOverflow = doc.scrollWidth > viewportWidth;

    const clippedControls: string[] = [];
    const smallFontInputs: string[] = [];

    const controls = document.querySelectorAll<HTMLElement>(
      'header button, header a, nav button, nav a, [role="tablist"] [role="tab"]'
    );
    for (const el of controls) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.left < -1 || rect.right > viewportWidth + 1) {
        const label = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim();
        clippedControls.push(`${label} (${Math.round(rect.left)}..${Math.round(rect.right)} > ${viewportWidth})`);
      }
    }

    if (opts?.checkMobileInputFontSize && viewportWidth <= 768) {
      const inputs = document.querySelectorAll<HTMLElement>('input, textarea');
      for (const el of inputs) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const fontSize = parseFloat(style.fontSize);
        if (Number.isFinite(fontSize) && fontSize < 16) {
          const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName;
          smallFontInputs.push(`${label} (${fontSize}px)`);
        }
      }
    }

    return {
      horizontalOverflow,
      scrollWidth: doc.scrollWidth,
      viewportWidth,
      clippedControls,
      smallFontInputs,
    };
  }, options);

  expect(
    result.horizontalOverflow,
    `Horizontal overflow detected: scrollWidth=${result.scrollWidth} > clientWidth=${result.viewportWidth}`
  ).toBe(false);
  expect(result.clippedControls, `Clipped controls: ${result.clippedControls.join(', ')}`).toEqual([]);
  expect(
    result.smallFontInputs,
    `Mobile inputs below 16px (causes iOS Safari auto-zoom): ${result.smallFontInputs.join(', ')}`
  ).toEqual([]);
}

test.describe('Cross-device responsive layout invariants', () => {
  test('public routes (/, /login) have zero overflow and no clipped controls', async ({
    page,
    isMobile,
  }) => {
    for (const route of ['/', '/login']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      await assertResponsiveLayout(page, { checkMobileInputFontSize: isMobile });
    }

    if (isMobile) {
      // Also verify small phone (375px) and tablet (768px) viewports
      for (const vp of [
        { width: 375, height: 667 },
        { width: 768, height: 1024 },
      ]) {
        await page.setViewportSize(vp);
        await page.goto('/');
        await page.waitForLoadState('networkidle');
        await assertResponsiveLayout(page, { checkMobileInputFontSize: true });
      }
    }
  });

  test('authenticated workspace (/app) stays within viewport and usable across touch/desktop', async ({
    page,
    isMobile,
  }) => {
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
      ),
      page.goto('/login'),
    ]);
    const authRes = await page.request.post('/api/auth/session', {
      data: { devEmail: `e2e-responsive-${Date.now()}@lyga.app` },
    });
    expect(authRes.status()).toBe(200);

    await page.goto('/app');
    await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();

    await assertResponsiveLayout(page, { checkMobileInputFontSize: isMobile });

    // Composer and send button remain visible and functional
    const composer = page.getByLabel('Send a note, link, or file');
    await expect(composer).toBeVisible();
    const noteText = `Responsive check ${Date.now()}`;
    await composer.fill(noteText);
    const sendBtn = page.getByRole('button', { name: 'Send message' });
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await expect(page.getByText(noteText)).toBeVisible();

    await assertResponsiveLayout(page, { checkMobileInputFontSize: isMobile });
  });
});
