import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Going offline for real, and keeping a tool for offline use, shared by the offline
 * specs. See tests/e2e/ux/offline.spec.ts for why a proxy is used instead of
 * Playwright's setOffline.
 */

const SITE = process.env.E2E_BASE_URL ?? 'http://localhost:4321';

export interface Proxy {
  url: string;
  /** Paths that reached the site through the proxy, in order. */
  seen: string[];
  close: () => Promise<void>;
}

export async function startProxy(): Promise<Proxy> {
  const target = new URL(SITE);
  const sockets = new Set<Socket>();
  const seen: string[] = [];
  const server: Server = createServer((req, res) => {
    seen.push(req.url ?? '');
    // The real site has no /api/ here (static build); answer it ourselves so the
    // test can see exactly when a request reaches the network.
    if (req.url?.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cross-Origin-Resource-Policy': 'same-origin' });
      res.end(JSON.stringify({ n: seen.filter((p) => p.startsWith('/api/')).length }));
      return;
    }
    const upstream = httpRequest(
      { host: target.hostname, port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${port}`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

export async function visitor(browser: Browser, baseURL: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, serviceWorkers: 'allow', reducedMotion: 'reduce' });
  return { context, page: await context.newPage() };
}

/** Wait until the worker controls the page and has kept every file this page needs. */
export async function waitUntilSaved(page: Page, route: string) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect
    .poll(
      () =>
        page.evaluate(async (path) => {
          const src = await (await fetch('/sw.js', { cache: 'no-store' })).text();
          const pick = (name: string) => JSON.parse(new RegExp(`const ${name} = (.*?);(?: //[^\\r\\n]*)?\\r?\\n`).exec(src)![1]);
          const assets: string[] = pick('ASSETS');
          const wanted: number[] = pick('PAGES')[path];
          const keys = await caches.keys();
          const siteKey = keys.find((k) => k.startsWith('docukit-') && k !== 'docukit-pref');
          if (!siteKey) return 'no cache';
          const cache = await caches.open(siteKey);
          if (!(await cache.match(path))) return `page ${path} not kept`;
          for (const i of wanted) if (!(await cache.match(assets[i]))) return `missing ${assets[i]}`;
          return 'saved';
        }, route),
      { timeout: 90_000, intervals: [500, 1000, 2000] },
    )
    .toBe('saved');
}

export const control = (page: Page) => page.getByTestId('offline-action');
export const status = (page: Page) => page.getByTestId('offline-status');

/** Click "Make this tool work offline" and wait until it says so and the files are kept. */
export async function makeOffline(page: Page, route: string, label = 'Make this tool work offline', saved = 'Works offline.') {
  await expect(control(page)).toContainText(label, { timeout: 30_000 });
  await control(page).click();
  await expect(status(page)).toHaveText(saved, { timeout: 120_000 });
  await waitUntilSaved(page, route);
}

export async function goOffline(context: BrowserContext, proxy: Proxy) {
  await proxy.close();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
  });
}

