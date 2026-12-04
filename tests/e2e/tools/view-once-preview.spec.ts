import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { routeNotePages, routeViewPages, stubViewOnceApi } from '../helpers/view-once';

/**
 * What a chat app's link preview sees for a pasted /view/<id> or /note/<id>
 * link: one neutral card that says nothing about the content, is not indexed,
 * and costs no view (no /api/ call is made by loading the page). The Pages
 * Function that serves these paths is unit-tested in functions/view.
 */
for (const kind of ['view', 'note'] as const) {
  test(`/${kind}/<id> shows a neutral preview card and fetches nothing from the API`, async ({ page, baseURL }) => {
    const api = await stubViewOnceApi(page.context());
    await (kind === 'view' ? routeViewPages : routeNotePages)(page.context(), baseURL!);
    const apiCalls: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/')) apiCalls.push(r.url());
    });
    await page.goto(`/${kind}/${randomUUID()}`);
    await expect(page.getByTestId('view-once-ready')).toBeVisible();

    const meta = (sel: string) => page.locator(sel).getAttribute('content');
    await expect(page).toHaveTitle('A private link — Docukit');
    expect(await meta('meta[name="description"]')).toBe('Opens once. Encrypted in your browser.');
    expect(await meta('meta[property="og:title"]')).toBe('A private link — Docukit');
    expect(await meta('meta[property="og:description"]')).toBe('Opens once. Encrypted in your browser.');
    expect(await meta('meta[property="og:image"]')).toMatch(/\/og\/private-link\.png$/);
    expect(await meta('meta[name="twitter:title"]')).toBe('A private link — Docukit');
    expect(await meta('meta[name="twitter:image"]')).toMatch(/\/og\/private-link\.png$/);
    expect(await meta('meta[name="robots"]')).toContain('noindex');

    expect(apiCalls).toEqual([]);
    expect(api.seen).toEqual([]);
  });
}
