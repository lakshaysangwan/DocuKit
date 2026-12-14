import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { assertImage, expectDownload } from '../helpers/harness';
import { compressImages, openCompressImage, setTarget } from '../helpers/compress-image';
import { peekImageSize } from '../../../src/lib/image-codec';

/**
 * A normal phone photo cannot be squeezed under 100 KB or 50 KB by quality
 * alone. The two size pages therefore also make the picture smaller in pixels,
 * and say so. Every test reads the file that downloads: its format, its size in
 * bytes and the pixel size in its header.
 */

const download = (page: import('@playwright/test').Page) =>
  expectDownload(page, () => page.getByTestId('download-button').click());

for (const kb of [100, 50]) {
  test(`/compress-image-to-${kb}kb/: a 12 MP photo comes out a JPEG under ${kb} KB, smaller in pixels, and the page says so`, async ({ page }) => {
    test.setTimeout(240_000);
    await openCompressImage(page, FIXTURE.jpgDetailed, `/compress-image-to-${kb}kb/`);
    await expect(page.getByLabel('Target size (KB)')).toHaveValue(String(kb));
    await expect(page.getByTestId('shrink-pixels')).toBeChecked();
    await compressImages(page);
    const { bytes, name } = await download(page);

    assertImage(bytes, 'jpeg');
    expect(name).toBe('photo-detailed-compressed.jpg');
    expect(bytes.byteLength).toBeLessThanOrEqual(kb * 1024);
    // Not squeezed to nothing: most of the budget is used.
    expect(bytes.byteLength).toBeGreaterThan(kb * 1024 * 0.4);
    const size = peekImageSize(new Uint8Array(bytes))!;
    expect(size.width).toBeLessThan(4000);
    expect(size.height).toBeLessThan(3000);
    // Same shape as the original.
    expect(Math.abs(size.width / size.height - 4 / 3)).toBeLessThan(0.01);

    await expect(page.getByTestId('fact-pixels')).toHaveText(
      new RegExp(`^Pixel size made smaller: 4000 × 3000 px → ${size.width} × ${size.height} px, because quality alone could not get it under ${kb} KB[.]$`),
    );
    await expect(page.getByTestId('facts-heading')).toContainText(`pixels reduced to ${size.width} × ${size.height}`);
    await expect(page.getByTestId('fact-target-missed')).toHaveCount(0);
  });
}

test('with "Also make the picture smaller" off, the pixel size is never changed and a missed target is said plainly', async ({ page }) => {
  test.setTimeout(240_000);
  await openCompressImage(page, FIXTURE.jpgDetailed);
  // Even the lowest quality leaves this grainy photo over 20 KB.
  await setTarget(page, 20);
  await page.getByTestId('shrink-pixels').uncheck();
  await compressImages(page);
  const { bytes } = await download(page);
  assertImage(bytes, 'jpeg');
  expect(peekImageSize(new Uint8Array(bytes))).toEqual({ width: 4000, height: 3000 });
  expect(bytes.byteLength).toBeGreaterThan(20 * 1024);
  await expect(page.getByTestId('fact-pixels')).toHaveText('Pixel size: 4000 × 3000 px (unchanged)');
  await expect(page.getByTestId('fact-target-missed')).toContainText('Could not get under 20 KB');
});

test('a photo already small enough keeps its pixels: the size page does not shrink what it need not', async ({ page }) => {
  await openCompressImage(page, FIXTURE.jpg, '/compress-image-to-100kb/');
  await compressImages(page);
  const { bytes } = await download(page);
  assertImage(bytes, 'jpeg');
  expect(bytes.byteLength).toBeLessThanOrEqual(100 * 1024);
  expect(peekImageSize(new Uint8Array(bytes))).toEqual({ width: 1200, height: 800 });
  await expect(page.getByTestId('fact-pixels')).toHaveText('Pixel size: 1200 × 800 px (unchanged)');
});

test.describe('a kept original that still has its location', () => {
  test('says so, and links to Remove Photo Location', async ({ page }) => {
    await openCompressImage(page, FIXTURE.jpgGps);
    // At the top quality the JPEG is not smaller than this one, so the original comes back.
    await page.getByLabel('Quality', { exact: true }).fill('100');
    await compressImages(page);
    const { bytes } = await download(page);
    expect(bytes.equals(await readFile(FIXTURE.jpgGps)), 'the original bytes, unchanged').toBe(true);
    await expect(page.getByTestId('fact-location')).toContainText('still contains the place the photo was taken');
    await expect(page.getByTestId('next-step').filter({ hasText: 'Remove Photo Location' }).getByRole('link')).toHaveAttribute(
      'href',
      '/remove-photo-location/',
    );
  });

  test('says nothing about location when the original has none', async ({ page }) => {
    await openCompressImage(page, FIXTURE.jpg);
    await page.getByLabel('Quality', { exact: true }).fill('100');
    await compressImages(page);
    const { bytes } = await download(page);
    expect(bytes.equals(await readFile(FIXTURE.jpg)), 'the original bytes, unchanged').toBe(true);
    await expect(page.getByTestId('fact-original')).toBeVisible();
    await expect(page.getByTestId('fact-location')).toHaveCount(0);
  });
});
