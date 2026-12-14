/**
 * Image operations as plain functions over ArrayBuffers.
 *
 * These live outside the worker on purpose. They get their drawing surface from
 * `createCanvas2D`, so the exact same implementation runs in two realms:
 *
 *   - inside `image-worker.ts` (the normal path — keeps the main thread free), and
 *   - inline on the main thread, when the browser has no `OffscreenCanvas` and a
 *     worker therefore cannot draw at all (see `runsOnMainThread` in the worker pool).
 *
 * Keeping one implementation means the fallback path can't silently drift from
 * the worker path — the e2e suite proves both by running on engines with and
 * without OffscreenCanvas.
 */
import { createCanvas2D, type AnyCanvas, type AnyCanvas2D } from './canvas-2d';
import { bufferToImageData, decodeToBitmap, encodeImageData, type ImageFormat } from './image-codec';
import type {
  CompressImageFormat,
  CompressImageOptions,
  CompressImageStats,
  ConvertImageOptions,
  ConvertImageStats,
  ResizeImageOptions,
} from '../types/worker-messages';
import {
  flattenOnWhite,
  hasQuality,
  hasTransparency,
  mimeForFormat,
  searchTargetQuality,
  sniffImageMime,
  MAX_SHRINK_STEPS,
  MIN_SHRINK_SIDE,
  nextShrinkFactor,
  TARGET_MAX_QUALITY,
  TARGET_MIN_QUALITY,
  TARGET_SHRINK_MIN_QUALITY,
} from './compress-image';
import { BACKGROUND_CSS, RESIZE_QUALITY, backgroundFor, outputMimeFor, resizeLayout } from './resize-image';

export type ProgressFn = (pct: number, label?: string) => void;

/** Encode a canvas's pixels via jSquash (mozjpeg/libwebp/png/avif). */
async function encodeCanvas(
  canvas: AnyCanvas,
  ctx: AnyCanvas2D,
  format: ImageFormat,
  quality: number,
): Promise<ArrayBuffer> {
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return encodeImageData(data, format, quality);
}

/**
 * Resize an image: decode it as it is shown (EXIF orientation applied; HEIC and
 * AVIF through their codecs where the browser cannot), draw it into a
 * `width × height` canvas at the box `resizeLayout` gives — the same box the
 * preview draws — over the chosen background, then encode.
 *
 * The output format follows the input's real format (sniffed from its bytes,
 * not its name or MIME type): see `outputMimeFor`. JPEG cannot be
 * transparent, so a transparent background becomes white there. Only pixels
 * are written: EXIF and other metadata are not copied.
 */
export async function resizeImage(
  buffer: ArrayBuffer,
  mimeType: string,
  options: ResizeImageOptions,
  sendProgress: ProgressFn,
): Promise<ArrayBuffer> {
  sendProgress(10, 'Decoding image…');
  const inputMime = sniffImageMime(new Uint8Array(buffer)) ?? mimeType;
  // A size limit means a JPEG: the one format whose size quality can steer and that every form accepts.
  const outMime = options.maxBytes ? 'image/jpeg' : outputMimeFor(inputMime);
  const bitmap = await decodeToBitmap(new Blob([buffer]), { allowHuge: true });
  const layout = resizeLayout({
    srcW: bitmap.width,
    srcH: bitmap.height,
    outW: options.width,
    outH: options.height,
    mode: options.mode,
    focusX: options.focusX,
    focusY: options.focusY,
  });

  sendProgress(40, 'Resizing…');
  const { canvas, ctx } = createCanvas2D(layout.width, layout.height);
  const fill = BACKGROUND_CSS[backgroundFor(outMime, options.background)];
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const { x, y, w, h } = layout.draw;
  ctx.drawImage(bitmap, x, y, w, h);
  bitmap.close();

  sendProgress(60, 'Encoding…');
  const format: ImageFormat =
    outMime === 'image/png' ? 'png' : outMime === 'image/webp' ? 'webp' : outMime === 'image/avif' ? 'avif' : 'jpeg';
  let tries = 0;
  const out = options.maxBytes
    ? (
        await searchTargetQuality(async (q) => {
          sendProgress(Math.min(90, 60 + tries++ * 4), `Trying quality ${q}…`);
          return encodeCanvas(canvas, ctx, format, q);
        }, options.maxBytes, TARGET_MIN_QUALITY, 100)
      ).bytes
    : await encodeCanvas(canvas, ctx, format, RESIZE_QUALITY);
  sendProgress(95, 'Finalizing…');
  return out;
}

