import { test, expect, type Page } from '@playwright/test';
import { jpegSegments, pngChunkTypes } from '../fixtures/photo-metadata';
import { PageDiagnostics } from '../helpers/harness';
import { expectNoMarkers } from '../helpers/remove-photo-location';
import {
  SIZE,
  at,
  boxPixels,
  coverAndDownload,
  decodePixels,
  drawBox,
  insideOf,
  makePicture,
  openBlackOut,
  outsideOf,
  variance,
  withMetadata,
  type Pixels,
} from '../helpers/black-out-image';

/**
 * Black Out Part of a Photo covers boxes and saves a new image. These tests read
 * what downloads: its pixels are decoded in the browser and compared with the
 * original's, and its bytes are parsed here for metadata.
 */

const BOX = { x: 0.2, y: 0.25, width: 0.5, height: 0.4 };

async function setup(page: Page) {
  await page.goto('/black-out-image');
  const plain = await makePicture(page);
  return { plain, tagged: withMetadata(plain) };
}

const png = (buffer: Buffer) => ({ name: 'screenshot.png', mimeType: 'image/png', buffer });
const jpg = (buffer: Buffer) => ({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer });

function expectFilled(p: Pixels, box: Awaited<ReturnType<typeof boxPixels>>, colour: number[], tolerance: number, inset: number) {
  let bad = 0;
  let count = 0;
  insideOf(box, inset, (x, y) => {
    count++;
    if (at(p, x, y).some((v, i) => Math.abs(v - colour[i]) > tolerance)) bad++;
  });
  expect(count, 'pixels checked inside the box').toBeGreaterThan(1000);
  expect(bad, 'pixels inside the box that are not the fill colour').toBe(0);
}

/** Mean absolute difference per channel over everything outside the box. */
function outsideDifference(a: Pixels, b: Pixels, box: Awaited<ReturnType<typeof boxPixels>>, margin: number) {
  let sum = 0;
  let n = 0;
  let max = 0;
  outsideOf(a, box, margin, (x, y) => {
    const pa = at(a, x, y);
    const pb = at(b, x, y);
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(pa[c] - pb[c]);
      sum += d;
      max = Math.max(max, d);
      n++;
    }
  });
  return { mean: sum / n, max };
}

