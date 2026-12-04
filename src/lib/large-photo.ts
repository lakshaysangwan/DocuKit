/**
 * What to do with a photo of a given pixel size. Pure logic, no browser calls,
 * so the decision is unit-tested.
 *
 * A big photo is not refused for being big: many phones shoot 48-50 MP (and
 * 108/200 MP modes), and those work. The only refusal is for a photo whose
 * decoded size is over what the browser's canvas can hold, or one the browser
 * actually fails to decode.
 */

/** Above this many pixels the photo is slow enough to deserve a "this may take a while" message. */
export const LARGE_PHOTO_PIXELS = 24_000_000;
/** Where a photo is shrunk to when the visitor accepts the offer (capped to fit the canvas limit). */
export const DOWNSCALE_TARGET_PIXELS = 24_000_000;
/**
 * Largest canvas area, in pixels, per engine family. iOS/iPadOS WebKit caps it
 * at 16,777,216 (4096 x 4096); Chromium's limit is 16384 x 16384 = 268,435,456
 * (Firefox allows more). Source: the browser test tables of the `canvas-size`
 * project (jhildenbiddle/canvas-size) and the WebKit source (MaxCanvasArea).
 * The table is only the first line of defence: a decode or draw that fails
 * anyway is reported the same way.
 */
export const IOS_CANVAS_AREA = 16_777_216;
export const DESKTOP_CANVAS_AREA = 268_435_456;

export type PhotoSizeVerdict = 'ok' | 'warn' | 'needs-downscale';

export interface BrowserHints {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}

/** The canvas area this browser can be expected to handle. */
export function canvasAreaLimit(env: BrowserHints): number {
  const ios = /iPad|iPhone|iPod/.test(env.userAgent) || (env.platform === 'MacIntel' && (env.maxTouchPoints ?? 0) > 1);
  return ios ? IOS_CANVAS_AREA : DESKTOP_CANVAS_AREA;
}

export function currentCanvasAreaLimit(): number {
  if (typeof navigator === 'undefined') return DESKTOP_CANVAS_AREA;
  return canvasAreaLimit({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  });
}

export function classifyPhotoSize(width: number, height: number, areaLimit: number): PhotoSizeVerdict {
  const area = width * height;
  if (area > areaLimit) return 'needs-downscale';
  return area > LARGE_PHOTO_PIXELS ? 'warn' : 'ok';
}

export function megapixels(width: number, height: number): number {
  return Math.max(1, Math.round((width * height) / 1e6));
}

/** Pixel count a shrunk copy is aimed at: 24 MP, or less where the canvas cannot hold that. */
export function shrinkTargetPixels(areaLimit: number): number {
  return Math.min(DOWNSCALE_TARGET_PIXELS, Math.floor(areaLimit * 0.9));
}

export function shrinkLabel(areaLimit: number): string {
  return `Shrink to ${Math.round(shrinkTargetPixels(areaLimit) / 1e6)} MP and continue`;
}

/** Same shape, fewer pixels: never upscales. */
export function downscaledSize(width: number, height: number, targetPixels: number): { width: number; height: number } {
  const area = width * height;
  if (area <= targetPixels) return { width, height };
  const s = Math.sqrt(targetPixels / area);
  return { width: Math.max(1, Math.floor(width * s)), height: Math.max(1, Math.floor(height * s)) };
}

export function largePhotoBusyMessage(width: number, height: number): string {
  return `Large photo (${megapixels(width, height)} MP) — this may take a little while…`;
}

export type TooLargeReason = 'canvas-limit' | 'failed';

export function tooLargeMessage(width: number, height: number, reason: TooLargeReason): string {
  const mp = megapixels(width, height);
  return reason === 'canvas-limit'
    ? `This photo is ${mp} megapixels (${width} × ${height} px), more than this browser can open at full size. Make it smaller with Resize Image first, then use it here.`
    : `This browser could not open this ${mp}-megapixel photo (${width} × ${height} px); it probably ran out of memory. Make it smaller with Resize Image first, then use it here.`;
}
