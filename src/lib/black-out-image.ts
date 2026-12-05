import type { RectNorm } from '@/lib/pdf/page-geometry';
import { bufferToImageData, encodeImageData } from './image-codec';
import { sniffImageMime } from './compress-image';
import { suffixedName } from './output-name';

/**
 * Cover parts of a photo or screenshot, and write the result as a new image.
 *
 * Every function that touches pixels works on plain RGBA data (`PixelData`), so
 * it behaves the same in every browser and can be tested without one. A solid
 * fill writes the chosen colour, fully opaque, into the covered pixels: what
 * was there is not kept anywhere in the output. Pixelate and blur are
 * computed from the covered pixels only, and are weaker (see `REVERSIBLE_NOTE`).
 */

export type CoverMode = 'solid' | 'pixelate' | 'blur';

export interface CoverBox {
  id: string;
  /** Where it is, as fractions of the image (top-left origin). */
  rect: RectNorm;
  mode: CoverMode;
  /** `#rrggbb`, for a solid fill. */
  color: string;
  /** 1 to `MAX_STRENGTH`, for pixelate (block size) and blur (radius). */
  strength: number;
}

export interface PixelData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAX_STRENGTH = 10;
export const DEFAULT_STRENGTH = 6;
export const DEFAULT_COLOR = '#000000';
export const COVER_MODE_LABEL: Record<CoverMode, string> = { solid: 'Solid fill', pixelate: 'Pixelate', blur: 'Blur' };

/** What the visitor is told whenever pixelate or blur is in use. */
export const REVERSIBLE_NOTE =
  'Pixelate and blur can sometimes be undone, or the text read back, especially with small blocks or a light blur. For text, faces, numbers or anything private, use Solid fill.';

/** Quality of a saved JPEG or WebP. */
export const SAVE_QUALITY = 95;

/** The image formats this tool takes. */
export const BLACK_OUT_INPUTS = 'JPEG, PNG, WebP, HEIC, AVIF';
export const BLACK_OUT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif'];

/** The pixels a box covers: whole pixels, cut to the image. Null when nothing is left. */
export function boxToPixels(rect: RectNorm, width: number, height: number): PixelRect | null {
  const x0 = Math.max(0, Math.min(width, Math.round(rect.x * width)));
  const y0 = Math.max(0, Math.min(height, Math.round(rect.y * height)));
  const x1 = Math.max(0, Math.min(width, Math.round((rect.x + rect.width) * width)));
  const y1 = Math.max(0, Math.min(height, Math.round((rect.y + rect.height) * height)));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** One strength step is this many pixels: larger images need larger blocks to look the same. */
export function strengthUnit(width: number, height: number): number {
  return Math.max(1, Math.round(Math.max(width, height) / 300));
}

/** Pixelate block size in pixels for a strength. */
export function blockSize(strength: number, width: number, height: number): number {
  return Math.max(2, Math.round(strength) * strengthUnit(width, height));
}

/** Blur radius in pixels for a strength. */
export function blurRadius(strength: number, width: number, height: number): number {
  return Math.max(1, Math.round(strength) * strengthUnit(width, height));
}

export function parseColor(color: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  if (!m) return [0, 0, 0];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function fillSolid(img: PixelData, r: PixelRect, color: string) {
  const [cr, cg, cb] = parseColor(color);
  for (let y = r.y; y < r.y + r.height; y++) {
    let i = (y * img.width + r.x) * 4;
    for (let x = 0; x < r.width; x++, i += 4) {
      img.data[i] = cr;
      img.data[i + 1] = cg;
      img.data[i + 2] = cb;
      img.data[i + 3] = 255;
    }
  }
}

/** Blocks start at the box's top-left corner; the last row and column are cut by the box's edge. */
function pixelate(img: PixelData, r: PixelRect, size: number) {
  for (let by = r.y; by < r.y + r.height; by += size) {
    const bh = Math.min(size, r.y + r.height - by);
    for (let bx = r.x; bx < r.x + r.width; bx += size) {
      const bw = Math.min(size, r.x + r.width - bx);
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let y = by; y < by + bh; y++) {
        let i = (y * img.width + bx) * 4;
        for (let x = 0; x < bw; x++, i += 4) {
          sr += img.data[i];
          sg += img.data[i + 1];
          sb += img.data[i + 2];
          sa += img.data[i + 3];
        }
      }
      const n = bw * bh;
      const vr = Math.round(sr / n);
      const vg = Math.round(sg / n);
      const vb = Math.round(sb / n);
      const va = Math.round(sa / n);
      for (let y = by; y < by + bh; y++) {
        let i = (y * img.width + bx) * 4;
        for (let x = 0; x < bw; x++, i += 4) {
          img.data[i] = vr;
          img.data[i + 1] = vg;
          img.data[i + 2] = vb;
          img.data[i + 3] = va;
        }
      }
    }
  }
}

/** One box-blur pass along a line of `n` pixels, reading only inside the line (the edge pixel repeats). */
function blurLine(src: Float32Array, dst: Float32Array, n: number, radius: number) {
  const at = (p: number, c: number) => src[Math.min(n - 1, Math.max(0, p)) * 4 + c];
  const span = radius * 2 + 1;
  for (let c = 0; c < 4; c++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += at(k, c);
    for (let p = 0; p < n; p++) {
      dst[p * 4 + c] = sum / span;
      sum += at(p + radius + 1, c) - at(p - radius, c);
    }
  }
}

/** Three box-blur passes in each direction (close to a Gaussian), using only the covered pixels. */
function blur(img: PixelData, r: PixelRect, radius: number) {
  const { width: w, height: h } = r;
  const a = new Float32Array(w * h * 4);
  const b = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((r.y + y) * img.width + r.x + x) * 4;
      const to = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) a[to + c] = img.data[from + c];
    }
  }
  const column = new Float32Array(h * 4);
  const columnOut = new Float32Array(h * 4);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) blurLine(a.subarray(y * w * 4, (y + 1) * w * 4), b.subarray(y * w * 4, (y + 1) * w * 4), w, radius);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) column[y * 4 + c] = b[(y * w + x) * 4 + c];
      blurLine(column, columnOut, h, radius);
      for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) a[(y * w + x) * 4 + c] = columnOut[y * 4 + c];
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const to = ((r.y + y) * img.width + r.x + x) * 4;
      const from = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) img.data[to + c] = Math.round(a[from + c]);
    }
  }
}

