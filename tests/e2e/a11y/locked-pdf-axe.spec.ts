import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIXTURE, LOCKED } from '../fixtures/generate';
import { uploadFiles } from '../helpers/harness';
import { PROMPT } from '../helpers/locked-pdf';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} (${v.nodes[0]?.target.join(' ')})`);
}

test.describe('axe: the inline password question for a locked PDF', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`asking, and after a wrong password, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/split-pdf');
      await uploadFiles(page, FIXTURE.pdfLockedOpen);
      await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
      // The field has a label and a description.
      await expect(page.getByLabel('Password to open it')).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);

      await page.getByLabel('Password to open it').fill('not-the-password-0');
      await page.getByTestId('locked-pdf-open').click();
      await expect(page.getByTestId('locked-pdf-error')).toBeVisible();
      await expect(page.getByLabel('Password to open it')).toBeFocused();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }

  test('the field can be reached and used with the keyboard alone', async ({ page }) => {
    await page.goto('/compress-pdf');
    await uploadFiles(page, FIXTURE.pdfLockedOpen);
    await expect(page.getByTestId(PROMPT)).toBeVisible({ timeout: 20_000 });
    await page.getByLabel('Password to open it').focus();
    await page.keyboard.type(LOCKED.open.user);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(PROMPT)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('workspace')).toBeVisible();
  });
});
