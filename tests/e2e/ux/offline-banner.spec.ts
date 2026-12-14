import { test, expect } from '@playwright/test';
import { openConvertBuffer, pickFormat, transparentPng } from '../helpers/convert-image';

test.describe('Offline banner and plain offline errors', () => {
  test('View-Once shows an amber banner once, then "Back online."', async ({ page, context }) => {
    await page.goto('/view-once-image/');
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
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toContainText('Opening this link needs the internet');
  });

  test('a part that cannot be fetched shows the plain message, not the import error', async ({ page, context }) => {
    await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: await transparentPng(page) });
    await pickFormat(page, 'avif');
    await context.setOffline(true);
    await page.getByTestId('preview-convert').click();
    const body = page.locator('body');
    await expect(page.getByTestId('step-prompt')).toContainText('has not been downloaded yet', { timeout: 30_000 });
    await expect(body).not.toContainText(/dynamically imported module|Worker error|Importing a module/i);
    await expect(page.getByText('has not been downloaded yet')).toHaveCount(1);
  });
});
