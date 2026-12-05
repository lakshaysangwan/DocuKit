import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { uploadFiles } from '../helpers/harness';
import { openOptions } from '../helpers/redact-pdf';

const SIGNATURE_WARNING = 'This file has a digital signature. Changing it will remove the signature. Sign again as the last step.';

test.describe('Digital signature warning', () => {
  for (const route of ['/compress-pdf/', '/add-page-numbers/', '/remove-pdf-metadata/', '/redact-pdf/']) {
    test(`${route} warns about a signed PDF`, async ({ page }) => {
      await page.goto(route);
      await uploadFiles(page, FIXTURE.pdfSigned);
      await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('signature-warning')).toHaveText(SIGNATURE_WARNING);
    });
  }

  test('an ordinary PDF gets no warning', async ({ page }) => {
    await page.goto('/compress-pdf/');
    await uploadFiles(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('signature-warning')).toHaveCount(0);
  });

  test('Remove Metadata calls the signature a signature, not a filled-in form field', async ({ page }) => {
    await page.goto('/remove-pdf-metadata/');
    await uploadFiles(page, FIXTURE.pdfSigned);
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 20_000 });
    await openOptions(page);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const left = page.locator('[data-testid="left-alone-item"]');
    await expect(left.filter({ hasText: 'digital signature' })).not.toHaveCount(0);
    await expect(page.locator('[data-kind="form-values"]')).toHaveCount(0);
  });
});
