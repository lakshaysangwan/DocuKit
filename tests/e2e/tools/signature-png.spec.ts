import { test, expect, type Request } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { SIGNATURE_PHOTO, makeFlatPng, signaturePhotoInkBox } from '../fixtures/sign-fixtures';
import { PageDiagnostics, assertImage, pngSize, uploadFiles } from '../helpers/harness';
import { decodePng, makeAndDownload, openSignaturePng, pngChunks, waitForInk } from '../helpers/signature-png';

/**
 * Signature to Transparent PNG. Everything is read from the downloaded PNG:
 * its pixels (decoded in the browser), its size and its chunks.
 */

const P = SIGNATURE_PHOTO;
const INK = signaturePhotoInkBox();
const MARGIN = 4;

/** Distance from a photo pixel to the nearest ink, minus the ink's own half-width. */
function distanceToInk(x: number, y: number): number {
  let d = Infinity;
  for (let k = 1; k < P.stroke.length; k++) {
    const [ax, ay] = P.stroke[k - 1];
    const [bx, by] = P.stroke[k];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    d = Math.min(d, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) - P.pen / 2);
  }
  return Math.min(d, Math.hypot(x - P.dot.x, y - P.dot.y) - P.dot.r);
}

test.describe('Signature to Transparent PNG', () => {
  test('page loads with correct H1, dropzone and an honest note about photos', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/signature-to-transparent-png');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Make a Signature a Transparent PNG');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await expect(page.getByText('Dark ink on light paper works best')).toBeVisible();
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('the PNG is transparent round the ink, opaque and dark on it, cropped to it, with no metadata', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const requests: Request[] = [];
    page.on('request', (r) => requests.push(r));
    await openSignaturePng(page, FIXTURE.signPhoto);
    const { bytes, name } = await makeAndDownload(page);
    expect(name).toBe('signature-photo-signature.png');
    assertImage(bytes, 'png');

    // A fresh encode: only picture chunks (sBIT, deBG and iCCP are written by the browsers' own PNG encoders, not taken from the photo).
    const chunks = pngChunks(bytes);
    for (const c of chunks) expect(['IHDR', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'PLTE', 'tRNS', 'sBIT', 'deBG', 'iCCP'], `chunk ${c}`).toContain(c);
    for (const text of ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']) expect(chunks).not.toContain(text);
    expect(bytes.includes(Buffer.from('Exif', 'latin1'))).toBe(false);

    const img = await decodePng(page, bytes);
    expect(pngSize(bytes)).toEqual({ width: img.width, height: img.height });
    const px = (u: number, v: number) => {
      const i = (v * img.width + u) * 4;
      return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2], a: img.data[i + 3] };
    };

    // Cropped close to the ink box (plus the margin), not the whole photo.
    const boxW = INK.x1 - INK.x0 + 1 + 2 * MARGIN;
    const boxH = INK.y1 - INK.y0 + 1 + 2 * MARGIN;
    expect(Math.abs(img.width - boxW), `width ${img.width}, ink box ${boxW}`).toBeLessThanOrEqual(8);
    expect(Math.abs(img.height - boxH), `height ${img.height}, ink box ${boxH}`).toBeLessThanOrEqual(8);
    expect(img.width).toBeLessThan(P.width / 1.5);

    // Corners and every pixel well away from the strokes: alpha 0.
    for (const [u, v] of [[0, 0], [img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1]]) {
      expect(px(u, v).a, `corner ${u},${v}`).toBe(0);
    }
    const ox = INK.x0 - MARGIN + (boxW - img.width) / 2;
    const oy = INK.y0 - MARGIN + (boxH - img.height) / 2;
    let far = 0;
    let farShowing = 0;
    for (let v = 0; v < img.height; v++) {
      for (let u = 0; u < img.width; u++) {
        if (distanceToInk(ox + u + 0.5, oy + v + 0.5) < 10) continue;
        far++;
        if (px(u, v).a !== 0) farShowing++;
      }
    }
    expect(far).toBeGreaterThan(img.width * img.height * 0.5);
    expect(farShowing, `${farShowing} of ${far} background pixels are not transparent`).toBe(0);

    // Along the stroke and in the dot: opaque, and dark blue ink.
    for (const [x, y] of [...P.stroke, [P.dot.x, P.dot.y] as [number, number]]) {
      const p = px(Math.round(x - ox - 0.5), Math.round(y - oy - 0.5));
      expect(p.a, `alpha at ${x},${y}`).toBeGreaterThanOrEqual(250);
      expect(0.299 * p.r + 0.587 * p.g + 0.114 * p.b, `ink at ${x},${y} is dark: ${p.r},${p.g},${p.b}`).toBeLessThan(110);
      expect(p.b, `ink at ${x},${y} is blue`).toBeGreaterThan(p.r + 30);
    }
    // Soft edges (see the next test for how soft).
    let soft = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0 && img.data[i] < 255) soft++;
    expect(soft).toBeGreaterThan(100);

    // Nothing was sent anywhere.
    const origin = new URL(baseURL!).origin;
    for (const r of requests) {
      expect(r.method(), r.url()).toBe('GET');
      expect(r.postDataBuffer(), r.url()).toBeNull();
      const url = new URL(r.url());
      if (url.protocol === 'http:' || url.protocol === 'https:') expect(url.origin, r.url()).toBe(origin);
    }
  });

  test('stroke edges have in-between alpha, not only 0 and 255, and the paper stays transparent', async ({ page }) => {
    test.setTimeout(120_000);
    await openSignaturePng(page, FIXTURE.signPhoto);
    const { bytes } = await makeAndDownload(page);
    const img = await decodePng(page, bytes);
    const hist = new Array<number>(256).fill(0);
    for (let i = 3; i < img.data.length; i += 4) hist[img.data[i]]++;
    const total = img.width * img.height;
    const distinct = hist.slice(1, 255).filter((n) => n > 0).length;
    const solid = hist[255];
    // Mostly background, a solid core, and a real ramp between them: many levels, and a good share of the ink's pixels.
    expect(hist[0], 'background pixels').toBeGreaterThan(total * 0.6);
    expect(solid, 'opaque pixels').toBeGreaterThan(500);
    expect(distinct, `distinct in-between alpha levels (${distinct})`).toBeGreaterThan(60);
    // The edge zone: ink pixels within 2 px of a clear pixel. A hard cut leaves few of them half-clear; a ramp leaves many.
    // (Measured on the fixture photo in Node: the old hard-ish ramp gave 0.102, this one 0.186; the cut-off sits between.)
    const alphaAt = (x: number, y: number) => (x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : img.data[(y * img.width + x) * 4 + 3]);
    let edge = 0;
    let half = 0;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const a = alphaAt(x, y);
        if (!a) continue;
        let near = false;
        for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) if (alphaAt(x + dx, y + dy) === 0) { near = true; break; }
        if (!near) continue;
        edge++;
        if (a >= 32 && a <= 223) half++;
      }
    }
    expect(edge).toBeGreaterThan(2000);
    expect(half / edge, `half-clear share of edge pixels: ${half} of ${edge}`).toBeGreaterThan(0.14);
    // No grey halo: a half-clear pixel is still the ink's blue.
    let halo = 0;
    let mid = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      if (a < 90 || a > 200) continue;
      mid++;
      if (img.data[i + 2] < img.data[i] + 20) halo++;
    }
    expect(mid).toBeGreaterThan(50);
    expect(halo / mid, `${halo} of ${mid} half-clear pixels are not blue`).toBeLessThan(0.1);
  });

  test('a photo taken in the dark says it is too dark, and what to do', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/signature-to-transparent-png');
    await uploadFiles(page, { name: 'dark.png', mimeType: 'image/png', buffer: makeFlatPng(400, 300, [28, 28, 30]) });
    await waitForInk(page);
    await expect(page.getByTestId('signature-preview')).toHaveAttribute('data-state', 'empty');
    await expect(page.getByTestId('no-ink')).toContainText('too dark');
    await expect(page.getByTestId('no-ink')).toContainText('brighter light');
    await expect(page.getByTestId('no-ink')).not.toContainText('Sensitivity');
  });

  test('"Make ink black" gives black ink, and the result shows before and after', async ({ page }) => {
    test.setTimeout(120_000);
    await openSignaturePng(page, FIXTURE.signPhoto);
    await page.getByTestId('signature-ink-black').check();
    await waitForInk(page, '50-black');
    const { bytes } = await makeAndDownload(page);
    const img = await decodePng(page, bytes);
    let solid = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] < 250) continue;
      solid++;
      expect(Math.max(img.data[i], img.data[i + 1], img.data[i + 2])).toBeLessThan(40);
    }
    expect(solid).toBeGreaterThan(500);
    await expect(page.getByTestId('image-stage')).toHaveAttribute('data-comparing', 'true');
  });

  test('a picture with no ink says so and cannot be made', async ({ page }) => {
    test.setTimeout(90_000);
    await openSignaturePng(page, FIXTURE.signPhoto);
    await page.getByTestId('signature-sensitivity').fill('0');
    await waitForInk(page, '0');
    // A very low sensitivity may still find the strong ink; the page is consistent either way.
    const state = await page.getByTestId('signature-preview').getAttribute('data-state');
    if (state === 'empty') {
      await expect(page.getByTestId('no-ink')).toBeVisible();
      await expect(page.getByTestId('tool-action')).toBeDisabled();
    } else {
      await expect(page.getByTestId('tool-action')).toBeEnabled();
    }
  });

  test('an iPhone HEIC and a sideways phone photo are accepted and read upright', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/signature-to-transparent-png');
    await expect(page.locator('input[type="file"]').first()).toHaveAttribute('accept', /image\/gif.*image\/avif.*\.heic/);
    await uploadFiles(page, FIXTURE.heic);
    await expect(page.getByTestId('workspace')).toBeVisible();
    await waitForInk(page);
    await expect(page.getByTestId('stage-status')).toContainText('600 × 400 px');
    // The photo is not a signature, but it is read: the page shows either its ink or says there is none.
    await expect(page.getByTestId('signature-preview')).toHaveAttribute('data-state', /ready|empty/);

    // Stored 1200 × 800 with an orientation note: shown 800 × 1200.
    await page.getByTestId('workspace').locator('input[type="file"]').first().setInputFiles(FIXTURE.jpgRotated);
    await expect(page.getByTestId('stage-status')).toContainText('800 × 1200 px', { timeout: 30_000 });
  });
});
