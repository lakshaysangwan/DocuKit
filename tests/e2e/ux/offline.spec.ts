import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { assertImage, countPdfPagesStrict, expectDownload } from '../helpers/harness';
import { convertAndDownload, openConvert, pickFormat } from '../helpers/convert-image';
import { mergeAndDownload, openMerge } from '../helpers/merge-pdf';
import { SITE_CLAIMS } from '../parity/coverage';
import { openCrop, cropAndDownload, setMargins } from '../helpers/crop-pdf';
import { openCompress, compressAndCompare } from '../helpers/compress-pdf';
import { openRedact, drawMark, openOptions as openRedactOptions, redactAndDownload } from '../helpers/redact-pdf';

/**
 * Offline is opt-in per tool: nothing is downloaded for it until the visitor
 * clicks "Make this tool work offline"; after that the tool keeps working with the
 * network gone.
 *
 * "Gone" is real here. Playwright's setOffline does not reliably stop a service
 * worker's own fetches, so the site is reached through a small proxy in this
 * test, and going offline means closing the proxy: every later request is
 * refused by the OS, from the page and from the worker alike. Chromium reports
 * navigator.onLine as true again for a page the worker serves, so pages opened
 * after that are told it is false, as a real offline visitor's browser would.
 */

test.use({ serviceWorkers: 'allow' });

/** The PDF engine, its wasm and the pdf.js files: what a warm-up would pull. */
const HEAVY = /-worker|\.wasm|\/pdfjs\//;

const SITE =process.env.E2E_BASE_URL ?? 'http://localhost:4321';

interface Proxy {
  url: string;
  /** Paths that reached the site through the proxy, in order. */
  seen: string[];
  close: () => Promise<void>;
}

async function startProxy(): Promise<Proxy> {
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

async function visitor(browser: Browser, baseURL: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, serviceWorkers: 'allow', reducedMotion: 'reduce' });
  return { context, page: await context.newPage() };
}

/** Wait until the worker controls the page and has kept every file this page needs. */
async function waitUntilSaved(page: Page, route: string) {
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

const PAGE_ONLY = 'The page loads offline. Creating or opening a link needs a connection.';

const control = (page: Page) => page.getByTestId('offline-action');
const status = (page: Page) => page.getByTestId('offline-status');

/** Click "Make this tool work offline" and wait until it says so and the files are kept. */
async function makeOffline(page: Page, route: string, label = 'Make this tool work offline', saved = 'Works offline.') {
  await expect(control(page)).toContainText(label, { timeout: 30_000 });
  await control(page).click();
  await expect(status(page)).toHaveText(saved, { timeout: 120_000 });
  await waitUntilSaved(page, route);
}

async function goOffline(context: BrowserContext, proxy: Proxy) {
  await proxy.close();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
  });
}

test.describe('Offline — the "Check that nothing is uploaded" step 2 is true', () => {
  const TOOLS_OFFLINE = [
    { route: '/crop-pdf/', run: async (page: Page) => { await openCrop(page, FIXTURE.pdf3page); await setMargins(page, { top: 10 }); return cropAndDownload(page); } },
    {
      route: '/compress-pdf/',
      run: async (page: Page) => {
        await openCompress(page, FIXTURE.pdf3page);
        await compressAndCompare(page);
        return (await expectDownload(page, () => page.getByTestId('download-button').click())).bytes;
      },
    },
    {
      route: '/redact-pdf/',
      run: async (page: Page) => {
        await openRedact(page, FIXTURE.pdf3page);
        await drawMark(page, { x: 0.2, y: 0.06, width: 0.4, height: 0.12 });
        await openRedactOptions(page);
        return redactAndDownload(page);
      },
    },
  ];
  for (const { route, run } of TOOLS_OFFLINE) {
    test(`${route} made offline still runs, with the site unreachable`, async ({ browser }) => {
      const proxy = await startProxy();
      const { context, page } = await visitor(browser, proxy.url);
      try {
        await page.goto(route);
        await makeOffline(page, route);
        await goOffline(context, proxy);
        await page.reload();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const bytes = await run(page);
        expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      } finally {
        await context.close();
        await proxy.close();
      }
    });
  }
});

