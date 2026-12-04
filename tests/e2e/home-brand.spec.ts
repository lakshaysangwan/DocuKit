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
