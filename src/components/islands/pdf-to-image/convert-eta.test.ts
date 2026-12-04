import { describe, expect, it } from 'vitest';
import { etaLabel, lowerDpi, shouldSuggestLowerDpi } from './convert-eta';

describe('etaLabel', () => {
  it('waits for a few pages', () => expect(etaLabel(2, 100, 4000)).toBeNull());
  it('is silent when finished', () => expect(etaLabel(10, 10, 4000)).toBeNull());
  it('says seconds', () => expect(etaLabel(5, 15, 5000)).toBe('about 10 s left'));
  it('says minutes', () => expect(etaLabel(10, 130, 20000)).toBe('about 4 min left'));
  it('says minutes and seconds', () => expect(etaLabel(10, 100, 15000)).toBe('about 2 min 15 s left'));
});

describe('lowerDpi', () => {
  it('steps down', () => {
    expect(lowerDpi(600)).toBe(150);
    expect(lowerDpi(150)).toBe(72);
    expect(lowerDpi(72)).toBeNull();
  });
});

describe('shouldSuggestLowerDpi', () => {
  const base = { pages: 120, dpi: 150, cores: 8, slowPageMs: null };
  it('stays quiet on a fast device', () => expect(shouldSuggestLowerDpi(base)).toBe(false));
  it('suggests on few cores', () => expect(shouldSuggestLowerDpi({ ...base, cores: 4 })).toBe(true));
  it('suggests after a slow page', () => expect(shouldSuggestLowerDpi({ ...base, slowPageMs: 2500 })).toBe(true));
  it('ignores short PDFs', () => expect(shouldSuggestLowerDpi({ ...base, cores: 2, pages: 10 })).toBe(false));
  it('has nothing below 72', () => expect(shouldSuggestLowerDpi({ ...base, cores: 2, dpi: 72 })).toBe(false));
});
