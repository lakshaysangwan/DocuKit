import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE, LOCKED } from '../fixtures/generate';
import {
  PageDiagnostics,
  assertImage,
  assertPdf,
  assertZip,
  countPdfPagesStrict,
  expectDownload,
  extractPdfText,
  readZipEntries,
  uploadFiles,
} from '../helpers/harness';
import { openWithPdfJs, passwordRole } from '../helpers/pdf-security';
import { addLockedAndUnlock, expectLockedLike, PROMPT } from '../helpers/locked-pdf';
import { drawMark, openOptions as openRedactOptions } from '../helpers/redact-pdf';
import { addTypedSignature, readDrawnImages } from '../helpers/sign';
import { fileRotations, filePageOrder } from '../helpers/organize-pages';
import { filePageOrder as mergedPageOrder } from '../helpers/merge-pdf';
import { continueTo, storedRecords, useCarried } from '../helpers/handoff';

/**
 * Locked PDFs in every PDF tool.
 *
 * A locked PDF added to a tool asks for its password right there, is opened in
 * memory, worked on, and locked again like the file that went in. Each test
 * reads the downloaded file: still encrypted, opened by the same password,
 * the same /P bits as the input, and what the tool did is in it.
 */

const OPEN = FIXTURE.pdfLockedOpen;
const OPEN_PW = LOCKED.open.user;

async function download(page: Page, timeout = 90_000): Promise<{ bytes: Buffer; name: string }> {
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout });
  return expectDownload(page, () => page.getByTestId('download-button').click(), { timeout });
}

async function run(page: Page, timeout = 90_000) {
  await page.getByTestId('tool-action').click();
  return download(page, timeout);
}

