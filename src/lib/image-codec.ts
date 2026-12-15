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
import { HEIC_NOT_SAVED_MESSAGE } from './offline-codecs';
import {
  LARGE_PHOTO_PIXELS,
  classifyPhotoSize,
  currentCanvasAreaLimit,
  downscaledSize,
  tooLargeMessage,
  type TooLargeReason,
} from './large-photo';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

/** How much of a file is enough to find its pixel size. */
export const SIZE_PEEK_BYTES = 512 * 1024;

/**
 * A photo this browser cannot open at full size: over its canvas limit, or the
 * decode actually failed. It can still be opened shrunk (`decodeToBitmap`'s
 * `shrinkTo`). The message is fit to show the visitor.
 */
export class ImageTooLargeError extends Error {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly reason: TooLargeReason = 'canvas-limit',
  ) {
    super(tooLargeMessage(width, height, reason));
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

/** Stored pixel size of a file, read from its first bytes; null when unknown. */
export async function peekBlobSize(blob: Blob): Promise<{ width: number; height: number } | null> {
  return peekImageSize(new Uint8Array(await blob.slice(0, SIZE_PEEK_BYTES).arrayBuffer()));
}

/**
 * MozJPEG without the progressive scan search. The quantisation (so every
 * pixel the viewer sees at a given quality) is the same as the default; only
 * the entropy coding is laid out as one baseline scan instead of ten tried
 * progressive ones, which is several times faster for a few percent more bytes.
 */
export const FAST_JPEG_OPTIONS = { progressive: false } as const;

/** Encode raw pixels to the target format. `quality` is 0–100 (ignored for PNG). */
export async function encodeImageData(
  data: ImageData,
  format: ImageFormat,
  quality = 75,
  opts: { fastJpeg?: boolean } = {},
): Promise<ArrayBuffer> {
  switch (format) {
    case 'jpeg': {
      const { encode } = await import('@jsquash/jpeg');
      return encode(data, opts.fastJpeg ? { quality, ...FAST_JPEG_OPTIONS } : { quality });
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
 *
 * The decoder is not saved with a tool for offline use; it is kept the first time
 * it is used online. Offline and not kept, the visitor gets a plain message.
 */
export async function decodeHeic(blob: Blob): Promise<ImageBitmap> {
  let heicTo: typeof import('heic-to/csp').heicTo;
  try {
    ({ heicTo } = await import('heic-to/csp'));
  } catch (err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(HEIC_NOT_SAVED_MESSAGE, { cause: err });
    throw err;
  }
  return heicTo({ blob, type: 'bitmap' });
}

/**
 * Decode an encoded image to a bitmap, the way it is shown: EXIF orientation
 * applied (`createImageBitmap`'s default). What the browser cannot decode
 * falls back to a codec: AVIF (some WebKit builds) through libavif, HEIC/HEIF
 * through libheif.
 */
export async function decodeToBitmap(
  blob: Blob,
  opts: { allowHuge?: boolean; shrinkTo?: number } = {},
): Promise<ImageBitmap> {
  const size = opts.allowHuge && !opts.shrinkTo ? null : await peekBlobSize(blob);
  if (size && opts.shrinkTo && size.width * size.height > opts.shrinkTo) {
    const to = downscaledSize(size.width, size.height, opts.shrinkTo);
    return createImageBitmap(blob, { resizeWidth: to.width, resizeHeight: to.height, resizeQuality: 'high' });
  }
  if (size && !opts.shrinkTo) {
    if (classifyPhotoSize(size.width, size.height, currentCanvasAreaLimit()) === 'needs-downscale') {
      throw new ImageTooLargeError(size.width, size.height, 'canvas-limit');
    }
    try {
      return await decodeToBitmapUnchecked(blob);
    } catch (err) {
      if (size.width * size.height > LARGE_PHOTO_PIXELS) throw new ImageTooLargeError(size.width, size.height, 'failed');
      throw err;
    }
  }
  return decodeToBitmapUnchecked(blob);
}

async function decodeToBitmapUnchecked(blob: Blob): Promise<ImageBitmap> {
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
