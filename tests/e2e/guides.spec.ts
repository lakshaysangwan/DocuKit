import { test, expect } from '@playwright/test';
import { GUIDES } from '../../src/lib/guides';
import { collectHeadingSkips } from './helpers/harness';

const TOOL_LINKS: Record<string, string[]> = {
  'can-someone-save-a-view-once-photo': ['/view-once-image/', '/black-out-image/'],
  'how-to-tell-if-a-view-once-photo-was-opened': ['/view-once-image/', '/send-view-once-photo-by-email/'],
  'whatsapp-view-once-vs-view-once-link': ['/view-once-image/'],
  'permanently-redact-pdf': ['/redact-pdf/', '/black-out-image/', '/remove-pdf-metadata/'],
  'jpg-vs-png': ['/convert-image/', '/png-to-jpg/', '/jpg-to-png/', '/compress-image/'],
};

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
      for (const h of TOOL_LINKS[guide.slug] ?? []) expect(hrefs).toContain(h);
      for (const href of new Set(hrefs)) {
        expect((await request.get(href)).status(), href).toBe(200);
      }
    });

    test('the related tool pages and the footer link to the guide', async ({ page }) => {
      const GUIDE_PAGES: Record<string, string[]> = {
        'can-someone-save-a-view-once-photo': ['/one-time-photo-link/', '/self-destructing-photo-link/'],
        'how-to-tell-if-a-view-once-photo-was-opened': ['/send-photo-opens-once-chat/', '/view-once-photo-discord/', '/send-view-once-photo-by-email/'],
        'jpg-vs-png': ['/convert-image/', '/png-to-jpg/', '/jpg-to-png/'],
        'permanently-redact-pdf': ['/redact-pdf/'],
      };
      const pages = GUIDE_PAGES[guide.slug] ?? ['/view-once-image/'];
      for (const p of pages) {
        await page.goto(p);
        await expect(page.getByTestId('guide-link').getByRole('link')).toHaveAttribute('href', route);
      }
      await expect(page.locator(`footer a[href="${route}"]`)).toBeVisible();
    });
  });
}

test('the redaction guide opens with a bold direct answer and /redact-pdf/ links to it in its body', async ({ page }) => {
  await page.goto('/guides/permanently-redact-pdf/');
  const answer = page.getByTestId('direct-answer');
  await expect(answer.locator('strong')).toContainText('permanently remove sensitive text from a PDF');
  await expect(answer.locator('a[href="/redact-pdf/"]')).toBeVisible();
  await page.goto('/redact-pdf/');
  await expect(page.locator('main a[href="/guides/permanently-redact-pdf/"]').first()).toBeVisible();
});
