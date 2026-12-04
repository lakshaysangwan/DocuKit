import { test, expect, type Page } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { openSign } from '../helpers/sign';
import { openCompress } from '../helpers/compress-pdf';
import { openMerge } from '../helpers/merge-pdf';
import { openBlackOut, makePicture } from '../helpers/black-out-image';

/**
 * On a touch screen every control of the workspace is at least 44 x 44 px
 * (WCAG 2.5.5, Apple HIG): compare toggle, zoom, pager, undo and redo, the
 * buttons on a page card, "Make changes" and the offline control.
 * Runs in the `mobile` project (Pixel 5, coarse pointer).
 */
const MIN = 44;
/** Not part of the workspace chrome: skip links, and the signature maker's own sub-controls. */
const EXEMPT = /^(Skip to |signature-mode-|Undo stroke|Clear$|use-signature)/;

async function small(page: Page) {
  const found = await page.evaluate((exempt) => {
    const skip = new RegExp(exempt);
    const sel = '[data-testid="workspace"] button, [data-testid="workspace"] a[href], [data-offline-control] button';
    return [...document.querySelectorAll(sel)]
      .map((e) => {
        const r = e.getBoundingClientRect();
        const name = (e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
        return { name, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
      })
      .filter((b) => b.w > 0 && b.h > 0 && !skip.test(b.name));
  }, EXEMPT.source);
  return found.filter((b) => b.w < MIN || b.h < MIN);
}

test('the pointer is coarse on this project', async ({ page }) => {
  await page.goto('/compress-pdf');
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
});

test('Sign PDF: pager, zoom and toolbar are 44 px', async ({ page }) => {
  await openSign(page, FIXTURE.pdf3page);
  expect(await small(page)).toEqual([]);
});

test('Compress PDF: compare toggle, preview button and file bar are 44 px; Make changes too', async ({ page }) => {
  await openCompress(page, FIXTURE.pdf3page);
  expect(await small(page)).toEqual([]);
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('edit-again')).toBeVisible({ timeout: 60_000 });
  expect(await small(page)).toEqual([]);
});

test('Merge PDF: page-card actions and grid buttons are 44 px', async ({ page }) => {
  await openMerge(page, [FIXTURE.pdf3page, FIXTURE.pdf5page], 8);
  expect(await small(page)).toEqual([]);
});

test('Black Out Image: undo and redo are 44 px', async ({ page }) => {
  await page.goto('/black-out-image');
  const { png } = await makePicture(page);
  await openBlackOut(page, { name: 'photo.png', mimeType: 'image/png', buffer: png });
  expect(await small(page)).toEqual([]);
});

test('the offline control is 44 px', async ({ page }) => {
  await page.goto('/compress-pdf');
  const box = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-offline-control]')!;
    root.hidden = false;
    const b = root.querySelector<HTMLElement>('[data-testid="offline-action"]')!;
    b.textContent = 'Make this tool work offline';
    const r = b.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  expect(box.h).toBeGreaterThanOrEqual(MIN);
  expect(box.w).toBeGreaterThanOrEqual(MIN);
});
