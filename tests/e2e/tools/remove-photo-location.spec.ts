import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { FIXTURE_ICC, jpegPictureData, jpegSegments, pngChunkTypes, pngPictureData, webpChunkTypes } from '../fixtures/photo-metadata';
import { PageDiagnostics, assertImage, assertZip, expectDownload, expectDownloads, readZipEntries } from '../helpers/harness';
import { cleanAndDownload, expectNoMarkers, openRemoveLocation, openRemoveLocationBuffer, pixelHash } from '../helpers/remove-photo-location';

/**
 * Remove Photo Location rewrites a photo's file without its metadata. These
 * tests read what downloads: the segments and chunks are parsed here, the
 * picture bytes are compared with the original's, and the pixels are decoded in
 * the browser and hashed.
 */
test.describe('Remove Photo Location', () => {
  test('page loads with correct H1 and dropzone', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    await page.goto('/remove-photo-location');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Remove Location and EXIF Data from Photos');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('it lists what the photo holds in plain words, with the location marked for removal', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.jpgGps);
    const list = page.getByTestId('found-list');
    const location = list.locator('[data-kind="location"]').first();
    await expect(location).toContainText('Location (GPS)');
    await expect(location).toContainText('48.85837° N, 2.29448° E');
    await expect(location).toContainText('This will be removed');
    await expect(list).toContainText('Altitude');
    await expect(list).toContainText('12 May 2024, 14:30:05');
    await expect(list).toContainText('Apple iPhone 14 Pro');
    await expect(list).toContainText('f/1.8, 1/120 s, ISO 100');
    await expect(list).toContainText('17.4.1');
    await expect(list).toContainText('Jane Q. Example');
    await expect(list).toContainText('SN-4471-8890');
    await expect(list).toContainText('Small preview picture');
    await expect(list).toContainText('XMP data');
    await expect(list).toContainText('Captions and keywords');
    await expect(list).toContainText('taken at the Eiffel Tower');
    await expect(list).toContainText('Extra data after the picture');
    await expect(page.getByTestId('step-prompt')).toContainText('says where it was taken');
  });

  test('JPEG: every metadata segment is gone, the picture bytes and pixels are identical, and the check says so', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.jpgGps);
    const original = await readFile(FIXTURE.jpgGps);
    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('photo-gps-clean.jpg');
    assertImage(bytes, 'jpeg');

    expectNoMarkers(bytes);
    const markers = jpegSegments(bytes).map((s) => s.marker);
    for (const gone of [0xe1, 0xed, 0xfe]) expect(markers, `marker 0x${gone.toString(16)}`).not.toContain(gone);
    expect(bytes.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(bytes.length).toBeLessThan(original.length - 200);

    // The compressed picture is copied, not re-encoded: same bytes, same pixels.
    expect(jpegPictureData(bytes).equals(jpegPictureData(original))).toBe(true);
    const plain = await readFile(FIXTURE.jpg);
    expect(await pixelHash(page, bytes)).toEqual(await pixelHash(page, plain));

    // What the page says: what was removed, and a re-read of the new file.
    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
    await expect(page.getByTestId('verify')).toContainText('read again');
    await expect(page.getByTestId('removed-list')).toContainText('48.85837° N, 2.29448° E');
    await expect(page.getByTestId('removed-list')).toContainText('Apple iPhone 14 Pro');
    await expect(page.getByTestId('picture-note')).toContainText('every pixel is identical');
  });

  test('JPEG: the ICC colour profile is kept, byte for byte', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.jpgGpsIcc);
    await expect(page.getByTestId('kept-note').filter({ hasText: 'colour profile' })).toBeVisible();
    const { bytes } = await cleanAndDownload(page);
    expectNoMarkers(bytes);
    // Every ICC segment of the original (the browser's own sRGB one, and the fixture's) is still there, unchanged.
    const profiles = (jpeg: Buffer) => jpegSegments(jpeg).filter((s) => s.marker === 0xe2).map((s) => s.payload.toString('base64'));
    const kept = profiles(bytes);
    expect(kept.length).toBeGreaterThanOrEqual(1);
    expect(kept).toEqual(profiles(await readFile(FIXTURE.jpgGpsIcc)));
    expect(jpegSegments(bytes).some((s) => s.marker === 0xe2 && s.payload.subarray(14).equals(FIXTURE_ICC))).toBe(true);
    expect(jpegSegments(bytes).some((s) => s.marker === 0xe1)).toBe(false);
  });

  test('JPEG stored sideways: it still opens upright, and only a rotation note is kept', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.jpgGpsRotated);
    await expect(page.getByTestId('kept-note').filter({ hasText: 'rotation note' })).toBeVisible();
    const original = await readFile(FIXTURE.jpgGpsRotated);
    const { bytes } = await cleanAndDownload(page);
    expectNoMarkers(bytes, ['Exif']);
    // Opened by the browser: 800 × 1200, upright, the same pixels as the original shows.
    const out = await pixelHash(page, bytes);
    expect([out.width, out.height]).toEqual([800, 1200]);
    expect(out).toEqual(await pixelHash(page, original));
    // The one APP1 left is the 6-byte header plus a 26-byte TIFF holding Orientation only.
    const exif = jpegSegments(bytes).filter((s) => s.marker === 0xe1);
    expect(exif).toHaveLength(1);
    expect(exif[0].payload.length).toBe(32);
    expect(jpegPictureData(bytes).equals(jpegPictureData(original))).toBe(true);
    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
  });

  test('a photo with nothing in it is said to have nothing, and comes out the same', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.jpg);
    await expect(page.getByTestId('nothing-found')).toBeVisible();
    const original = await readFile(FIXTURE.jpg);
    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('photo-clean.jpg');
    expect(bytes.equals(original)).toBe(true);
    await expect(page.getByTestId('removed-none')).toBeVisible();
  });

  test('PNG: eXIf, text and time chunks are gone and the picture data is byte for byte the same', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.pngGps);
    await expect(page.getByTestId('found-list')).toContainText('Location (GPS)');
    await expect(page.getByTestId('found-list')).toContainText('Fixture Editor 9.1');
    const original = await readFile(FIXTURE.pngGps);
    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('graphic-gps-clean.png');
    assertImage(bytes, 'png');
    const types = pngChunkTypes(bytes);
    for (const gone of ['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']) expect(types).not.toContain(gone);
    expect(types).toContain('iCCP');
    expect(pngPictureData(bytes).equals(pngPictureData(original))).toBe(true);
    expectNoMarkers(bytes);
    const plain = await readFile(FIXTURE.png);
    expect(await pixelHash(page, bytes)).toEqual(await pixelHash(page, plain));
    await expect(page.getByTestId('verify')).toHaveAttribute('data-left', '0');
  });

  test('WebP: the EXIF and XMP chunks are gone and the picture is unchanged', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.webpGps);
    await expect(page.getByTestId('found-list')).toContainText('Location (GPS)');
    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('image-gps-clean.webp');
    assertImage(bytes, 'webp');
    const types = webpChunkTypes(bytes);
    expect(types).not.toContain('EXIF');
    expect(types).not.toContain('XMP ');
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
    expectNoMarkers(bytes);
    const plain = await readFile(FIXTURE.webp);
    expect(await pixelHash(page, bytes)).toEqual(await pixelHash(page, plain));
  });

  test('HEIC: saved as a JPEG, and the page says the picture is re-saved', async ({ page }) => {
    await openRemoveLocation(page, FIXTURE.heic);
    await expect(page.getByTestId('heic-note')).toContainText('saved as a JPEG');
    const { bytes, name } = await cleanAndDownload(page);
    expect(name).toBe('photo-clean.jpg');
    assertImage(bytes, 'jpeg');
    expectNoMarkers(bytes);
    const out = await pixelHash(page, bytes);
    expect([out.width, out.height]).toEqual([600, 400]);
    await expect(page.getByTestId('picture-note')).toContainText('re-saved as a JPEG');
  });

  test('a batch: names keep the stem, separate downloads or one ZIP, each file clean', async ({ page }) => {
    await openRemoveLocation(page, [FIXTURE.jpgGps, FIXTURE.pngGps, FIXTURE.webpGps]);
    await expect(page.getByTestId('image-strip-item')).toHaveCount(3);
    await expect(page.getByTestId('tool-action')).toHaveText('Clean 3 photos');
    await expect(page.getByTestId('step-prompt')).toContainText('3 photos say where they were taken');
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('batch-fact')).toHaveCount(3);
    const files = await expectDownloads(page, () => page.getByTestId('download-button').click(), 3);
    const names = ['graphic-gps-clean.png', 'image-gps-clean.webp', 'photo-gps-clean.jpg'];
    expect(files.map((f) => f.name).sort()).toEqual(names);
    for (const f of files) expectNoMarkers(f.bytes);

    const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-zip').click());
    assertZip(bytes);
    expect(name).toBe('clean-photos.zip');
    const entries = await readZipEntries(bytes);
    expect(entries.map((e) => e.name).sort()).toEqual(names);
    for (const e of entries) expectNoMarkers(e.bytes);
  });

  test('two photos that would get the same name are both kept', async ({ page }) => {
    await page.goto('/remove-photo-location');
    await expect(page.locator('[data-testid="dropzone"][data-hydrated="true"]').first()).toBeVisible();
    const jpg = await readFile(FIXTURE.jpgGps);
    await page.locator('input[type="file"]').first().setInputFiles([
      { name: 'IMG_1234.jpg', mimeType: 'image/jpeg', buffer: jpg },
      { name: 'IMG_1234.JPG', mimeType: 'image/jpeg', buffer: jpg },
    ]);
    await expect(page.getByTestId('tool-action')).toHaveText('Clean 2 photos');
    await expect(page.getByTestId('tool-action')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 90_000 });
    const files = await expectDownloads(page, () => page.getByTestId('download-button').click(), 2);
    expect(files.map((f) => f.name).sort()).toEqual(['IMG_1234-clean (2).jpg', 'IMG_1234-clean.jpg']);
  });

  test('a file that is not a photo this tool takes stops the action and says why', async ({ page }) => {
    // The drop zone only takes the four kinds by name and type, so this is an AVIF file called .jpg.
    await openRemoveLocationBuffer(page, { name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: await readFile(FIXTURE.avif) });
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await expect(page.getByTestId('step-prompt')).toContainText('cannot be cleaned');
    await expect(page.getByTestId('action-hint')).toContainText('not a photo this tool takes');
  });

  test('nothing is uploaded: no request leaves the page or carries a body', async ({ page, baseURL }) => {
    const sent: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('blob:') || url.startsWith('data:')) return;
      if (!url.startsWith(baseURL!) || req.postDataBuffer()) sent.push(`${req.method()} ${url}`);
    });
    await openRemoveLocation(page, FIXTURE.jpgGps);
    await cleanAndDownload(page);
    expect(sent, 'requests that left the page or carried data').toEqual([]);
  });
});
