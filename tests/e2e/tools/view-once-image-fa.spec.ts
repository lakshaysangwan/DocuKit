import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { PageDiagnostics } from '../helpers/harness';
import { createLink, openViewOnce } from '../helpers/view-once';

const FA = '/fa/view-once-image/';

test.describe('View-Once Image, Persian page', () => {
  test('is a Persian, right-to-left page with one H1 and no heading skips', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    const res = await page.goto(FA);
    expect(res?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const levels = await page.locator('h1, h2, h3, h4, h5, h6').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
    levels.forEach((l, i) => expect(i === 0 || l - levels[i - 1] <= 1, `heading skip at ${i}: ${levels}`).toBe(true));
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://docukit.uk/fa/view-once-image/');
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('hreflang points both ways', async ({ page }) => {
    for (const [path, self] of [[FA, 'fa'], ['/view-once-image/', 'en']] as const) {
      await page.goto(path);
      await expect(page.locator('link[rel=alternate][hreflang=fa]')).toHaveAttribute('href', 'https://docukit.uk/fa/view-once-image/');
      await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveAttribute('href', 'https://docukit.uk/view-once-image/');
      expect(self).toBeTruthy();
    }
  });

  test('the tool hydrates and accepts an image', async ({ page }) => {
    const api = await openViewOnce(page, FIXTURE.jpg, FA);
    await expect(page.getByTestId('stage-status')).toContainText('JPEG, 1200 × 800 px');
    const link = await createLink(page);
    expect(link).toContain('#');
    expect(api.seen.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  test('never says "free"', async ({ page }) => {
    await page.goto(FA);
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/رایگان|\bfree\b/i);
  });
});
