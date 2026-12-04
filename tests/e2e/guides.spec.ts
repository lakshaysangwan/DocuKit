import { test, expect } from '@playwright/test';
import { GUIDES } from '../../src/lib/guides';
import { collectHeadingSkips } from './helpers/harness';

for (const guide of GUIDES) {
  const route = `/guides/${guide.slug}/`;
  test.describe(`guide ${guide.slug}`, () => {
    test('loads with one H1, no heading skips, valid JSON-LD and canonical', async ({ page }) => {
      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect(await collectHeadingSkips(page)).toEqual([]);
      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      const types = blocks.map((b) => JSON.parse(b)['@type']);
      expect(types).toEqual(expect.arrayContaining(['Article', 'BreadcrumbList']));
      const article = JSON.parse(blocks[types.indexOf('Article')]);
      expect(article.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(article.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://docukit.uk${route}`);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og\/guide-.*\.png$/);
    });

    test('has no "free" in visible text and its internal links resolve', async ({ page, request }) => {
      await page.goto(route);
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/\bfree\b/i);
      const hrefs = await page.locator('article a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
      expect(hrefs).toContain('/view-once-image/');
      for (const href of new Set(hrefs)) {
        expect((await request.get(href)).status(), href).toBe(200);
      }
    });

    test('the View-Once page and the footer link to the guide', async ({ page }) => {
      await page.goto('/view-once-image/');
      await expect(page.getByTestId('guide-link').getByRole('link')).toHaveAttribute('href', route);
      await expect(page.locator(`footer a[href="${route}"]`)).toBeVisible();
    });
  });
}
