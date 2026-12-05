import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { continueTo, imagesToPdfResult } from '../helpers/handoff';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function seriousViolations(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} (${v.nodes[0]?.target.join(' ')})`);
}

test.describe('axe: Continue with this file', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`result screen with the Next? row, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await imagesToPdfResult(page);
      await expect(page.getByTestId('continue-row')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('continue-more').click();
      expect(await seriousViolations(page)).toEqual([]);
    });

    test(`confirmation card, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await imagesToPdfResult(page);
      await continueTo(page, 'merge-pdf');
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});
