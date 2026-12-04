/**
 * Shared image codec built on jSquash (mozjpeg / libwebp / png in WASM), used by
 * both the image worker and the main-thread image tools. These consistently beat
 * the browser's canvas encoders on quality-per-byte (especially JPEG via
 * mozjpeg) and give us one place to add AVIF/HEIC.
 *
 * Works in both a Web Worker and the main thread: the drawing surface comes from
 * `createCanvas2D`, which prefers OffscreenCanvas and falls back to a DOM canvas
 * where OffscreenCanvas is missing (older Safari, some WebKit builds).
 */
import { createCanvas2D } from './canvas-2d';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

/**
 * Photos above this many megapixels are refused by the tools that decode them
 * to raw pixels: 40 MP is 160 MB of RGBA before any copy, enough to freeze or
 * crash a tab on a phone or an older laptop. Resize Image is exempt: it is how
 * a photo gets smaller.
 */
export const MAX_SAFE_MEGAPIXELS = 40;
/** How much of a file is enough to find its pixel size. */
export const SIZE_PEEK_BYTES = 512 * 1024;

/** A photo larger than `MAX_SAFE_MEGAPIXELS`. The message is fit to show the visitor. */
export class ImageTooLargeError extends Error {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    super(
      `This photo is ${Math.round((width * height) / 1e6)} megapixels (${width} × ${height} px). Photos over ${MAX_SAFE_MEGAPIXELS} megapixels can freeze or crash the page on many devices. Make it smaller with Resize Image first, then use it here.`,
    );
    this.name = 'ImageTooLargeError';
  }
}

/** Stored pixel size of a JPEG, PNG or WebP from its first bytes, or null if it cannot be told. */
export function peekImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length;
  if (n >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < n) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = v.getUint16(i + 2);
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return { width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
      i += 2 + len;
    }
    return null;
  }
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (n >= 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const kind = tag(12);
    if (kind === 'VP8X') {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width: w, height: h };
    }
    if (kind === 'VP8 ') return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
    if (kind === 'VP8L') {
      const b = v.getUint32(21, true);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Throws `ImageTooLargeError` when the file's first bytes say it is over the limit. Unknown formats pass. */
export async function assertSafeImageSize(blob: Blob): Promise<void> {
  const size = peekImageSize(new Uint8Array(await blob.slice(0, SIZE_PEEK_BYTES).arrayBuffer()));
  if (size && size.width * size.height > MAX_SAFE_MEGAPIXELS * 1e6) throw new ImageTooLargeError(size.width, size.height);
}

/** Encode raw pixels to the target format. `quality` is 0–100 (ignored for PNG). */
export async function encodeImageData(
  data: ImageData,
  format: ImageFormat,
  quality = 75,
): Promise<ArrayBuffer> {
  switch (format) {
    case 'jpeg': {
      const { encode } = await import('@jsquash/jpeg');
      return encode(data, { quality });
    }
    case 'webp': {
      const { encode } = await import('@jsquash/webp');
      return encode(data, { quality });
    }
    case 'avif': {
      const { encode } = await import('@jsquash/avif');
      return encode(data, { quality });
    }
    case 'png': {
      const { encode } = await import('@jsquash/png');
      return encode(data);
    }
  }
}

/**
 * Decode a HEIC/HEIF image with libheif (heic-to), for browsers that cannot.
 * The /csp build is deliberate: the default one evaluates a string as script,
 * which our Content-Security-Policy (no 'unsafe-eval') blocks.
 */
export async function decodeHeic(blob: Blob): Promise<ImageBitmap> {
  const { heicTo } = await import('heic-to/csp');
  return heicTo({ blob, type: 'bitmap' });
}

/**
 * Decode an encoded image to a bitmap, the way it is shown: EXIF orientation
 * applied (`createImageBitmap`'s default). What the browser cannot decode
 * falls back to a codec: AVIF (some WebKit builds) through libavif, HEIC/HEIF
 * through libheif.
 */
export async function decodeToBitmap(blob: Blob, opts: { allowHuge?: boolean } = {}): Promise<ImageBitmap> {
  if (!opts.allowHuge) await assertSafeImageSize(blob);
  try {
    // Handles JPEG/PNG/WebP/GIF/BMP and (in most browsers) AVIF natively.
    return await createImageBitmap(blob);
  } catch (err) {
    const head = new Uint8Array(await blob.slice(0, 40).arrayBuffer());
    const brands = String.fromCharCode(...head.subarray(4, 40));
    if (brands.startsWith('ftyp') && /avi[fs]/.test(brands)) {
      const { decode } = await import('@jsquash/avif');
      const data = await decode(await blob.arrayBuffer());
      if (!data) throw err;
      return createImageBitmap(data);
    }
    // HEIC/HEIF: the browser can't decode it, so fall back to libheif.
    return decodeHeic(blob);
  }
}

/**
 * Decode an encoded image (any format the browser's `createImageBitmap`
 * understands) into ImageData. Optionally composite onto a solid background
 * (used when converting a transparent PNG to an opaque format like JPEG).
 */
export async function bufferToImageData(
  buffer: ArrayBuffer,
  background?: string,
): Promise<ImageData> {
  const bitmap = await decodeToBitmap(new Blob([buffer]));
  const { canvas, ctx } = createCanvas2D(bitmap.width, bitmap.height);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** MIME type for a given output format. */
export function formatMime(format: ImageFormat): string {
  switch (format) {
    case 'jpeg': return 'image/jpeg';
    case 'png': return 'image/png';
    case 'avif': return 'image/avif';
    case 'webp':
    default: return 'image/webp';
  }
}
