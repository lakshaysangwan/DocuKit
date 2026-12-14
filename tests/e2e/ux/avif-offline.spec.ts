import { test, expect } from '@playwright/test';
import { openConvertBuffer, openOptions, transparentPng } from '../helpers/convert-image';
import { openCompressImage, openOptions as openCompressOptions } from '../helpers/compress-image';
import { FIXTURE } from '../fixtures/generate';

/**
 * WebKit's service worker does not answer the AVIF encoder's helper-thread script,
 * so with no network AVIF output cannot work there. The choice is switched off, with
 * the reason beside it. Other engines keep it.
 */
test.describe('AVIF output while offline', () => {
  test('Convert Image: AVIF is off with a reason on WebKit, and still offered elsewhere', async ({ page, context, browserName }) => {
    await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
    await openOptions(page);
    const avif = page.getByTestId('format-avif');
    await expect(avif).toBeEnabled();
    await expect(page.getByTestId('avif-offline-reason')).toHaveCount(0);
    await context.setOffline(true);
    if (browserName === 'webkit') {
      await expect(avif).toBeDisabled();
      await expect(page.getByTestId('avif-offline-reason')).toContainText('AVIF cannot be made while you are offline');
      await expect(page.getByTestId('format-webp')).toBeEnabled();
      await context.setOffline(false);
      await expect(avif).toBeEnabled();
      await expect(page.getByTestId('avif-offline-reason')).toHaveCount(0);
    } else {
      await expect(avif).toBeEnabled();
      await expect(page.getByTestId('avif-offline-reason')).toHaveCount(0);
    }
  });

  test('Compress Image: AVIF is off with a reason on WebKit', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'webkit', 'only WebKit cannot make AVIF offline');
    await openCompressImage(page, FIXTURE.jpg);
    await openCompressOptions(page);
    await context.setOffline(true);
    await expect(page.getByTestId('format-avif')).toBeDisabled();
    await expect(page.getByTestId('avif-offline-reason')).toBeVisible();
  });
});
