import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import {
  PageDiagnostics,
  addFilesAndWait,
  expectDownload,
  assertPdf,
  countPdfPages,
  readPdfContentStreams,
  extractPdfText,
} from '../helpers/harness';

/**
 * Image to PDF, end to end. What the preview shows against what the file holds
 * is in image-to-pdf-preview.spec.ts; this file is the plain flow.
 */
test.describe('Image to PDF', () => {
  test('page loads with correct H1 and dropzone', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/image-to-pdf');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Convert Images to PDF');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    // Before an image is added there is only the dropzone: no workspace, no options.
    await expect(page.getByTestId('workspace')).toHaveCount(0);
    await expect(page.getByTestId('dropzone')).toContainText('JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC');
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('two images → one PDF with a page per image (A4 + fit)', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/image-to-pdf');
    await addFilesAndWait(page, [FIXTURE.jpg, FIXTURE.png], 2);

    // The workspace opens on the pages the PDF will have.
    await expect(page.getByTestId('workspace')).toHaveAttribute('data-tool', 'image-to-pdf');
    await expect(page.getByTestId('output-page')).toHaveCount(2);
    await expect(page.getByTestId('file-info')).toContainText('2 images');

    // Defaults: A4 page size, Fit placement, Auto orientation.
    await expect(page.getByTestId('i2p-size-a4')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('i2p-placement-fit')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('i2p-orientation-auto')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('tool-action')).toHaveText('Create PDF (2 pages)');
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });

    const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(name).toBe('photo.pdf');
    expect(countPdfPages(bytes)).toBe(2);
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('Fit Image page size hides placement/margins and yields one page', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFilesAndWait(page, FIXTURE.jpg, 1);

    await page.getByRole('button', { name: 'Fit Image' }).click();
    // In Fit mode, placement + margin controls are hidden — the 4 margin
    // spinbuttons disappear (the label text also appears in page copy, so we
    // assert on the controls, not the text).
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
    // A "Fit Image" page is the image: no margin, and the tool says so.
    await expect(page.getByTestId('i2p-size-note')).toHaveText(
      'Each page is its image, with no margin, at the DPI the image states or 150 DPI, and at most 420 mm on its long side.',
    );

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(countPdfPages(bytes)).toBe(1);
  });

  test('says the pages are pictures, and the file really has no text', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFilesAndWait(page, FIXTURE.jpg, 1);
    await expect(page.getByTestId('i2p-text-note')).toContainText('cannot be selected or searched');
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    expect((await extractPdfText(bytes, 0)).trim()).toBe('');
  });

  test('Fit Image with a 40 x 30 px image warns that its page is tiny; A4 does not', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFilesAndWait(page, FIXTURE.pngTiny, 1);
    await page.getByRole('button', { name: 'Fit Image' }).click();
    await expect(page.getByTestId('i2p-tiny-note')).toContainText('very small');
    await page.getByRole('button', { name: 'A4' }).first().click();
    await expect(page.getByTestId('i2p-tiny-note')).toHaveCount(0);
  });

  test('Letter page size with cover placement still produces a valid PDF', async ({ page }) => {
    await page.goto('/image-to-pdf');
    await addFilesAndWait(page, [FIXTURE.jpg, FIXTURE.jpg2], 2);
    await page.getByRole('button', { name: 'Letter' }).click();
    await page.getByTestId('i2p-placement-cover').click();

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(countPdfPages(bytes)).toBe(2);
  });

  test('Cover stops at the margins: the downloaded file clips the image to the area inside them', async ({ page }) => {
    await page.goto('/image-to-pdf');
    // A 3:2 landscape photo on a portrait Letter page overflows the area sideways.
    await addFilesAndWait(page, [FIXTURE.jpg], 1);
    await page.getByRole('button', { name: 'Letter' }).click();
    await page.getByTestId('i2p-orientation-portrait').click();
    await page.getByTestId('i2p-placement-cover').click();
    await expect(page.getByTestId('i2p-placement-cover')).toContainText('cut at margins');
    await expect(page.getByTestId('i2p-placement-note')).toContainText('cut off at the margins');

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);

    const content = (await readPdfContentStreams(bytes)).join('\n');
    const NUM = '(-?[\\d.]+)';
    const clip = content.match(new RegExp(`${NUM} ${NUM} ${NUM} ${NUM} re\\s+W\\s+n`));
    expect(clip, 'the image is drawn inside a clip rectangle').not.toBeNull();
    const [cx, cy, cw, ch] = clip!.slice(1, 5).map(Number);
    const margin = 10 * (72 / 25.4); // the default 10 mm
    expect(cx).toBeCloseTo(margin, 1);
    expect(cy).toBeCloseTo(margin, 1);
    expect(cx + cw).toBeCloseTo(612 - margin, 1);
    expect(cy + ch).toBeCloseTo(792 - margin, 1);

    // The clip comes before the image is painted, and the image covers all of it.
    const draw = content.match(
      new RegExp(`1 0 0 1 ${NUM} ${NUM} cm\\s+1 0 0 1 0 0 cm\\s+${NUM} 0 0 ${NUM} 0 0 cm\\s+1 0 0 1 0 0 cm\\s+/\\S+ Do`),
    );
    expect(draw, 'the image draw should be readable from the content stream').not.toBeNull();
    expect(content.indexOf(' re')).toBeLessThan(content.indexOf(' Do'));
    const [dx, dy, dw, dh] = draw!.slice(1, 5).map(Number);
    expect(dx).toBeLessThanOrEqual(cx + 0.01);
    expect(dy).toBeLessThanOrEqual(cy + 0.01);
    expect(dx + dw).toBeGreaterThanOrEqual(cx + cw - 0.01);
    expect(dy + dh).toBeGreaterThanOrEqual(cy + ch - 0.01);
  });
});
