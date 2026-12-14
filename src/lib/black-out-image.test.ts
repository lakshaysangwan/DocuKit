import { describe, expect, it } from 'vitest';
import { dropJpegMetadata, applyBoxes, blockSize, boxToPixels, outputName, saveFormatFor, type CoverBox, type PixelData } from './black-out-image';

/** Black and white stripes of 1 to 3 px: as busy as small text. */
function textLike(width: number, height: number): PixelData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = (x + 2 * y) % 5 < 2 ? 0 : 255;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const box = (over: Partial<CoverBox>): CoverBox => ({
  id: 'a',
  rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
  mode: 'solid',
  color: '#ff0000',
  strength: 3,
  ...over,
});

const pixel = (img: PixelData, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const inside = (x: number, y: number) => x >= 20 && x < 60 && y >= 20 && y < 60;

describe('applyBoxes', () => {
  it('solid fill replaces every covered pixel and leaves the rest alone', () => {
    const original = textLike(80, 80);
    const img = { ...original, data: new Uint8ClampedArray(original.data) };
    applyBoxes(img, [box({})]);
    for (let y = 0; y < 80; y++) {
      for (let x = 0; x < 80; x++) {
        expect(pixel(img, x, y)).toEqual(inside(x, y) ? [255, 0, 0, 255] : pixel(original, x, y));
      }
    }
  });

  it('pixelate gives uniform blocks of the chosen size from the box corner', () => {
    const img = textLike(80, 80);
    applyBoxes(img, [box({ mode: 'pixelate', strength: 4 })]);
    const size = blockSize(4, 80, 80);
    for (let by = 20; by < 60; by += size) {
      for (let bx = 20; bx < 60; bx += size) {
        const first = pixel(img, bx, by);
        for (let y = by; y < Math.min(60, by + size); y++)
          for (let x = bx; x < Math.min(60, bx + size); x++) expect(pixel(img, x, y)).toEqual(first);
      }
    }
  });

  it('blur lowers the variance inside the box and does not touch outside it', () => {
    const original = textLike(80, 80);
    const img = { ...original, data: new Uint8ClampedArray(original.data) };
    applyBoxes(img, [box({ mode: 'blur', strength: 2 })]);
    const variance = (src: PixelData) => {
      const v: number[] = [];
      for (let y = 20; y < 60; y++) for (let x = 20; x < 60; x++) v.push(pixel(src, x, y)[0]);
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      return v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length;
    };
    expect(variance(img)).toBeLessThan(variance(original) / 10);
    expect(pixel(img, 5, 5)).toEqual(pixel(original, 5, 5));
    expect(pixel(img, 60, 30)).toEqual(pixel(original, 60, 30));
  });

  it('clamps a box that hangs over the edge, and ignores one wholly outside', () => {
    const img = textLike(40, 40);
    applyBoxes(img, [box({ rect: { x: 0.5, y: 0.5, width: 1, height: 1 } }), box({ rect: { x: 1.2, y: 0, width: 0.3, height: 0.3 } })]);
    expect(pixel(img, 39, 39)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 20, 20)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 19, 19)).not.toEqual([255, 0, 0, 255]);
    expect(boxToPixels({ x: 1.2, y: 0, width: 0.3, height: 0.3 }, 40, 40)).toBeNull();
    expect(boxToPixels({ x: -0.5, y: -0.5, width: 1, height: 1 }, 40, 40)).toEqual({ x: 0, y: 0, width: 20, height: 20 });
  });
});

describe('saving', () => {
  it('keeps PNG, JPEG and WebP, and saves HEIC and AVIF as JPEG', () => {
    expect(saveFormatFor('image/png')).toBe('png');
    expect(saveFormatFor('image/webp')).toBe('webp');
    expect(saveFormatFor('image/jpeg')).toBe('jpeg');
    expect(saveFormatFor('image/heic')).toBe('jpeg');
    expect(saveFormatFor('image/avif')).toBe('jpeg');
    expect(outputName('IMG 1.HEIC', 'jpeg')).toBe('IMG 1-covered.jpg');
  });
});

describe('dropJpegMetadata', () => {
  const seg = (marker: number, ...body: number[]) => [0xff, marker, 0, body.length + 2, ...body];
  const SOI = [0xff, 0xd8];
  const SCAN = [0xff, 0xda, 0, 4, 1, 2, 9, 9, 0xff, 0xd9];

  it('drops colour profiles, EXIF, XMP and comments, and keeps JFIF, tables and the picture byte for byte', () => {
    const jpeg = new Uint8Array([
      ...SOI,
      ...seg(0xe0, 74, 70, 73, 70), // JFIF
      ...seg(0xe1, 1, 2, 3), // EXIF / XMP
      ...seg(0xe2, 4, 5), // ICC profile
      ...seg(0xfe, 6), // comment
      ...seg(0xdb, 7, 7), // quantisation table
      ...SCAN,
    ]);
    expect([...dropJpegMetadata(jpeg)]).toEqual([...SOI, ...seg(0xe0, 74, 70, 73, 70), ...seg(0xdb, 7, 7), ...SCAN]);
  });

  it('hands back anything that is not a well-formed JPEG as it was', () => {
    const notJpeg = new Uint8Array([1, 2, 3, 4, 5]);
    expect(dropJpegMetadata(notJpeg)).toBe(notJpeg);
    const cut = new Uint8Array([...SOI, 0xff, 0xe1, 0, 200, 1]);
    expect(dropJpegMetadata(cut)).toBe(cut);
  });
});