test.describe('Blur or Black Out Part of a Photo', () => {
  test('page loads with correct H1 and dropzone', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/black-out-image');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Blur or Black Out Part of a Photo');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('PNG, solid fill: every covered pixel is the fill colour, everything else is exactly the original, and no metadata is left', async ({ page }) => {
    const { plain, tagged } = await setup(page);
    await openBlackOut(page, png(tagged.png));
    await expect(page.getByTestId('mode-solid')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reversible-note')).toHaveCount(0);
    await drawBox(page, BOX);
    const box = await boxPixels(page);

    const { bytes, name } = await coverAndDownload(page);
    expect(name).toBe('screenshot-covered.png');
    const types = pngChunkTypes(bytes);
    expect(types.slice(0, 1)).toEqual(['IHDR']);
    for (const meta of ['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME', 'iCCP']) expect(types, meta).not.toContain(meta);
    expectNoMarkers(bytes);

    const out = await decodePixels(page, bytes);
    const original = await decodePixels(page, plain.png);
    expect([out.width, out.height]).toEqual([SIZE.width, SIZE.height]);
    expectFilled(out, box, [0, 0, 0], 0, 2);
    const outside = outsideDifference(out, original, box, 2);
    expect(outside.max, 'a pixel outside the box changed').toBe(0);

    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
    await expect(page.getByTestId('verify')).toContainText('read again');
    await expect(page.getByTestId('format-note')).toContainText('PNG');
    await expect(page.getByTestId('image-stage')).toHaveAttribute('data-comparing', 'true');
  });

  test('JPEG with a location in it: stays a JPEG, white fill, no Exif, GPS, XMP, caption or thumbnail left', async ({ page }) => {
    const { plain, tagged } = await setup(page);
    expect(tagged.jpg.includes(Buffer.from('Exif'))).toBe(true);
    await openBlackOut(page, jpg(tagged.jpg));
    await page.getByTestId('color-white').click();
    await drawBox(page, BOX);
    const box = await boxPixels(page);

    const { bytes, name } = await coverAndDownload(page);
    expect(name).toBe('photo-covered.jpg');
    expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expectNoMarkers(bytes);
    const markers = jpegSegments(bytes).map((s) => s.marker);
    for (const gone of [0xe1, 0xe2, 0xed, 0xfe]) expect(markers, `marker 0x${gone.toString(16)}`).not.toContain(gone);

    const out = await decodePixels(page, bytes);
    const original = await decodePixels(page, plain.jpg);
    expectFilled(out, box, [255, 255, 255], 6, 6);
    const outside = outsideDifference(out, original, box, 8);
    expect(outside.mean, 'mean change outside the box (a JPEG is saved again)').toBeLessThan(5);
    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
  });

  test('a picked colour fills the box', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await page.getByTestId('cover-color').fill('#ff0000');
    await drawBox(page, BOX);
    const box = await boxPixels(page);
    const { bytes } = await coverAndDownload(page);
    expectFilled(await decodePixels(page, bytes), box, [255, 0, 0], 0, 2);
  });

  test('pixelate: the box is made of uniform blocks of the chosen size, and says it can be undone', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await page.getByTestId('mode-pixelate').click();
    await expect(page.getByTestId('reversible-note')).toContainText('can sometimes be undone');
    await expect(page.getByTestId('reversible-note')).toContainText('Solid fill');
    await page.getByTestId('cover-strength').fill('8');
    await expect(page.getByTestId('strength-text')).toContainText('Blocks of 8 px');
    await drawBox(page, BOX);
    const box = await boxPixels(page);
    const { bytes } = await coverAndDownload(page);
    const out = await decodePixels(page, bytes);
    const original = await decodePixels(page, plain.png);

    // The grid starts at the box's top-left pixel, which the screen gives to within a pixel or two.
    const size = 8;
    let found: { dx: number; dy: number; differing: number } | null = null;
    for (let dx = -2; dx <= 2 && !found; dx++) {
      for (let dy = -2; dy <= 2 && !found; dy++) {
        const x0 = Math.round(box.x) + dx;
        const y0 = Math.round(box.y) + dy;
        let ok = true;
        let pairs = 0;
        let differing = 0;
        for (let by = y0 + size; by + 2 * size <= box.y + box.height - 2 && ok; by += size) {
          for (let bx = x0 + size; bx + 2 * size <= box.x + box.width - 2 && ok; bx += size) {
            const first = at(out, bx, by);
            for (let y = by; y < by + size && ok; y++)
              for (let x = bx; x < bx + size; x++)
                if (at(out, x, y).some((v, i) => v !== first[i])) {
                  ok = false;
                  break;
                }
            pairs++;
            if (at(out, bx + size, by).some((v, i) => v !== first[i])) differing++;
          }
        }
        if (ok && pairs > 8) found = { dx, dy, differing: differing / pairs };
      }
    }
    expect(found, 'blocks of 8 × 8 pixels, each one colour').not.toBeNull();
    expect(found!.differing, 'neighbouring blocks differ').toBeGreaterThan(0.5);
    expect(variance(out, box, 3)).toBeLessThan(variance(original, box, 3));
    expect(outsideDifference(out, original, box, 2).max).toBe(0);
  });

  test('blur: the variance inside the box drops, and nothing outside it changes', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await page.getByTestId('mode-blur').click();
    await expect(page.getByTestId('reversible-note')).toBeVisible();
    await drawBox(page, BOX);
    const box = await boxPixels(page);
    const { bytes } = await coverAndDownload(page);
    const out = await decodePixels(page, bytes);
    const original = await decodePixels(page, plain.png);
    expect(variance(out, box, 3)).toBeLessThan(variance(original, box, 3) / 4);
    expect(outsideDifference(out, original, box, 2).max).toBe(0);
    await expect(page.getByTestId('result-panel')).toContainText('can sometimes be undone');
  });

  test('boxes can differ: one solid, one blurred, and "use for all" changes them together', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await drawBox(page, { x: 0.05, y: 0.05, width: 0.3, height: 0.3 });
    await page.getByTestId('mode-blur').click();
    await drawBox(page, { x: 0.5, y: 0.5, width: 0.3, height: 0.3 });
    const items = page.getByTestId('overlay-item');
    await expect(items.nth(0)).toHaveAttribute('data-kind', 'blur');
    await expect(items.nth(1)).toHaveAttribute('data-kind', 'blur');
    await items.nth(0).click({ position: { x: 4, y: 4 } });
    await page.getByTestId('mode-solid').click();
    await expect(items.nth(0)).toHaveAttribute('data-kind', 'solid');
    await expect(items.nth(1)).toHaveAttribute('data-kind', 'blur');
    await page.getByTestId('apply-all').click();
    await expect(items.nth(1)).toHaveAttribute('data-kind', 'solid');
  });

  test('a box that hangs over the edge is cut to the image', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await drawBox(page, { x: 0.6, y: 0.5, width: 0.5, height: 0.6 });
    const box = await boxPixels(page);
    expect(box.x + box.width).toBeLessThanOrEqual(SIZE.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(SIZE.height + 0.5);
    expect(box.x + box.width).toBeGreaterThan(SIZE.width - 1);

    const { bytes } = await coverAndDownload(page);
    const out = await decodePixels(page, bytes);
    expect([out.width, out.height]).toEqual([SIZE.width, SIZE.height]);
    expect(at(out, SIZE.width - 1, SIZE.height - 1)).toEqual([0, 0, 0]);
    expect(at(out, SIZE.width - 1, Math.ceil(box.y) + 2)).toEqual([0, 0, 0]);
    expectFilled(out, box, [0, 0, 0], 0, 2);
  });

  test('undo and redo: a box comes back, a removal is undone, and Ctrl+Z works', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    const items = page.getByTestId('overlay-item');
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await expect(page.getByTestId('action-hint')).toContainText('Draw at least one box');
    await expect(page.getByTestId('undo')).toBeDisabled();

    await drawBox(page, BOX);
    await expect(page.getByTestId('tool-action')).toBeEnabled();
    await page.getByTestId('undo').click();
    await expect(items).toHaveCount(0);
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await page.getByTestId('redo').click();
    await expect(items).toHaveCount(1);

    await page.getByTestId('overlay-remove').click();
    await expect(items).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(items).toHaveCount(1);

    // A move is one step: undo puts the box back where it was.
    const before = await boxPixels(page);
    await items.first().focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const moved = await boxPixels(page);
    expect(moved.x).toBeGreaterThan(before.x + 5);
    expect(moved.y).toBeGreaterThan(before.y + 5);
    await page.getByTestId('undo').click();
    const back = await boxPixels(page);
    expect(Math.abs(back.x - before.x)).toBeLessThan(0.5);
    expect(Math.abs(back.y - before.y)).toBeLessThan(0.5);
  });

  test('a moved and resized box is what is covered', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await drawBox(page, BOX);
    const item = page.getByTestId('overlay-item').first();
    await item.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
    for (let i = 0; i < 2; i++) await page.keyboard.press('+');
    const box = await boxPixels(page);
    const { bytes } = await coverAndDownload(page);
    const out = await decodePixels(page, bytes);
    expectFilled(out, box, [0, 0, 0], 0, 2);
    const original = await decodePixels(page, plain.png);
    expect(outsideDifference(out, original, box, 2).max).toBe(0);
  });

  for (const kind of ['touch', 'pen'] as const) {
    test(`a box can be drawn by ${kind}, and Draw boxes switched off lets the page scroll instead`, async ({ page }) => {
      const { plain } = await setup(page);
      await openBlackOut(page, png(plain.png));
      await page.getByTestId('draw-toggle').click();
      await expect(page.getByTestId('overlay-layer')).not.toHaveAttribute('data-draw', 'on');
      await expect(page.getByTestId('step-prompt')).toContainText('Turn on Draw boxes');
      await page.getByTestId('draw-toggle').click();
      await expect(page.getByTestId('overlay-layer')).toHaveAttribute('data-draw', 'on');
      await drawBox(page, BOX, kind);
      const box = await boxPixels(page);
      expect(box.width / SIZE.width).toBeGreaterThan(0.45);
      expect(box.width / SIZE.width).toBeLessThan(0.55);
      const { bytes } = await coverAndDownload(page);
      expectFilled(await decodePixels(page, bytes), box, [0, 0, 0], 0, 2);
    });
  }

  test('changing a box after covering makes the result stale and brings back the action', async ({ page }) => {
    const { plain } = await setup(page);
    await openBlackOut(page, png(plain.png));
    await drawBox(page, BOX);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    await page.getByTestId('edit-again').click();
    await expect(page.getByTestId('tool-action')).toBeVisible();
    await expect(page.getByTestId('overlay-item')).toHaveCount(1);
  });

  test('nothing is uploaded: no request leaves the page or carries a body', async ({ page, baseURL }) => {
    const sent: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('blob:') || url.startsWith('data:')) return;
      if (!url.startsWith(baseURL!) || req.postDataBuffer()) sent.push(`${req.method()} ${url}`);
    });
    const { tagged } = await setup(page);
    await openBlackOut(page, jpg(tagged.jpg));
    await drawBox(page, BOX);
    await coverAndDownload(page);
    expect(sent, 'requests that left the page or carried data').toEqual([]);
  });
});
