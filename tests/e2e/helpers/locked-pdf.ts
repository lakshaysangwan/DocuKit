import { expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decryptPdf } from './encrypted-pdf';
import { openWithPdfJs, readRawPermissionFlags } from './pdf-security';
import { uploadFiles } from './harness';

/**
 * Helpers for the locked-PDF specs. What a tool made is judged from the
 * downloaded bytes alone, with qpdf and pdf.js in Node: still encrypted, opened
 * by the same password, carrying the same /P bits as the file that went in.
 */

export const PROMPT = 'locked-pdf-prompt';

/** Add a locked PDF to a tool and answer its password question. */
export async function addLockedAndUnlock(page: Page, url: string, file: string, password: string) {
  await page.goto(url);
  await uploadFiles(page, file);
  await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('locked-pdf-password').fill(password);
  await page.getByTestId('locked-pdf-open').click();
  await expect(page.getByTestId(PROMPT)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
}

/**
 * Judge a downloaded result against the locked file it was made from, and give
 * back the result with its encryption removed, for checking what the tool did.
 */
export async function expectLockedLike(bytes: Buffer, inputFile: string, password: string): Promise<Buffer> {
  const input = await readFile(inputFile);
  // Still encrypted.
  expect(bytes.toString('latin1'), 'the download is still encrypted').toContain('/Encrypt');
  // The same password opens it (with pdf.js, not the app), and a wrong one does not.
  const opened = await openWithPdfJs(bytes, password || undefined);
  expect(opened.opened, `pdf.js opens it with the same password: ${JSON.stringify(opened)}`).toBe(true);
  if (password) {
    const wrong = await openWithPdfJs(bytes, 'not-the-password');
    expect(wrong.opened, 'a wrong password does not open it').toBe(false);
    const none = await openWithPdfJs(bytes);
    expect(none.opened, 'no password does not open it').toBe(false);
  }
  // The same restrictions: the /P integer is identical.
  const before = readRawPermissionFlags(input);
  const after = readRawPermissionFlags(bytes);
  expect(before, 'the input has /P').not.toBeNull();
  expect(after, 'the result has the same /P').toBe(before);
  return decryptPdf(bytes, password);
}
