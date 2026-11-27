import { type Page, expect } from '@playwright/test';
import { expectDownload, expectImageRendered, uploadBuffer, uploadFiles } from './harness';
import { openOptions } from './compress-image';

export { openOptions };

/**
 * Helpers for Remove Photo Location's workspace. What they check is files: the
 * bytes that download, parsed here in Node, and the pixels they decode to in the
 * browser.
 */

/** Open the tool with photos and wait until the (first) photo is drawn and read. */
export async function openRemoveLocation(page: Page, files: string | string[]) {
  await page.goto('/remove-photo-location');
  await uploadFiles(page, files);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expectImageRendered(page.getByTestId('compare-before'), 45_000);
  await expect(page.getByTestId('stage-status')).not.toContainText('Reading');
}

/** Open the tool with an in-memory file; the workspace opens, whether or not the file can be read. */
export async function openRemoveLocationBuffer(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto('/remove-photo-location');
  await uploadBuffer(page, file);
  await expect(page.getByTestId('workspace')).toBeVisible();
}

/** Press the action, wait for the download in its place, and download the single file. */
export async function cleanAndDownload(page: Page) {
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
  return expectDownload(page, () => page.getByTestId('download-button').click());
}

/** The pixels of an encoded image as the browser shows it (orientation applied): its size and a hash of every pixel. */
export async function pixelHash(page: Page, bytes: Buffer): Promise<{ width: number; height: number; hash: string }> {
  return page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const bitmap = await createImageBitmap(new Blob([arr]));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
    return { width: bitmap.width, height: bitmap.height, hash };
  }, bytes.toString('base64'));
}

/** Text that only a photo's metadata holds in the fixtures: none of it may survive. */
export const METADATA_MARKERS = [
  'Exif',
  'Apple',
  'iPhone',
  'Jane Q. Example',
  'SN-4471-8890',
  'xpacket',
  'GPSLatitude',
  'Eiffel',
  'Photoshop',
  'Lightroom',
  'Fixture Editor',
];

export function expectNoMarkers(bytes: Buffer, allow: string[] = []) {
  for (const marker of METADATA_MARKERS.filter((m) => !allow.includes(m))) {
    expect(bytes.includes(Buffer.from(marker, 'latin1')), `"${marker}" must not be in the clean file`).toBe(false);
  }
}
