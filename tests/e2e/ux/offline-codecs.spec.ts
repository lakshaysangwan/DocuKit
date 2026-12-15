import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { assertImage, expectDownload } from '../helpers/harness';
import { chooseFormat, compressImages, openCompressImage } from '../helpers/compress-image';
import { convertAndDownload, openConvertBuffer, pickFormat, transparentPng } from '../helpers/convert-image';
import { goOffline, makeOffline, startProxy, visitor } from '../helpers/offline-proxy';

/**
 * AVIF and HEIC codecs are big and few jobs need them, so "Make this tool work
 * offline" leaves them out. They are kept the first time they are used online.
 */
test.use({ serviceWorkers: 'allow' });

const CODEC_FILE = /avif_|heic-to/;
const NOT_SAVED = "AVIF isn't saved for offline use yet";
const WEBKIT = 'AVIF cannot be made while you are offline';

test.describe('Offline: AVIF and HEIC are saved only when used', () => {
  test('saving Compress Image leaves AVIF and HEIC out, and JPG still works offline', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/compress-image/');
      await makeOffline(page, '/compress-image/');
      expect(proxy.seen.filter((p) => CODEC_FILE.test(p)), 'codec files fetched while saving').toEqual([]);
      await goOffline(context, proxy);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await openCompressImage(page, FIXTURE.jpg);
      await chooseFormat(page, 'jpeg');
      await compressImages(page);
      const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
      assertImage(bytes, 'jpeg');
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('offline, AVIF that was never used is turned off with a plain reason', async ({ browser, browserName }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/convert-image/');
      await makeOffline(page, '/convert-image/');
      await goOffline(context, proxy);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
      await pickFormat(page, 'webp');
      await expect(page.getByTestId('format-avif')).toBeDisabled();
      await expect(page.getByTestId('avif-offline-reason')).toContainText(browserName === 'webkit' ? WEBKIT : NOT_SAVED);
      await expect(page.getByTestId('format-webp')).toBeEnabled();
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('AVIF used once online is kept, and works offline afterwards', async ({ browser, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit cannot make AVIF offline at all (its worker does not answer the encoder helper script)');
    test.setTimeout(240_000);
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/convert-image/');
      await makeOffline(page, '/convert-image/');
      await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
      await pickFormat(page, 'avif');
      const online = await convertAndDownload(page);
      assertImage(online.bytes, 'avif');
      expect(proxy.seen.some((p) => /avif_enc/.test(p)), 'the encoder was fetched on first use').toBe(true);
      await expect
        .poll(() => page.evaluate(async () => (await caches.keys()).length > 0 && (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().some((u) => /avif_enc/.test(u))))
        .toBe(true);

      await goOffline(context, proxy);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
      await pickFormat(page, 'avif');
      await expect(page.getByTestId('format-avif')).toBeEnabled();
      await expect(page.getByTestId('avif-offline-reason')).toHaveCount(0);
      const offline = await convertAndDownload(page);
      assertImage(offline.bytes, 'avif');
    } finally {
      await context.close();
      await proxy.close();
    }
  });
});
