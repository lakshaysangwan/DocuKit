import { test, expect, type Page } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { uploadFiles } from '../helpers/harness';
import { drawBox } from '../helpers/black-out-image';
import { openRedact, drawMark } from '../helpers/redact-pdf';
import { openSign } from '../helpers/sign';
import { openEdit } from '../helpers/edit-pdf';
import { openOrganize } from '../helpers/organize-pages';

/**
 * A finger must be able to scroll the page from anywhere in the workspace.
 *
 * Runs in the `mobile` project only (Chromium, touch). Swipes are real touch
 * events sent through the DevTools protocol, so the browser decides whether they
 * scroll (CSS `touch-action`, `overscroll-behavior`), as it does for a visitor.
 */

async function swipe(page: Page, x: number, y: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 10 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
  await cdp.detach();
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Swipe up (the page moves down) from the centre of `testid`, and return how far the page moved. */
async function swipeOn(page: Page, locator: ReturnType<Page['getByTestId']>) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  const box = (await locator.boundingBox())!;
  const view = page.viewportSize()!;
  const x = box.x + box.width / 2;
  // A point of the element that is on screen, a little above the middle of the view.
  const top = Math.max(box.y, 80);
  const bottom = Math.min(box.y + box.height, view.height - 100);
  const y = top + (bottom - top) / 2;
  const before = await scrollY(page);
  await swipe(page, x, y, -120);
  return (await scrollY(page)) - before;
}

async function expectStageBelowHeader(page: Page) {
  const header = (await page.locator('header').first().boundingBox())!;
  const stage = (await page.getByTestId('ws-stage').boundingBox())!;
  expect(stage.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
}

async function openBlackOutPhoto(page: Page) {
  await page.goto('/black-out-image/');
  await uploadFiles(page, FIXTURE.jpg);
  await expect(page.getByTestId('overlay-layer')).toBeVisible({ timeout: 30_000 });
}

const TOOLS: { name: string; open: (page: Page) => Promise<void>; layer?: boolean; grid?: boolean }[] = [
  { name: 'Black Out Image', open: openBlackOutPhoto, layer: true },
  { name: 'Redact PDF', open: (page) => openRedact(page, FIXTURE.pdf3page), layer: true },
  { name: 'Sign PDF', open: (page) => openSign(page, FIXTURE.pdf3page) },
  { name: 'Edit PDF', open: (page) => openEdit(page, FIXTURE.pdf3page) },
  { name: 'Rearrange PDF pages (page grid)', open: (page) => openOrganize(page, FIXTURE.pdf3page, 3), grid: true },
];

for (const tool of TOOLS) {
  test.describe(`${tool.name} on a phone`, () => {
    test('after load the stage is fully below the sticky header', async ({ page }) => {
      await tool.open(page);
      await page.waitForTimeout(500);
      await expectStageBelowHeader(page);
    });

    test('a swipe on the stage scrolls the page', async ({ page }) => {
      await tool.open(page);
      const target = tool.layer ? page.getByTestId('overlay-layer') : page.getByTestId('ws-stage');
      let moved = await swipeOn(page, target);
      // A page grid that is taller than its box scrolls inside itself first; once it
      // is at its end the next swipe must carry on to the page (no overscroll trap).
      for (let i = 0; tool.grid && moved <= 20 && i < 6; i++) {
        const box = (await target.boundingBox())!;
        await swipe(page, box.x + box.width / 2, Math.min(box.y + box.height, 600) - 120, -150);
        moved = await scrollY(page);
      }
      expect(moved).toBeGreaterThan(20);
    });

    test('a swipe on the options scrolls the page', async ({ page }) => {
      await tool.open(page);
      const toggle = page.getByTestId('options-toggle');
      if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.tap();
      await expect(page.getByTestId('ws-controls')).toBeVisible();
      await page.waitForTimeout(400);
      // Opening the panel leaves the document on screen above it (a quarter of the screen at least).
      const stage = (await page.getByTestId('ws-stage').boundingBox())!;
      const shown = Math.min(stage.y + stage.height, page.viewportSize()!.height) - Math.max(stage.y, 0);
      expect(shown).toBeGreaterThanOrEqual(page.viewportSize()!.height * 0.25);
      // Scroll so the options fill the view, then swipe on them.
      await page.getByTestId('ws-controls').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
      const box = (await page.getByTestId('ws-controls').boundingBox())!;
      const view = page.viewportSize()!;
      const y = Math.min(Math.max(box.y + 40, 120), view.height - 160);
      const before = await scrollY(page);
      await swipe(page, box.x + box.width / 2, y, -100);
      expect(Math.abs((await scrollY(page)) - before)).toBeGreaterThan(20);
    });
  });
}

test.describe('drawing on a phone is an explicit choice', () => {
  test('Black Out Image: a swipe scrolls until Draw boxes is chosen, then a drag draws a box', async ({ page }) => {
    await openBlackOutPhoto(page);
    await expect(page.getByTestId('draw-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('overlay-layer')).not.toHaveAttribute('data-draw', 'on');
    await expect(page.getByTestId('step-prompt')).toContainText('Tap Draw boxes');
    const touchAction = () => page.getByTestId('overlay-layer').evaluate((el) => getComputedStyle(el).touchAction);
    expect(await touchAction()).not.toBe('none');
    await expect(page.getByTestId('overlay-item')).toHaveCount(0);
    await page.getByTestId('draw-toggle').tap();
    await expect(page.getByTestId('overlay-layer')).toHaveAttribute('data-draw', 'on');
    expect(await touchAction()).toBe('none');
    await expect(page.getByTestId('step-prompt')).toContainText('Drag a finger');
    await expect(page.getByTestId('stage-status')).toContainText('0 boxes drawn');
    await drawBox(page, { x: 0.1, y: 0.1, width: 0.5, height: 0.3 }, 'touch');
    await expect(page.getByTestId('overlay-item')).toHaveCount(1);
    await expect(page.getByTestId('stage-status')).toContainText('1 box drawn');
  });

  test('Redact PDF: a mark is drawn only after Draw marks is chosen', async ({ page }) => {
    await openRedact(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('overlay-layer')).not.toHaveAttribute('data-draw', 'on');
    await expect(page.getByTestId('step-prompt')).toContainText('Tap Draw marks');
    await page.getByTestId('draw-toggle').tap();
    await expect(page.getByTestId('overlay-layer')).toHaveAttribute('data-draw', 'on');
    await drawMark(page, { x: 0.06, y: 0.07, width: 0.6, height: 0.06 }, 'touch');
    await expect(page.getByTestId('overlay-item')).toHaveCount(1);
  });
});
