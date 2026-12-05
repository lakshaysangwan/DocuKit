import { test, expect } from '@playwright/test';

test('homepage JSON-LD names the brand as WebSite and Organization', async ({ page }) => {
  await page.goto('/');
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const data = blocks.map((b) => JSON.parse(b));
  const site = data.find((d) => d['@type'] === 'WebSite');
  const org = data.find((d) => d['@type'] === 'Organization');
  expect(site).toMatchObject({ name: 'Docukit', url: 'https://docukit.uk/' });
  expect(site.alternateName).toContain('DocuKit');
  expect(org).toMatchObject({ name: 'Docukit', url: 'https://docukit.uk/' });
  expect(org.logo).toMatch(/^https:\/\/docukit\.uk\/icons\/app-512\.png$/);
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', 'Docukit');
  await expect(page).toHaveTitle(/^Docukit/);
});

test('homepage title and h1 area name the brand and what it is', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Docukit — private PDF and image tools in your browser');
  await expect(page.getByTestId('brand-line')).toHaveText('Docukit — private PDF and image tools');
});

test('every page emits exactly one Organization and one WebSite block with sameAs', async ({ page }) => {
  for (const path of ['/', '/split-pdf/', '/guides/permanently-redact-pdf/']) {
    await page.goto(path);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const data = blocks.map((b) => JSON.parse(b));
    expect(data.filter((d) => d['@type'] === 'Organization'), path).toHaveLength(1);
    expect(data.filter((d) => d['@type'] === 'WebSite'), path).toHaveLength(1);
    const org = data.find((d) => d['@type'] === 'Organization');
    expect(org.sameAs).toContain('https://github.com/lakshaysangwan/DocuKit');
  }
});
