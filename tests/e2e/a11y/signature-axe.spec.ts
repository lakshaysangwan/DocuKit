import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIXTURE } from '../fixtures/generate';
import { uploadFiles } from '../helpers/harness';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.describe('axe: digital signature warning', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`signed PDF note, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/compress-pdf/');
      await uploadFiles(page, FIXTURE.pdfSigned);
      await expect(page.getByTestId('signature-warning')).toBeVisible({ timeout: 20_000 });
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const bad = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.help} (${v.nodes[0]?.target.join(' ')})`);
      expect(bad).toEqual([]);
    });
  }
});
