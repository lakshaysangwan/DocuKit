/**
 * Astro integration: after the build, writes dist/sw.js from sw.template.js.
 *
 * It works out, for every page, the files that page needs to run with no network.
 * It starts from the files the HTML names and follows every file name found inside
 * each script and stylesheet, which covers lazily imported chunks, the worker
 * bundles, .wasm files and fonts. Pages that use pdf.js also get everything under
 * /pdfjs/, because pdf.js picks those files at run time. VERSION is a hash of the
 * whole build, so any change produces a new cache and the old one is deleted.
 *
 * One shared chunk (worker-pool) names all three worker bundles, so following it
 * blindly would hand every page the PDF engine (MuPDF is 10 MB) and every image
 * codec. The worker bundles are therefore left out of the plain walk and added
 * per page, from the tool's registry entry, by `workersFor`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sw.template.js');
const TEXT = /\.(?:html|js|mjs|css)$/;
const WORKER_BUNDLE = /^(pdf|pdfjs|image)-worker[.-]/;
const REFERENCE = /(?:\/[\w./-]+|[\w.-]+)\.(?:js|mjs|css|wasm|woff2|svg|png|ico|json)\b/g;

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push('/' + path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function buildWorker(distDir, workersFor = () => ['pdf', 'pdfjs', 'image']) {
  const files = walk(distDir).filter((f) => f !== '/sw.js');
  const known = new Set(files);
  const byBase = new Map();
  for (const f of files) if (f.startsWith('/_astro/')) byBase.set(path.posix.basename(f), f);
  const pdfjs = files.filter((f) => f.startsWith('/pdfjs/'));

  const hash = createHash('sha256');
  hash.update(readFileSync(TEMPLATE));
  for (const f of [...files].sort()) {
    hash.update(f);
    hash.update(readFileSync(path.join(distDir, f)));
  }

  const memo = new Map();
  const refs = (file) => {
    if (memo.has(file)) return memo.get(file);
    const found = new Set();
    if (TEXT.test(file)) {
      const text = readFileSync(path.join(distDir, file), 'utf8');
      for (const m of text.match(REFERENCE) ?? []) {
        const base = path.posix.basename(m);
        if (WORKER_BUNDLE.test(base)) continue;
        const hit = known.has(m) ? m : byBase.get(base);
        // Share images are for link previews, not for the page itself.
        if (hit && !hit.startsWith('/og')) found.add(hit);
      }
      if (text.includes('/pdfjs/')) for (const f of pdfjs) found.add(f);
    }
    memo.set(file, found);
    return found;
  };

  const assets = [];
  const index = new Map();
  const pages = {};
  for (const html of files.filter((f) => f.endsWith('/index.html'))) {
    const route = html.slice(0, -'index.html'.length);
    if (route.startsWith('/_')) continue;
    const seen = new Set();
    const stack = [html];
    for (const kind of workersFor(route)) {
      for (const f of files) if (f.startsWith('/_astro/') && f.slice(8).startsWith(kind + '-worker') && !seen.has(f)) {
        seen.add(f);
        stack.push(f);
      }
    }
    while (stack.length) {
      for (const next of refs(stack.pop())) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    pages[route] = [...seen].sort().map((f) => {
      if (!index.has(f)) index.set(f, assets.push(f) - 1);
      return index.get(f);
    });
  }

  hash.update(JSON.stringify([assets, pages]));
  const version = hash.digest('hex').slice(0, 12);
  const source = readFileSync(TEMPLATE, 'utf8')
    .replace('__VERSION__', version)
    .replace('__ASSETS__', () => JSON.stringify(assets))
    .replace('__PAGES__', () => JSON.stringify(pages));
  writeFileSync(path.join(distDir, 'sw.js'), source);
  return { version, pages: Object.keys(pages).length, assets: assets.length };
}

export default function offlineWorker() {
  return {
    name: 'docukit-offline-worker',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const { TOOLS } = await import('../../src/lib/tools-registry.ts');
        // landing-pages.ts imports with no file extension, which plain Node cannot
        // load, so its slug -> baseSlug pairs are read from the source instead.
        const landing = readFileSync(new URL('../../src/lib/landing-pages.ts', import.meta.url), 'utf8');
        const baseOf = new Map([...landing.matchAll(/slug: '([^']+)',\s*baseSlug: '([^']+)'/g)].map((m) => [m[1], m[2]]));
        const bySlug = new Map(TOOLS.map((t) => [t.slug, t]));
        const workersFor = (route) => {
          const slug = route.replace(/^\/|\/$/g, '');
          const tool = bySlug.get(baseOf.get(slug) ?? slug);
          if (!tool) return [];
          const kinds = new Set();
          if (tool.category === 'image' || tool.wasmDeps.includes('image-wasm')) kinds.add('image');
          if (tool.category === 'pdf' || tool.wasmDeps.some((d) => d === 'pdf-lib' || d === 'mupdf' || d === 'qpdf')) kinds.add('pdf');
          if (tool.wasmDeps.includes('pdfjs')) kinds.add('pdfjs');
          return [...kinds];
        };
        const r = buildWorker(fileURLToPath(dir), workersFor);
        logger.info(`sw.js ${r.version}: ${r.pages} pages, ${r.assets} files`);
      },
    },
  };
}
