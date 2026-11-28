import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { PageDiagnostics, assertImage, uploadBuffer } from '../helpers/harness';
import { decodeImage, halvesImage, openOptions, resizeAndDownload } from '../helpers/resize-image';
import {
  EXAM_PHOTO_SPECS,
  NOTICE_LINE,
  fitWithin,
  maxBytesFor,
  minBytesFor,
  rangeVerdict,
} from '../../../src/lib/exam-photo-presets';
import { getLandingBySlug } from '../../../src/lib/landing-pages';

/**
 * Exam photo and signature pages: Resize Image with one exam's rules. Each test
 * loads the preset, processes a seeded picture (the 1200×800 photo fixture, or
 * the 1600×1200 signature photo) and reads the DOWNLOADED file: its format from
 * its first bytes, its pixel size from decoding it, and its byte size.
 */

const PHOTO_SOURCE = { width: 1200, height: 800 };
const SIGNATURE_SOURCE = { width: 1400, height: 600 };

/**
 * Seeded pictures made in the browser, with the detail a real photograph or a
 * scan has (so a small output is not a flat, tiny file): a photo of many
 * shapes and shading, and a signature scan on grainy, blotchy paper.
 */
async function seededPicture(page: Page, kind: 'photo' | 'signature'): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ({ kind, width, height }) => {
      let seed = kind === 'photo' ? 20261128 : 20261129;
      const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      if (kind === 'photo') {
        const g = ctx.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, 'rgb(240,240,240)');
        g.addColorStop(1, 'rgb(150,160,175)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
        for (let i = 0; i < 900; i++) {
          const r = 6 + random() * 70;
          ctx.fillStyle = `rgba(${Math.floor(random() * 255)},${Math.floor(random() * 255)},${Math.floor(random() * 255)},${0.2 + random() * 0.6})`;
          ctx.beginPath();
          ctx.arc(random() * width, random() * height, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = 'rgb(246,244,236)';
        ctx.fillRect(0, 0, width, height);
        for (let i = 0; i < 700; i++) {
          const v = 200 + Math.floor(random() * 50);
          ctx.fillStyle = `rgba(${v},${v - 4},${v - 14},${0.15 + random() * 0.4})`;
          ctx.beginPath();
          ctx.arc(random() * width, random() * height, 4 + random() * 40, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = 'rgb(20,30,120)';
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let k = 0; k < 90; k++) {
          const x = 120 + k * 13;
          const y = height / 2 + Math.sin(k / 3.2) * 150 * Math.cos(k / 17) + (random() - 0.5) * 24;
          if (k) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.92));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const b of buf) s += String.fromCharCode(b);
      return btoa(s);
    },
    { kind, ...(kind === 'photo' ? PHOTO_SOURCE : SIGNATURE_SOURCE) },
  );
  return Buffer.from(b64, 'base64');
}

for (const spec of EXAM_PHOTO_SPECS) {
  test.describe(`/${spec.slug}/`, () => {
    test('shows the requirements, their source and the check-the-notice line', async ({ page }) => {
      const diag = new PageDiagnostics(page);
      await page.goto(`/${spec.slug}/`);
      const box = page.getByTestId('exam-requirements');
      await expect(box).toContainText(`as of ${spec.asOf}`);
      await expect(box.getByRole('link', { name: spec.noticeName })).toHaveAttribute('href', spec.sourceUrl);
      await expect(page.getByTestId('notice-line')).toHaveText(NOTICE_LINE);
      for (const p of spec.presets) await expect(box).toContainText(`${p.minKb}–${p.maxKb} KB`);
      expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
    });

    for (const [i, preset] of spec.presets.entries()) {
      test(`${preset.label}: the downloaded file is a JPEG within ${preset.minKb}–${preset.maxKb} KB at the stated size`, async ({ page }) => {
        await page.goto(`/${spec.slug}/`);
        const source = preset.id === 'photo' ? PHOTO_SOURCE : SIGNATURE_SOURCE;
        await uploadBuffer(page, { name: `${preset.id}.jpg`, mimeType: 'image/jpeg', buffer: await seededPicture(page, preset.id) });
        await expect(page.getByTestId('workspace')).toBeVisible();
        await expect(page.getByTestId('stage-status')).toContainText('Output');

        // The first preset is applied on load; any other is chosen.
        await openOptions(page);
        if (i > 0) await page.getByTestId(`form-preset-${preset.id}`).click();
        await expect(page.getByTestId(`form-preset-${preset.id}`)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByLabel('Largest file (KB)')).toHaveValue(String(preset.maxKb));

        const expected =
          preset.width && preset.height
            ? { width: preset.width, height: preset.height }
            : fitWithin(source.width, source.height, preset.maxSide!);
        await expect(page.getByLabel('Width (px)')).toHaveValue(String(expected.width));
        await expect(page.getByLabel('Height (px)')).toHaveValue(String(expected.height));

        const { bytes, name } = await resizeAndDownload(page);
        assertImage(bytes, 'jpeg');
        expect(name).toMatch(/\.jpg$/);
        const img = await decodeImage(page, bytes);
        expect({ width: img.width, height: img.height }).toEqual(expected);
        expect(bytes.length, 'at most the largest file').toBeLessThanOrEqual(maxBytesFor(preset.maxKb));
        // IBPS asks for at least 10 KB at only 140 × 60 pixels (1.2 bytes a pixel), which a
        // JPEG of an ordinary scan does not reach at any quality. The tool cannot pad a file,
        // so there it must say so; the page tells the visitor in its FAQ too.
        const verdict = rangeVerdict(bytes.length, preset.minKb, preset.maxKb);
        if (spec.slug === 'ibps-photo-signature-size' && preset.id === 'signature') {
          expect(['within', 'under']).toContain(verdict);
          await expect(page.getByTestId('fact-limit')).toHaveAttribute('data-verdict', verdict);
          if (verdict === 'under') await expect(page.getByTestId('fact-limit')).toContainText('Under the 10 KB minimum');
        } else {
          expect(bytes.length, 'at least the smallest file').toBeGreaterThanOrEqual(minBytesFor(preset.minKb));
          expect(verdict).toBe('within');
          await expect(page.getByTestId('fact-limit')).toHaveAttribute('data-verdict', 'within');
        }
      });
    }
  });
}

