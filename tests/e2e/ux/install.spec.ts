import { test, expect, type Page } from '@playwright/test';

/**
 * The footer offers "Install app" only where the browser can install the site
 * (Chromium announces that with beforeinstallprompt) and "Add to Home Screen"
 * steps only on iPhone/iPad Safari. Everywhere else, and once installed, nothing.
 */

async function stubInstallEvent(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __prompted: number };
    w.__prompted = 0;
    const e = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(e, {
      prompt: async () => { w.__prompted++; },
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });
    window.dispatchEvent(e);
  });
}

test.describe('chromium install prompt', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'beforeinstallprompt is Chromium-only');

  test('shows nothing without the event', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Install app' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add to Home Screen' })).toBeHidden();
  });

  test('shows the button, prompts on click, then hides', async ({ page }) => {
    await page.goto('/');
    await stubInstallEvent(page);
    const btn = page.getByRole('button', { name: 'Install app' });
    await expect(btn).toBeVisible();
    await btn.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
    await expect(btn).toBeHidden();
  });

  test('hides after appinstalled', async ({ page }) => {
    await page.goto('/');
    await stubInstallEvent(page);
    await expect(page.getByRole('button', { name: 'Install app' })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByRole('button', { name: 'Install app' })).toBeHidden();
  });

  test('is not shown when running as an installed app', async ({ page }) => {
    await page.emulateMedia({ media: null });
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q: string) =>
        q.includes('display-mode: standalone')
          ? ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false } as MediaQueryList)
          : real(q);
    });
    await page.goto('/');
    await stubInstallEvent(page);
    await expect(page.getByRole('button', { name: 'Install app' })).toBeHidden();
  });

  test('appearing does not move anything above the footer', async ({ page }) => {
    await page.goto('/merge-pdf/');
    const heading = page.getByRole('heading', { level: 1 });
    const before = (await heading.boundingBox())!.y;
    await stubInstallEvent(page);
    await expect(page.getByRole('button', { name: 'Install app' })).toBeVisible();
    expect((await heading.boundingBox())!.y).toBe(before);
  });
});

test.describe('iPhone Safari', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  });

  test('offers the steps and closes with Escape', async ({ page }) => {
    await page.goto('/');
    const btn = page.getByRole('button', { name: 'Add to Home Screen' });
    await expect(btn).toBeVisible();
    await expect(page.getByRole('button', { name: 'Install app' })).toBeHidden();
    await btn.click();
    await expect(page.getByText('Tap the Share button')).toBeVisible();
    await expect(page.getByText('Scroll down and tap "Add to Home Screen"')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Tap the Share button')).toBeHidden();
  });
});

test.describe('iPhone Chrome', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1',
  });
  test('shows nothing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Add to Home Screen' })).toBeHidden();
  });
});
