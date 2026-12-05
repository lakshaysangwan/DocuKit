import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { LANDING_PAGES } from '../../../src/lib/landing-pages';
import { TOOLS } from '../../../src/lib/tools-registry';

/**
 * The "Check that nothing is uploaded" section is opt-in per page, and the pages
 * that compete for the same search say plainly which one fits which visitor.
 */
const PILOT = ['crop-pdf', 'compress-pdf', 'redact-pdf'];
const GITHUB = 'https://github.com/lakshaysangwan/DocuKit';

test.describe('Check that nothing is uploaded', () => {
  for (const slug of PILOT) {
    test(`/${slug}/ shows three checks between the features and the questions`, async ({ page }) => {
      await page.goto(`/${slug}/`);
      const block = page.getByRole('region', { name: 'Check that nothing is uploaded' });
      await expect(block).toBeVisible();
      await expect(block.getByRole('listitem')).toHaveCount(3);
      await expect(block.getByRole('heading', { level: 3 })).toHaveText(['Watch the network', 'Go offline', 'Read the code and the rules']);
      await expect(block.getByRole('link', { name: 'source code is public on GitHub' })).toHaveAttribute('href', GITHUB);
      // Order on the page: Features, then this block, then the questions.
      const order = await page.locator('main h2').allTextContents();
      expect(order.indexOf('Check that nothing is uploaded')).toBe(order.indexOf('Features') + 1);
      expect(order.indexOf('Frequently Asked Questions')).toBe(order.indexOf('Check that nothing is uploaded') + 1);
    });
  }

  test('no other tool or task page has it', async ({ request }) => {
    const others = [...TOOLS, ...LANDING_PAGES].map((p) => p.slug).filter((s) => !PILOT.includes(s));
    for (const slug of others) {
      const html = await (await request.get(`/${slug}/`)).text();
      expect(html, slug).not.toContain('Check that nothing is uploaded');
    }
  });

  test('the security policy the block describes is the one in public/_headers', () => {
    expect(readFileSync('public/_headers', 'utf8')).toContain("connect-src 'self' blob: data:");
  });
});

test.describe('Pages that compete for the same search', () => {
  const PAIRS = [
    { a: '/split-pdf/', b: '/extract-pdf-pages/', aLink: 'Use Extract PDF Pages', bLink: 'Use Split PDF' },
    { a: '/pdf-to-image/', b: '/pdf-to-jpg/', aLink: 'Use PDF to JPG', bLink: 'Use PDF to Image' },
  ];
  for (const { a, b, aLink, bLink } of PAIRS) {
    test(`${a} and ${b} have different titles and link to each other`, async ({ page }) => {
      await page.goto(a);
      const titleA = await page.title();
      await expect(page.getByTestId('cross-link').getByRole('link', { name: aLink })).toHaveAttribute('href', b);
      await page.goto(b);
      const titleB = await page.title();
      await expect(page.getByTestId('cross-link').getByRole('link', { name: bLink })).toHaveAttribute('href', a);
      expect(titleA).not.toBe(titleB);
    });
  }

  test('a preset of a tool does not inherit its sibling link', async ({ page }) => {
    await page.goto('/delete-pdf-pages/');
    await expect(page.getByTestId('cross-link')).toHaveCount(0);
  });
});
