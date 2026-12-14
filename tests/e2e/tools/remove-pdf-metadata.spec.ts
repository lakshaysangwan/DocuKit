import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { PDF_META_MARKERS } from '../fixtures/pdf-metadata';
import { PageDiagnostics, assertPdf, countPdfPagesStrict, pdfFormFieldNames, readPdfContentStreams, readPdfMetadataArtifacts } from '../helpers/harness';
import { encryptPdf } from '../helpers/encrypted-pdf';
import { cleanAndDownload, openRemoveMetadata, openRemoveMetadataBuffer, readMetadata } from '../helpers/remove-pdf-metadata';

/**
 * Remove PDF Metadata rewrites a PDF without its document information and XMP.
 * These tests read what downloads: the Info dictionary and catalog are parsed
 * here, the bytes are searched for the seeded strings, and the pages' content
 * streams are compared with the original's.
 */
const REMOVED = ['title', 'author', 'subject', 'creator', 'producer', 'custom', 'xmpAuthor', 'xmpTool'] as const;

test.describe('Remove PDF Metadata', () => {
  test('page loads with correct H1 and dropzone', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/remove-pdf-metadata');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Remove Metadata from a PDF');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('it lists what the PDF carries in plain words, and what it will not remove', async ({ page }) => {
    await openRemoveMetadata(page, FIXTURE.pdfMeta);
    const list = page.getByTestId('found-list');
    await expect(list).toContainText('Title');
    await expect(list).toContainText(PDF_META_MARKERS.title);
    await expect(list).toContainText(PDF_META_MARKERS.author);
    await expect(list).toContainText(PDF_META_MARKERS.subject);
    await expect(list).toContainText(PDF_META_MARKERS.keywords);
    await expect(list).toContainText(PDF_META_MARKERS.creator);
    await expect(list).toContainText(PDF_META_MARKERS.producer);
    await expect(list).toContainText('12 May 2024, 14:30:05 (UTC)');
    await expect(list).toContainText('Other field: Company');
    await expect(list).toContainText('XMP metadata');
    await expect(list).toContainText(PDF_META_MARKERS.xmpAuthor);
    const left = page.getByTestId('left-alone-list');
    await expect(list).toContainText('XMP metadata on pages, images and other parts');
    await expect(left.locator('[data-kind="attachments"]')).toContainText('1 embedded file');
    await expect(left.locator('[data-kind="annotation-authors"]')).toContainText(PDF_META_MARKERS.commenter);
    await expect(left.locator('[data-kind="form-values"]')).toContainText('1 form field');
    await expect(page.getByTestId('step-prompt')).toContainText('press Remove metadata');
  });

  test('the downloaded PDF has no Info entries and no catalog metadata, and the pages are unchanged', async ({ page }) => {
    await openRemoveMetadata(page, FIXTURE.pdfMetaBasic);
    const original = await readFile(FIXTURE.pdfMetaBasic);
    const before = await readMetadata(original);
    expect(before.infoKeys.length).toBeGreaterThan(7);
    expect(before.hasCatalogMetadata).toBe(true);

    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('doc-metadata-basic-clean.pdf');
    assertPdf(bytes);

    const after = await readMetadata(bytes);
    expect(after.hasInfo).toBe(false);
    expect(after.infoKeys).toEqual([]);
    expect(after.hasCatalogMetadata).toBe(false);
    const text = bytes.toString('latin1');
    for (const m of REMOVED) expect(text.includes(PDF_META_MARKERS[m]), `${m} must not be in the clean file`).toBe(false);
    expect(/\/(Producer|ModDate|CreationDate|Author|Title|Creator)\b/.test(text)).toBe(false);

    expect(await countPdfPagesStrict(bytes)).toBe(await countPdfPagesStrict(original));
    expect(after.pageCount).toBe(2);
    for (const i of [0, 1]) expect(await readPdfContentStreams(bytes, i)).toEqual(await readPdfContentStreams(original, i));

    // The page read the new file again and says nothing is left.
    const verify = page.getByTestId('verify');
    await expect(verify).toContainText('Nothing left');
    await expect(verify).toHaveAttribute('data-left', '0');
    await expect(page.getByTestId('removed-list')).toContainText(PDF_META_MARKERS.author);
  });

  test('what it only reports stays in the file, and the result says "not removed"', async ({ page }) => {
    await openRemoveMetadata(page, FIXTURE.pdfMeta);
    const { bytes } = await cleanAndDownload(page);
    const meta = await readMetadata(bytes);
    expect(meta.hasInfo).toBe(false);
    expect(meta.hasCatalogMetadata).toBe(false);
    const text = bytes.toString('latin1');
    // The page-level XMP is removed too, so none of the author or title text is left.
    expect(text).not.toContain(PDF_META_MARKERS.pageXmp);
    for (const m of ['title', 'author', 'xmpAuthor'] as const) expect(text.includes(PDF_META_MARKERS[m]), m).toBe(false);
    // The attachment and the form value are still there: the tool says it leaves them.
    expect((await readPdfMetadataArtifacts(bytes)).attachments).toEqual([PDF_META_MARKERS.attachment]);
    expect(await pdfFormFieldNames(bytes)).toContain('employee');
    const notRemoved = page.getByTestId('not-removed-list');
    await expect(notRemoved.locator('[data-kind="attachments"]')).toContainText('not removed');
    await expect(notRemoved.locator('[data-kind="page-xmp"]')).toHaveCount(0);
    await expect(notRemoved.locator('[data-kind="annotation-authors"]')).toContainText(PDF_META_MARKERS.commenter);
    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
  });

  test('a PDF without metadata says so and the action is off', async ({ page }) => {
    await openRemoveMetadataBuffer(page, { name: 'plain.pdf', mimeType: 'application/pdf', buffer: await readFile(FIXTURE.pdfMetaPlain) });
    await expect(page.getByTestId('nothing-found')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await expect(page.getByTestId('action-hint')).toContainText('no document information');
  });

  test('a password-protected PDF is sent to Unlock PDF', async ({ page }) => {
    const locked = await encryptPdf(FIXTURE.pdfMetaBasic, { user: 'open-sesame', owner: 'owner-pw' });
    await openRemoveMetadataBuffer(page, { name: 'locked.pdf', mimeType: 'application/pdf', buffer: locked });
    await expect(page.getByTestId('needs-unlock')).toBeVisible();
    await expect(page.getByTestId('unlock-link')).toHaveAttribute('href', '/unlock-pdf/');
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await expect(page.getByTestId('step-prompt')).toContainText('Unlock PDF');
  });

  test('a PDF with restrictions only is also sent to Unlock PDF', async ({ page }) => {
    const restricted = await encryptPdf(FIXTURE.pdfMetaBasic, { owner: 'owner-pw' });
    await openRemoveMetadataBuffer(page, { name: 'restricted.pdf', mimeType: 'application/pdf', buffer: restricted });
    await expect(page.getByTestId('needs-unlock')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeDisabled();
  });

  test('nothing is uploaded: no request leaves the page or carries a body', async ({ page, baseURL }) => {
    const sent: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('blob:') || url.startsWith('data:')) return;
      if (!url.startsWith(baseURL!) || req.postDataBuffer()) sent.push(`${req.method()} ${url}`);
    });
    await openRemoveMetadata(page, FIXTURE.pdfMetaBasic);
    await cleanAndDownload(page);
    expect(sent, 'requests that left the page or carried data').toEqual([]);
  });
});
