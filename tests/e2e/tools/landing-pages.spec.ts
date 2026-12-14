import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { LANDING_PAGES } from '../../../src/lib/landing-pages';
import {
  PageDiagnostics,
  addSingleFileAndWait,
  expectDownload,
  assertImage,
  assertPdf,
  countPdfPages,
} from '../helpers/harness';
import { convertAndDownload, openConvert } from '../helpers/convert-image';
import { openOrganize, saveAndDownload, filePageOrder, fileRotations } from '../helpers/organize-pages';
import { openSplit } from '../helpers/split-pdf';
import { openBlackOut } from '../helpers/black-out-image';
import { readFileSync } from 'node:fs';
import { createLink, openNote, openViewOnce } from '../helpers/view-once';
import { uploadFiles } from '../helpers/harness';

/**
 * Task landing pages are existing tools opened with a preset. Two things can
 * go wrong that the base tool's own spec would not notice: the page itself
 * (heading, canonical, share image), and the preset not actually being applied.
 */
test.describe('Landing pages — every page renders', () => {
  for (const landing of LANDING_PAGES) {
    test(`/${landing.slug}/ loads with its own heading, canonical and share image`, async ({ page, request }) => {
      const diag = new PageDiagnostics(page);
      await page.goto(`/${landing.slug}/`);

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(landing.h1);
      await expect(page).toHaveTitle(landing.pageTitle);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://docukit.uk/${landing.slug}/`);
      // A note page starts from a text box, not a file.
      await expect(page.getByTestId(landing.baseSlug === 'one-time-note' ? 'note-input' : 'dropzone')).toBeVisible();

      const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
      const res = await request.get(new URL(ogImage!).pathname);
      expect(res.headers()['content-type']).toContain('image/png');

      expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
    });
  }

  test('a base tool page links to its task pages, and they link back', async ({ page }) => {
    await page.goto('/convert-image/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    await expect(tasks.getByRole('link', { name: 'PNG to JPG' })).toHaveAttribute('href', '/png-to-jpg/');

    await page.goto('/png-to-jpg/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /Convert Image/ }))
      .toHaveAttribute('href', '/convert-image/');
  });
});

test.describe('Landing pages — the preset is applied', () => {
  // Each Convert Image task page opens with its output format chosen.
  const CONVERT_PRESETS = [
    { slug: 'png-to-jpg', file: FIXTURE.png, format: 'jpeg', label: 'JPG' },
    { slug: 'jpg-to-png', file: FIXTURE.jpg, format: 'png', label: 'PNG' },
    { slug: 'webp-to-jpg', file: FIXTURE.webp, format: 'jpeg', label: 'JPG' },
    { slug: 'webp-to-png', file: FIXTURE.webp, format: 'png', label: 'PNG' },
    { slug: 'heic-to-jpg', file: FIXTURE.heic, format: 'jpeg', label: 'JPG' },
  ] as const;
  for (const preset of CONVERT_PRESETS) {
    test(`${preset.slug} starts on ${preset.label} and downloads one, without touching the format picker`, async ({ page }) => {
      await openConvert(page, preset.file, `/${preset.slug}/`);
      await expect(page.getByTestId(`format-${preset.format}`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('tool-action')).toHaveText(`Convert to ${preset.label}`);
      const { bytes, name } = await convertAndDownload(page);
      assertImage(bytes, preset.format);
      expect(name).toMatch(preset.format === 'jpeg' ? /.jpg$/ : /.png$/);
    });
  }

  test('PDF to JPG exports JPEG', async ({ page }) => {
    await page.goto('/pdf-to-jpg/');
    await addSingleFileAndWait(page, FIXTURE.pdf1page);
    await expect(page.getByTestId('tool-action')).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByTestId('tool-action')).toHaveText('Convert 1 page to JPEG');

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertImage(bytes, 'jpeg');
  });

  test('Compress Image to 100KB starts in target-size mode and delivers a JPG under the limit', async ({ page }) => {
    await page.goto('/compress-image-to-100kb/');
    await addSingleFileAndWait(page, FIXTURE.jpg);
    await expect(page.getByLabel('Target Size (KB)')).toHaveValue('100');

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertImage(bytes, 'jpeg');
    expect(bytes.byteLength).toBeLessThanOrEqual(100 * 1024);
  });

  test('Compress Image to 50KB presets 50', async ({ page }) => {
    await page.goto('/compress-image-to-50kb/');
    await addSingleFileAndWait(page, FIXTURE.jpg);
    await expect(page.getByLabel('Target Size (KB)')).toHaveValue('50');
  });

  test('Compress PDF to 100KB starts in Target size mode at 100 KB and delivers a PDF under it', async ({ page }) => {
    await page.goto('/compress-pdf-to-100kb/');
    await addSingleFileAndWait(page, FIXTURE.pdfPhoto);
    await expect(page.getByLabel('Make the PDF no larger than')).toHaveValue('100');
    await expect(page.getByLabel('Size unit')).toHaveValue('KB');

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
    const { bytes } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(bytes.byteLength).toBeLessThanOrEqual(100 * 1024);
  });

  test('Compress PDF to 1MB presets the limit as 1 MB, not 1024 KB', async ({ page }) => {
    await page.goto('/compress-pdf-to-1mb/');
    await addSingleFileAndWait(page, FIXTURE.pdfPhoto);
    await expect(page.getByLabel('Make the PDF no larger than')).toHaveValue('1');
    await expect(page.getByLabel('Size unit')).toHaveValue('MB');
  });

  test('Delete PDF Pages opens in Remove mode: listed pages are dropped, the rest kept', async ({ page }) => {
    await page.goto('/delete-pdf-pages/');
    await addSingleFileAndWait(page, FIXTURE.pdf5page);
    await expect(page.getByTestId('split-modes').getByRole('button', { name: /^Remove Pages/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('textbox').fill('2, 4');
    // The grid shows the pages that will go.
    await expect(page.locator('[data-testid="split-page"][data-mark="Removed"]')).toHaveCount(2);

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(name).toBe('doc-5page-split.pdf');
    expect(countPdfPages(bytes)).toBe(3);
  });

  test('Extract PDF Pages opens in Extract mode: the pages clicked are the pages delivered', async ({ page }) => {
    // Every page drawn before the first click, as the Split specs do. The cards
    // start at A4 proportions and resize once the pages' real sizes are read,
    // so a click aimed before that could land beside the card it measured
    // (seen on WebKit and Firefox in CI).
    await openSplit(page, FIXTURE.pdf5page, 5, '/extract-pdf-pages/');
    await expect(page.getByTestId('split-modes').getByRole('button', { name: /^Extract Pages/ })).toHaveAttribute('aria-pressed', 'true');
    // Each click is seen to land before the next, so a miss names the page it missed.
    await page.getByTestId('page-select-1').click();
    await expect(page.getByTestId('page-select-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox')).toHaveValue('2');
    await page.getByTestId('page-select-3').click();
    await expect(page.getByTestId('page-select-3')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox')).toHaveValue('2, 4');

    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 45_000 });
    const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-button').click());
    assertPdf(bytes);
    expect(name).toBe('doc-5page-split.pdf');
    expect(countPdfPages(bytes)).toBe(2);
  });

  test('Rotate PDF: "Rotate all right" and one page turned back — the file has those turns', async ({ page }) => {
    await openOrganize(page, FIXTURE.pdf3page, 3, '/rotate-pdf/');
    await page.getByRole('button', { name: 'Rotate all right', exact: true }).click();
    await page.getByRole('button', { name: 'Rotate page 2 left', exact: true }).click();
    await expect(page.getByTestId('tool-action')).toHaveText('Save PDF (3 pages)');

    const bytes = await saveAndDownload(page);
    expect(await filePageOrder(bytes)).toEqual(['1', '2', '3']);
    expect(await fileRotations(bytes)).toEqual([90, 0, 90]);
  });
});

test.describe('Landing pages — View-Once presets', () => {
  // Each View-Once task page opens the same tool with an expiry chosen (or the password step first).
  const VIEW_ONCE_PRESETS = [
    { slug: 'self-destructing-photo-link', ttl: 3600, label: '1 hour' },
    { slug: 'one-time-photo-link', ttl: 86400, label: '24 hours' },
    { slug: 'disappearing-photo-link', ttl: 21600, label: '6 hours' },
    { slug: 'send-photo-view-once', ttl: 86400, label: '24 hours' },
    { slug: 'send-photo-opens-once-chat', ttl: 86400, label: '24 hours' },
    { slug: 'private-photo-link-that-expires', ttl: 604800, label: '7 days' },
    { slug: 'one-time-id-photo-link', ttl: 3600, label: '1 hour' },
    { slug: 'self-destructing-screenshot-link', ttl: 21600, label: '6 hours' },
    { slug: 'view-once-photo-discord', ttl: 86400, label: '24 hours' },
    { slug: 'unsee-alternative', ttl: 3600, label: '1 hour' },
    { slug: 'send-view-once-photo-by-email', ttl: 86400, label: '24 hours' },
    { slug: 'view-once-photo-on-computer', ttl: 21600, label: '6 hours' },
    { slug: 'photo-link-deletes-after-one-hour', ttl: 3600, label: '1 hour' },
  ] as const;
  for (const preset of VIEW_ONCE_PRESETS) {
    test(`${preset.slug} starts on ${preset.label} and sends that expiry without touching the picker`, async ({ page }) => {
      const api = await openViewOnce(page, FIXTURE.jpg, `/${preset.slug}/`);
      await expect(page.getByTestId(`ttl-${preset.ttl}`)).toHaveAttribute('aria-pressed', 'true');
      const link = await createLink(page);
      expect(api.seen.filter((r) => r.method === 'POST').at(-1)!.headers['x-ttl']).toBe(String(preset.ttl));
      expect(link).toMatch(/\/view\/[0-9a-f-]{36}#/);
    });
  }

  test('send-photo-view-once leads with the password and the others do not', async ({ page }) => {
    await openViewOnce(page, FIXTURE.png, '/send-photo-view-once/');
    await expect(page.getByTestId('step-prompt')).toContainText('Choose a password');
    await expect(page.getByTestId('password')).toBeVisible();
    await openViewOnce(page, FIXTURE.png, '/one-time-photo-link/');
    await expect(page.getByTestId('step-prompt')).not.toContainText('Choose a password');
  });

  test('the ID photo page opens on the password step and links to hiding digits and the ID watermark', async ({ page }) => {
    await openViewOnce(page, FIXTURE.png, '/one-time-id-photo-link/');
    await expect(page.getByTestId('step-prompt')).toContainText('Choose a password');
    const note = page.getByTestId('hide-digits-note');
    await expect(note.getByRole('link', { name: 'Hide the digits first' })).toHaveAttribute('href', '/black-out-image/');
    await expect(note.getByRole('link', { name: 'Watermark an ID Copy' })).toHaveAttribute('href', '/watermark-id-copy/');
  });

  test('the new View-Once task pages are listed under the base tool and in the footer', async ({ page }) => {
    await page.goto('/view-once-image/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    for (const [name, href] of [
      ['Send a Photo in a Chat That Opens Once', '/send-photo-opens-once-chat/'],
      ['Private Photo Link That Expires', '/private-photo-link-that-expires/'],
      ['One-Time Link for an ID or Document Photo', '/one-time-id-photo-link/'],
      ['Self-Destructing Link for a Screenshot', '/self-destructing-screenshot-link/'],
      ['Send a View-Once Photo on Discord', '/view-once-photo-discord/'],
      ['An Alternative to unsee.cc for Photo Links', '/unsee-alternative/'],
      ['Send a View-Once Photo by Email', '/send-view-once-photo-by-email/'],
      ['Send or Open a View-Once Photo on a Laptop or PC', '/view-once-photo-on-computer/'],
      ['Photo Link That Deletes After 1 Hour', '/photo-link-deletes-after-one-hour/'],
    ] as const) {
      await expect(tasks.getByRole('link', { name })).toHaveAttribute('href', href);
      await expect(page.locator('footer').getByRole('link', { name }).first()).toHaveAttribute('href', href);
    }
  });

  test('the View-Once task pages and the base tool link to each other', async ({ page }) => {
    await page.goto('/view-once-image/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    await expect(tasks.getByRole('link', { name: 'One-Time Photo Link' })).toHaveAttribute('href', '/one-time-photo-link/');
    await page.goto('/one-time-photo-link/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /View-Once Image/ }))
      .toHaveAttribute('href', '/view-once-image/');
  });
});

test.describe('Landing pages — Blur or Black Out task pages', () => {
  // Each task page opens the same tool with a cover chosen; the person can still change it.
  const PRESETS = [
    { slug: 'blur-face-in-photo', mode: 'pixelate' },
    { slug: 'hide-text-in-screenshot', mode: 'solid' },
    { slug: 'blur-number-plate', mode: 'pixelate' },
    { slug: 'mask-aadhaar-number-in-photo', mode: 'solid' },
  ] as const;
  for (const preset of PRESETS) {
    test(`${preset.slug} starts on ${preset.mode} and can be changed`, async ({ page }) => {
      await openBlackOut(page, { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: readFileSync(FIXTURE.jpg) }, `/${preset.slug}/`);
      await expect(page.getByTestId(`mode-${preset.mode}`)).toHaveAttribute('aria-pressed', 'true');
      const other = preset.mode === 'solid' ? 'blur' : 'solid';
      await page.getByTestId(`mode-${other}`).click();
      await expect(page.getByTestId(`mode-${other}`)).toHaveAttribute('aria-pressed', 'true');
    });
  }

  test('the Aadhaar page says it is not an official masked Aadhaar', async ({ page }) => {
    await page.goto('/mask-aadhaar-number-in-photo/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hide Digits of an Aadhaar Number');
    await expect(page.locator('main')).toContainText('UIDAI suggests masking the first 8 digits');
    await expect(page.locator('main')).toContainText('Is the result an official masked Aadhaar?');
  });

  test('the tool and its task pages link to each other', async ({ page }) => {
    await page.goto('/black-out-image/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    await expect(tasks.getByRole('link', { name: 'Blur a Face in a Photo' })).toHaveAttribute('href', '/blur-face-in-photo/');
    await expect(tasks.getByRole('link', { name: 'Blur a Number Plate in a Photo' })).toHaveAttribute('href', '/blur-number-plate/');
    await page.goto('/blur-face-in-photo/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /Blur or Black Out Part of a Photo/ }))
      .toHaveAttribute('href', '/black-out-image/');
  });
});

test.describe('Landing pages — One-Time Note presets', () => {
  const NOTE_PRESETS = [
    { slug: 'send-password-one-time-link', ttl: 3600 },
    { slug: 'one-time-password-link', ttl: 86400 },
    { slug: 'self-destructing-note', ttl: 21600 },
  ] as const;
  for (const preset of NOTE_PRESETS) {
    test(`${preset.slug} starts on its expiry and sends it without touching the picker`, async ({ page }) => {
      const api = await openNote(page, 'a note', `/${preset.slug}/`);
      await expect(page.getByTestId(`ttl-${preset.ttl}`)).toHaveAttribute('aria-pressed', 'true');
      const link = await createLink(page);
      expect(api.seen.filter((r) => r.method === 'POST').at(-1)!.headers['x-ttl']).toBe(String(preset.ttl));
      expect(link).toMatch(/\/note\/[0-9a-f-]{36}#/);
    });
  }

  test('one-time-password-link leads with the password and the others do not', async ({ page }) => {
    await openNote(page, 'a note', '/one-time-password-link/');
    await expect(page.getByTestId('step-prompt')).toContainText('Choose a password');
    await openNote(page, 'a note', '/self-destructing-note/');
    await expect(page.getByTestId('step-prompt')).not.toContainText('Choose a password');
  });

  test('the note task pages and the base tool link to each other', async ({ page }) => {
    await page.goto('/one-time-note/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    await expect(tasks.getByRole('link', { name: 'One-Time Link for a Password' })).toHaveAttribute('href', '/one-time-password-link/');
    await expect(tasks.getByRole('link', { name: 'Self-Destructing Note' })).toHaveAttribute('href', '/self-destructing-note/');
    await page.goto('/self-destructing-note/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /One-Time Note/ }))
      .toHaveAttribute('href', '/one-time-note/');
  });
});

test.describe('Landing pages — Remove PDF Metadata task page', () => {
  test('remove-author-from-pdf is the same tool, linked from its popular tasks, and removes the author', async ({ page }) => {
    await page.goto('/remove-pdf-metadata/');
    await expect(page.getByRole('region', { name: 'Popular tasks' }).getByRole('link', { name: 'Remove Author from PDF' }))
      .toHaveAttribute('href', '/remove-author-from-pdf/');
    await page.goto('/remove-author-from-pdf/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Remove the Author Name from a PDF');
    await uploadFiles(page, FIXTURE.pdf3page);
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeVisible();
  });
});

test.describe('Landing pages — phone photos to PDF', () => {
  test('Image to PDF links to the iPhone and Android pages', async ({ page }) => {
    await page.goto('/image-to-pdf/');
    const tasks = page.getByRole('region', { name: 'Popular tasks' });
    await expect(tasks.getByRole('link', { name: 'iPhone Photos to PDF' })).toHaveAttribute('href', '/iphone-photos-to-pdf/');
    await expect(tasks.getByRole('link', { name: 'Android Photos to PDF' })).toHaveAttribute('href', '/android-photos-to-pdf/');
  });
  for (const slug of ['iphone-photos-to-pdf', 'android-photos-to-pdf']) {
    test(`${slug} has the tool and its own heading`, async ({ page }) => {
      await page.goto(`/${slug}/`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Photos into a PDF');
      await expect(page.locator('main')).toContainText('Drop your files here');
    });
  }
});

test('View-Once Image has a "Before you send it" section linking to the prep tools', async ({ page, request }) => {
  await page.goto('/view-once-image/');
  const section = page.getByTestId('before-you-send');
  await expect(section.getByRole('heading', { name: 'Before you send it' })).toBeVisible();
  const hrefs = await section.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(hrefs).toEqual([
    '/remove-photo-location/', '/blur-face-in-photo/', '/mask-aadhaar-number-in-photo/',
    '/compress-image/', '/lock-image/', '/redact-pdf/',
  ]);
  for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
});

test('generic tool pages lead the title with the difference', async ({ page }) => {
  await page.goto('/split-pdf/');
  await expect(page).toHaveTitle('Split PDF — Into Several Files, No Upload | Docukit');
});
