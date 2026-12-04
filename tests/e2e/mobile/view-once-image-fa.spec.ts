import { test, expect } from '@playwright/test';

test('Persian View-Once page has no horizontal scroll on a phone', async ({ page }) => {
  await page.goto('/fa/view-once-image/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
