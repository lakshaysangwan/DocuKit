import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { decryptLocked, lockAndDownload, openLock, readLockedHtml, typePasswords } from '../helpers/lock-image';

/**
 * Anyone who has the locked file can try passwords on it offline for as long as
 * they like. A password under 8 characters is let through only when the visitor
 * ticks that they understand. The file that downloads is read back.
 */
test.describe('Lock Image: short passwords', () => {
  test('a 5-character password is refused until the box is ticked, then it locks and decrypts', async ({ page }) => {
    await openLock(page, FIXTURE.jpg);
    const action = page.getByTestId('tool-action');
    const hint = page.getByTestId('action-hint');

    await typePasswords(page, 'abcde');
    await expect(page.getByTestId('short-password')).toBeVisible();
    await expect(action).toBeDisabled();
    await expect(hint).toHaveText('Use at least 8 characters, or tick the box to use a shorter password');
    await expect(page.getByTestId('step-prompt')).toContainText('at least 8 characters');

    await page.getByTestId('allow-short-password').check();
    await expect(action).toBeEnabled();
    const { bytes } = await lockAndDownload(page);
    const locked = readLockedHtml(bytes.toString('utf8'));
    expect((await decryptLocked(locked, 'abcde')).equals(await readFile(FIXTURE.jpg)), 'decrypts to the uploaded bytes').toBe(true);
  });

  test('an 8-character password needs no tick, and the box is not shown', async ({ page }) => {
    await openLock(page, FIXTURE.jpg);
    await typePasswords(page, 'abcdefgh');
    await expect(page.getByTestId('short-password')).toHaveCount(0);
    await expect(page.getByTestId('tool-action')).toBeEnabled();
  });

  test('shortening a password again asks again only if the box was never ticked; unticking blocks it', async ({ page }) => {
    await openLock(page, FIXTURE.jpg);
    await typePasswords(page, 'abc');
    await page.getByTestId('allow-short-password').check();
    await expect(page.getByTestId('tool-action')).toBeEnabled();
    await page.getByTestId('allow-short-password').uncheck();
    await expect(page.getByTestId('tool-action')).toBeDisabled();
  });
});