test.describe('Offline', () => {
  test('Merge PDF made offline still merges, with the site unreachable', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/merge-pdf/');
      await makeOffline(page, '/merge-pdf/');
      await goOffline(context, proxy);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await openMerge(page, [FIXTURE.pdf3page, FIXTURE.pdf5page], 8);
      const bytes = await mergeAndDownload(page);
      expect(await countPdfPagesStrict(bytes)).toBe(8);
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('Convert Image made offline still converts to WebP, with the site unreachable', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/convert-image/');
      await makeOffline(page, '/convert-image/');
      await goOffline(context, proxy);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await openConvert(page, FIXTURE.jpg);
      await pickFormat(page, 'webp');
      const { bytes, name } = await convertAndDownload(page);
      assertImage(bytes, 'webp');
      expect(name).toMatch(/\.webp$/);
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('without clicking, a tool downloads nothing for offline use and does not work offline', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/merge-pdf/');
      await expect(control(page)).toContainText('Make this tool work offline', { timeout: 30_000 });
      await page.waitForTimeout(4000);
      // The size is on the control, and it is a quiet text button.
      await expect(control(page)).toContainText(/≈\d+(\.\d)? MB/);
      await expect(control(page)).not.toContainText(/\bfree\b/i);
      // No warm-up: the PDF engine, its wasm and the pdf.js files are not fetched
      // until the tool is used.
      const heavy = proxy.seen.filter((p) => HEAVY.test(p));
      expect(heavy, 'files fetched with no click').toEqual([]);
      const kept = await page.evaluate(async () => {
        const urls: string[] = [];
        for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) urls.push(new URL(r.url).pathname);
        return urls;
      });
      expect(kept.some((u) => HEAVY.test(u))).toBe(false);
      expect(kept).not.toContain('/merge-pdf/');

      await goOffline(context, proxy);
      await page.goto('/merge-pdf/').catch(() => {});
      await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('the control shows progress, survives a reload, and Remove deletes the files', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/convert-image/');
      await makeOffline(page, '/convert-image/');
      const filesKept = () =>
        page.evaluate(async () => {
          let n = 0;
          for (const key of await caches.keys()) if (key !== 'docukit-pref') n += (await (await caches.open(key)).keys()).length;
          return n;
        });
      const before = await filesKept();
      expect(before).toBeGreaterThan(50);

      // Reload: still "Works offline", with Remove offered.
      await page.reload();
      await expect(status(page)).toHaveText('Works offline.', { timeout: 30_000 });
      await expect(control(page)).toHaveText('Remove');

      await control(page).click();
      await expect(control(page)).toContainText('Make this tool work offline');
      await expect(status(page)).toHaveText('');
      expect(await filesKept()).toBeLessThan(before / 2);
      await page.reload();
      await expect(control(page)).toContainText('Make this tool work offline', { timeout: 30_000 });

      await goOffline(context, proxy);
      await page.goto('/convert-image/').catch(() => {});
      await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('a page never opened says so instead of breaking', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/');
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
      await goOffline(context, proxy);
      await page.goto('/rotate-pdf/').catch(() => {});
      await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Back to Docukit' })).toBeVisible();
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('/api/ is never kept: every call reaches the network, and fails offline', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/view-once-image/');
      await makeOffline(page, '/view-once-image/', 'Make this page load offline', PAGE_ONLY);
      const call = () => page.evaluate(() => fetch('/api/view-once/ping', { cache: 'no-store' }).then((r) => r.json(), () => 'unreachable'));
      expect(await call()).toEqual({ n: 1 });
      expect(await call()).toEqual({ n: 2 });
      expect(proxy.seen.filter((p) => p.startsWith('/api/'))).toHaveLength(2);

      const kept = await page.evaluate(async () => {
        const urls: string[] = [];
        for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) urls.push(new URL(r.url).pathname);
        return urls;
      });
      expect(kept.length).toBeGreaterThan(10);
      expect(kept.filter((p) => p.startsWith('/api/'))).toEqual([]);

      await goOffline(context, proxy);
      expect(await call()).toBe('unreachable');
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('View-Once offline says it needs a connection and cannot make a link', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/view-once-image/');
      await makeOffline(page, '/view-once-image/', 'Make this page load offline', PAGE_ONLY);
      await goOffline(context, proxy);

      await page.reload();
      await expect(page.getByTestId('view-once-offline')).toContainText('You are offline');
      await expect(page.getByTestId('view-once-offline')).toContainText('needs a connection');
      await expect(page.getByTestId('dropzone')).toBeVisible();
      // The control keeps saying only the page is kept.
      await expect(status(page)).toHaveText(PAGE_ONLY, { timeout: 30_000 });
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('One-Time Note offline: the control claims only the page, and creating a link says it needs a connection', async ({ browser }) => {
    const proxy = await startProxy();
    const { context, page } = await visitor(browser, proxy.url);
    try {
      await page.goto('/one-time-note/');
      await makeOffline(page, '/one-time-note/', 'Make this page load offline', PAGE_ONLY);
      await expect(status(page)).not.toHaveText('Works offline.');
      await goOffline(context, proxy);

      await page.reload();
      await expect(page.getByTestId('view-once-offline')).toContainText('You are offline');
      await expect(page.getByTestId('view-once-offline')).toContainText('needs a connection');
      await page.getByTestId('note-input').fill('Door code: 4821');
      await expect(page.getByTestId('step-prompt')).toContainText('needs a connection');
      await expect(page.getByTestId('tool-action')).toBeDisabled();
      await expect(page.getByTestId('tool-action')).toHaveAccessibleDescription(/offline.*needs a connection/);
      await expect(status(page)).toHaveText(PAGE_ONLY);
    } finally {
      await context.close();
      await proxy.close();
    }
  });

  test('the worker and manifest are served for an installable app, and the CSP allows the worker', async ({ request, page }) => {
    const manifest = await (await request.get('/manifest.webmanifest')).json();
    expect(manifest).toMatchObject({ name: 'Docukit', start_url: '/', display: 'standalone' });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const icon of manifest.icons) expect((await request.get(icon.src)).ok(), icon.src).toBe(true);

    const sw = await request.get('/sw.js');
    expect(sw.ok()).toBe(true);
    expect(sw.headers()['cache-control']).toContain('no-cache');
    const csp = (await request.get('/')).headers()['content-security-policy'];
    expect(csp).toMatch(/worker-src[^;]*'self'/);

    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
  });

  test('the privacy page states the offline claim, with its exception', async ({ page }) => {
    expect(Object.values(SITE_CLAIMS)).toContain('ux/offline.spec.ts');
    await page.goto('/privacy/');
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('Working offline is opt-in, tool by tool');
    expect(text).toContain('Make this tool work offline');
    expect(text).toMatch(/[0-9]+ MB/);
    expect(text.toLowerCase().split(' ')).not.toContain('free');
    expect(text).toMatch(/View-Once Image and One-Time Note are the\s+exception/);
    expect(text).toContain('Make this page load offline');
    expect(text).toMatch(/Creating or opening a link needs a\s+connection/);
  });
});
