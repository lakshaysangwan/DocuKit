import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { countPdfPagesStrict, uploadFiles } from '../helpers/harness';
import { drawMark, goToPage, openOptions } from '../helpers/redact-pdf';
import { extractPdfText } from '../helpers/harness';
import { mergeAndDownload } from '../helpers/merge-pdf';
import { drawBox, makePicture, openBlackOut } from '../helpers/black-out-image';
import { chipFor, continueTo, downloadResult, imagesToPdfResult, storedRecords, useCarried } from '../helpers/handoff';


test.describe('Continue with this file', () => {
  test('carries a file Image to PDF → Merge → Redact → Compress, with nothing stored afterwards', async ({ page }) => {
    // 1. Image to PDF: the result screen offers the next steps, Download stays the main button.
    await imagesToPdfResult(page);
    await expect(page.getByTestId('continue-row')).toContainText('Next? (this file stays in your browser)');
    await expect(page.getByTestId('download-button')).toBeVisible();
    const images = await downloadResult(page);
    expect(images.name).toBe('photo.pdf');
    expect(await countPdfPagesStrict(images.bytes)).toBe(2);

    // 2. Merge asks before using it.
    await continueTo(page, 'merge-pdf');
    await expect(page.getByTestId('handoff-question')).toHaveText('Use "photo.pdf" from Image to PDF?');
    await expect(page.getByTestId('handoff-card')).toContainText('2 pages');
    await expect(page.getByTestId('handoff-card')).toContainText('Kept only in this browser tab. Nothing is uploaded.');
    await expect(page.getByTestId('handoff-redo')).toHaveText('← Redo that step (Image to PDF)');
    expect((await storedRecords(page)).meta).toBe(1);
    await useCarried(page);
    // Used: the stored copy and the fragment are gone.
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
    expect(page.url()).not.toContain('handoff');
    await expect(page.getByTestId('file-row')).toHaveCount(1);

    // 3. A second PDF joins it, and Merge keeps the first file's name.
    await uploadFiles(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('file-row')).toHaveCount(2);
    await expect(page.getByTestId('merge-page')).toHaveCount(5, { timeout: 30_000 });
    const merged = await mergeAndDownload(page);
    expect(await countPdfPagesStrict(merged)).toBe(5);

    // 4. Redact, from "More".
    await expect(page.getByTestId('continue-row')).toBeVisible();
    await continueTo(page, 'redact-pdf');
    await expect(page.getByTestId('handoff-question')).toHaveText('Use "photo-merged.pdf" from Merge PDF?');
    await expect(page.getByTestId('handoff-card')).toContainText('5 pages');
    await useCarried(page);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await goToPage(page, 3);
    await drawMark(page, { x: 0.03, y: 0.06, width: 0.94, height: 0.14 });
    await openOptions(page);
    await page.getByTestId('confirm-redaction').check();
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    const redacted = await downloadResult(page);
    expect(redacted.name).toBe('photo-redacted.pdf');
    expect(await countPdfPagesStrict(redacted.bytes)).toBe(5);
    const before = await extractPdfText(merged, 2);
    expect(before).toContain('Test Document');
    const after = await extractPdfText(redacted.bytes, 2);
    expect(after).not.toContain('Test Document');
    expect(after).toContain('sample body text');

    // 5. Compress: one readable suffix, the redaction still gone.
    await continueTo(page, 'compress-pdf');
    await expect(page.getByTestId('handoff-question')).toHaveText('Use "photo-redacted.pdf" from Redact PDF?');
    await useCarried(page);
    await expect(page.getByTestId('tool-action')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    const compressed = await downloadResult(page);
    expect(compressed.name).toBe('photo-compressed.pdf');
    expect(await countPdfPagesStrict(compressed.bytes)).toBe(5);
    const final = await extractPdfText(compressed.bytes, 2);
    expect(final).not.toContain('Test Document');
    expect(final).toContain('sample body text');
    // Nothing is left in the browser's storage.
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
  });

  test('"Start with a different file" deletes the stored copy and gives the normal drop zone', async ({ page }) => {
    await imagesToPdfResult(page);
    await continueTo(page, 'compress-pdf');
    expect((await storedRecords(page)).meta).toBe(1);
    await page.getByTestId('handoff-decline').click();
    await expect(page.getByTestId('handoff-card')).toHaveCount(0);
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
    expect(page.url()).not.toContain('handoff');
    await expect(page.locator('[data-testid="dropzone"][data-hydrated="true"]')).toBeVisible();
    await uploadFiles(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('workspace')).toBeVisible();
  });

  test('a stored file older than ten minutes is not offered and is deleted', async ({ page }) => {
    await imagesToPdfResult(page);
    await expect(page.getByTestId('continue-row')).toBeVisible();
    // From the next page on, the clock is eleven minutes ahead.
    await page.addInitScript(() => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + 11 * 60 * 1000;
    });
    await (await chipFor(page, 'compress-pdf')).click();
    await expect(page).toHaveURL(/\/compress-pdf\//);
    await expect(page.getByTestId('handoff-failed')).toHaveText('We could not carry the file over. Choose it from your downloads.');
    await expect(page.getByTestId('handoff-card')).toHaveCount(0);
    await expect(page.locator('[data-testid="dropzone"][data-hydrated="true"]')).toBeVisible();
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
  });

  test('another tab with the same address gets no file, and the first tab keeps its offer', async ({ page, context }) => {
    await imagesToPdfResult(page);
    await continueTo(page, 'compress-pdf');
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.locator('[data-testid="dropzone"][data-hydrated="true"]')).toBeVisible();
    await expect(other.getByTestId('handoff-card')).toHaveCount(0);
    await expect(other.getByTestId('handoff-failed')).toHaveCount(0);
    // The other tab did not read it and did not delete it.
    expect((await storedRecords(page)).meta).toBe(1);
    await expect(page.getByTestId('handoff-card')).toBeVisible();
    await other.close();
  });

  test('a file of the wrong kind is never offered', async ({ page }) => {
    await imagesToPdfResult(page);
    await continueTo(page, 'compress-pdf');
    const token = new URL(page.url()).hash;
    await page.goto(`/compress-image/${token}`);
    await expect(page.locator('[data-testid="dropzone"][data-hydrated="true"]')).toBeVisible();
    await expect(page.getByTestId('handoff-card')).toHaveCount(0);
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
  });

  test('without browser storage the row is not shown and nothing breaks', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
    });
    await imagesToPdfResult(page);
    await expect(page.getByTestId('download-button')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByTestId('continue-row')).toHaveCount(0);
  });

  test('an image result offers picture tools and carries the picture', async ({ page }) => {
    await page.goto('/remove-photo-location/');
    await uploadFiles(page, FIXTURE.jpgGps);
    await expect(page.getByTestId('file-info')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('continue-row')).toBeVisible();
    const slugs = await page.getByTestId('continue-chip').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')));
    expect(slugs).toEqual(['black-out-image', 'resize-image', 'compress-image']);
    await continueTo(page, 'compress-image');
    await expect(page.getByTestId('handoff-question')).toContainText('from Remove Photo Location?');
    await useCarried(page);
    await expect(page.getByTestId('file-info')).toBeVisible();
  });

  test('a blurred picture carries the "can sometimes be undone" warning to the next tool; a solid one does not', async ({ page }) => {
    await page.goto('/black-out-image');
    const plain = await makePicture(page);
    const file = { name: 'screenshot.png', mimeType: 'image/png', buffer: plain.png };
    const BOX = { x: 0.2, y: 0.25, width: 0.5, height: 0.4 };
    await openBlackOut(page, file);
    await page.getByTestId('mode-blur').click();
    await drawBox(page, BOX);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    await continueTo(page, 'resize-image');
    await expect(page.getByTestId('handoff-card')).toBeVisible();
    await expect(page.getByTestId('handoff-warning')).toContainText('can sometimes be undone');
    await useCarried(page);
    await expect(page.getByTestId('file-info')).toBeVisible();

    await openBlackOut(page, file);
    await drawBox(page, BOX);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    await continueTo(page, 'resize-image');
    await expect(page.getByTestId('handoff-card')).toBeVisible();
    await expect(page.getByTestId('handoff-warning')).toHaveCount(0);
  });
});
