import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { addSingleFileAndWait, expectDownload, assertPdf } from '../helpers/harness';

/**
 * "Grayscale conversion option": with it ticked, the images in the downloaded
 * file come out grey. Measured on MuPDF renders of the real output, not on the
 * app's own preview: every pixel has equal red, green and blue (to rounding),
 * where the same run without the option, and the original, are plainly coloured.
 *
 * The images are still stored as JPEGs in an RGB colour space, just with no
 * colour in them, so the file does not get smaller from this option alone.
 */

async function render(bytes: Buffer) {
  const mupdf = await import('mupdf');
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const page = doc.loadPage(0);
  const pix = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  try {
    const d = Uint8Array.from(pix.getPixels());
    const n = pix.getNumberOfComponents();
    // The biggest gap between two channels anywhere on the page, and how many pixels have one over 24.
    let maxSpread = 0;
    let coloured = 0;
    for (let i = 0; i + 2 < d.length; i += n) {
      const spread = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      if (spread > maxSpread) maxSpread = spread;
      if (spread > 24) coloured++;
    }
    return { maxSpread, coloured, pixels: d.length / n };
  } finally {
    pix.destroy();
    page.destroy();
    doc.destroy();
  }
}

async function compressCustom(page: import('@playwright/test').Page, grayscale: boolean) {
  await page.goto('/compress-pdf');
  await addSingleFileAndWait(page, FIXTURE.pdfPhoto);
  await page.getByRole('button', { name: 'Custom' }).click();
  const box = page.getByRole('checkbox', { name: /grayscale/i });
  if (grayscale) await box.check();
  else await expect(box).not.toBeChecked();
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
  const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
  assertPdf(bytes);
  return bytes;
}

test.describe('Compress PDF — grayscale option', () => {
  test.setTimeout(150_000);

  test('the downloaded images are grey; without the option they keep their colour', async ({ page }) => {
    const original = await render(await readFile(FIXTURE.pdfPhoto));
    expect(original.coloured, 'the fixture has colour to lose').toBeGreaterThan(original.pixels * 0.05);

    const colour = await render(await compressCustom(page, false));
    expect(colour.coloured, 'Custom without grayscale keeps colour').toBeGreaterThan(colour.pixels * 0.05);

    const grey = await render(await compressCustom(page, true));
    expect(grey.maxSpread, 'every pixel has equal red, green and blue').toBeLessThanOrEqual(3);
    expect(grey.coloured).toBe(0);
  });
});
