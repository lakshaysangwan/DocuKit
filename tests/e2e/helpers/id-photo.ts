import { type Page, expect } from '@playwright/test';
import { expectDownload, uploadFiles } from './harness';
import { openOptions } from './watermark';

/**
 * Helpers for the ID-copy pages' photo path. What they check is the file that
 * downloads: its bytes parsed in Node, and its pixels decoded in the browser and
 * compared with the original photo's pixels. Nothing here uses the app's code.
 */

export { openOptions };

/** Open an ID-copy page with a photo and wait until it is shown. */
export async function openWithPhoto(page: Page, slug: string, photo: string) {
  await page.goto(`/${slug}`);
  await uploadFiles(page, photo);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('stage-status')).toContainText('Your photo', { timeout: 45_000 });
}

/** Press Add watermark and download the image. */
export async function watermarkPhotoAndDownload(page: Page) {
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
  return expectDownload(page, () => page.getByTestId('download-button').click());
}

export interface PixelReport {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  /** Largest difference between the mean colours of an 8 × 8 grid over the output and over the original. */
  gridDiff: number;
  /** The same against the original turned a quarter: it must be much bigger. */
  sidewaysGridDiff: number;
  /** Share of pixels whose colour changed by more than 20 in some channel. */
  changed: number;
  /** The same for each quarter of the picture: top left, top right, bottom left, bottom right. */
  quarters: number[];
  /** Share of changed pixels that got lighter rather than darker. */
  lighter: number;
}

/** Decode both images the way the browser shows them (orientation applied) and compare their pixels. */
export async function comparePixels(page: Page, original: Buffer, output: Buffer): Promise<PixelReport> {
  return page.evaluate(
    async ([a, b]) => {
      const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const read = async (b64: string, w?: number, h?: number, turn = false) => {
        const bitmap = await createImageBitmap(new Blob([bytes(b64)]));
        const width = w ?? bitmap.width;
        const height = h ?? bitmap.height;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        if (turn) {
          ctx.translate(width / 2, height / 2);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(bitmap, -height / 2, -width / 2, height, width);
        } else ctx.drawImage(bitmap, 0, 0, width, height);
        const out = { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, width, height).data };
        bitmap.close();
        return out;
      };
      const original = await read(a);
      const out = await read(b);
      const sideways = await read(a, out.width, out.height, true);
      const W = out.width;
      const H = out.height;
      const grid = (data: Uint8ClampedArray) => {
        const sums = new Float64Array(8 * 8 * 3);
        const counts = new Float64Array(8 * 8);
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const cell = Math.floor((y * 8) / H) * 8 + Math.floor((x * 8) / W);
            const i = (y * W + x) * 4;
            sums[cell * 3] += data[i];
            sums[cell * 3 + 1] += data[i + 1];
            sums[cell * 3 + 2] += data[i + 2];
            counts[cell]++;
          }
        }
        return sums.map((v, i) => v / counts[Math.floor(i / 3)]);
      };
      const worst = (x: Float64Array, y: Float64Array) => x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
      const gOut = grid(out.data);
      const gridDiff = original.width === W && original.height === H ? worst(gOut, grid(original.data)) : 255;
      const sidewaysGridDiff = worst(gOut, grid(sideways.data));
      const changedIn = [0, 0, 0, 0];
      const total = [0, 0, 0, 0];
      let lighter = 0;
      let changed = 0;
      if (original.width === W && original.height === H) {
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const q = (y < H / 2 ? 0 : 2) + (x < W / 2 ? 0 : 1);
            total[q]++;
            const i = (y * W + x) * 4;
            let max = 0;
            let signed = 0;
            for (let c = 0; c < 3; c++) {
              const d = out.data[i + c] - original.data[i + c];
              if (Math.abs(d) > Math.abs(max)) max = d;
              signed += d;
            }
            if (Math.abs(max) > 20) {
              changedIn[q]++;
              changed++;
              if (signed > 0) lighter++;
            }
          }
        }
      }
      return {
        width: W,
        height: H,
        originalWidth: original.width,
        originalHeight: original.height,
        gridDiff,
        sidewaysGridDiff,
        changed: changed / (W * H),
        quarters: changedIn.map((n, q) => n / Math.max(total[q], 1)),
        lighter: changed ? lighter / changed : 0,
      };
    },
    [original.toString('base64'), output.toString('base64')] as const,
  );
}

/** Share of pixels that differ by more than 20 in some channel between two images of the same size. */
export async function differingShare(page: Page, first: Buffer, second: Buffer): Promise<number> {
  return page.evaluate(
    async ([a, b]) => {
      const read = async (b64: string) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        return { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
      };
      const x = await read(a);
      const y = await read(b);
      if (x.width !== y.width || x.height !== y.height) return 1;
      let n = 0;
      for (let i = 0; i < x.data.length; i += 4) {
        if (Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2])) > 20) n++;
      }
      return n / (x.width * x.height);
    },
    [first.toString('base64'), second.toString('base64')] as const,
  );
}

/** The PNG chunks that carry personal metadata (a colour profile or density a browser's encoder adds is not one). */
export const PNG_METADATA_CHUNKS = ['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME'];
