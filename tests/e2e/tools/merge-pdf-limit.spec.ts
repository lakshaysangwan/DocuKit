import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { uploadFiles, expectDownload, assertPdf, extractPdfText, countPdfPagesStrict } from '../helpers/harness';

/**
 * "Up to 50 files at once": fifty small PDFs merge into one file with every
 * page in order, and a 51st is refused with a message instead of being dropped
 * without a word. The files are built here, so none are checked in.
 */

const COUNT = 50;

async function makeFile(n: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 200]).drawText(`Marker ${String(n).padStart(2, '0')}`, { x: 40, y: 100, size: 24, font });
  return {
    name: `file-${String(n).padStart(2, '0')}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(await doc.save()),
  };
}

test.describe('Merge PDF — the 50 file limit', () => {
  test('50 files merge into one PDF, in order; a 51st is refused with a message', async ({ page }) => {
    test.setTimeout(180_000);
    const files = await Promise.all(Array.from({ length: COUNT + 1 }, (_, i) => makeFile(i + 1)));

    await page.goto('/merge-pdf');
    await uploadFiles(page, files.slice(0, COUNT));
    await expect(page.getByTestId('file-row')).toHaveCount(COUNT, { timeout: 60_000 });
    await expect(page.getByTestId('merge-page')).toHaveCount(COUNT, { timeout: 60_000 });

    // The 51st goes nowhere, and the page says why.
    await uploadFiles(page, [files[COUNT]]);
    await expect(page.getByText('Up to 50 files can be merged at once. 1 file was not added.').first()).toBeVisible();
    await expect(page.getByTestId('file-row')).toHaveCount(COUNT);

    await expect(page.getByTestId('tool-action')).toBeEnabled({ timeout: 60_000 });
    await page.getByTestId('tool-action').click();
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click(), { timeout: 120_000 });

    assertPdf(bytes);
    expect(await countPdfPagesStrict(bytes)).toBe(COUNT);
    // Read back: page n carries the marker of file n, so order and content both hold.
    for (const n of [0, 24, COUNT - 1]) {
      expect(await extractPdfText(bytes, n)).toContain(`Marker ${String(n + 1).padStart(2, '0')}`);
    }
    expect(await extractPdfText(bytes)).not.toContain('Marker 51');
  });

  test('51 files at once: the first 50 are taken and the page says so', async ({ page }) => {
    test.setTimeout(120_000);
    const files = await Promise.all(Array.from({ length: COUNT + 1 }, (_, i) => makeFile(i + 1)));
    await page.goto('/merge-pdf');
    await uploadFiles(page, files);
    await expect(page.getByText('Maximum 50 files allowed. Taking the first 50.').first()).toBeVisible();
    await expect(page.getByTestId('file-row')).toHaveCount(COUNT, { timeout: 60_000 });
  });
});
