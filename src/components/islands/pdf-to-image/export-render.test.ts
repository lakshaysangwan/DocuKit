import { describe, expect, it } from 'vitest';
import { cappedNote, effectiveDpi, estimateBytes, exportPixelSize, isOutOfMemoryError, maxExportDpi, previewDpi, PREVIEW_MAX_PIXELS } from './export-render';

const LETTER = { widthPt: 612, heightPt: 792 };
const A4 = { widthPt: 595.28, heightPt: 841.89 };

describe('exportPixelSize', () => {
  it('is the page size in inches times the DPI, rounded down', () => {
    expect(exportPixelSize(LETTER, 72)).toEqual({ width: 612, height: 792 });
    expect(exportPixelSize(LETTER, 150)).toEqual({ width: 1275, height: 1650 });
    expect(exportPixelSize(LETTER, 300)).toEqual({ width: 2550, height: 3300 });
    expect(exportPixelSize(A4, 150)).toEqual({ width: 1240, height: 1753 });
    expect(exportPixelSize(A4, 300)).toEqual({ width: 2480, height: 3507 });
  });

  it('does not lose a pixel to floating point just below a whole number', () => {
    expect(exportPixelSize({ widthPt: (1275 * 72) / 150 - 1e-9, heightPt: 10 }, 150).width).toBe(1275);
  });

  it('is never smaller than one pixel', () => {
    expect(exportPixelSize({ widthPt: 0.1, heightPt: 0.1 }, 72)).toEqual({ width: 1, height: 1 });
  });
});

describe('previewDpi', () => {
  it('is the chosen DPI when the image fits the budget', () => {
    expect(previewDpi(LETTER, 300, PREVIEW_MAX_PIXELS)).toBe(300);
    expect(previewDpi(A4, 300, PREVIEW_MAX_PIXELS)).toBe(300);
  });

  it('drops 600 DPI to the highest whole DPI that fits', () => {
    const d = previewDpi(LETTER, 600, PREVIEW_MAX_PIXELS);
    expect(d).toBeLessThan(600);
    const at = exportPixelSize(LETTER, d);
    const above = exportPixelSize(LETTER, d + 1);
    expect(at.width * at.height).toBeLessThanOrEqual(PREVIEW_MAX_PIXELS);
    expect(above.width * above.height).toBeGreaterThan(PREVIEW_MAX_PIXELS);
  });
});

describe('estimateBytes', () => {
  it('scales the preview bytes by the pixel count', () => {
    expect(estimateBytes(1000, 100, 400)).toBe(4000);
    expect(estimateBytes(1000, 400, 400)).toBe(1000);
  });
});

describe('maxExportDpi / effectiveDpi', () => {
  const HUGE = { widthPt: 3000, heightPt: 3000 };
  const DESKTOP = 268_435_456;
  const IOS = 16_777_216;

  it('leaves an ordinary page alone at every preset', () => {
    for (const dpi of [72, 150, 300, 600]) expect(effectiveDpi(LETTER, dpi, DESKTOP)).toBe(dpi);
  });

  it('caps a 3000 pt page at 600 DPI to a size that fits both limits', () => {
    const d = effectiveDpi(HUGE, 600, DESKTOP);
    expect(d).toBeLessThan(600);
    const s = exportPixelSize(HUGE, d);
    expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(16_384);
    expect(s.width * s.height).toBeLessThanOrEqual(DESKTOP);
    const next = exportPixelSize(HUGE, d + 1);
    expect(Math.max(next.width, next.height) > 16_384 || next.width * next.height > DESKTOP).toBe(true);
  });

  it('uses the lower iOS area limit', () => {
    expect(maxExportDpi(LETTER, IOS)).toBeLessThan(maxExportDpi(LETTER, DESKTOP));
    const s = exportPixelSize(LETTER, effectiveDpi(LETTER, 600, IOS));
    expect(s.width * s.height).toBeLessThanOrEqual(IOS);
  });

  it('never goes below 1 DPI and spots a 14400 pt page at 150 DPI', () => {
    expect(maxExportDpi({ widthPt: 14400, heightPt: 14400 }, DESKTOP)).toBe(81);
    expect(maxExportDpi({ widthPt: 1e7, heightPt: 1e7 }, DESKTOP)).toBe(1);
  });

  it('words the note plainly', () => {
    expect(cappedNote(600, 392)).toBe('Too large at 600 DPI — the most this page can be is 392 DPI, so it is made at 392 DPI.');
  });

  it('recognises out-of-memory errors only', () => {
    expect(isOutOfMemoryError(new Error("Failed to execute 'getImageData' on 'CanvasRenderingContext2D': Out of memory"))).toBe(true);
    expect(isOutOfMemoryError(new Error('Invalid PDF'))).toBe(false);
  });
});