/** A function that gives the pixels scaled to `width × height`, always from the full-size original. */
function scaler(data: ImageData): (width: number, height: number) => ImageData {
  const source = createCanvas2D(data.width, data.height);
  source.ctx.putImageData(data, 0, 0);
  return (width, height) => {
    const { ctx } = createCanvas2D(width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source.canvas, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  };
}

export interface CompressImageResult {
  buffer: ArrayBuffer;
  stats: CompressImageStats;
}

/**
 * Compress an image at a quality, or to fit a target size.
 *
 * The image is decoded to pixels and re-encoded, so nothing but pixels is
 * carried over (no EXIF). For JPEG, transparent pixels are composited onto
 * white first. Nothing is resized.
 *
 * The input's own bytes come back instead of the encode when the encode is not
 * smaller — in quality mode always, and in target mode only when the original
 * already fits, is the same format that was asked for, and is smaller. The
 * returned `stats.mime` is sniffed from the bytes returned, so it is always
 * their real format.
 */
export async function compressImage(
  buffer: ArrayBuffer,
  options: CompressImageOptions,
  sendProgress: ProgressFn,
): Promise<CompressImageResult> {
  sendProgress(5, 'Decoding image…');
  const format: CompressImageFormat = options.format;
  const originalMime = sniffImageMime(new Uint8Array(buffer));
  const data = await bufferToImageData(buffer);
  let { width, height } = data;

  let flattenedOnWhite = false;
  if (format === 'jpeg' && hasTransparency(data.data)) {
    flattenOnWhite(data.data);
    flattenedOnWhite = true;
  }

  const sourceSize = { width, height };
  const base = () => ({
    width,
    height,
    flattenedOnWhite,
    encodedFormat: format,
    ...(width !== sourceSize.width || height !== sourceSize.height ? { shrunkFrom: sourceSize } : {}),
  });
  const original = (encoded: ArrayBuffer, quality: number | null, target?: CompressImageStats['target']): CompressImageResult => ({
    buffer,
    stats: {
      ...base(),
      mime: originalMime ?? 'application/octet-stream',
      encodedQuality: quality,
      encodedBytes: encoded.byteLength,
      returnedOriginal: true,
      target,
    },
  });
  const encodedResult = (encoded: ArrayBuffer, quality: number | null, target?: CompressImageStats['target']): CompressImageResult => ({
    buffer: encoded,
    stats: {
      ...base(),
      mime: sniffImageMime(new Uint8Array(encoded)) ?? mimeForFormat(format),
      encodedQuality: quality,
      encodedBytes: encoded.byteLength,
      returnedOriginal: false,
      target,
    },
  });

  if (options.mode === 'target-size' && options.targetBytes && hasQuality(format)) {
    const targetBytes = options.targetBytes;
    const shrink = !!options.shrinkPixels;
    let tries = 0;
    const encodeStep = (pixels: ImageData) => async (q: number) => {
      sendProgress(Math.min(90, 15 + tries++ * 5), `Trying quality ${q}…`);
      return encodeImageData(pixels, format, q);
    };
    const floor = shrink ? TARGET_SHRINK_MIN_QUALITY : TARGET_MIN_QUALITY;
    let found = await searchTargetQuality(encodeStep(data), targetBytes, floor, TARGET_MAX_QUALITY);
    // Quality alone cannot get there: make the picture smaller until it does, always from the full-size pixels.
    if (shrink && !found.met) {
      const scaleTo = scaler(data);
      let side = 1;
      for (let step = 0; step < MAX_SHRINK_STEPS && !found.met; step++) {
        side *= nextShrinkFactor(found.bytes.byteLength, targetBytes);
        const w = Math.max(MIN_SHRINK_SIDE, Math.round(sourceSize.width * side));
        const h = Math.max(MIN_SHRINK_SIDE, Math.round(sourceSize.height * side));
        if (w === width && h === height) break;
        sendProgress(Math.min(90, 15 + tries * 5), 'Making the picture smaller…');
        const scaled = scaleTo(w, h);
        width = w;
        height = h;
        found = await searchTargetQuality(encodeStep(scaled), targetBytes, floor, TARGET_MAX_QUALITY);
      }
    }
    sendProgress(95, 'Finalizing…');
    // The original's bytes are only an answer while the picture is the same size.
    if (width !== sourceSize.width || height !== sourceSize.height) {
      const sameFormatFits = originalMime === mimeForFormat(format) && buffer.byteLength <= targetBytes && buffer.byteLength < found.bytes.byteLength;
      if (sameFormatFits) {
        width = sourceSize.width;
        height = sourceSize.height;
        return original(found.bytes, found.quality, { bytes: targetBytes, met: true });
      }
      return encodedResult(found.bytes, found.quality, { bytes: targetBytes, met: found.met });
    }
    const sameFormat = originalMime === mimeForFormat(format);
    const originalSmaller = buffer.byteLength < found.bytes.byteLength;
    if (found.met) {
      if (sameFormat && originalSmaller && buffer.byteLength <= targetBytes) {
        return original(found.bytes, found.quality, { bytes: targetBytes, met: true });
      }
      return encodedResult(found.bytes, found.quality, { bytes: targetBytes, met: true });
    }
    // Missed: hand back the smallest reached — the original, where that is allowed.
    if (sameFormat && originalSmaller) {
      return original(found.bytes, found.quality, { bytes: targetBytes, met: buffer.byteLength <= targetBytes });
    }
    return encodedResult(found.bytes, found.quality, { bytes: targetBytes, met: false });
  }

  sendProgress(30, 'Compressing…');
  const quality = hasQuality(format) ? Math.max(1, Math.min(100, Math.round(options.quality ?? 75))) : null;
  const encoded = await encodeImageData(data, format, quality ?? undefined);
  sendProgress(90, 'Finalizing…');
  // PNG cannot aim at a size; in target mode it still reports whether it fits.
  const target =
    options.mode === 'target-size' && options.targetBytes
      ? { bytes: options.targetBytes, met: Math.min(encoded.byteLength, buffer.byteLength) <= options.targetBytes }
      : undefined;
  return encoded.byteLength >= buffer.byteLength && originalMime
    ? original(encoded, quality, target)
    : encodedResult(encoded, quality, target && { ...target, met: encoded.byteLength <= target.bytes });
}

/**
 * Convert an image to another format: decode it as it is shown (EXIF
 * orientation applied; HEIC and AVIF through their codecs where the browser
 * cannot), then encode its pixels as the target. Nothing is resized.
 *
 * Transparency is kept where the target can store it (PNG, WebP, AVIF). JPEG
 * cannot, so transparent pixels are composited onto white there, and only
 * there. Quality applies to JPEG, WebP and AVIF; PNG is lossless. Only pixels
 * are written: EXIF and other metadata are not copied. The stats are read from
 * the bytes returned, so they are true of the file that downloads.
 */
export async function convertImage(
  buffer: ArrayBuffer,
  options: ConvertImageOptions,
  sendProgress: ProgressFn,
): Promise<ConvertImageResult> {
  sendProgress(10, 'Decoding image…');
  const format = options.format;
  const inputMime = sniffImageMime(new Uint8Array(buffer));
  const data = await bufferToImageData(buffer);
  const hadTransparency = hasTransparency(data.data);
  const flattenedOnWhite = format === 'jpeg' && hadTransparency;
  if (flattenedOnWhite) flattenOnWhite(data.data);

  sendProgress(40, 'Encoding…');
  const quality = hasQuality(format) ? Math.max(1, Math.min(100, Math.round(options.quality ?? 85))) : null;
  const out = await encodeImageData(data, format, quality ?? undefined);
  sendProgress(95, 'Finalizing…');
  return {
    buffer: out,
    stats: {
      mime: sniffImageMime(new Uint8Array(out)) ?? mimeForFormat(format),
      width: data.width,
      height: data.height,
      quality,
      hadTransparency,
      flattenedOnWhite,
      inputMime,
    },
  };
}

export interface ConvertImageResult {
  buffer: ArrayBuffer;
  stats: ConvertImageStats;
}
