import { test, expect } from '@playwright/test';
import { makeMarkerGif } from '../fixtures/image-fixtures';
import { uploadBuffer } from '../helpers/harness';

/**
 * A file a tool does not take is refused with a message that names what does work
 * (and, for an image, points to Convert Image).
 */
test.describe('Unsupported file message', () => {
  test('Blur or Black Out: a GIF is refused, and the message lists the formats it opens', async ({ page }) => {
    await page.goto('/black-out-image');
    await uploadBuffer(page, { name: 'drawing.gif', mimeType: 'image/gif', buffer: makeMarkerGif() });
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'drawing.gif' });
    await expect(toast).toContainText('is not a supported file type. This tool opens JPEG, PNG, WebP, HEIC, AVIF.');
    await expect(toast.getByRole('button', { name: 'Open Convert Image' })).toBeVisible();
    await expect(page.getByTestId('workspace')).toHaveCount(0);
  });

  test('Merge PDF: a PNG is refused, naming PDF, with no Convert Image link', async ({ page }) => {
    await page.goto('/merge-pdf');
    await uploadBuffer(page, { name: 'photo.png', mimeType: 'image/png', buffer: makeMarkerGif() });
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'photo.png' });
    await expect(toast).toContainText('This tool opens PDF.');
    await expect(toast.getByRole('button', { name: 'Open Convert Image' })).toHaveCount(0);
  });
});
