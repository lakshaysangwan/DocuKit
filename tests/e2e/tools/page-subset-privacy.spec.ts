import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { addSingleFileAndWait, expectDownload, assertPdf } from '../helpers/harness';
import { readPdfStructure } from '../helpers/pdf-structure';
import { openOrganize, saveAndDownload, card, openOptions } from '../helpers/organize-pages';
import { openMerge, mergeAndDownload } from '../helpers/merge-pdf';

/**
 * A page the visitor removed (or did not pick) must be GONE from the file, not
 * merely out of the page tree. Every test reads the downloaded bytes object by
 * object: removed pages carry a marker word (LEAKWORD3 …) and page 1 carries a
 * link to page 3, which used to drag page 3 into the output as an orphan.
 */

async function loadSplit(page: import('@playwright/test').Page) {
  await page.goto('/split-pdf');
  await addSingleFileAndWait(page, FIXTURE.pdfLinkedForm);
  await expect(page.getByTestId('split-page').first()).toBeVisible({ timeout: 20_000 });
}

async function splitAndDownload(page: import('@playwright/test').Page, range: string, mode?: string) {
  if (mode) await page.getByRole('button', { name: mode, exact: false }).first().click();
  await page.getByRole('textbox').fill(range);
  await page.getByTestId('tool-action').click();
  await expect(page.getByText('Split complete!')).toBeVisible({ timeout: 45_000 });
  const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
  assertPdf(bytes);
  return bytes;
}

test.describe('Dropped pages leave no trace in the output', () => {
  test('Extract keeps only the picked page, its form fields, and nothing of page 3', async ({ page }) => {
    await loadSplit(page);
    const bytes = await splitAndDownload(page, '1');
    const s = await readPdfStructure(bytes);
    expect(s.pageCount).toBe(1);
    expect(s.pageObjects).toBe(1);
    expect(s.text).toContain('LEAKWORD1');
    for (const w of ['LEAKWORD2', 'LEAKWORD3', 'LEAKWORD4']) expect(s.text).not.toContain(w);
    expect(s.linkTargets).toEqual([]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }]);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree']);
    expect(bytes.byteLength).toBeLessThan((await readFile(FIXTURE.pdfLinkedForm)).byteLength);
  });

  test('Remove/Delete drops page 3: no text, no orphan page, no link or bookmark to it', async ({ page }) => {
    await loadSplit(page);
    const bytes = await splitAndDownload(page, '3', 'Remove Pages');
    const s = await readPdfStructure(bytes);
    expect(s.pageCount).toBe(3);
    expect(s.pageObjects).toBe(3);
    expect(s.text).not.toContain('LEAKWORD3');
    expect(s.text).toContain('LEAKWORD4');
    expect(s.linkTargets).toEqual([]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }]);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'city']);
    expect(s.fields.find((f) => f.name === 'full.name')?.value).toBe('Ada Lovelace');
  });

  test('Rearrange: a deleted page is gone, kept form fields and bookmarks survive', async ({ page }) => {
    await openOrganize(page, FIXTURE.pdfLinkedForm, 4);
    await openOptions(page);
    await card(page, 2).hover();
    await page.getByRole('button', { name: 'Delete page 3', exact: true }).click();
    await expect(page.getByTestId('organize-page')).toHaveCount(3);
    const s = await readPdfStructure(await saveAndDownload(page));
    expect(s.pageCount).toBe(3);
    expect(s.pageObjects).toBe(3);
    expect(s.text).not.toContain('LEAKWORD3');
    expect(s.linkTargets).toEqual([]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }]);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'city']);
  });

  test('Merge: a page left out is gone, the rest keeps its fields and bookmarks', async ({ page }) => {
    await openMerge(page, [FIXTURE.pdfLinkedForm, FIXTURE.pdf3page], 7);
    await page.getByTestId('page-range-input').first().fill('1-2, 4');
    await expect(page.getByTestId('merge-page')).toHaveCount(6);
    const s = await readPdfStructure(await mergeAndDownload(page));
    expect(s.pageCount).toBe(6);
    expect(s.pageObjects).toBe(6);
    expect(s.text).not.toContain('LEAKWORD3');
    expect(s.text).toContain('LEAKWORD4');
    expect(s.linkTargets).toEqual([]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }]);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'city']);
  });

  test('Merge keeps a link, bookmark and fields when the target page is kept', async ({ page }) => {
    await openMerge(page, [FIXTURE.pdf3page, FIXTURE.pdfLinkedForm], 7);
    const s = await readPdfStructure(await mergeAndDownload(page));
    expect(s.pageCount).toBe(7);
    expect(s.pageObjects).toBe(7);
    expect(s.linkTargets).toEqual([5]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 3 }, { title: 'Third', page: 5 }]);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'city']);
  });

  test('Merge: a blank page between files is the size of the page before it', async ({ page }) => {
    const small = await PDFDocument.create();
    small.addPage([300, 400]);
    const smallBytes = Buffer.from(await small.save());
    await openMerge(
      page,
      [
        { name: 'small.pdf', mimeType: 'application/pdf', buffer: smallBytes },
        { name: 'three.pdf', mimeType: 'application/pdf', buffer: await readFile(FIXTURE.pdf3page) },
      ],
      4,
    );
    await page.getByTestId('insert-blank-pages').check();
    const merged = await PDFDocument.load(await mergeAndDownload(page));
    expect(merged.getPageCount()).toBe(5);
    expect(merged.getPage(1).getSize()).toEqual({ width: 300, height: 400 });
  });

  test('Merge no longer offers a bookmarks switch and says what it keeps', async ({ page }) => {
    await page.goto('/merge-pdf');
    await expect(page.getByTestId('preserve-bookmarks')).toHaveCount(0);
    await expect(page.locator('body')).toContainText('Keeps bookmarks, internal links and fillable form fields');
  });
});

test.describe('Crop refuses margins bigger than the page', () => {
  test('margins that leave nothing are explained and cannot be applied', async ({ page }) => {
    await page.goto('/crop-pdf');
    await addSingleFileAndWait(page, FIXTURE.pdf5page);
    await page.getByRole('button', { name: 'pt', exact: true }).click();
    const margins = page.getByRole('spinbutton');
    await margins.nth(0).fill('500'); // top
    await margins.nth(2).fill('500'); // bottom
    await expect(page.getByTestId('crop-margin-error')).toContainText('nothing of it would be left');
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await margins.nth(2).fill('20');
    await expect(page.getByTestId('crop-margin-error')).toHaveCount(0);
    await expect(page.getByTestId('tool-action')).toBeEnabled();
  });
});
