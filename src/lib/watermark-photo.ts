/**
 * Watermarking a photo of an ID.
 *
 * The same watermark as the PDF one — the same sentence, the same tiling, the
 * same opacity and angle, laid out by the same `layoutWatermark` — drawn onto
 * the picture's pixels. A photo has no page size, so it is laid out on a
 * virtual page whose SHORT side is `REFERENCE_SHORT_SIDE_PT` points (an A4's
 * width): 22 pt text then looks the same relative to a photo of a card as it
 * does to a PDF page, whatever the photo's resolution.
 *
 * The picture is decoded the way it is shown (EXIF orientation applied; HEIC
 * and AVIF through their codecs), so the result is upright. It is drawn onto a
 * fresh canvas and encoded again, which writes no EXIF, XMP, GPS or ICC
 * profile: the output holds the pixels and nothing else. PNG stays PNG;
 * everything else becomes a JPEG.
 */
import { decodeToBitmap } from './image-codec';
import { canvasToBlob, createCanvas2D } from './canvas-2d';
import { REENCODE_JPEG_QUALITY, sniffImageType } from './image-for-pdf';
import { layoutWatermark } from './watermark-layout';
import { WATERMARK_FONTS, type WatermarkFont } from './watermark-fonts';

/** A4's width in points: the short side of the virtual page a photo is laid out on. */
export const REFERENCE_SHORT_SIDE_PT = 595;

export interface PhotoWatermarkOptions {
  text: string;
  font?: WatermarkFont;
  /** Points on the virtual page. */
  fontSize: number;
  /** `#rrggbb`. */
  color?: string;
  /** 0–1. */
  opacity: number;
  /** Degrees, clockwise on screen. */
  rotation: number;
  /** Points between neighbouring copies. */
  spacing: number;
}

export interface WatermarkedPhoto {
  blob: Blob;
  mime: 'image/jpeg' | 'image/png';
  extension: 'jpg' | 'png';
  width: number;
  height: number;
}

/** What a photo is saved as: PNG stays PNG, everything else is a JPEG. */
export async function outputKind(file: Blob): Promise<'png' | 'jpeg'> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return sniffImageType(head) === 'png' ? 'png' : 'jpeg';
}

/** The output's file name: the original's, "-watermarked", and the new extension. */
export function watermarkedPhotoName(inputName: string, extension: 'jpg' | 'png'): string {
  const base = inputName.replace(/\.[^.]+$/, '') || 'photo';
  return `${base}-watermarked.${extension}`;
}

/** Draw the tiled watermark over everything already on a canvas of `width` × `height` pixels. */
export function drawPhotoWatermark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  options: PhotoWatermarkOptions,
): number {
  const font: WatermarkFont = options.font ?? 'Helvetica-Bold';
  const scale = Math.min(width, height) / REFERENCE_SHORT_SIDE_PT; // pixels per point
  const layout = layoutWatermark(
    { widthPt: width / scale, heightPt: height / scale },
    { type: 'text', text: options.text, font, fontSize: options.fontSize, rotation: options.rotation, placement: 'tiled', spacing: options.spacing },
  );
  if (layout.placements.length === 0) return 0;

  const css = WATERMARK_FONTS.find((f) => f.value === font)?.css ?? 'sans-serif';
  const boxW = layout.boxWidthPt * scale;
  const boxH = layout.boxHeightPt * scale;
  const size = options.fontSize * scale;
  ctx.save();
  ctx.font = `bold ${size}px ${css}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = options.color ?? '#000000';
  ctx.globalAlpha = options.opacity;
  // The browser's font is not the PDF font: stretch the text to the width the standard font gives it, as the PDF preview does.
  const measured = ctx.measureText(options.text).width;
  const stretch = measured > 0 ? boxW / measured : 1;
  for (const p of layout.placements) {
    const cx = (p.rect.x + p.rect.width / 2) * width;
    const cy = (p.rect.y + p.rect.height / 2) * height;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((p.rotation * Math.PI) / 180);
    ctx.scale(stretch, 1);
    ctx.fillText(options.text, -boxW / 2 / stretch, boxH / 2 - layout.baselinePt * scale);
    ctx.restore();
  }
  ctx.restore();
  return layout.placements.length;
}

/** Watermark a photo and encode it afresh, upright, with no metadata. */
export async function watermarkPhoto(file: Blob, options: PhotoWatermarkOptions): Promise<WatermarkedPhoto> {
  const kind = await outputKind(file);
  const bitmap = await decodeToBitmap(file);
  try {
    const { canvas, ctx } = createCanvas2D(bitmap.width, bitmap.height);
    if (kind === 'jpeg') {
      // A JPEG has no transparency: put the picture on white, not black.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0);
    drawPhotoWatermark(ctx, canvas.width, canvas.height, options);
    const mime = kind === 'png' ? 'image/png' : 'image/jpeg';
    const blob = await canvasToBlob(canvas, mime, kind === 'jpeg' ? REENCODE_JPEG_QUALITY : undefined);
    return { blob, mime, extension: kind === 'png' ? 'png' : 'jpg', width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}
