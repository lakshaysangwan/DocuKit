import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { uploadFiles, readPdfContentStreams, PageDiagnostics } from '../helpers/harness';
import { watermarkAndDownload } from '../helpers/watermark';

/**
 * The "watermark an ID copy" pages: Watermark PDF opened on
 * "For verification only — <who> — <date>", tiled. The tests read the
 * DOWNLOADED PDF's page content and check the sentence is really drawn on it.
 */

const PAGES = [
  { slug: 'watermark-id-copy', h1: 'Watermark a Copy of Your ID', who: 'ABC Bank' },
  { slug: 'aadhaar-copy-watermark', h1: 'Watermark Your Aadhaar Copy', who: 'Flat Rental Agent' },
  { slug: 'passport-copy-watermark', h1: 'Watermark Your Passport Copy', who: 'XYZ Travel' },
];

/** Every string drawn with Tj/TJ on a page, whether written as (text) or <hex>. */
function drawnText(streams: string[]): string[] {
  const out: string[] = [];
  for (const s of streams) {
    for (const m of s.matchAll(/<([0-9A-Fa-f\s]+)>\s*Tj|\(((?:\.|[^\)])*)\)\s*Tj/g)) {
      out.push(m[1] ? Buffer.from(m[1].replace(/\s+/g, ''), 'hex').toString('latin1') : m[2]!);
    }
  }
  return out;
}

const todayLong = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

for (const { slug, h1, who } of PAGES) {
  test.describe(`/${slug}/`, () => {
    test('opens tiled with the sentence, the date filled in, and an honest note', async ({ page }) => {
      const diag = new PageDiagnostics(page);
      await page.goto(`/${slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(h1);
      await expect(page.getByTestId('id-watermark-note')).toContainText('does not stop anyone from misusing it');
      await expect(page.getByTestId('id-watermark-note')).toContainText('nobody requires or accepts it');
      await uploadFiles(page, FIXTURE.pdf3page);
      await expect(page.getByTestId('workspace')).toBeVisible();
      const toggle = page.getByTestId('options-toggle');
      if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
      await expect(page.locator('#wm-date')).toHaveValue(todayLong());
      await expect(page.locator('#wm-text')).toHaveValue(`For verification only \u2014 ${todayLong()}`);
      expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
    });

    test('the downloaded PDF carries the sentence with the recipient and date', async ({ page }) => {
      await page.goto(`/${slug}`);
      await uploadFiles(page, FIXTURE.pdf3page);
      await expect(page.getByTestId('workspace')).toBeVisible();
      await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
      const toggle = page.getByTestId('options-toggle');
      if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();

      await page.locator('#wm-recipient').fill(who);
      await expect(page.locator('#wm-text')).toHaveValue(`For verification only \u2014 ${who} \u2014 ${todayLong()}`);
      await expect(page.getByTestId('wm-tiled-note')).toBeVisible();

      const bytes = await watermarkAndDownload(page);
      for (const pageIndex of [0, 2]) {
        const texts = drawnText(await readPdfContentStreams(bytes, pageIndex));
        const hits = texts.filter((t) => t.includes('For verification only') && t.includes(who) && t.includes(todayLong()));
        // Tiled: the sentence is repeated, not drawn once.
        expect(hits.length, `page ${pageIndex + 1} text: ${texts.join(' | ')}`).toBeGreaterThan(3);
      }
    });
  });
}
