/*
 * Docukit service worker. Nothing is downloaded for offline use unless the
 * visitor asks: each tool page has a "Make this tool work offline" control that
 * sends 'warm' for that page. Written to be small and safe:
 *   - one cache per build (VERSION is a hash of the whole build), old ones are
 *     deleted on activate, so a deploy can never leave stale files behind;
 *   - what the visitor loads anyway (hashed bundles, WASM, pdf.js assets) is kept
 *     as it is fetched, cache first, which is safe because the cache is versioned;
 *   - a page is kept only for a tool the visitor opted in to (the choice lives in
 *     the separate PREF cache); pages are network first, the kept copy only when
 *     the network fails;
 *   - never touches /api/, /view/<id> links, non-GET requests or other origins.
 * The placeholders below are filled in by scripts/offline/offline-worker.mjs.
 */
const VERSION = '__VERSION__';
const CACHE = 'docukit-' + VERSION;
const ASSETS = __ASSETS__; // every file a page needs, by index
const PAGES = __PAGES__; // "/merge-pdf/" -> [asset indexes]
const ALIASES = __ALIASES__; // same bytes, second name -> the name that is kept
const SIZES = __SIZES__; // "/merge-pdf/" -> download size in bytes (Brotli estimate)
const LAZY = __LAZY__; // codec -> its files. Kept on first use online, not saved with a page.
const PREF = 'docukit-pref'; // tools the visitor chose to keep offline; survives deploys

const OFFLINE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline - Docukit</title><style>body{font:16px system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center;color:#111}main{max-width:28rem}a{color:#4f46e5}</style></head><body><main><h1>You are offline</h1><p>This tool is not saved for offline use on this device. Reconnect, then use "Make this tool work offline" at the bottom of the tool page if you want it available without a connection.</p><p><a href="/">Back to Docukit</a></p></main></body></html>';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('docukit-') && key !== CACHE && key !== PREF) await caches.delete(key);
      }
      await self.clients.claim();
      // A new build starts with an empty cache: tools the visitor chose to keep
      // are saved again, because that was their choice.
      for (const route of await optedIn()) await warm(route).catch(() => {});
    })(),
  );
});

const prefKey = (route) => '/__offline__' + route;

async function optedIn() {
  const pref = await caches.open(PREF);
  return (await pref.keys()).map((r) => new URL(r.url).pathname.slice('/__offline__'.length));
}

async function isOptedIn(route) {
  return !!(await (await caches.open(PREF)).match(prefKey(route)));
}

function isPageRequest(request) {
  return (
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    (request.headers.get('accept') || '').includes('text/html')
  );
}

/** "/merge-pdf" and "/merge-pdf/" are the same page. */
function pageKey(url) {
  const path = url.pathname;
  return path.endsWith('/') || path.split('/').pop().includes('.') ? path : path + '/';
}

function storable(response) {
  return !!response && response.status === 200 && response.type === 'basic' && !response.redirected;
}

async function handlePage(event, url) {
  const key = pageKey(url);
  try {
    const response = await fetch(event.request);
    if (storable(response) && Object.prototype.hasOwnProperty.call(PAGES, key)) {
      const copy = response.clone();
      event.waitUntil(
        isOptedIn(key).then((yes) => yes && caches.open(CACHE).then((cache) => cache.put(key, copy))),
      );
    }
    return response;
  } catch (err) {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    if (hit) return hit;
    if (event.request.mode === 'navigate') {
      return new Response(OFFLINE_HTML, {
        status: 503,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      });
    }
    throw err;
  }
}

async function handleAsset(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const path = new URL(request.url).pathname;
  const key = ALIASES[path] || path;
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response)) {
    await cache.put(key, response.clone());
    // The HEIC decoder comes in two copies (page and worker); using one keeps both.
    if (LAZY.heic && LAZY.heic.includes(key)) event.waitUntil(keepAll(LAZY.heic));
  }
  return response;
}

