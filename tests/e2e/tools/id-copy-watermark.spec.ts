import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { FIXTURE } from '../fixtures/generate';
import { uploadFiles, readPdfContentStreams, PageDiagnostics } from '../helpers/harness';
import { watermarkAndDownload } from '../helpers/watermark';
import { comparePixels, differingShare, openOptions, openWithPhoto, watermarkPhotoAndDownload, PNG_METADATA_CHUNKS } from '../helpers/id-photo';
import { expectNoMarkers } from '../helpers/remove-photo-location';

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
    for (const m of s.matchAll(/<([0-9A-Fa-f\s]+)>\s*Tj|\(((?:\\.|[^)])*)\)\s*Tj/g)) {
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

/* ── A photo of the ID ────────────────────────────────────────────────────── */

const today = todayLong();

for (const { slug, who } of PAGES) {
  test.describe(`/${slug}/ photo`, () => {
    test('says photos or PDFs are accepted and links to hiding the digits first', async ({ page }) => {
      await page.goto(`/${slug}`);
      await expect(page.getByTestId('hide-digits-note').getByRole('link', { name: 'Hide the digits first' })).toHaveAttribute('href', '/black-out-image/');
      await expect(page.getByTestId('hide-digits-note')).toContainText('not an official masked');
      await expect(page.locator('input[type="file"]').first()).toHaveAttribute('accept', /application\/pdf.*image\/jpeg.*image\/png.*image\/heic.*\.heic/);
      await expect(page.getByTestId('dropzone').first()).toContainText('photo or a PDF');
    });

    test('a photo comes back as a watermarked JPEG: upright, tiled, no metadata', async ({ page }) => {
      const diag = new PageDiagnostics(page);
      // A phone photo: stored sideways with an orientation note, carrying GPS, camera and XMP details.
      await openWithPhoto(page, slug, FIXTURE.jpgGpsRotated);
      await openOptions(page);
      await page.locator('#wm-recipient').fill(who);
      await expect(page.locator('#wm-text')).toHaveValue(`For verification only \u2014 ${who} \u2014 ${today}`);
      const { bytes, name } = await watermarkPhotoAndDownload(page);

      expect(name).toBe('photo-gps-rotated-watermarked.jpg');
      expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
      expectNoMarkers(bytes);
      expect(bytes.includes(Buffer.from('Exif', 'latin1'))).toBe(false);
      expect(bytes.includes(Buffer.from('http://ns.adobe.com', 'latin1'))).toBe(false);

      const original = readFileSync(FIXTURE.jpgGpsRotated);
      const r = await comparePixels(page, original, bytes);
      // Upright: the shown 800 x 1200, not the stored 1200 x 800; its picture matches the upright original, not a turned one.
      expect([r.width, r.height]).toEqual([800, 1200]);
      expect([r.originalWidth, r.originalHeight]).toEqual([800, 1200]);
      expect(r.gridDiff, JSON.stringify(r)).toBeLessThan(20);
      expect(r.sidewaysGridDiff, JSON.stringify(r)).toBeGreaterThan(r.gridDiff * 2);
      // The watermark is drawn: a real share of pixels changed, in every quarter, and they got darker.
      expect(r.changed, JSON.stringify(r)).toBeGreaterThan(0.02);
      expect(r.changed, JSON.stringify(r)).toBeLessThan(0.6);
      for (const q of r.quarters) expect(q, JSON.stringify(r)).toBeGreaterThan(0.01);
      expect(r.lighter, JSON.stringify(r)).toBeLessThan(0.1);
      expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
    });
  });
}

test('the recipient is what is drawn: another recipient gives other pixels, the same one the same', async ({ page }) => {
  const make = async (recipient: string) => {
    await openWithPhoto(page, 'watermark-id-copy', FIXTURE.jpg);
    await openOptions(page);
    await page.locator('#wm-recipient').fill(recipient);
    return (await watermarkPhotoAndDownload(page)).bytes;
  };
  const abc = await make('ABC Bank');
  const abcAgain = await make('ABC Bank');
  const xyz = await make('XYZ Travel Agency Pvt');
  expect(await differingShare(page, abc, abcAgain)).toBeLessThan(0.002);
  expect(await differingShare(page, abc, xyz)).toBeGreaterThan(0.01);
  // Same size, so the sentence is the same length: only the letters differ, and they are drawn where the tiles are.
  const r = await comparePixels(page, readFileSync(FIXTURE.jpg), abc);
  expect([r.width, r.height]).toEqual([1200, 800]);
  expect(r.gridDiff).toBeLessThan(40);
});

test('a PNG stays a PNG with no metadata chunks, and the watermark is scaled to the picture', async ({ page }) => {
  await openWithPhoto(page, 'passport-copy-watermark', FIXTURE.pngGps);
  await openOptions(page);
  await page.locator('#wm-recipient').fill('XYZ Travel');
  const { bytes, name } = await watermarkPhotoAndDownload(page);
  expect(name).toBe('graphic-gps-watermarked.png');
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const chunk of PNG_METADATA_CHUNKS) expect(bytes.includes(Buffer.from(chunk, 'latin1')), chunk).toBe(false);
  expectNoMarkers(bytes);
  const small = await comparePixels(page, readFileSync(FIXTURE.pngGps), bytes);
  expect([small.width, small.height]).toEqual([800, 800]);
  expect(small.changed).toBeGreaterThan(0.02);
  expect(small.gridDiff).toBeLessThan(40);

  // The 12 MP photo gets a watermark of the same weight, not a speck.
  await openWithPhoto(page, 'passport-copy-watermark', FIXTURE.jpgLarge);
  await openOptions(page);
  await page.locator('#wm-recipient').fill('XYZ Travel');
  const large = await comparePixels(page, readFileSync(FIXTURE.jpgLarge), (await watermarkPhotoAndDownload(page)).bytes);
  expect([large.width, large.height]).toEqual([4000, 3000]);
  expect(large.changed / small.changed).toBeGreaterThan(0.4);
  expect(large.changed / small.changed).toBeLessThan(2.5);
});

test('an iPhone HEIC photo comes back as an upright JPEG', async ({ page }) => {
  await openWithPhoto(page, 'aadhaar-copy-watermark', FIXTURE.heic);
  await openOptions(page);
  await page.locator('#wm-recipient').fill('ABC Bank KYC');
  const { bytes, name } = await watermarkPhotoAndDownload(page);
  expect(name).toBe('photo-watermarked.jpg');
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expectNoMarkers(bytes);
  const r = await comparePixels(page, bytes, bytes);
  expect([r.width, r.height]).toEqual([600, 400]);
});

test('Watermark PDF on its own page still takes PDFs only', async ({ page }) => {
  await page.goto('/watermark-pdf');
  await expect(page.locator('input[type="file"]').first()).toHaveAttribute('accept', 'application/pdf');
});
