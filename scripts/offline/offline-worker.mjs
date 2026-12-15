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
 *
 * Duplicates: the main-thread and worker builds emit the same wasm (and some
 * chunks) under two names. Files with identical bytes are listed once, under the
 * first name; the worker maps the other name to it (ALIASES), so both URLs are
 * still answered offline but are downloaded and stored once. SIZES is the download
 * size of each page's list, shown on the page's "work offline" control. It is the
 * Brotli size (what the visitor really downloads, since Cloudflare serves Brotli),
 * not the raw bytes.
 *
 * Lazy codecs: the AVIF encoders and decoder (about 8 MB) and the HEIC decoder
 * (about 6 MB: two copies, one from the page build and one from the worker build)
 * are used by few jobs, so they are left out of every page's list unless the
 * page's main job needs them (CODEC_PAGES). The worker keeps a file the first time
 * it is fetched online, so a codec the visitor has used works offline from then on.
 */
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zlib } from 'node:zlib';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sw.template.js');
const TEXT = /\.(?:html|js|mjs|css)$/;
const WORKER_BUNDLE = /^(pdf|pdfjs|image)-worker[.-]/;
const REFERENCE = /(?:\/[\w./-]+|[\w.-]+)\.(?:js|mjs|css|wasm|woff2|svg|png|ico|json)\b/g;

/** Codecs that are not saved with a page, by the file names they are made of. */
export const LAZY_CODECS = {
  avif: /^avif_(?:enc_mt|enc|dec)[.-]/,
  heic: /^heic-to[.-]/,
};

/** The files whose presence in the cache means the codec is ready to use offline. */
const CODEC_PROBES = {
  // The encoder picks one of the two at run time; whichever it used is the one kept.
  avif: /^avif_(?:enc_mt|enc)[.-].*\.wasm$/,
  heic: /^heic-to[.-]/,
};

/** Pages whose main job needs a lazy codec, so it is saved with them. By page slug. */
export const CODEC_PAGES = {
  'heic-to-jpg': ['heic'],
  'iphone-photos-to-pdf': ['heic'],
};

/** The lazy codec a file belongs to, or null. */
export function lazyCodecOf(file) {
  const base = path.posix.basename(file);
  for (const [codec, re] of Object.entries(LAZY_CODECS)) if (re.test(base)) return codec;
  return null;
}

/** Brotli size of a file: an estimate of what is downloaded. Quality 9 is a fair, quick stand-in. */
function brotliSize(data) {
  return brotliCompressSync(data, {
    params: {
      [zlib.BROTLI_PARAM_QUALITY]: 9,
      [zlib.BROTLI_PARAM_LGWIN]: 24,
      [zlib.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  }).length;
}

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push('/' + path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function buildWorker(distDir, workersFor = () => ['pdf', 'pdfjs', 'image'], codecsFor = () => []) {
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

  // Same bytes under two names: the first (sorted) name is the one that is kept.
  const canon = new Map();
  const aliases = {};
  const byContent = new Map();
  for (const f of [...files].sort()) {
    if (f.endsWith('.html') || f.startsWith('/og')) continue;
    const data = readFileSync(path.join(distDir, f));
    if (!data.length) continue;
    const key = createHash('sha256').update(data).digest('hex');
    const first = byContent.get(key);
    if (first === undefined) byContent.set(key, f);
    else {
      canon.set(f, first);
      aliases[f] = first;
    }
  }
  const canonical = (f) => canon.get(f) ?? f;
  const packed = new Map();
  const sizeOf = (f) => {
    if (!packed.has(f)) packed.set(f, brotliSize(readFileSync(path.join(distDir, f))));
    return packed.get(f);
  };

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
        if (hit && !hit.startsWith('/og')) found.add(canonical(hit));
      }
      if (text.includes('/pdfjs/')) for (const f of pdfjs) found.add(f);
    }
    memo.set(file, found);
    return found;
  };

  const assets = [];
  const index = new Map();
  const pages = {};
  const sizes = {};
  for (const html of files.filter((f) => f.endsWith('/index.html'))) {
    const route = html.slice(0, -'index.html'.length);
    if (route.startsWith('/_')) continue;
    const seen = new Set();
    const stack = [html];
    const codecs = new Set(codecsFor(route));
    const wanted = (f) => {
      const codec = lazyCodecOf(f);
      return codec === null || codecs.has(codec);
    };
    for (const kind of workersFor(route)) {
      for (const f of files) if (f.startsWith('/_astro/') && f.slice(8).startsWith(kind + '-worker') && !seen.has(f)) {
        if (!wanted(f)) continue;
        seen.add(canonical(f));
        stack.push(canonical(f));
      }
    }
    while (stack.length) {
      for (const next of refs(stack.pop())) {
        if (!seen.has(next) && wanted(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    sizes[route] = [...seen].reduce((n, f) => n + sizeOf(f), sizeOf(html));
    pages[route] = [...seen].sort().map((f) => {
      if (!index.has(f)) index.set(f, assets.push(f) - 1);
      return index.get(f);
    });
  }

  // The lazy codecs' probe files (kept names), so the worker can say what is saved.
  const lazy = {};
  for (const f of files) {
    const base = path.posix.basename(f);
    for (const [codec, re] of Object.entries(CODEC_PROBES)) {
      if (f.startsWith('/_astro/') && re.test(base)) (lazy[codec] ??= new Set()).add(canonical(f));
    }
  }
  const lazyOut = Object.fromEntries(Object.entries(lazy).map(([k, v]) => [k, [...v].sort()]));

  hash.update(JSON.stringify([assets, pages, aliases, lazyOut]));
  const version = hash.digest('hex').slice(0, 12);
  const source = readFileSync(TEMPLATE, 'utf8')
    .replace('__VERSION__', version)
    .replace('__ASSETS__', () => JSON.stringify(assets))
    .replace('__PAGES__', () => JSON.stringify(pages))
    .replace('__ALIASES__', () => JSON.stringify(aliases))
    .replace('__SIZES__', () => JSON.stringify(sizes))
    .replace('__LAZY__', () => JSON.stringify(lazyOut));
  writeFileSync(path.join(distDir, 'sw.js'), source);
  return { version, pages: Object.keys(pages).length, assets: assets.length, sizes, pageFiles: Object.fromEntries(Object.entries(pages).map(([r, ix]) => [r, ix.map((i) => assets[i])])) };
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
        const slugOf = (route) => route.replace(/^\/|\/$/g, '');
        const codecsFor = (route) => CODEC_PAGES[slugOf(route)] ?? [];
        const r = buildWorker(fileURLToPath(dir), workersFor, codecsFor);
        logger.info(`sw.js ${r.version}: ${r.pages} pages, ${r.assets} files`);
      },
    },
  };
}