/** Cover every box, in order, in place. A box wholly outside the image does nothing. */
export function applyBoxes(img: PixelData, boxes: CoverBox[]): void {
  for (const box of boxes) {
    const r = boxToPixels(box.rect, img.width, img.height);
    if (!r) continue;
    if (box.mode === 'solid') fillSolid(img, r, box.color);
    else if (box.mode === 'pixelate') pixelate(img, r, blockSize(box.strength, img.width, img.height));
    else blur(img, r, blurRadius(box.strength, img.width, img.height));
  }
}

/* ── Saving ─────────────────────────────────────────────────────────────── */

export type SaveFormat = 'jpeg' | 'png' | 'webp';

const MIME: Record<SaveFormat, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const EXT: Record<SaveFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' };

/** JPEG stays JPEG, PNG stays PNG, WebP stays WebP; HEIC and AVIF are saved as JPEG. */
export function saveFormatFor(inputMime: string | null): SaveFormat {
  if (inputMime === 'image/png') return 'png';
  if (inputMime === 'image/webp') return 'webp';
  return 'jpeg';
}

/** "screenshot.png" becomes "screenshot-covered.png". */
export function outputName(inputName: string, format: SaveFormat): string {
  return suffixedName(inputName, 'covered', EXT[format], 'image');
}

export interface CoveredImage {
  name: string;
  blob: Blob;
  format: SaveFormat;
  width: number;
  height: number;
  /** Boxes that covered at least one pixel. */
  applied: number;
}

/**
 * Decode the image, cover the boxes, and encode the pixels as a new file.
 * Nothing but pixels is written: no EXIF, GPS, XMP, thumbnail or text.
 */
export async function coverImage(file: File, boxes: CoverBox[]): Promise<CoveredImage> {
  const input = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageMime(input);
  if (!mime || !BLACK_OUT_TYPES.includes(mime)) throw new Error(`This is not a ${BLACK_OUT_INPUTS} image.`);
  const format = saveFormatFor(mime);
  // A JPEG has no transparency: anything see-through is put on white.
  const pixels = await bufferToImageData(input.buffer as ArrayBuffer, format === 'jpeg' ? '#ffffff' : undefined);
  applyBoxes(pixels, boxes);
  const applied = boxes.filter((b) => boxToPixels(b.rect, pixels.width, pixels.height)).length;
  const bytes = await encodeImageData(pixels, format, SAVE_QUALITY);
  return {
    name: outputName(file.name, format),
    blob: new Blob([bytes], { type: MIME[format] }),
    format,
    width: pixels.width,
    height: pixels.height,
    applied,
  };
}
