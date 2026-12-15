import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script, no types
import { buildWorker, CODEC_PAGES, lazyCodecOf } from './offline-worker.mjs';

/** A small fake dist: two image pages, one worker bundle that names every codec. */
let dist = '';
const put = (name: string, body: string | Buffer) => {
  const full = path.join(dist, name);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, body);
};

beforeAll(() => {
  dist = mkdtempSync(path.join(tmpdir(), 'docukit-offline-'));
  put('compress-image/index.html', '<script src="/_astro/compress.AAA.js"></script>');
  put('heic-to-jpg/index.html', '<script src="/_astro/compress.AAA.js"></script>');
  put('_astro/compress.AAA.js', 'import("./codec.BBB.js")');
  put('_astro/codec.BBB.js', 'import("./mozjpeg_enc.CCC.wasm");import("./heic-to.DDD.js")');
  put('_astro/image-worker-EEE.js', 'import("./avif_enc.FFF.wasm");import("./avif_enc_mt.GGG.wasm");import("./avif_dec.HHH.wasm");import("./heic-to-III.js");import("./webp_enc.JJJ.wasm")');
  put('_astro/mozjpeg_enc.CCC.wasm', 'jpeg'.repeat(100));
  put('_astro/webp_enc.JJJ.wasm', 'webp'.repeat(100));
  put('_astro/avif_enc.FFF.wasm', 'avif-enc'.repeat(100));
  put('_astro/avif_enc_mt.GGG.wasm', 'avif-mt'.repeat(100));
  put('_astro/avif_dec.HHH.wasm', 'avif-dec'.repeat(100));
  put('_astro/heic-to.DDD.js', 'heic main'.repeat(100));
  put('_astro/heic-to-III.js', 'heic worker'.repeat(100));
});
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const filesOf = (r: { pageFiles: Record<string, string[]> }, route: string) => r.pageFiles[route].map((f) => path.posix.basename(f));
const build = () =>
  buildWorker(
    dist,
    () => ['image'],
    (route: string) => CODEC_PAGES[route.replace(/^\/|\/$/g, '')] ?? [],
  );

describe('offline list: lazy AVIF and HEIC', () => {
  it('an image page keeps JPEG and WebP but leaves out every AVIF file and HEIC', () => {
    const files = filesOf(build(), '/compress-image/');
    expect(files).toContain('mozjpeg_enc.CCC.wasm');
    expect(files).toContain('webp_enc.JJJ.wasm');
    expect(files.filter((f) => /avif|heic/.test(f))).toEqual([]);
  });

  it('heic-to-jpg includes HEIC (both copies) but still not AVIF', () => {
    const files = filesOf(build(), '/heic-to-jpg/');
    expect(files).toContain('heic-to.DDD.js');
    expect(files).toContain('heic-to-III.js');
    expect(files.filter((f) => /avif/.test(f))).toEqual([]);
  });

  it('names the lazy codecs to the worker, so it can tell what is kept', () => {
    build();
    const sw = readFileSync(path.join(dist, 'sw.js'), 'utf8');
    const lazy = JSON.parse(/const LAZY = (.*?); \/\//.exec(sw)![1]);
    expect(lazy.avif.length).toBe(2); // the single and the multi-thread encoder, not the decoder
    expect(lazy.avif.some((f: string) => f.includes('avif_dec'))).toBe(false);
    expect(lazy.heic.length).toBe(2);
  });

  it('sizes are Brotli sizes, smaller than the raw bytes', () => {
    const r = build();
    const raw = ['mozjpeg_enc.CCC.wasm', 'webp_enc.JJJ.wasm'].reduce((n, f) => n + readFileSync(path.join(dist, '_astro', f)).length, 0);
    expect(r.sizes['/compress-image/']).toBeGreaterThan(0);
    expect(r.sizes['/compress-image/']).toBeLessThan(raw);
  });

  it('knows which files are lazy codecs', () => {
    expect(lazyCodecOf('/_astro/avif_enc_mt.DFoVXd45.wasm')).toBe('avif');
    expect(lazyCodecOf('/_astro/avif_dec-B7YOdlSS.wasm')).toBe('avif');
    expect(lazyCodecOf('/_astro/heic-to-DtMHOj1I.js')).toBe('heic');
    expect(lazyCodecOf('/_astro/mozjpeg_enc.DO-zoExo.wasm')).toBeNull();
    expect(lazyCodecOf('/_astro/avif-L1Eev609.js')).toBeNull();
  });

  it('only names pages that exist as landing pages', () => {
    const landing = readFileSync(new URL('../../src/lib/landing-pages.ts', import.meta.url), 'utf8');
    for (const slug of Object.keys(CODEC_PAGES)) expect(landing).toContain(`slug: '${slug}'`);
  });
});
