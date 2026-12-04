import { test, expect } from '@playwright/test';
import { stubViewOnceApi } from '../helpers/view-once';

/**
 * Text typed before the island has hydrated must not be lost: the textarea and
 * the password field exist in the static HTML, so a fast typist (or a slow
 * phone) can fill them before React has attached its handlers.
 */
test.describe('typing before the page has finished loading', () => {
  test('One-Time Note keeps and counts text typed before hydration', async ({ page }) => {
    await stubViewOnceApi(page.context());
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/\/_astro\/.*\.js(\?.*)?$/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/one-time-note/', { waitUntil: 'commit' });
    await expect(page.getByTestId('note-input')).toBeVisible();
    const note = page.getByTestId('note-input');
    await note.click();
    await note.pressSequentially('early words', { delay: 5 });
    await page.getByTestId('password').fill('early-secret');
    release();
    await expect(page.getByTestId('text-frame')).toHaveAttribute('data-hydrated', 'true', { timeout: 15_000 });
    await expect(page.getByTestId('password')).toHaveValue('early-secret');
    await expect(note).toHaveValue('early words');
    await expect(page.getByTestId('note-count')).toContainText('11 of 5,000 characters');
    await expect(page.getByTestId('tool-action')).toBeEnabled();
  });
});
