import { test, expect, type Page } from '@playwright/test';

/**
 * Pages are prefetched on intent (hover or focus), never for every link on load.
 * Cloudflare answers uncached prefetches with 503, so viewport prefetching cost
 * every visitor ~22 failed requests.
 */

function trackPageRequests(page: Page) {
  const seen: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    // Safari's fetch() fallback does not ask for text/html, so any non-navigation GET of a page path counts.
    const html = url.pathname.endsWith('/') && url.origin === new URL(page.url()).origin;
    if (req.method() === 'GET' && html && req.resourceType() !== 'document') seen.push(url.pathname);
  });
  return seen;
}

for (const path of ['/', '/merge-pdf/']) {
  test(`${path} requests no other page until a link is hovered`, async ({ page }) => {
    const seen = trackPageRequests(page);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(500);
    expect(seen, 'pages fetched without any interaction').toEqual([]);
    expect(await page.locator('link[rel=prefetch]').count()).toBe(0);
  });
}

test('hovering a link prefetches that page once', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const seen = trackPageRequests(page);
  const link = page.locator('a[href="/merge-pdf/"]:visible').first();
  await link.scrollIntoViewIfNeeded();
  await link.hover();
  // Chromium and Firefox add a <link rel=prefetch>; Safari falls back to fetch().
  const prefetched = async () => Math.max(seen.length, await page.locator('link[rel=prefetch]').count());
  await expect.poll(prefetched).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await prefetched()).toBe(1);
  expect(seen.every((u) => u === '/merge-pdf/')).toBe(true);
});
