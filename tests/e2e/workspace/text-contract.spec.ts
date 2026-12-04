import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { stubViewOnceApi } from '../helpers/view-once';
import { TEXT_TOOLS } from './text-tools';

/**
 * The text tool contract: what TextToolFrame guarantees, checked for every tool
 * in text-tools.ts. Text tools are exempt from the file workspace contract
 * (contract.spec.ts) by Lakshay's decision of 2026-12-04 and held to this.
 *
 *   • built on the shared frame, with one prompt;
 *   • a labelled text box, and the action disabled, with a reason, until there is text;
 *   • exactly one filled button, once there is text;
 *   • headings: one h1, then h2 or deeper, never skipping a level;
 *   • the primary action is on screen without scrolling (1366x768 and phones), pinned while the page scrolls;
 *   • the skip links move focus to the options and to the input;
 *   • narrow screens: no sideways scroll, the frame as wide as the page column;
 *   • no serious accessibility violations.
 */
for (const tool of TEXT_TOOLS) {
  test.describe(`${tool.name} (text tool contract)`, () => {
    test('uses the shared frame, a labelled text box, and a disabled action that says why', async ({ page }) => {
      await stubViewOnceApi(page.context());
      await page.goto(tool.path);
      await expect(page.getByTestId('text-frame')).toBeVisible();
      await expect(page.getByTestId('step-prompt')).toHaveCount(1);
      const input = page.getByTestId(tool.inputTestId);
      await expect(input).toBeVisible();
      await expect(input).toHaveAccessibleName(/\S/);
      await expect(page.getByTestId('tool-action')).toBeDisabled();
      await expect(page.getByTestId('tool-action')).toHaveAccessibleDescription(/\S/);
    });

    test('the action is enabled once there is text, with one filled button', async ({ page }) => {
      await tool.enter(page);
      await expect(page.getByTestId('tool-action')).toBeEnabled();
      // Counted by what is painted, as contract.spec.ts does.
      const filled = await page.evaluate(() => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        const fills = ['--color-text-primary', '--color-primary', '--color-success'].map((name) => {
          probe.style.backgroundColor = `var(${name})`;
          return getComputedStyle(probe).backgroundColor;
        });
        probe.remove();
        const root = document.querySelector('[data-testid="text-frame"]')!;
        return [...root.querySelectorAll<HTMLElement>('button, a, [role="button"]')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && fills.includes(getComputedStyle(el).backgroundColor);
          })
          .map((el) => el.getAttribute('data-testid') ?? el.textContent?.trim());
      });
      expect(filled).toEqual(['tool-action']);
    });

    test('the primary action is in view without scrolling, and stays pinned', async ({ page }, info) => {
      if (info.project.name === 'chromium') await page.setViewportSize({ width: 1366, height: 768 });
      await tool.enter(page);
      const vh = () => page.evaluate(() => window.innerHeight);
      const action = page.getByTestId('tool-action');
      await expect(action).toBeInViewport({ ratio: 1 });
      const box = (await action.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(await vh());
      // Scrolling down through the options keeps it pinned on screen.
      await page.evaluate(() => window.scrollBy(0, 300));
      await expect(action).toBeInViewport({ ratio: 1 });
    });

    test('headings start at h2 under the h1 and never skip a level', async ({ page }) => {
      await tool.enter(page);
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6')].map((h) => Number(h.tagName[1])),
      );
      expect(levels.filter((l) => l === 1)).toHaveLength(1);
      let prev = 0;
      for (const l of levels) {
        expect(l, `heading levels ${levels.join(',')}`).toBeLessThanOrEqual(prev + 1);
        prev = l;
      }
    });

    test('skip links jump to the options and to the input', async ({ page }) => {
      await tool.enter(page);
      await page.getByRole('link', { name: 'Skip to options' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('ws-controls')).toBeFocused();
      await page.getByRole('link', { name: 'Skip to input' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('ws-input')).toBeFocused();
    });

    test('no serious accessibility violations', async ({ page }) => {
      await tool.enter(page);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    });

    test('on a phone the frame fits the screen with no sideways scroll', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await tool.enter(page);
      const m = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        frame: document.querySelector('[data-testid="text-frame"]')!.getBoundingClientRect().toJSON(),
        width: window.innerWidth,
      }));
      expect(m.overflowX).toBeLessThanOrEqual(0);
      expect(m.frame.left).toBeGreaterThanOrEqual(0);
      expect(m.frame.right).toBeLessThanOrEqual(m.width);
    });
  });
}
