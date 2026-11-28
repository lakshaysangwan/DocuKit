// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import offlineWorker from './scripts/offline/offline-worker.mjs';
import { viewOnceMockPlugin } from './src/lib/vite-view-once-mock.ts';

// https://astro.build/config
export default defineConfig({
  // Intent only (hover, focus or touch): Cloudflare answers uncached prefetches with 503 and
  // viewport prefetching fetched all ~22 pages on every visit for nothing.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  integrations: [
    react(),
    sitemap({
      // /view/ and /note/ are the one-time recipient pages — it carries <meta name="robots"
      // content="noindex">, so submitting it here is what makes Search Console report
      // it as "Excluded by 'noindex' tag". Keep it crawlable but out of the sitemap.
      filter: (page) => !page.endsWith('/view/') && !page.endsWith('/note/'),
    }),
    // Writes dist/sw.js (offline support) once the build is done.
    offlineWorker(),
  ],
  output: 'static',
  site: 'https://docukit.uk',
  vite: {
    plugins: [tailwindcss(), viewOnceMockPlugin()],
    optimizeDeps: {
      // These ship their own WASM and must not be pre-bundled by esbuild.
      exclude: ['pdfjs-dist', 'mupdf', '@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/avif', 'heic-to', 'heic-to/csp'],
      // Crawl island + worker sources at server boot so heavy deps that are only
      // imported at operation time inside Web Workers (e.g. qpdf-wasm in
      // pdf-worker) are pre-bundled ONCE up front. Otherwise Vite discovers them
      // mid-operation and issues a "504 Outdated Optimize Dep" full-page reload
      // that wipes in-progress state. (Dev-only; production uses Rollup.)
      entries: ['src/**/*.{astro,ts,tsx}'],
    },
    worker: {
      format: 'es',
    },
  },
  server: {
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
      // WebKit refuses to load same-origin *workers* under require-corp unless the
      // response also carries an explicit CORP header, so pdf.js falls back to a
      // broken "fake worker" without it. Harmless on Chromium/Gecko.
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  },
});
