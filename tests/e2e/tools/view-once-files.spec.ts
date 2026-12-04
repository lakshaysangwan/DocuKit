import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { expectDownload, expectImageRendered, uploadFiles } from '../helpers/harness';
import {
  createLink,
  decryptContainerUpload,
  openViewOnceFiles,
  routeViewPages,
  stubViewOnceApi,
} from '../helpers/view-once';

/**
 * View-Once with several files: two images and a PDF in one link. The upload is
 * read back from the stubbed API (what would reach the server) and decrypted
 * with the key from the link; the recipient's page is then driven for real.
 */
test.describe('View-Once: several files in one link', () => {
  test('two images and a PDF: one ciphertext, all three shown, byte-identical, then gone', async ({ page, context, baseURL }) => {
    const [jpg, png, pdf] = await Promise.all([readFile(FIXTURE.jpg), readFile(FIXTURE.png), readFile(FIXTURE.pdf1page)]);
    const api = await openViewOnceFiles(page, [FIXTURE.jpg, FIXTURE.png, FIXTURE.pdf1page], 3);

    await expect(page.getByTestId('files-row').nth(1)).toHaveAttribute('data-name', 'graphic.png');
    await expect(page.getByTestId('files-meter')).toHaveAttribute('data-bytes', String(jpg.length + png.length + pdf.length));
    // Reorder: the PDF to the front, then remove nothing.
    await page.getByTestId('files-up-2').click();
    await page.getByTestId('files-up-1').click();
    await expect(page.getByTestId('files-row').first()).toHaveAttribute('data-name', 'doc-1page.pdf');
    await expect(page.getByTestId('upload-explainer')).toContainText('names, types or how many');

    const link = await createLink(page);
    const posts = api.seen.filter((r) => r.method === 'POST');
    expect(posts, 'one upload for three files').toHaveLength(1);
    const body = posts[0].body!;
    for (const needle of ['graphic.png', 'photo.jpg', 'doc-1page.pdf', 'application/pdf', 'image/png']) {
      expect(body.includes(Buffer.from(needle)), `${needle} visible to the server`).toBe(false);
    }
    const items = await decryptContainerUpload(body, link);
    expect(items.map((i) => [i.name, i.type])).toEqual([
      ['doc-1page.pdf', 'application/pdf'],
      ['photo.jpg', 'image/jpeg'],
      ['graphic.png', 'image/png'],
    ]);
    expect(items[0].bytes.equals(pdf)).toBe(true);
    expect(items[1].bytes.equals(jpg)).toBe(true);
    expect(items[2].bytes.equals(png)).toBe(true);
    await expect(page.getByTestId('fact-once')).toContainText('all 3 files');

    await routeViewPages(context, baseURL!);
    const recipient = await context.newPage();
    await recipient.goto(link);
    await expect(recipient.getByTestId('view-once-ready')).toBeVisible();
    await recipient.waitForTimeout(300);
    expect(api.seen.filter((r) => r.method === 'GET'), 'nothing fetched before Open').toHaveLength(0);
    await recipient.getByTestId('view-once-open').click();

    await expect(recipient.getByTestId('view-once-file')).toHaveCount(3);
    expect(api.seen.filter((r) => r.method === 'GET')).toHaveLength(1);
    expect(api.store.size).toBe(0);
    await expect(recipient.getByTestId('view-once-file').nth(0)).toHaveAttribute('data-kind', 'pdf');
    const images = recipient.getByTestId('view-once-file-image');
    await expect(images).toHaveCount(2);
    await expectImageRendered(images.nth(0));
    await expectImageRendered(images.nth(1));

    const originals = [pdf, jpg, png];
    const names = ['doc-1page.pdf', 'photo.jpg', 'graphic.png'];
    for (let i = 0; i < 3; i++) {
      const saved = await expectDownload(recipient, () => recipient.getByTestId('view-once-file-save').nth(i).click());
      expect(saved.name).toBe(names[i]);
      expect(saved.bytes.equals(originals[i]), `${names[i]} saved byte for byte`).toBe(true);
    }

    const again = await context.newPage();
    await again.goto(link);
    await again.getByTestId('view-once-open').click();
    await expect(again.getByTestId('view-once-error')).toContainText('no longer available');
  });

  test('past the cap: the file that does not fit is refused with a clear message', async ({ page }) => {
    const big = (name: string, mb: number) => ({
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(mb * 1024 * 1024)]),
    });
    const api = await openViewOnceFiles(page, [big('a.pdf', 6)], 1);
    await page.locator('input[type="file"]').first().setInputFiles([big('b.pdf', 6)]);
    await expect(page.getByTestId('files-cap-error')).toContainText('does not fit');
    await expect(page.getByTestId('files-cap-error')).toContainText('b.pdf');
    await expect(page.getByTestId('files-row')).toHaveCount(1);
    expect(api.seen).toHaveLength(0);
    // Removing the first makes room again.
    await page.getByTestId('files-remove-0').click();
    await expect(page.getByTestId('files-cap-error')).toHaveCount(0);
  });

  test('more than ten files: the extra ones are refused', async ({ page }) => {
    const tiny = (i: number) => ({ name: `f${i}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n${i}`) });
    await openViewOnceFiles(page, Array.from({ length: 11 }, (_, i) => tiny(i)), 10);
    await expect(page.getByTestId('files-cap-error')).toContainText('up to 10 files');
  });

  test('a wrong password makes no request; the right one shows the files', async ({ page, context, baseURL }) => {
    const pdf = await readFile(FIXTURE.pdf1page);
    const api = await openViewOnceFiles(page, [FIXTURE.png, FIXTURE.pdf1page], 2);
    await page.getByTestId('password').fill('a long shared secret');
    const link = await createLink(page);
    const items = await decryptContainerUpload(api.seen.find((r) => r.method === 'POST')!.body!, link, 'a long shared secret');
    expect(items).toHaveLength(2);
    await routeViewPages(context, baseURL!);
    const recipient = await context.newPage();
    await recipient.goto(link);
    await recipient.getByTestId('view-once-password').fill('not the password');
    await recipient.getByTestId('view-once-open').click();
    await expect(recipient.getByTestId('view-once-problem')).toContainText('not right');
    expect(api.seen.filter((r) => r.method === 'GET')).toHaveLength(0);
    expect(api.store.size).toBe(1);
    await recipient.getByTestId('view-once-password').fill('a long shared secret');
    await recipient.getByTestId('view-once-open').click();
    await expect(recipient.getByTestId('view-once-file')).toHaveCount(2);
    const saved = await expectDownload(recipient, () => recipient.getByTestId('view-once-file-save').nth(1).click());
    expect(saved.bytes.equals(pdf)).toBe(true);
  });

  test('a HEIC photo is converted to JPEG before it is sealed', async ({ page }) => {
    const api = await openViewOnceFiles(page, [FIXTURE.heic, FIXTURE.pdf1page], 2);
    await expect(page.getByTestId('files-row').first()).toContainText('sent as JPEG');
    const link = await createLink(page);
    const items = await decryptContainerUpload(api.seen.find((r) => r.method === 'POST')!.body!, link);
    expect(items[0].type).toBe('image/jpeg');
    expect(items[0].name).toMatch(/\.jpg$/);
    expect(items[0].bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
  });

  test('one image keeps the simple flow; adding a file switches to the list', async ({ page }) => {
    const api = await stubViewOnceApi(page.context());
    await page.goto('/view-once-image');
    await uploadFiles(page, FIXTURE.jpg);
    await expect(page.getByTestId('stage-status')).toContainText('JPEG');
    await expect(page.getByTestId('files-row')).toHaveCount(0);
    await page.locator('input[type="file"]').last().setInputFiles(FIXTURE.pdf1page);
    await expect(page.getByTestId('files-row')).toHaveCount(2, { timeout: 45_000 });
    expect(api.seen).toHaveLength(0);
  });
});
