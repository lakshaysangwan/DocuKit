import { type Page, expect } from '@playwright/test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { expectDownload, uploadBuffer, uploadFiles } from './harness';
import { openOptions } from './compress-image';

export { openOptions };

/**
 * Helpers for Remove PDF Metadata's workspace. What they check is the file that
 * downloads, read here in Node with pdf-lib and by scanning its bytes.
 */

/** Open the tool with a PDF and wait until it is read (the list of what it carries is shown). */
export async function openRemoveMetadata(page: Page, file: string) {
  await page.goto('/remove-pdf-metadata');
  await uploadFiles(page, file);
  await expect(page.getByTestId('workspace')).toBeVisible();
  // The list lives in the options pane: on a phone that pane starts closed, so there it is read once it is in the page.
  const list = page.getByTestId('found-list');
  await expect(list).toBeAttached({ timeout: 45_000 });
  if (!(await page.getByTestId('options-toggle').isVisible())) await expect(list).toBeVisible();
}

/** Open the tool with an in-memory PDF; the workspace opens whether or not the file can be read. */
export async function openRemoveMetadataBuffer(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto('/remove-pdf-metadata');
  await uploadBuffer(page, file);
  await expect(page.getByTestId('workspace')).toBeVisible();
}

/** Press the action, wait for the download, and download the file. */
export async function cleanAndDownload(page: Page) {
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
  return expectDownload(page, () => page.getByTestId('download-button').click());
}

/** What a PDF's Info dictionary and catalog metadata hold, read independently of the app. */
export async function readMetadata(bytes: Buffer) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const infoRef = doc.context.trailerInfo.Info;
  const info = infoRef ? doc.context.lookup(infoRef) : undefined;
  const entries = info && 'entries' in info ? (info as unknown as { entries(): [{ asString(): string }, unknown][] }).entries() : [];
  return {
    infoKeys: entries.map(([k]) => k.asString()),
    hasInfo: infoRef !== undefined,
    hasCatalogMetadata: doc.catalog.get(PDFName.of('Metadata')) !== undefined,
    pageCount: doc.getPageCount(),
  };
}
