import { type Page, expect } from '@playwright/test';
import { expectDownload, expectImageRendered, uploadFiles } from './harness';

/** Helpers for Signature to Transparent PNG. What they check is the PNG that downloads. */

export async function openSignaturePng(page: Page, file: string) {
  await page.goto('/signature-to-transparent-png');
  await uploadFiles(page, file);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expectImageRendered(page.getByTestId('compare-before'), 45_000);
  await waitForInk(page);
}

/** Wait until the paper has been taken out with the current settings (optionally those named, e.g. "50-black"). */
export async function waitForInk(page: Page, inkFor?: string) {
  const preview = page.getByTestId('signature-preview');
  if (inkFor) await expect(preview).toHaveAttribute('data-ink-for', inkFor, { timeout: 30_000 });
  await expect(preview).toHaveAttribute('data-state', /ready|empty/, { timeout: 30_000 });
}

export async function makeAndDownload(page: Page) {
  await page.getByTestId('tool-action').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  return expectDownload(page, () => page.getByTestId('download-button').click());
}

export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

/** The pixels of a PNG as the browser decodes them (straight RGBA, transparent pixels have alpha 0). */
export async function decodePng(page: Page, bytes: Buffer): Promise<Rgba> {
  const r = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const bitmap = await createImageBitmap(new Blob([arr], { type: 'image/png' }), { premultiplyAlpha: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let out = '';
    for (let i = 0; i < data.length; i += 0x8000) out += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { width: bitmap.width, height: bitmap.height, b64: btoa(out) };
  }, bytes.toString('base64'));
  return { width: r.width, height: r.height, data: new Uint8Array(Buffer.from(r.b64, 'base64')) };
}

/** Chunk types of a PNG, in order. */
export function pngChunks(png: Buffer): string[] {
  const out: string[] = [];
  let pos = 8;
  while (pos + 12 <= png.length) {
    out.push(png.toString('latin1', pos + 4, pos + 8));
    pos += 12 + png.readUInt32BE(pos);
  }
  return out;
}
