import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { openSign } from '../helpers/sign';

/**
 * A touch tablet opens a document at "Fit width", not "Fit page": a whole page in
 * a portrait stage is about 40% and unreadable, and pinching zooms the browser.
 * A phone keeps "Fit page". (The 768 px stacked-layout breakpoint is unchanged.)
 */
test('a tablet opens the document at Fit width', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openSign(page, FIXTURE.pdf3page);
  await expect(page.getByTestId('zoom-width')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('zoom-fit')).toHaveAttribute('aria-pressed', 'false');
});

test('a phone opens the document at Fit page', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 727 });
  await openSign(page, FIXTURE.pdf3page);
  await expect(page.getByTestId('zoom-fit')).toHaveAttribute('aria-pressed', 'true');
});
