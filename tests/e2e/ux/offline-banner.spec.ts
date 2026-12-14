import { test, expect } from '@playwright/test';
import { openConvertBuffer, pickFormat, transparentPng } from '../helpers/convert-image';

test.describe('Offline banner and plain offline errors', () => {
  test('View-Once shows an amber banner once, then "Back online."', async ({ page, context }) => {
    await page.goto('/view-once-image/');
    await expect(page.getByTestId('offline-banner-region')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('offline-banner')).toHaveCount(0);
    await context.setOffline(true);
    const banner = page.getByTestId('offline-banner');
    await expect(banner).toHaveCount(1);
    await expect(banner).toHaveAttribute('data-tone', 'amber');
    await expect(banner).toContainText('needs the internet');
    // One message, not three: the prompt and the button hint do not repeat it.
    await expect(page.getByText(/You are offline\. /)).toHaveCount(1);
    await context.setOffline(false);
    await expect(banner).toHaveText('Back online.');
    await expect(banner).toHaveCount(0, { timeout: 8000 });
  });

  test('a recipient page says opening needs the internet', async ({ page, context }) => {
    await page.goto('/view/');
    await expect(page.getByTestId('offline-banner-region')).toHaveAttribute('data-ready', 'true');
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toContainText('Opening this link needs the internet');
  });

  const RAW = /dynamically imported module|Worker error|Importing a module/i;
  const PLAIN = 'has not been downloaded yet';

  test('a preview that needs an undownloaded part says so once, in plain words', async ({ page, context, browserName }) => {
    // Whether a part is already loaded when the network drops differs by engine; Chromium is the one that fetches it late.
    test.skip(browserName !== 'chromium', 'part-loading differs by engine');
    await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
    await pickFormat(page, 'avif');
    await context.setOffline(true);
    await page.getByTestId('preview-convert').click();
    await expect(page.getByText(PLAIN)).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('body')).not.toContainText(RAW);
  });

  test('a conversion that needs an undownloaded part says so once, in plain words', async ({ page, context, browserName }) => {
    // Whether a part is already loaded when the network drops differs by engine; Chromium is the one that fetches it late.
    test.skip(browserName !== 'chromium', 'part-loading differs by engine');
    await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
    await pickFormat(page, 'avif');
    await context.setOffline(true);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('step-prompt')).toContainText(PLAIN, { timeout: 30_000 });
    await expect(page.getByText(PLAIN)).toHaveCount(1);
    await expect(page.locator('body')).not.toContainText(RAW);
  });
});
