import { test, expect, type Page } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { drawBox, makePicture, openBlackOut } from '../helpers/black-out-image';
import { openCompressImage, openOptions } from '../helpers/compress-image';
import { openLock, typePasswords } from '../helpers/lock-image';

/**
 * On a phone: every tap target in the image tools is at least 44 px, the hint
 * under the action may take two lines, and a big phone held on its side keeps the
 * phone layout instead of the desktop one. Runs in the `mobile` project (coarse pointer).
 */
const MIN = 44;

/** Things a finger can press that are smaller than 44 px each way, inside the workspace and the header. */
async function small(page: Page) {
  return page.evaluate((min) => {
    const sel = [
      '[data-testid="workspace"] button',
      '[data-testid="workspace"] a[href]',
      '[data-testid="workspace"] input[type="range"]',
      '[data-testid="workspace"] label:has(input[type="checkbox"])',
      '#mobile-menu-btn',
    ].join(',');
    return [...document.querySelectorAll(sel)]
      .map((e) => {
        const r = e.getBoundingClientRect();
        const name = (e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
        return { name, w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter((b) => b.w > 0 && b.h > 0 && (b.w < min || b.h < min) && !/^Skip to /.test(b.name));
  }, MIN);
}

test('Compress Image: format and mode chips, the slider and the target tick box are 44 px', async ({ page }) => {
  await openCompressImage(page, FIXTURE.jpg);
  await openOptions(page);
  expect(await small(page)).toEqual([]);
  await page.getByRole('button', { name: 'Target size' }).click();
  expect(await small(page)).toEqual([]);
});

test('Lock Image: the tick boxes are 44 px', async ({ page }) => {
  await openLock(page, FIXTURE.jpg);
  await typePasswords(page, 'abc');
  await expect(page.getByTestId('allow-short-password')).toBeVisible();
  expect(await small(page)).toEqual([]);
});

test('the header menu and theme buttons are 44 px', async ({ page }) => {
  await page.goto('/compress-image');
  for (const sel of ['#mobile-menu-btn', 'button[aria-label^="Switch to"]']) {
  const box = await page.locator(sel).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(MIN);
  expect(box!.height).toBeGreaterThanOrEqual(MIN);
  }
});

test('the hint under the action takes two lines, not one cut-off line', async ({ page }) => {
  const { png } = await makePicture(page);
  await openBlackOut(page, { name: 'photo.png', mimeType: 'image/png', buffer: png });
  await drawBox(page, { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, 'touch');
  const hint = page.getByTestId('action-hint');
  await expect(hint).toContainText('will be covered in a new copy');
  const m = await hint.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { height: el.getBoundingClientRect().height, line: parseFloat(cs.lineHeight), clamp: cs.getPropertyValue('-webkit-line-clamp'), scroll: el.scrollHeight };
  });
  expect(m.clamp).toBe('2');
  // Two lines are on screen, and the bar is no taller for it than its box.
  expect(m.height).toBeGreaterThan(m.line * 1.8);
  expect(m.height).toBeLessThanOrEqual(m.line * 2 + 1);
  // The action stays on screen.
  const action = await page.getByTestId('tool-action').boundingBox();
  const viewport = page.viewportSize()!;
  expect(action!.y + action!.height).toBeLessThanOrEqual(viewport.height);
});

test.describe('a big phone on its side', () => {
  test.use({ viewport: { width: 863, height: 360 }, hasTouch: true, isMobile: true });

  test('keeps the phone layout: Options toggle, a closed panel, the action on screen and a document to look at', async ({ page }) => {
    await openCompressImage(page, FIXTURE.jpg);
    await expect(page.getByTestId('options-toggle')).toBeVisible();
    await expect(page.getByTestId('ws-controls')).toBeHidden();
    const action = await page.getByTestId('tool-action').boundingBox();
    expect(action!.y + action!.height, 'the action button is inside the 360 px screen').toBeLessThanOrEqual(360);
    const stage = await page.getByTestId('ws-stage').boundingBox();
    expect(stage!.height).toBeGreaterThan(120);
    await page.getByTestId('options-toggle').click();
    await expect(page.getByTestId('ws-controls')).toBeVisible();
  });
});
