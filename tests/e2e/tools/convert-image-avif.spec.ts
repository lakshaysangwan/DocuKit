import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { decodeAvifPixels, makeMarkerAvif } from '../fixtures/image-fixtures';
import { MARKER_COLOURS } from '../fixtures/sign-fixtures';
import { assertImage } from '../helpers/harness';
import { convertAndDownload, decodeImage, openConvertBuffer, pickFormat, transparentPng } from '../helpers/convert-image';

/**
 * AVIF going into Convert Image and coming out of it. The AVIF files are made
 * in Node (fixtures/image-fixtures.ts) and the AVIF the tool writes is decoded
 * in Node as well, so the pixels are read the same way on every engine, whether
 * or not that browser can decode AVIF itself.
 */

const near = (got: number[], want: readonly number[], tol = 6) => want.every((v, i) => Math.abs(got[i] - v) <= tol);
// Points inside each quadrant of the 240 × 160 marker.
const POINTS: [number, number][] = [[60, 40], [180, 40], [60, 120], [180, 120]];
const QUADS = [MARKER_COLOURS.topLeft, MARKER_COLOURS.topRight, MARKER_COLOURS.bottomLeft, MARKER_COLOURS.bottomRight];

test.describe('Convert Image — AVIF', () => {
  test.slow();

  test('the AVIF fixture is a real AVIF with the marker in it', async () => {
    const bytes = await readFile(FIXTURE.avif);
    assertImage(bytes, 'avif');
    const img = await decodeAvifPixels(bytes, POINTS);
    expect([img.width, img.height]).toEqual([240, 160]);
    img.at.forEach((px, i) => expect(near(px, [...QUADS[i], 255]), `quadrant ${i}: ${px}`).toBe(true));
  });

  test('an AVIF opens and converts to PNG with its pixels', async ({ page }) => {
    await openConvertBuffer(page, { name: 'marker.avif', mimeType: 'image/avif', buffer: await readFile(FIXTURE.avif) });
    await expect(page.getByTestId('file-info')).toContainText('240 × 160 px');
    await pickFormat(page, 'png');
    const { bytes, name } = await convertAndDownload(page);
    assertImage(bytes, 'png');
    expect(name).toBe('marker.png');
    await expect(page.getByTestId('fact-format')).toHaveText('Format: AVIF → PNG');
    const img = await decodeImage(page, bytes, POINTS);
    expect([img.width, img.height]).toEqual([240, 160]);
    img.at.forEach((px, i) => expect(near(px, [...QUADS[i], 255]), `quadrant ${i}: ${px}`).toBe(true));
  });

  test('an AVIF with a see-through corner keeps it when saved as PNG', async ({ page }) => {
    const avif = await makeMarkerAvif({ transparentQuadrant: 'bottomRight' });
    await openConvertBuffer(page, { name: 'logo.avif', mimeType: 'image/avif', buffer: avif });
    await pickFormat(page, 'png');
    const { bytes } = await convertAndDownload(page);
    assertImage(bytes, 'png');
    const img = await decodeImage(page, bytes, POINTS);
    expect(near(img.at[0], [...QUADS[0], 255])).toBe(true);
    expect(img.at[3][3], `bottom right is clear: ${img.at[3]}`).toBeLessThan(10);
  });

  test('a transparent PNG saved as AVIF keeps its transparency', async ({ page }) => {
    const png = await transparentPng(page); // left half clear, right half opaque red
    await openConvertBuffer(page, { name: 'cutout.png', mimeType: 'image/png', buffer: png });
    await pickFormat(page, 'avif');
    await page.getByTestId('preview-convert').click();
    await expect(page.getByTestId('stage-status')).toHaveAttribute('data-preview', 'ready', { timeout: 90_000 });
    const { bytes, name } = await convertAndDownload(page);
    assertImage(bytes, 'avif');
    expect(name).toBe('cutout.avif');
    await expect(page.getByTestId('fact-transparency')).toContainText('Transparency kept');

    // Decoded in Node, not by the browser under test.
    const img = await decodeAvifPixels(bytes, [[20, 80], [200, 80]]);
    expect([img.width, img.height]).toEqual([240, 160]);
    expect(img.at[0][3], `left is clear: ${img.at[0]}`).toBeLessThan(10);
    expect(img.at[1][3], `right is opaque: ${img.at[1]}`).toBeGreaterThan(245);
    expect(img.at[1][0], `right is red: ${img.at[1]}`).toBeGreaterThan(170);
  });
});