test.describe('Locked PDFs in the PDF tools', () => {
  test('the fixtures are what they say: an open password, both passwords, restrictions only', async () => {
    const open = await readFile(FIXTURE.pdfLockedOpen);
    expect((await openWithPdfJs(open)).opened).toBe(false);
    expect((await openWithPdfJs(open, OPEN_PW)).opened).toBe(true);

    const both = await readFile(FIXTURE.pdfLockedBoth);
    expect((await passwordRole(both, LOCKED.both.user)).role).toBe('user');
    expect((await passwordRole(both, LOCKED.both.owner)).role).toBe('owner');

    const restricted = await readFile(FIXTURE.pdfRestrictedOnly);
    expect((await openWithPdfJs(restricted)).opened).toBe(true);
    expect(restricted.toString('latin1')).toContain('/Encrypt');
  });

  test('Split: the password is asked inline, and the extracted page is locked like the input', async ({ page }) => {
    await page.goto('/split-pdf');
    await uploadFiles(page, FIXTURE.pdfLockedBoth);
    await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
    // Asked here, in the tool: no detour through Unlock PDF.
    expect(new URL(page.url()).pathname).toContain('/split-pdf');
    await page.getByTestId('locked-pdf-password').fill(LOCKED.both.user);
    await page.getByTestId('locked-pdf-open').click();
    await expect(page.getByTestId('split-page')).toHaveCount(3, { timeout: 30_000 });
    await page.getByTestId('page-select-1').click();

    const { bytes, name } = await run(page);
    assertPdf(bytes);
    expect(name).toMatch(/\.pdf$/);
    const plain = await expectLockedLike(bytes, FIXTURE.pdfLockedBoth, LOCKED.both.user);
    expect(await countPdfPagesStrict(plain)).toBe(1);
    expect(await extractPdfText(plain, 0)).toContain('Page 2 of 3');
    // The permissions password is the input's own: it opens the result too.
    expect((await passwordRole(bytes, LOCKED.both.owner)).role).toBe('owner');
    await expect(page.getByTestId('locked-result-note')).toHaveText(
      'Still locked with the same password. To remove the password for good, use Unlock PDF.',
    );
  });

  test('Rotate (Rearrange pages): a file with restrictions only opens at once and keeps them', async ({ page }) => {
    await page.goto('/rearrange-pdf-pages');
    await uploadFiles(page, FIXTURE.pdfRestrictedOnly);
    // No password to ask for.
    await expect(page.getByTestId('organize-page')).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByTestId(PROMPT)).toHaveCount(0);
    await page.getByRole('button', { name: 'Rotate page 1 right' }).click();

    await page.getByTestId('tool-action').click();
    const { bytes } = await download(page);
    const plain = await expectLockedLike(bytes, FIXTURE.pdfRestrictedOnly, '');
    expect(await fileRotations(plain)).toEqual([90, 0, 0]);
    expect(await filePageOrder(plain)).toEqual(['1', '2', '3']);
    await expect(page.getByTestId('locked-result-note')).toHaveText(
      'The same restrictions are still on this file. To remove them for good, use Unlock PDF.',
    );
  });

  test('Watermark: the mark is in the file and the file is locked like the input', async ({ page }) => {
    await addLockedAndUnlock(page, '/watermark-pdf', OPEN, OPEN_PW);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('textbox').first().fill('DRAFT COPY');
    const { bytes } = await run(page);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect(await extractPdfText(plain, 0)).toContain('DRAFT COPY');
    expect(await countPdfPagesStrict(plain)).toBe(3);
  });

  test('Page numbers: the numbers are in the file and the file is locked like the input', async ({ page }) => {
    await addLockedAndUnlock(page, '/add-page-numbers', OPEN, OPEN_PW);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Start number').fill('7');
    const { bytes } = await run(page, 60_000);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect(await extractPdfText(plain, 0)).toMatch(/\b7\b/);
    expect(await extractPdfText(plain, 2)).toMatch(/\b9\b/);
  });

  test('Compress PDF: the result is locked like the input and still has its pages', async ({ page }) => {
    await addLockedAndUnlock(page, '/compress-pdf', OPEN, OPEN_PW);
    const { bytes } = await run(page);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect(await countPdfPagesStrict(plain)).toBe(3);
    expect(await extractPdfText(plain, 1)).toContain('Page 2 of 3');
  });

  test('Redact PDF: the marked text is gone from the file, and the file is locked like the input', async ({ page }) => {
    await addLockedAndUnlock(page, '/redact-pdf', OPEN, OPEN_PW);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await drawMark(page, { x: 0.03, y: 0.06, width: 0.94, height: 0.14 });
    await openRedactOptions(page);
    await page.getByTestId('confirm-redaction').check();
    const { bytes } = await run(page);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    const page1 = await extractPdfText(plain, 0);
    expect(page1).toContain('sample body text');
    expect(page1, 'redacted text must be removed').not.toContain('Test Document');
    expect(await countPdfPagesStrict(plain)).toBe(3);
  });

  test('Sign PDF: the signature is drawn in the file, and the file is locked like the input', async ({ page }) => {
    await addLockedAndUnlock(page, '/sign-pdf', OPEN, OPEN_PW);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await addTypedSignature(page);
    const { bytes } = await run(page, 60_000);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect((await readDrawnImages(plain, 0)).length, 'a signature image on page 1').toBeGreaterThan(0);
  });

  test('Merge: a locked file and a plain one make one file, locked like the locked input', async ({ page }) => {
    await page.goto('/merge-pdf');
    await uploadFiles(page, [OPEN, FIXTURE.pdf1page]);
    await expect(page.getByTestId('file-row')).toHaveCount(2);
    // Merge asks in its own row, as it always has.
    await page.getByTestId('merge-password-input').fill(OPEN_PW);
    await page.getByTestId('merge-unlock').click();
    await expect(page.getByTestId('merge-page')).toHaveCount(4, { timeout: 30_000 });
    const { bytes, name } = await run(page, 60_000);
    expect(name).toMatch(/-merged\.pdf$/);
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect(await countPdfPagesStrict(plain)).toBe(4);
    expect(await mergedPageOrder(plain)).toEqual(['3:1', '3:2', '3:3', '1:1']);
  });

  test('Merge: two locked files with different passwords say whose lock the result has', async ({ page }) => {
    await page.goto('/merge-pdf');
    await uploadFiles(page, [OPEN, FIXTURE.pdfLockedBoth]);
    await expect(page.getByTestId('file-row')).toHaveCount(2);
    // The field also tries a typed password by itself, so Enter (the same action as Unlock) may find it already open.
    const answers: [number, string][] = [[1, OPEN_PW], [0, LOCKED.both.user]];
    for (const [left, pw] of answers) {
      const input = page.getByTestId('merge-password-input').first();
      await input.fill(pw);
      await input.press('Enter', { timeout: 2_000 }).catch(() => {});
      await expect(page.getByTestId('page-locked')).toHaveCount(left, { timeout: 30_000 });
    }
    await expect(page.getByTestId('merge-page')).toHaveCount(6, { timeout: 30_000 });
    // Said before the run, naming the first locked file.
    await expect(page.getByTestId('merge-lock-note')).toContainText('doc-3page-locked-open.pdf');
    await expect(page.getByTestId('merge-lock-note')).toContainText("Other files' passwords are not used.");
    const { bytes } = await run(page, 60_000);
    await expect(page.getByTestId('locked-result-note')).toHaveText(
      `Locked with the same password as "doc-3page-locked-open.pdf". Other files' passwords are not used. To remove the password for good, use Unlock PDF.`,
    );
    // Opens with the first file's password, not the second; /P is the first file's.
    const plain = await expectLockedLike(bytes, OPEN, OPEN_PW);
    expect((await openWithPdfJs(bytes, LOCKED.both.user)).opened).toBe(false);
    expect(await countPdfPagesStrict(plain)).toBe(6);
  });

  test('PDF to Image: images come out unlocked, and the page says so', async ({ page }) => {
    await addLockedAndUnlock(page, '/pdf-to-image', OPEN, OPEN_PW);
    await expect(page.getByTestId('p2i-page-image')).toHaveCount(3, { timeout: 30_000 });
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toHaveText('Download all (3 images)', { timeout: 60_000 });
    await expect(page.getByTestId('unlocked-images-note')).toHaveText(
      'The PDF was password-protected. The images are not: they open without a password.',
    );
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-zip').click());
    assertZip(bytes);
    for (const entry of await readZipEntries(bytes)) {
      assertImage(entry.bytes, 'png');
      expect(entry.bytes.toString('latin1')).not.toContain('/Encrypt');
    }
  });

  test('a wrong password is said plainly, never echoed, and can be tried again', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    const wrong = 'definitely-wrong-8841';
    await page.goto('/split-pdf');
    await uploadFiles(page, OPEN);
    await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('locked-pdf-password').fill(wrong);
    await page.getByTestId('locked-pdf-open').click();
    await expect(page.getByTestId('locked-pdf-error')).toHaveText('That password does not open this file. Check it and try again.');
    // The question is still there, with an empty field; the wrong password is nowhere on the page.
    await expect(page.getByTestId('locked-pdf-password')).toHaveValue('');
    expect(await page.locator('body').innerText()).not.toContain(wrong);
    expect(await page.content()).not.toContain(wrong);

    await page.getByTestId('locked-pdf-password').fill(OPEN_PW);
    await page.getByTestId('locked-pdf-open').click();
    await expect(page.getByTestId('split-page')).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByTestId(PROMPT)).toHaveCount(0);

    // The password is kept nowhere the page can be asked about.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toContain(OPEN_PW);
    expect(stored).not.toContain(wrong);
    expect(diag.allErrors.filter((e) => e.includes(OPEN_PW) || e.includes(wrong))).toEqual([]);
  });

  test('"Choose another file" drops the question and offers the dropzone again', async ({ page }) => {
    await page.goto('/compress-pdf');
    await uploadFiles(page, OPEN);
    await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('locked-pdf-cancel').click();
    await expect(page.getByTestId(PROMPT)).toHaveCount(0);
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await uploadFiles(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
  });

  test('the result links to Unlock PDF, which gets the still-locked file by hand-off and unlocks it for good', async ({ page }) => {
    await addLockedAndUnlock(page, '/add-page-numbers', OPEN, OPEN_PW);
    await expect(page.locator('[data-testid="page-canvas"][data-rendered="true"]')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('locked-result-note')).toBeVisible();

    await continueTo(page, 'unlock-pdf');
    await useCarried(page);
    // Unlock PDF keeps its own flow: it asks for the password itself.
    await expect(page.getByTestId(PROMPT)).toHaveCount(0);
    await page.getByTestId('unlock-password').fill(OPEN_PW);
    await page.getByTestId('tool-action').click();
    const { bytes, name } = await download(page, 45_000);
    expect(name).toMatch(/-unlocked\.pdf$/);
    expect(bytes.toString('latin1')).not.toContain('/Encrypt');
    expect(await countPdfPagesStrict(bytes)).toBe(3);
    // The hand-off stored a file, and nothing is left of it.
    expect(await storedRecords(page)).toEqual({ meta: 0, chunks: 0 });
  });

  test('Unlock PDF and Protect PDF keep their own flows: no inline question', async ({ page }) => {
    for (const url of ['/unlock-pdf', '/protect-pdf']) {
      await page.goto(url);
      await uploadFiles(page, OPEN);
      await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId(PROMPT)).toHaveCount(0);
    }
  });
});
