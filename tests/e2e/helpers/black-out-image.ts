import { type Page, expect } from '@playwright/test';
import { expectDownload, uploadBuffer } from './harness';
import { exifTiff, FIXTURE_XMP, jpegWith, pngWith } from '../fixtures/photo-metadata';
import { openOptions } from './compress-image';

export { openOptions };

/**
 * Helpers for Black Out Part of a Photo. What they check is files: the bytes
 * that download, decoded in the browser to pixels.
 */

export const SIZE = { width: 320, height: 200 };
export type PointerKind = 'mouse' | 'touch' | 'pen';
export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * A busy test picture drawn in the browser: a colour gradient with rows of
 * black strokes on white, as dense as small text. Returns PNG and JPEG bytes.
 */
export async function makePicture(page: Page): Promise<{ png: Buffer; jpg: Buffer }> {
  const out = await page.evaluate(async ({ width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#2a6fdb');
    gradient.addColorStop(1, '#e0702a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    // Lines of "text": white bars with black strokes, on an 8 px grid.
    for (let row = 0; row < 8; row++) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(16, 16 + row * 24, 288, 16);
      ctx.fillStyle = '#000000';
      for (let col = 0; col < 36; col++) {
        if ((col * 7 + row * 3) % 5 < 3) ctx.fillRect(16 + col * 8, 16 + row * 24, 4, 16);
      }
    }
    const b64 = async (type: string) => {
      const blob: Blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b!), type, 0.95));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const byte of bytes) s += String.fromCharCode(byte);
      return btoa(s);
    };
    return { png: await b64('image/png'), jpg: await b64('image/jpeg') };
  }, SIZE);
  return { png: Buffer.from(out.png, 'base64'), jpg: Buffer.from(out.jpg, 'base64') };
}

/** The picture with a location, a camera, a caption and a colour profile in it, as a phone or editor writes them. */
export function withMetadata(pictures: { png: Buffer; jpg: Buffer }) {
  return {
    png: pngWith(pictures.png, { tiff: exifTiff({ gps: true }), text: true, time: true, icc: true }),
    jpg: jpegWith(pictures.jpg, { tiff: exifTiff({ gps: true, thumbnail: true }), xmp: FIXTURE_XMP, iptc: true, comment: 'Eiffel', icc: true }),
  };
}

/** Open the tool with an in-memory image and wait until it is drawn. */
export async function openBlackOut(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, path = '/black-out-image') {
  await page.goto(path);
  await uploadBuffer(page, file);
  await expect(page.getByTestId('workspace')).toBeVisible();
  const img = page.getByTestId('compare-before');
  await expect(img).toBeVisible({ timeout: 45_000 });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0)), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId('overlay-layer')).toBeVisible();
}

async function layerBox(page: Page) {
  // On a phone the page scrolls: if the picture is partly off screen or under the
  // sticky header, bring it to the middle first, as a person would before putting a
  // finger on it. A picture already in plain view is left where it is.
  await page.getByTestId('overlay-layer').evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 96 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', inline: 'center' });
  });
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await page.getByTestId('overlay-layer').boundingBox());
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
  const box = await page.getByTestId('overlay-layer').boundingBox();
  if (!box) throw new Error('overlay layer has no box');
  return box;
}

/**
 * Drag a box from one corner of `rect` (fractions of the image, which may run
 * past the edge) to the other. A mouse drag is a real mouse; touch and pen are
 * pointer events with that `pointerType`, as a finger or stylus sends them.
 */
export async function drawBox(page: Page, rect: ViewRect, kind: PointerKind = 'mouse') {
  // On a phone drawing is an explicit choice (a swipe scrolls by default): choose it first.
  if ((await page.getByTestId('overlay-layer').getAttribute('data-draw')) !== 'on') await page.getByTestId('draw-toggle').click();
  const before = await page.getByTestId('overlay-item').count();
  const box = await layerBox(page);
  const x1 = box.x + rect.x * box.width;
  const y1 = box.y + rect.y * box.height;
  const x2 = box.x + (rect.x + rect.width) * box.width;
  const y2 = box.y + (rect.y + rect.height) * box.height;
  if (kind === 'mouse') {
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 });
    await page.mouse.move(x2, y2, { steps: 4 });
    await page.mouse.up();
  } else {
    await page.getByTestId('overlay-layer').evaluate(
      (el, { x1, y1, x2, y2, kind }) => {
        const fire = (type: string, x: number, y: number) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              pointerId: kind === 'pen' ? 21 : 11,
              pointerType: kind,
              isPrimary: true,
              button: type === 'pointermove' ? -1 : 0,
              buttons: type === 'pointerup' ? 0 : 1,
              pressure: type === 'pointerup' ? 0 : 0.5,
              clientX: x,
              clientY: y,
              bubbles: true,
              cancelable: true,
              composed: true,
            }),
          );
        fire('pointerdown', x1, y1);
        for (let i = 1; i <= 6; i++) fire('pointermove', x1 + ((x2 - x1) * i) / 6, y1 + ((y2 - y1) * i) / 6);
        fire('pointerup', x2, y2);
      },
      { x1, y1, x2, y2, kind },
    );
  }
  await expect(page.getByTestId('overlay-item')).toHaveCount(before + 1);
}

/** Where a box is on screen, in pixels of the image (the layer is exactly the image). */
export async function boxPixels(page: Page, index = 0): Promise<ViewRect> {
  const layer = await layerBox(page);
  const box = await page.getByTestId('overlay-item').nth(index).boundingBox();
  if (!box) throw new Error('box has no rectangle');
  return {
    x: ((box.x - layer.x) / layer.width) * SIZE.width,
    y: ((box.y - layer.y) / layer.height) * SIZE.height,
    width: (box.width / layer.width) * SIZE.width,
    height: (box.height / layer.height) * SIZE.height,
  };
}

/** Press "Cover the boxes", wait for the download in its place, and download the file. */
export async function coverAndDownload(page: Page) {
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
  return expectDownload(page, () => page.getByTestId('download-button').click(), { timeout: 90_000 });
}

/** The pixels of an encoded image, as the browser decodes it. */
export async function decodePixels(page: Page, bytes: Buffer): Promise<Pixels> {
  const out = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const bitmap = await createImageBitmap(new Blob([arr]));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let s = '';
    for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192));
    return { width: bitmap.width, height: bitmap.height, b64: btoa(s) };
  }, bytes.toString('base64'));
  return { width: out.width, height: out.height, data: new Uint8ClampedArray(Buffer.from(out.b64, 'base64')) };
}

export const at = (p: Pixels, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];

/** Visit every pixel inside the rectangle, shrunk by `inset` pixels on each side. */
export function insideOf(r: ViewRect, inset: number, visit: (x: number, y: number) => void) {
  for (let y = Math.ceil(r.y + inset); y < Math.floor(r.y + r.height - inset); y++)
    for (let x = Math.ceil(r.x + inset); x < Math.floor(r.x + r.width - inset); x++) visit(x, y);
}

/** Visit every pixel more than `margin` pixels outside the rectangle. */
export function outsideOf(p: Pixels, r: ViewRect, margin: number, visit: (x: number, y: number) => void) {
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      if (x >= r.x - margin && x < r.x + r.width + margin && y >= r.y - margin && y < r.y + r.height + margin) continue;
      visit(x, y);
    }
}

/** Variance of the red channel over the rectangle (inset). */
export function variance(p: Pixels, r: ViewRect, inset = 0) {
  const v: number[] = [];
  insideOf(r, inset, (x, y) => v.push(at(p, x, y)[0]));
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length;
}
