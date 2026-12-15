import type { RectNorm } from '@/lib/pdf/page-geometry';
import { createCanvas2D, canvasToBlob } from './canvas-2d';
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

/**
 * JPEG is saved at about 90: a phone's own file is usually near this, so the copy is
 * not bigger than the photo it came from, which 95 made it.
 */
export const JPEG_SAVE_QUALITY = 90;
/** Qualities the browser's own JPEG encoder tries, in order, until the file fits. */
const NATIVE_JPEG_QUALITIES = [JPEG_SAVE_QUALITY, 85, 80, 75];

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

/** The first cell of a line of `n` cells that a window of `radius` either side reaches, clamped to the line (the edge cell repeats). */
const clampIndex = (p: number, n: number) => (p < 0 ? 0 : p > n - 1 ? n - 1 : p);

/** One box-blur pass along every row of a `w × h` block of RGBA floats, `src` into `dst`. */
function blurRows(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number) {
  const scale = 1 / (radius * 2 + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[row + clampIndex(k, w) * 4 + c];
      for (let x = 0; x < w; x++) {
        dst[row + x * 4 + c] = sum * scale;
        sum += src[row + clampIndex(x + radius + 1, w) * 4 + c] - src[row + clampIndex(x - radius, w) * 4 + c];
      }
    }
  }
}

/**
 * One box-blur pass down every column, `src` into `dst`. Whole rows are added and
 * taken away together, so memory is read in order instead of one column at a time.
 */
function blurColumns(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number) {
  const stride = w * 4;
  const scale = 1 / (radius * 2 + 1);
  const sum = new Float32Array(stride);
  for (let k = -radius; k <= radius; k++) {
    const from = clampIndex(k, h) * stride;
    for (let i = 0; i < stride; i++) sum[i] += src[from + i];
  }
  for (let y = 0; y < h; y++) {
    const to = y * stride;
    for (let i = 0; i < stride; i++) dst[to + i] = sum[i] * scale;
    const add = clampIndex(y + radius + 1, h) * stride;
    const drop = clampIndex(y - radius, h) * stride;
    for (let i = 0; i < stride; i++) sum[i] += src[add + i] - src[drop + i];
  }
}

/** Three box-blur passes in each direction (close to a Gaussian), using only the covered pixels. */
function blur(img: PixelData, r: PixelRect, radius: number) {
  const { width: w, height: h } = r;
  const a = new Float32Array(w * h * 4);
  const b = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((r.y + y) * img.width + r.x) * 4;
    const to = y * w * 4;
    for (let i = 0; i < w * 4; i++) a[to + i] = img.data[from + i];
  }
  for (let pass = 0; pass < 3; pass++) {
    blurRows(a, b, w, h, radius);
    blurColumns(b, a, w, h, radius);
  }
  for (let y = 0; y < h; y++) {
    const to = ((r.y + y) * img.width + r.x) * 4;
    const from = y * w * 4;
    for (let i = 0; i < w * 4; i++) img.data[to + i] = Math.round(a[from + i]);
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
 * A JPEG without its application segments (APP1 to APP15) and comments: some browsers
 * write a colour profile or other details into the JPEG they encode, and this tool's
 * promise is that only pixels are in the new file. APP0 (JFIF), the tables and the
 * picture are kept, byte for byte. Anything that is not a well-formed JPEG comes back as it was.
 */
export function dropJpegMetadata(jpeg: Uint8Array): Uint8Array {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  const kept: Uint8Array[] = [jpeg.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= jpeg.length) {
    if (jpeg[at] !== 0xff) return jpeg;
    const marker = jpeg[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    // The picture itself follows the start-of-scan header: keep the rest as it is.
    if (marker === 0xda) {
      kept.push(jpeg.subarray(at));
      break;
    }
    const length = (jpeg[at + 2] << 8) | jpeg[at + 3];
    if (length < 2 || at + 2 + length > jpeg.length) return jpeg;
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) kept.push(jpeg.subarray(at, at + 2 + length));
    at += 2 + length;
  }
  const out = new Uint8Array(kept.reduce((n, part) => n + part.length, 0));
  let to = 0;
  for (const part of kept) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}

/**
 * Encode the pixels as a JPEG with the browser's own encoder, which takes a fraction of
 * the time the WebAssembly one does on a large photo. Null when the browser would not
 * make a JPEG (it must say so in the type of what it returns), so the caller can use
 * the WebAssembly encoder instead.
 */
async function nativeJpeg(pixels: ImageData, limit: number): Promise<ArrayBuffer | null> {
  try {
    const { canvas, ctx } = createCanvas2D(pixels.width, pixels.height);
    ctx.putImageData(pixels, 0, 0);
    // Some browsers' encoders (Firefox's) make a bigger file than the original at 90.
    // Step the quality down, never below the floor, until the copy is no bigger.
    let clean: Uint8Array | null = null;
    for (const quality of NATIVE_JPEG_QUALITIES) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality / 100);
      if (blob.type !== 'image/jpeg') return null;
      clean = dropJpegMetadata(new Uint8Array(await blob.arrayBuffer()));
      if (clean.length <= limit) break;
    }
    if (!clean) return null;
    return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
  } catch {
    return null;
  }
}

export interface CoveredBytes {
  bytes: ArrayBuffer;
  format: SaveFormat;
  width: number;
  height: number;
  /** Boxes that covered at least one pixel. */
  applied: number;
}

type Progress = (percent: number, label?: string) => void;

/**
 * Decode the image, cover the boxes, and encode the pixels as a new file.
 * Nothing but pixels is written: no EXIF, GPS, XMP, thumbnail or text.
 *
 * Pure bytes in and out, so it runs in the image worker (and inline where a
 * worker cannot draw). The picture is decoded once, covered in place, and
 * encoded once.
 */
export async function coverBytes(buffer: ArrayBuffer, boxes: CoverBox[], progress: Progress = () => {}): Promise<CoveredBytes> {
  const mime = sniffImageMime(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64)));
  if (!mime || !BLACK_OUT_TYPES.includes(mime)) throw new Error(`This is not a ${BLACK_OUT_INPUTS} image.`);
  const format = saveFormatFor(mime);
  progress(5, 'Reading the picture…');
  // A JPEG has no transparency: anything see-through is put on white.
  const pixels = await bufferToImageData(buffer, format === 'jpeg' ? '#ffffff' : undefined);
  progress(30, 'Covering…');
  applyBoxes(pixels, boxes);
  const applied = boxes.filter((b) => boxToPixels(b.rect, pixels.width, pixels.height)).length;
  progress(60, 'Saving…');
  const bytes =
    format === 'jpeg'
      ? ((await nativeJpeg(pixels, buffer.byteLength)) ?? (await encodeImageData(pixels, 'jpeg', JPEG_SAVE_QUALITY)))
      : await encodeImageData(pixels, format, SAVE_QUALITY);
  progress(95, 'Finalizing…');
  return { bytes, format, width: pixels.width, height: pixels.height, applied };
}

/** The same, from a file: for the main thread, and for tests. */
export async function coverImage(file: File, boxes: CoverBox[]): Promise<CoveredImage> {
  const out = await coverBytes(await file.arrayBuffer(), boxes);
  return {
    name: outputName(file.name, out.format),
    blob: new Blob([out.bytes], { type: MIME[out.format] }),
    format: out.format,
    width: out.width,
    height: out.height,
    applied: out.applied,
  };
}
