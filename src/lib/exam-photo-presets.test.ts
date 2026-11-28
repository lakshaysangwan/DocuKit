import { describe, expect, it } from 'vitest';
import {
  EXAM_PHOTO_SPECS,
  NOTICE_LINE,
  fitWithin,
  maxBytesFor,
  minBytesFor,
  rangeVerdict,
} from './exam-photo-presets';
import { getLandingBySlug } from './landing-pages';

describe('exam photo presets', () => {
  it('every exam has a task page that is a preset of Resize Image', () => {
    for (const spec of EXAM_PHOTO_SPECS) {
      const page = getLandingBySlug(spec.slug);
      expect(page, spec.slug).toBeDefined();
      expect(page!.baseSlug).toBe('resize-image');
    }
  });

  it('cites an official https source and a date for every exam', () => {
    for (const spec of EXAM_PHOTO_SPECS) {
      expect(spec.sourceUrl, spec.slug).toMatch(/^https:\/\/(www\.)?(ibps\.in|upsconline\.nic\.in|ssc\.gov\.in|cdnbbsr\.s3waas\.gov\.in)\//);
      expect(spec.asOf.length, spec.slug).toBeGreaterThan(0);
    }
  });

  it('gives every preset a sane size range and a way to size the picture', () => {
    for (const spec of EXAM_PHOTO_SPECS) {
      for (const p of spec.presets) {
        expect(p.minKb, `${spec.slug} ${p.id}`).toBeGreaterThan(0);
        expect(p.maxKb, `${spec.slug} ${p.id}`).toBeGreaterThan(p.minKb);
        const exact = !!(p.width && p.height);
        expect(exact || !!p.maxSide, `${spec.slug} ${p.id} needs pixels or a long side`).toBe(true);
        expect(exact && p.maxSide, `${spec.slug} ${p.id} is one or the other`).toBeFalsy();
      }
    }
  });

  it('is honest in its copy: no "free", no promise of acceptance, and it names the notice line', () => {
    expect(NOTICE_LINE).toBe('Check the latest official notice before you submit: requirements change.');
    for (const spec of EXAM_PHOTO_SPECS) {
      const page = getLandingBySlug(spec.slug)!;
      const copy = [
        spec.exam, spec.noticeName, spec.asOf, ...spec.rules, ...spec.presets.map((p) => p.pixelsNote),
        page.longDescription, page.metaDescription, page.pageTitle, ...page.faqs.flatMap((f) => [f.q, f.a]),
      ].join(' ');
      expect(copy, spec.slug).not.toMatch(/\bfree\b/i);
      expect(copy, spec.slug).not.toMatch(/guarantee[sd]?\b(?! that)|will be accepted|is accepted|always accepted/i);
      expect(page.faqs.some((f) => f.a.includes(NOTICE_LINE)), `${spec.slug} FAQ carries the notice line`).toBe(true);
    }
  });

  it('counts a KB the way that is safe either way', () => {
    expect(maxBytesFor(50)).toBe(50_000);
    expect(minBytesFor(20)).toBe(20_480);
    expect(rangeVerdict(30_000, 20, 50)).toBe('within');
    expect(rangeVerdict(50_001, 20, 50)).toBe('over');
    expect(rangeVerdict(20_479, 20, 50)).toBe('under');
  });

  it('shrinks to a long side, keeping proportions, and never enlarges', () => {
    expect(fitWithin(1600, 1200, 800)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(300, 400, 800)).toEqual({ width: 300, height: 400 });
    expect(fitWithin(4000, 10, 800)).toEqual({ width: 800, height: 2 });
  });
});
