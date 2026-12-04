import { test, expect, type Page } from '@playwright/test';
import { expectDownload, uploadBuffer } from '../helpers/harness';

/**
 * A 48-megapixel phone photo (8000 × 6000) is processed, not refused, and the
 * page says it is large while it works. The image is drawn in the browser from
 * a fixed seed (smooth bands plus a few seeded blocks), so the file stays
 * small and every run decodes the same pixels.
 */
const WIDTH = 8000;
const HEIGHT = 6000;
const BUSY = /Large photo \(48 MP\) — this may take a little while/;

async function bigJpeg(page: Page): Promise<Buffer> {
  await page.goto('/compress-image');
  const base64 = await page.evaluate(
    async ({ w, h }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#2a6fdb');
      g.addColorStop(1, '#e0702a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      let seed = 48;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `hsl(${Math.floor(rnd() * 360)} 70% 50%)`;
        ctx.fillRect(rnd() * w, rnd() * h, 400, 300);
      }
      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/jpeg', 0.8),
      );
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    { w: WIDTH, h: HEIGHT },
  );
  return Buffer.from(base64, 'base64');
}

test.describe('Large photos (48 MP)', () => {
  test.slow();

  for (const tool of ['compress-image', 'convert-image'] as const) {
    test(`${tool}: a 48 MP photo is read, says it is large, and is processed`, async ({ page }) => {
      const buffer = await bigJpeg(page);
      await page.goto(`/${tool}`);
      await uploadBuffer(page, { name: 'phone-48mp.jpg', mimeType: 'image/jpeg', buffer });
      await expect(page.getByText(BUSY).first()).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('file-info')).toContainText(`${WIDTH} × ${HEIGHT} px`, { timeout: 90_000 });
      await expect(page.getByText(/more than this browser can open/)).toHaveCount(0);

      await page.getByTestId('tool-action').click();
      await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 180_000 });
      const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
      expect(bytes.length).toBeGreaterThan(1000);
    });
  }

  test('image-to-pdf: a 48 MP photo becomes a page, not an error', async ({ page }) => {
    const buffer = await bigJpeg(page);
    await page.goto('/image-to-pdf');
    await uploadBuffer(page, { name: 'phone-48mp.jpg', mimeType: 'image/jpeg', buffer });
    await expect(page.getByText(BUSY).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('file-card')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('page-unreadable')).toHaveCount(0);
  });
});