test.describe('Exam photo pages: a limit makes it a JPEG', () => {
  test('a PNG goes in, a JPEG within the limit comes out', async ({ page }) => {
    const spec = EXAM_PHOTO_SPECS[0]; // IBPS photograph: 200 × 230, 20–50 KB
    const preset = spec.presets[0];
    await page.goto(`/${spec.slug}/`);
    const png = await halvesImage(page, { width: 900, height: 1000, type: 'image/png' });
    await uploadBuffer(page, { name: 'photo.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('stage-status')).toContainText('JPEG');
    const { bytes, name } = await resizeAndDownload(page);
    assertImage(bytes, 'jpeg');
    expect(name).toMatch(/\.jpg$/);
    const img = await decodeImage(page, bytes);
    expect({ width: img.width, height: img.height }).toEqual({ width: preset.width, height: preset.height });
    expect(bytes.length).toBeLessThanOrEqual(maxBytesFor(preset.maxKb));
  });

  test('a file already at the stated pixel size is still compressed to the limit', async ({ page }) => {
    const spec = EXAM_PHOTO_SPECS[0];
    const preset = spec.presets[0];
    await page.goto(`/${spec.slug}/`);
    // The photo is 200 × 230 already but a noisy, large file.
    const noisy = await page.evaluate(
      async ({ w, h }) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        const data = ctx.createImageData(w, h);
        let seed = 7;
        for (let i = 0; i < data.data.length; i += 4) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const v = seed >>> 24;
          data.data[i] = v;
          data.data[i + 1] = (v * 3) & 255;
          data.data[i + 2] = (v * 7) & 255;
          data.data[i + 3] = 255;
        }
        ctx.putImageData(data, 0, 0);
        const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 1));
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (const b of buf) s += String.fromCharCode(b);
        return btoa(s);
      },
      { w: preset.width!, h: preset.height! },
    );
    const buffer = Buffer.from(noisy, 'base64');
    expect(buffer.length).toBeGreaterThan(maxBytesFor(preset.maxKb));
    await uploadBuffer(page, { name: 'noisy.jpg', mimeType: 'image/jpeg', buffer });
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeEnabled();
    const { bytes } = await resizeAndDownload(page);
    assertImage(bytes, 'jpeg');
    expect(bytes.length).toBeLessThanOrEqual(maxBytesFor(preset.maxKb));
  });
});

test.describe('Exam photo pages: registered like other task pages', () => {
  test('each has its own title and heading and links to Resize Image', async ({ page }) => {
    for (const spec of EXAM_PHOTO_SPECS) {
      const landing = getLandingBySlug(spec.slug)!;
      await page.goto(`/${spec.slug}/`);
      await expect(page).toHaveTitle(landing.pageTitle);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(landing.h1);
      await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /Resize Image/ }).first()).toHaveAttribute(
        'href',
        '/resize-image/',
      );
    }
  });
});
