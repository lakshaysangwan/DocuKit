import { expect, type Page } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { expectDownload, assertPdf, uploadFiles } from './harness';

/**
 * Helpers for "Continue with this file": what the page has stored, and the
 * shortest way to a result screen with a "Next?" row.
 */

/** How many records the hand-off store holds, read from the page. -1: no store at all. */
export async function storedRecords(page: Page): Promise<{ meta: number; chunks: number }> {
  return page.evaluate(
    () =>
      new Promise<{ meta: number; chunks: number }>((resolve) => {
        const open = indexedDB.open('docukit-handoff');
        open.onupgradeneeded = () => {
          // No database yet: do not leave an empty one behind.
          open.transaction!.abort();
        };
        open.onerror = () => resolve({ meta: -1, chunks: -1 });
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['meta', 'chunks'], 'readonly');
          const meta = tx.objectStore('meta').count();
          const chunks = tx.objectStore('chunks').count();
          tx.oncomplete = () => {
            db.close();
            resolve({ meta: meta.result, chunks: chunks.result });
          };
        };
      }),
  );
}

/** Image to PDF with the two fixture pictures, run to the result screen. */
export async function imagesToPdfResult(page: Page) {
  await page.goto('/image-to-pdf/');
  await uploadFiles(page, [FIXTURE.jpg, FIXTURE.png]);
  await expect(page.getByTestId('file-info')).toContainText('2 images');
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
}

/** The "Next?" chip that leads to a tool (opens "More" first if it is in there). */
export async function chipFor(page: Page, slug: string) {
  const chip = page.locator(`[data-testid="continue-chip"][data-tool="${slug}"]`);
  if ((await chip.count()) === 0) await page.getByTestId('continue-more').click();
  return chip;
}

/** Click a "Next?" chip and wait for the next tool to show the question about the file. */
export async function continueTo(page: Page, slug: string) {
  await expect(page.getByTestId('continue-row')).toBeVisible({ timeout: 15_000 });
  const chip = await chipFor(page, slug);
  await chip.click();
  await expect(page).toHaveURL(new RegExp(`/${slug}/#handoff=`));
  await expect(page.getByTestId('handoff-card')).toBeVisible({ timeout: 15_000 });
}

/** Say yes to the card and wait for the workspace. */
export async function useCarried(page: Page) {
  await page.getByTestId('handoff-use').click();
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
}

/** Download what is on the result screen. */
export async function downloadResult(page: Page) {
  const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-button').click(), { timeout: 90_000 });
  assertPdf(bytes);
  return { bytes, name };
}
