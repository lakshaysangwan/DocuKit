/*
 * Docukit service worker — makes a tool keep working with the network off after
 * one visit. Written to be small and safe:
 *   - one cache per build (VERSION is a hash of the whole build), old ones are
 *     deleted on activate, so a deploy can never leave stale files behind;
 *   - pages: network first, the cached copy only when the network fails;
 *   - everything else on this origin (hashed bundles, WASM, pdf.js assets, fonts):
 *     cache first, which is safe because the cache itself is versioned per build;
 *   - never touches /api/, /view/<id> links, non-GET requests or other origins.
 * The three placeholders below are filled in by scripts/offline/offline-worker.mjs.
 */
const VERSION = '__VERSION__';
const CACHE = 'docukit-' + VERSION;
const ASSETS = __ASSETS__; // every file a page needs, by index
const PAGES = __PAGES__; // "/merge-pdf/" -> [asset indexes]

const OFFLINE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline - Docukit</title><style>body{font:16px system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center;color:#111}main{max-width:28rem}a{color:#4f46e5}</style></head><body><main><h1>You are offline</h1><p>This page has not been opened on this device yet, so it is not saved for offline use. Reconnect and open it once; after that it works without a connection.</p><p><a href="/">Back to Docukit</a></p></main></body></html>';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('docukit-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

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
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)));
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

async function handleAsset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response)) await cache.put(request.url.split('?')[0], response.clone());
  return response;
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
  event.respondWith(handleAsset(request));
});

/* Warming: once a page is open, keep everything its tool needs. */

const warming = new Map();

async function warm(path) {
  const key = path.endsWith('/') ? path : path + '/';
  const wanted = PAGES[key];
  if (!wanted) return;
  const cache = await caches.open(CACHE);
  if (!(await cache.match(key))) {
    const res = await fetch(key).catch(() => null);
    if (storable(res)) await cache.put(key, res);
  }
  const queue = wanted.map((i) => ASSETS[i]);
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (await cache.match(url)) continue;
      try {
        const res = await fetch(url);
        if (storable(res)) await cache.put(url, res);
      } catch {
        // offline or a transient failure: the next visit tries again
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'warm' || typeof data.path !== 'string') return;
  if (!warming.has(data.path)) {
    warming.set(
      data.path,
      warm(data.path).finally(() => warming.delete(data.path)),
    );
  }
  event.waitUntil(warming.get(data.path));
});
