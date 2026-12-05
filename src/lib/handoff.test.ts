import { describe, expect, it } from 'vitest';
import {
  HANDOFF_MAX_COARSE,
  HANDOFF_MAX_FINE,
  HANDOFF_TTL_MS,
  acceptsFile,
  hashFor,
  isExpired,
  joinChunks,
  sizeCap,
  splitChunks,
  tokenFromHash,
} from './handoff';

describe('chunks', () => {
  it('keeps a small file whole and splits a big one at the chunk size', () => {
    const small = new Uint8Array([1, 2, 3]).buffer;
    expect(splitChunks(small, 4)).toHaveLength(1);
    const parts = splitChunks(new Uint8Array(10).map((_, i) => i).buffer, 4);
    expect(parts.map((p) => p.byteLength)).toEqual([4, 4, 2]);
  });
  it('joins what it split, byte for byte', () => {
    const src = new Uint8Array(1000).map((_, i) => (i * 7) & 255);
    const back = new Uint8Array(joinChunks(splitChunks(src.buffer, 64)));
    expect(back).toEqual(src);
  });
});

describe('expiry', () => {
  it('lives ten minutes', () => {
    const now = 1_000_000_000;
    expect(isExpired(now - 9 * 60_000, now)).toBe(false);
    expect(isExpired(now - HANDOFF_TTL_MS, now)).toBe(true);
    expect(isExpired(now - 11 * 60_000, now)).toBe(true);
  });
  it('treats a time far in the future as bad', () => {
    expect(isExpired(2_000_000_000, 1_000_000_000)).toBe(true);
  });
});

describe('caps and tokens', () => {
  it('has a smaller cap for phones', () => {
    expect(sizeCap(true)).toBe(HANDOFF_MAX_COARSE);
    expect(sizeCap(false)).toBe(HANDOFF_MAX_FINE);
  });
  it('reads and writes the fragment token', () => {
    const t = 'abcDEF123_-abcDEF123_-xyz';
    expect(tokenFromHash(hashFor(t))).toBe(t);
    expect(tokenFromHash('#a=1&handoff=' + t)).toBe(t);
    expect(tokenFromHash('#handoff=short')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
    expect(tokenFromHash('#other=1')).toBeNull();
  });
});

describe('acceptsFile', () => {
  const pdf = ['application/pdf', '.pdf'];
  const images = ['image/jpeg', 'image/png'];
  it('matches by type or extension, as the drop zone does', () => {
    expect(acceptsFile(pdf, { name: 'a.pdf', type: 'application/pdf' })).toBe(true);
    expect(acceptsFile(images, { name: 'a.png', type: 'image/png' })).toBe(true);
    expect(acceptsFile(images, { name: 'a.pdf', type: 'application/pdf' })).toBe(false);
    expect(acceptsFile(['image/*'], { name: 'a.webp', type: 'image/webp' })).toBe(true);
  });
});
