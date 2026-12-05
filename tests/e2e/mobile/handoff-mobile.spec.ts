import { test, expect } from '@playwright/test';
import { continueTo, imagesToPdfResult } from '../helpers/handoff';

/** "Continue with this file" on a phone: the buttons and the question fit and can be tapped. */
test.describe('Continue with this file, on a phone', () => {
  test('the Next? row fits the width and its buttons are tap-sized', async ({ page }) => {
    await imagesToPdfResult(page);
    const row = page.getByTestId('continue-row');
    await expect(row).toBeVisible({ timeout: 15_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0);
    const chips = page.getByTestId('continue-chip');
    await expect(chips).toHaveCount(3);
    for (const chip of await chips.all()) {
      const box = (await chip.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    const more = (await page.getByTestId('continue-more').boundingBox())!;
    expect(more.height).toBeGreaterThanOrEqual(44);
    // Download is still the pinned primary button.
    await expect(page.getByTestId('download-button')).toBeInViewport();
  });

  test('the question about the carried file fits and its buttons are tap-sized', async ({ page }) => {
    await imagesToPdfResult(page);
    await continueTo(page, 'merge-pdf');
    const card = page.getByTestId('handoff-card');
    await expect(card).toBeInViewport();
    for (const id of ['handoff-use', 'handoff-decline', 'handoff-redo']) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.height, id).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, id).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByTestId('handoff-use').click();
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
  });
});
