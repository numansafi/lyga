import { expect, type Page, test } from '@playwright/test';

async function assertResponsiveLayout(page: Page, options?: { checkMobileInputFontSize?: boolean }) {
  const result = await page.evaluate((opts) => {
    const doc = document.documentElement;
    const viewportWidth = doc.clientWidth;
    const horizontalOverflow = doc.scrollWidth > viewportWidth;

    const clippedControls: string[] = [];
    const smallTapTargets: string[] = [];
    const smallFontInputs: string[] = [];

    const controls = document.querySelectorAll<HTMLElement>(
      'header button, header a, nav button, nav a, [role="tablist"] [role="tab"], [role="dialog"][data-open="true"] button'
    );
    for (const el of controls) {
      if (el.closest('[aria-hidden="true"], [inert]')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const label = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim();
      if (rect.left < -1 || rect.right > viewportWidth + 1) {
        clippedControls.push(`${label} (${Math.round(rect.left)}..${Math.round(rect.right)} > ${viewportWidth})`);
      }
      if (opts?.checkMobileInputFontSize && viewportWidth <= 768 && el.closest('[role="dialog"][data-open="true"]')) {
        if (rect.height < 43.5) {
          smallTapTargets.push(`${label} (${Math.round(rect.height)}px)`);
        }
      }
    }

    if (opts?.checkMobileInputFontSize && viewportWidth <= 768) {
      const inputs = document.querySelectorAll<HTMLElement>('input, textarea');
      for (const el of inputs) {
        if (el.closest('[aria-hidden="true"], [inert]')) continue;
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
      smallTapTargets,
      smallFontInputs,
    };
  }, options);

  expect(
    result.horizontalOverflow,
    `Horizontal overflow detected: scrollWidth=${result.scrollWidth} > clientWidth=${result.viewportWidth}`
  ).toBe(false);
  expect(result.clippedControls, `Clipped controls: ${result.clippedControls.join(', ')}`).toEqual([]);
  expect(result.smallTapTargets, `Mobile tap targets below 44px: ${result.smallTapTargets.join(', ')}`).toEqual([]);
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
      if (route === '/login') {
        await page.waitForLoadState('domcontentloaded');
        await expect(page.getByRole('heading', { name: 'Sign in to Lyga' })).toBeVisible();
      } else {
        await page.waitForLoadState('networkidle');
      }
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

    if (!isMobile) {
      // Desktop (> 920px) must not mount the compact mobile workspace dialog
      await expect(page.getByRole('dialog', { name: 'Workspace and devices' })).toHaveCount(0);
    }

    // Composer and send button remain visible and functional
    const composer = page.getByLabel('Send a note, link, or file');
    await expect(composer).toBeVisible();
    const noteText = `Responsive check ${Date.now()}`;
    await composer.fill(noteText);
    const sendBtn = page.getByRole('button', { name: 'Send message' });
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await expect(page.getByText(noteText)).toBeVisible();

    if (isMobile) {
      const row = page.getByText(noteText).locator('xpath=ancestor::*[.//*[@aria-label="Delete message"]][1]');
      const tray = row.locator('[aria-label="Delete message"]').locator('xpath=..');
      const fg = page.getByText(noteText).locator('xpath=ancestor::div[./preceding-sibling::div[.//*[@aria-label="Delete message"]]][1]');
      const dispatchSwipe = (fromX: number, toX: number, fromY = 300, toY = 300) =>
        fg.evaluate(
          (el, { fx, tx, fy, ty }) => {
            const makeTouch = (x: number, y: number) =>
              new Touch({ identifier: 1, target: el, clientX: x, clientY: y, screenX: x, screenY: y, pageX: x, pageY: y });
            el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [makeTouch(fx, fy)], targetTouches: [makeTouch(fx, fy)], changedTouches: [makeTouch(fx, fy)] }));
            el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [makeTouch(tx, ty)], targetTouches: [makeTouch(tx, ty)], changedTouches: [makeTouch(tx, ty)] }));
            el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], targetTouches: [], changedTouches: [makeTouch(tx, ty)] }));
          },
          { fx: fromX, tx: toX, fy: fromY, ty: toY }
        );
      const getTrayStyle = () =>
        tray.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { visibility: cs.visibility, opacity: cs.opacity, pointerEvents: cs.pointerEvents };
        });
      const getFgTranslateX = () =>
        fg.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

      // 1) Partial swipe below threshold snaps back cleanly with the action tray hidden
      await dispatchSwipe(300, 270);
      await page.waitForTimeout(260);
      expect(await getTrayStyle()).toEqual({ visibility: 'hidden', opacity: '0', pointerEvents: 'none' });
      expect(Math.abs(await getFgTranslateX())).toBeLessThan(1);

      // 2) Full swipe opens the tray; nudging right (still >40%) or vertical scroll must keep bubble offset
      await dispatchSwipe(320, 160);
      await page.waitForTimeout(260);
      expect(await getTrayStyle()).toEqual({ visibility: 'visible', opacity: '1', pointerEvents: 'auto' });
      expect(await getFgTranslateX()).toBeLessThan(-80);

      await dispatchSwipe(200, 215);
      await page.waitForTimeout(260);
      expect(await getTrayStyle()).toEqual({ visibility: 'visible', opacity: '1', pointerEvents: 'auto' });
      expect(await getFgTranslateX()).toBeLessThan(-80);

      await dispatchSwipe(200, 200, 300, 240);
      await page.waitForTimeout(260);
      expect(await getFgTranslateX()).toBeLessThan(-80);

      // 3) Tapping the swiped bubble closes it and hides the tray again
      await fg.click();
      await page.waitForTimeout(260);
      expect(await getTrayStyle()).toEqual({ visibility: 'hidden', opacity: '0', pointerEvents: 'none' });
      expect(Math.abs(await getFgTranslateX())).toBeLessThan(1);

      // 4) Integrated mobile Workspace screen: open, verify inert/a11y/tap targets/inputs across 390, 375, and 768, then close
      const wsTrigger = page.getByRole('button', { name: 'Open workspace devices and storage' });
      const wsScreen = page.getByRole('dialog', { name: 'Workspace and devices', includeHidden: true });
      const chatPane = page.getByRole('main', { name: 'Personal encrypted chat', includeHidden: true });

      await expect(wsScreen).toHaveAttribute('aria-hidden', 'true');
      await wsTrigger.click();
      await expect(wsScreen).toHaveAttribute('data-open', 'true');
      await expect(wsScreen).toHaveAttribute('aria-hidden', 'false');
      await expect(chatPane).toHaveAttribute('aria-hidden', 'true');
      await expect(chatPane).toHaveAttribute('inert', '');
      await expect.poll(async () => Math.abs((await wsScreen.boundingBox())?.x ?? 999)).toBeLessThan(1);
      await assertResponsiveLayout(page, { checkMobileInputFontSize: true });

      // Inline device rename directly from row & cancel (verifies 16px mobile input font size)
      await wsScreen.getByRole('button', { name: /Rename /i }).first().click();
      await assertResponsiveLayout(page, { checkMobileInputFontSize: true });
      await wsScreen.getByRole('button', { name: 'Cancel rename' }).click();

      // 1-column Storage list: verify zero nested buttons and 44px tap targets
      const nestedCount = await wsScreen.locator('button button').count();
      expect(nestedCount).toBe(0);
      await assertResponsiveLayout(page, { checkMobileInputFontSize: true });

      // Check 375px small phone and 768px tablet layouts while integrated Workspace is open
      await page.setViewportSize({ width: 375, height: 667 });
      await assertResponsiveLayout(page, { checkMobileInputFontSize: true });
      await page.setViewportSize({ width: 768, height: 1024 });
      await assertResponsiveLayout(page, { checkMobileInputFontSize: true });
      await page.setViewportSize({ width: 390, height: 844 });

      // Escape dismisses Workspace and restores background feed interactivity + trigger focus
      await page.keyboard.press('Escape');
      await expect(wsScreen).toHaveAttribute('data-open', 'false');
      await expect(wsScreen).toHaveAttribute('aria-hidden', 'true');
      await expect(chatPane).not.toHaveAttribute('inert', '');
      await page.waitForTimeout(60);
      await expect(wsTrigger).toBeFocused();
    }

    await assertResponsiveLayout(page, { checkMobileInputFontSize: isMobile });
  });
});
