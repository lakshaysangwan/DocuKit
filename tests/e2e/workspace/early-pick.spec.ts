import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';

/**
 * A file picked before the page's scripts have loaded is not lost.
 *
 * The file input is in the static HTML, so a visitor on a slow line can pick a
 * file before React has attached its handlers. The island must use that file
 * once it is live. Runs on the desktop engines and on the phone project.
 */
const TOOLS = [
  { url: '/compress-pdf', file: FIXTURE.pdf3page },
  { url: '/merge-pdf', file: FIXTURE.pdf3page },
];

for (const tool of TOOLS) {
  test(`a file picked before ${tool.url} has loaded is used once it has`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    // Hold every script of the island back until the file is picked.
    await page.route('**/_astro/**/*.js', async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto(tool.url, { waitUntil: 'commit' });
    const input = page.locator('input[type="file"]').first();
    await input.waitFor({ state: 'attached' });
    await expect(page.locator('[data-testid="dropzone"][data-hydrated="true"]')).toHaveCount(0);
    await input.setInputFiles(tool.file);
    release();
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 30_000 });
  });
}
