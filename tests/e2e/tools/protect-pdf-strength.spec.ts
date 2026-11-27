import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { addSingleFileAndWait } from '../helpers/harness';

/**
 * Protect PDF's password strength meter. It is a plain rule of thumb, not a
 * guess at how long a password would take to crack: one point each for 8+
 * characters, 12+ characters, upper and lower case together, a digit and a
 * symbol, shown as Very Weak / Weak / Fair / Good / Strong. These tests pin
 * what the bar and its word do for a weak and a strong password.
 */

const CASES: { password: string; label: string; width: number }[] = [
  { password: 'abc', label: 'Very Weak', width: 0 },
  { password: 'abcdefgh', label: 'Weak', width: 25 },
  { password: 'Abcdefgh', label: 'Fair', width: 50 },
  { password: 'Abcdefg1', label: 'Good', width: 75 },
  { password: 'Abcdefg1!xyz-Long', label: 'Strong', width: 100 },
];

test('the strength meter follows the password: weak stays low, strong fills the bar', async ({ page }) => {
  await page.goto('/protect-pdf');
  await addSingleFileAndWait(page, FIXTURE.pdf1page);

  const input = page.getByTestId('password');
  await expect(page.getByTestId('strength-label')).toHaveCount(0);

  for (const c of CASES) {
    await input.fill(c.password);
    await expect(page.getByTestId('strength-label')).toHaveText(c.label);
    const bar = page.getByTestId('strength-bar');
    // The bar width is a CSS transition; wait for it to settle on the target.
    await expect.poll(
      () => bar.evaluate((el) => Math.round((el.getBoundingClientRect().width / (el.parentElement as HTMLElement).getBoundingClientRect().width) * 100)),
    ).toBe(c.width);
  }

  // Emptying the field removes the meter.
  await input.fill('');
  await expect(page.getByTestId('strength-label')).toHaveCount(0);
});
