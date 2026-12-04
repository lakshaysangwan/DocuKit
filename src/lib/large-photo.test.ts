import { describe, expect, it } from 'vitest';
import {
  DESKTOP_CANVAS_AREA,
  IOS_CANVAS_AREA,
  canvasAreaLimit,
  classifyPhotoSize,
  downscaledSize,
  largePhotoBusyMessage,
  shrinkLabel,
  shrinkTargetPixels,
  tooLargeMessage,
} from './large-photo';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';

describe('canvasAreaLimit', () => {
  it('is 16,777,216 on iPhone and iPad (also when iPadOS poses as a Mac)', () => {
    expect(canvasAreaLimit({ userAgent: IPHONE })).toBe(IOS_CANVAS_AREA);
    expect(canvasAreaLimit({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(IOS_CANVAS_AREA);
  });
  it('is far larger elsewhere', () => {
    expect(canvasAreaLimit({ userAgent: WINDOWS })).toBe(DESKTOP_CANVAS_AREA);
    expect(canvasAreaLimit({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(DESKTOP_CANVAS_AREA);
  });
});

describe('classifyPhotoSize', () => {
  it('proceeds quietly up to 24 MP', () => {
    expect(classifyPhotoSize(4000, 3000, DESKTOP_CANVAS_AREA)).toBe('ok');
    expect(classifyPhotoSize(6000, 4000, DESKTOP_CANVAS_AREA)).toBe('ok');
  });
  it('warns, and still proceeds, for 48, 50, 108 and 200 MP phone photos on a desktop engine', () => {
    for (const [w, h] of [[8000, 6000], [8160, 6120], [12000, 9000], [16320, 12240]]) {
      expect(classifyPhotoSize(w, h, DESKTOP_CANVAS_AREA)).toBe('warn');
    }
  });
  it('asks for a downscale only past the canvas limit', () => {
    expect(classifyPhotoSize(4096, 4096, IOS_CANVAS_AREA)).toBe('ok');
    expect(classifyPhotoSize(8000, 6000, IOS_CANVAS_AREA)).toBe('needs-downscale');
    expect(classifyPhotoSize(20000, 20000, DESKTOP_CANVAS_AREA)).toBe('needs-downscale');
  });
});

describe('downscaledSize', () => {
  it('keeps the shape and lands at or under the target', () => {
    const s = downscaledSize(8000, 6000, 24e6);
    expect(s.width * s.height).toBeLessThanOrEqual(24e6);
    expect(s.width / s.height).toBeCloseTo(4 / 3, 2);
  });
  it('never enlarges', () => expect(downscaledSize(1000, 800, 24e6)).toEqual({ width: 1000, height: 800 }));
});

describe('messages', () => {
  it('names the size while busy', () => expect(largePhotoBusyMessage(8000, 6000)).toBe('Large photo (48 MP) — this may take a little while…'));
  it('fits the shrink target under the canvas limit', () => {
    expect(shrinkTargetPixels(IOS_CANVAS_AREA)).toBeLessThan(IOS_CANVAS_AREA);
    expect(shrinkLabel(DESKTOP_CANVAS_AREA)).toBe('Shrink to 24 MP and continue');
    expect(shrinkLabel(IOS_CANVAS_AREA)).toBe('Shrink to 15 MP and continue');
  });
  it('points to Resize Image for both failures', () => {
    expect(tooLargeMessage(8000, 6000, 'canvas-limit')).toContain('Resize Image');
    expect(tooLargeMessage(8000, 6000, 'failed')).toContain('ran out of memory');
  });
});