/** Fetch and keep any of these files that are not kept yet. Quiet when offline. */
async function keepAll(urls) {
  const cache = await caches.open(CACHE);
  for (const url of urls) {
    try {
      if (await cache.match(url)) continue;
      const res = await fetch(url);
      if (storable(res)) await cache.put(url, res);
    } catch {
      return;
    }
  }
}

/** Which lazy codecs are kept: AVIF when its encoder is, HEIC when every copy of its decoder is. */
async function codecStatus() {
  const cache = await caches.open(CACHE);
  const kept = async (urls) => {
    for (const url of urls) if (!(await cache.match(url))) return false;
    return urls.length > 0;
  };
  let avif = false;
  for (const url of LAZY.avif || []) if (await cache.match(url)) avif = true;
  return { avif, heic: await kept(LAZY.heic || []) };
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  if (request.headers.has('range')) return;
  if (isPageRequest(request)) {
    // A /view/<id> link is fetched from the server on purpose, every time.
    if (url.pathname.startsWith('/view/') && url.pathname !== '/view/') return;
    event.respondWith(handlePage(event, url));
    return;
  }
  event.respondWith(handleAsset(event));
});

/* Opt-in: the page asks, the worker downloads, reports, and can remove. */

const warming = new Map();
const routeOf = (path) => (path.endsWith('/') ? path : path + '/');

/** The page plus every file its tool needs, as the keys they are kept under. */
function filesOf(route) {
  return [route, ...PAGES[route].map((i) => ASSETS[i])];
}

async function status(route) {
  if (!PAGES[route]) return { supported: false };
  const cache = await caches.open(CACHE);
  const have = [];
  for (const f of filesOf(route)) if (await cache.match(f)) have.push(f);
  const total = filesOf(route).length;
  return {
    supported: true,
    bytes: SIZES[route],
    state: warming.has(route) ? 'working' : have.length === total && (await isOptedIn(route)) ? 'ready' : 'idle',
    done: have.length,
    total,
  };
}

async function warm(route, port) {
  if (!PAGES[route]) return false;
  await (await caches.open(PREF)).put(prefKey(route), new Response('1'));
  const cache = await caches.open(CACHE);
  const queue = filesOf(route);
  const total = queue.length;
  let done = 0;
  let failed = false;
  const report = () => port && port.postMessage({ type: 'progress', done, total });
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url, url === route ? { cache: 'reload' } : undefined);
          if (storable(res)) await cache.put(url, res);
          else failed = true;
        }
      } catch {
        failed = true;
      }
      done++;
      report();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return !failed;
}

async function remove(route) {
  if (!PAGES[route]) return;
  await (await caches.open(PREF)).delete(prefKey(route));
  const cache = await caches.open(CACHE);
  // Files another kept tool still needs stay.
  const keep = new Set();
  for (const other of await optedIn()) if (PAGES[other]) for (const f of filesOf(other)) keep.add(f);
  for (const f of filesOf(route)) if (!keep.has(f)) await cache.delete(f);
}

self.addEventListener('message', (event) => {
  const data = event.data;
  const port = event.ports && event.ports[0];
  if (!data || typeof data.path !== 'string') return;
  const route = routeOf(data.path);
  let job;
  if (data.type === 'codecs') {
    job = codecStatus().then((c) => port && port.postMessage({ type: 'codecs', ...c }));
  } else if (data.type === 'status') {
    job = status(route).then((s) => port && port.postMessage({ type: 'status', ...s }));
  } else if (data.type === 'warm') {
    if (!warming.has(route)) {
      warming.set(route, warm(route, port).finally(() => warming.delete(route)));
    }
    job = warming.get(route).then(
      (ok) => port && port.postMessage({ type: 'done', ok }),
      () => port && port.postMessage({ type: 'done', ok: false }),
    );
  } else if (data.type === 'remove') {
    job = remove(route).then(() => port && port.postMessage({ type: 'removed' }));
  } else return;
  event.waitUntil(job);
});
