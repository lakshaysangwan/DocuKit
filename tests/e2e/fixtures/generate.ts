/**
 * Fixture generator — produces real test files used across the e2e suite.
 *
 * PDFs are built in Node with pdf-lib (already a project dependency).
 * Raster images (JPEG/PNG/WebP) are produced by a real browser via canvas
 * during global setup, so we get valid, codec-correct files with no extra deps.
 */
import { PDFDocument, StandardFonts, rgb, cmyk, PDFName, PDFString, PDFNumber } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { chromium } from '@playwright/test';
import { mkdir, writeFile, access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { makeMaskedImagesPdf, makeOnlyMaskedPdf, makeSoftMaskedPdf } from './masked-images';
import { makeLinkedFormPdf } from './linked-form';
import { makeDuplicateImagesPdf } from './duplicate-images';
import { makeMarkerAvif } from './image-fixtures';
import { makeBigOverlayPng } from './big-overlay';
import { exifTiff, FIXTURE_XMP, jpegWith, pngWith, webpWith } from './photo-metadata';
import { makeMetadataPdf } from './pdf-metadata';
import { makeCropOffsetPdf, makeMarkerPng, makeMixedPagesPdf, makeRotatedPdf, makeUnbalancedPdf, signaturePhotoScript } from './sign-fixtures';
import { makeSignedPdf } from './signed-pdf';
import { encryptPdf } from '../helpers/encrypted-pdf';

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(DIR, 'files');

/** The passwords of the locked fixtures. Made up for the tests; they open nothing else. */
export const LOCKED = {
  open: { user: 'Open-Sesame-4821', owner: 'Hidden-Owner-7390' },
  both: { user: 'Both-Open-5512', owner: 'Both-Owner-6603' },
  restrictedOnly: { owner: 'Only-Owner-1184' },
} as const;

export const FIXTURE = {
  pdf3page: path.join(FIXTURES_DIR, 'doc-3page.pdf'),
  // Locked copies of doc-3page.pdf (passwords in LOCKED). Locked PDFs in every
  // PDF tool: each carries restrictions the tool must put back on its result.
  //   pdfLockedOpen   an open password; printing at low resolution only, no copying or editing.
  //   pdfLockedBoth   an open password and a separate permissions password; everything withheld.
  //   pdfRestrictedOnly  no open password at all, only restrictions.
  pdfLockedOpen: path.join(FIXTURES_DIR, 'doc-3page-locked-open.pdf'),
  pdfLockedBoth: path.join(FIXTURES_DIR, 'doc-3page-locked-both.pdf'),
  pdfRestrictedOnly: path.join(FIXTURES_DIR, 'doc-3page-restricted-only.pdf'),
  pdf5page: path.join(FIXTURES_DIR, 'doc-5page.pdf'),
  pdf1page: path.join(FIXTURES_DIR, 'doc-1page.pdf'),
  // Long enough that per-page costs show: thumbnails for it must not re-render
  // the whole grid once per page, and its page count must not wait for them.
  pdf48page: path.join(FIXTURES_DIR, 'doc-48page.pdf'),
  // 120 pages: the size at which thumbnail rendering used to stall the page.
  pdf120page: path.join(FIXTURES_DIR, 'doc-120page.pdf'),
  pdfWide: path.join(FIXTURES_DIR, 'doc-landscape.pdf'),
  // Image-heavy PDF (embedded high-quality JPEGs) for real-compression tests.
  pdfPhoto: path.join(FIXTURES_DIR, 'doc-photo.pdf'),
  // AcroForm PDF (text field, checkbox, dropdown) — P7 corpus: tools must not
  // silently destroy interactive form fields.
  pdfForm: path.join(FIXTURES_DIR, 'doc-form.pdf'),
  // P7 corpus: documents that are not clean Latin text-only PDFs.
  pdfCjk: path.join(FIXTURES_DIR, 'doc-cjk.pdf'),
  pdfRtl: path.join(FIXTURES_DIR, 'doc-rtl.pdf'),
  pdfCmyk: path.join(FIXTURES_DIR, 'doc-cmyk.pdf'),
  jpg: path.join(FIXTURES_DIR, 'photo.jpg'),
  jpg2: path.join(FIXTURES_DIR, 'photo-2.jpg'),
  png: path.join(FIXTURES_DIR, 'graphic.png'),
  webp: path.join(FIXTURES_DIR, 'image.webp'),
  // JPEG carrying a real EXIF APP1 segment (incl. a GPS tag), so "EXIF
  // stripping" can be proven rather than assumed.
  jpgExif: path.join(FIXTURES_DIR, 'photo-exif.jpg'),
  // photo.jpg's pixels (1200×800) with EXIF Orientation 6: a phone photo held
  // upright, which every viewer shows turned a quarter clockwise, 800×1200.
  jpgRotated: path.join(FIXTURES_DIR, 'photo-rotated.jpg'),
  // Remove Photo Location: photo.jpg's pixels carrying a phone's whole EXIF (GPS
  // position, model, date, serial number, embedded preview), XMP naming a position,
  // IPTC, a comment and 200 bytes after the picture. (-icc adds an ICC colour
  // profile; -rotated is stored sideways with Orientation 6.)
  jpgGps: path.join(FIXTURES_DIR, 'photo-gps.jpg'),
  jpgGpsIcc: path.join(FIXTURES_DIR, 'photo-gps-icc.jpg'),
  jpgGpsRotated: path.join(FIXTURES_DIR, 'photo-gps-rotated.jpg'),
  // graphic.png and image.webp with the same kind of metadata spliced in.
  pngGps: path.join(FIXTURES_DIR, 'graphic-gps.png'),
  webpGps: path.join(FIXTURES_DIR, 'image-gps.webp'),
  // Remove PDF Metadata: two pages with the Info dictionary, XMP, a page-level XMP,
  // an attachment, a signed comment and a filled form field; -basic has only the
  // Info dictionary and catalog XMP; -plain has neither.
  pdfMeta: path.join(FIXTURES_DIR, 'doc-metadata.pdf'),
  pdfMetaBasic: path.join(FIXTURES_DIR, 'doc-metadata-basic.pdf'),
  pdfMetaPlain: path.join(FIXTURES_DIR, 'doc-metadata-plain.pdf'),
  // A 12-megapixel photo, 4000×3000, stating no density (a canvas JPEG's JFIF
  // is an aspect ratio only): "Fit Image" must not make it a 1.4 m page.
  jpgLarge: path.join(FIXTURES_DIR, 'photo-large.jpg'),
  // The same pixels with a JFIF density of 300 DPI, as a scanner writes it.
  jpgLarge300dpi: path.join(FIXTURES_DIR, 'photo-large-300dpi.jpg'),
  // A 12-megapixel photo with grain, 4000×3000: unlike photo-large.jpg it cannot be
  // squeezed under 100 KB by quality alone, as a real phone photo cannot. Seeded, so
  // it is the same picture on every run.
  jpgDetailed: path.join(FIXTURES_DIR, 'photo-detailed.jpg'),
  /**
   * A real HEVC-coded HEIC, as an iPhone produces. Committed rather than
   * generated: nothing in the toolchain can encode HEIC (it was made once with
   * the Windows HEIF encoder from photo.jpg, scaled to 600×400).
   */
  heic: path.join(DIR, 'static', 'photo.heic'),
  // PDFs with a real /Outlines tree and an internal link, so merge's
  // "preserve bookmarks & internal links" can be proven rather than assumed.
  pdfBookmarks: path.join(FIXTURES_DIR, 'doc-bookmarks.pdf'),
  pdfBookmarks2: path.join(FIXTURES_DIR, 'doc-bookmarks-2.pdf'),
  // Four pages: a link from page 1 to page 3, a text field and a checked checkbox
  // on page 1, a text field on page 2, and two bookmarks (page 1, page 3). Each
  // page carries its own marker word (LEAKWORD1..4) so a test can look for a
  // removed page's text anywhere in the output.
  pdfLinkedForm: path.join(FIXTURES_DIR, 'doc-linked-form.pdf'),
  // Carries an XMP metadata packet and an embedded attachment, so redact's
  // "full metadata strip" can be proven to remove more than the Info dictionary.
  pdfXmp: path.join(FIXTURES_DIR, 'doc-xmp.pdf'),
  // Images a lossy recompression pass must not damage: a full-page transparent
  // overlay (the document that came out of Compress PDF black) and one image of
  // every other awkward kind. See masked-images.ts.
  pdfMaskedImages: path.join(FIXTURES_DIR, 'doc-masked-images.pdf'),
  // The overlay alone: every image is masked or is a mask.
  pdfOnlyMasked: path.join(FIXTURES_DIR, 'doc-only-masked.pdf'),
  // The same photo, logo and masked stamp as separate objects on every page,
  // plus two near-copies that must stay separate. See duplicate-images.ts.
  pdfDuplicateImages: path.join(FIXTURES_DIR, 'doc-duplicate-images.pdf'),
  // Images under a plain soft mask (no stencil), black hidden under their clear
  // pixels: re-encoded with the mask kept. See masked-images.ts.
  pdfSoftMasked: path.join(FIXTURES_DIR, 'doc-soft-masked.pdf'),
  // Pages a place-on-page tool gets wrong if it assumes an upright page that
  // starts at 0,0: a /Rotate 90 scan, a CropBox with an offset origin, and a
  // content stream that leaves the coordinate system transformed. See
  // sign-fixtures.ts.
  pdfRotate90: path.join(FIXTURES_DIR, 'doc-rotate90.pdf'),
  pdfCropOffset: path.join(FIXTURES_DIR, 'doc-crop-offset.pdf'),
  pdfUnbalanced: path.join(FIXTURES_DIR, 'doc-unbalanced-cm.pdf'),
  // Four unlike pages (portrait, landscape, /Rotate 90, offset-CropBox A5) for
  // a signature put on every page. See sign-fixtures.ts.
  pdfMixedPages: path.join(FIXTURES_DIR, 'doc-mixed-pages.pdf'),
  // A two-page PDF with a (structural) digital signature, for the signature warning.
  pdfSigned: path.join(FIXTURES_DIR, 'doc-signed.pdf'),
  // QA2 fixes: one 3000 x 3000 pt page (too big for 600 DPI), a page with no text at all (a scan),
  // and a 40 x 30 px PNG (a Fit Image page under 1 inch).
  pdfHuge: path.join(FIXTURES_DIR, 'doc-huge-page.pdf'),
  pdfNoText: path.join(FIXTURES_DIR, 'doc-no-text.pdf'),
  pngTiny: path.join(FIXTURES_DIR, 'tiny-40x30.png'),
  // A four-coloured image: shows where a stamp landed and which way up.
  signMarker: path.join(FIXTURES_DIR, 'sign-marker.png'),
  // A 2200 x 2200 grainy PNG: far more pixels than a watermark needs.
  bigOverlay: path.join(FIXTURES_DIR, 'big-overlay.png'),
  // A phone photo of a blue-ink signature on yellowish, unevenly lit paper,
  // with specks: what Sign PDF's Upload tab has to pick the ink out of.
  signPhoto: path.join(FIXTURES_DIR, 'signature-photo.jpg'),
  // The four-colour marker (240�160) as a lossless AVIF, encoded in Node with jSquash.
  avif: path.join(FIXTURES_DIR, 'marker.avif'),
} as const;

async function makePdf(pages: number, landscape = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const size: [number, number] = landscape ? [792, 612] : [612, 792];
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage(size);
    const { width, height } = page.getSize();
    page.drawText(`Test Document`, { x: 60, y: height - 90, size: 32, font: bold, color: rgb(0.1, 0.1, 0.4) });
    page.drawText(`Page ${i + 1} of ${pages}`, { x: 60, y: height - 130, size: 18, font, color: rgb(0.2, 0.2, 0.2) });
    page.drawText(`This is sample body text for functional testing of Docukit.`, {
      x: 60, y: height - 180, size: 12, font, color: rgb(0, 0, 0),
    });
    // A visible rectangle so thumbnails are clearly non-blank.
    page.drawRectangle({ x: 60, y: 120, width: width - 120, height: 200, borderColor: rgb(0.4, 0.4, 0.9), borderWidth: 2 });
  }
  return doc.save();
}

async function makeHugePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([3000, 3000]);
  page.drawRectangle({ x: 100, y: 100, width: 2800, height: 2800, borderColor: rgb(0.4, 0.4, 0.9), borderWidth: 20 });
  return doc.save();
}

/** A page that draws shapes but holds no text at all: to the tool it is a scan. */
async function makeNoTextPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.drawRectangle({ x: 60, y: 400, width: 400, height: 200, color: rgb(0.8, 0.8, 0.8) });
  return doc.save();
}

/** A plain RGB PNG built in code (fixed colours, so it is the same every time). */
function makeTinyPng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let v = n;
    for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
    return v >>> 0;
  });
  const crc = (buf: Buffer) => {
    let v = 0xffffffff;
    for (const byte of buf) v = crcTable[(v ^ byte) & 0xff] ^ (v >>> 8);
    return (v ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 6) & 0xff;
      raw[o + 1] = (y * 8) & 0xff;
      raw[o + 2] = 160;
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function exists(p: string): Promise<boolean> {
  try { await access(p); return true; } catch { return false; }
}

export async function generateFixtures(): Promise<void> {
  await mkdir(FIXTURES_DIR, { recursive: true });

  // ── PDFs (node) ──────────────────────────────────────────────────────────
  await writeFile(FIXTURE.pdf3page, await makePdf(3));
  const plain3 = Buffer.from(await makePdf(3));
  await writeFile(
    FIXTURE.pdfLockedOpen,
    await encryptPdf(plain3, { user: LOCKED.open.user, owner: LOCKED.open.owner, args: ['--print=low', '--extract=n', '--modify-other=n', '--annotate=y', '--form=y', '--assemble=n'] }),
  );
  await writeFile(FIXTURE.pdfLockedBoth, await encryptPdf(plain3, { user: LOCKED.both.user, owner: LOCKED.both.owner }));
  await writeFile(FIXTURE.pdfRestrictedOnly, await encryptPdf(plain3, { owner: LOCKED.restrictedOnly.owner }));
  await writeFile(FIXTURE.pdf5page, await makePdf(5));
  await writeFile(FIXTURE.pdf1page, await makePdf(1));
  await writeFile(FIXTURE.pdf48page, await makePdf(48));
  await writeFile(FIXTURE.pdf120page, await makePdf(120));
  await writeFile(FIXTURE.pdfWide, await makePdf(2, true));
  await writeFile(FIXTURE.pdfSigned, await makeSignedPdf());
  await writeFile(FIXTURE.pdfHuge, await makeHugePdf());
  await writeFile(FIXTURE.pdfNoText, await makeNoTextPdf());
  await writeFile(FIXTURE.pngTiny, makeTinyPng(40, 30));

  // ── Images (browser canvas) ───────────────────────────────────────────────
  const browser = await chromium.launch();
  const page = await browser.newPage();
  // Passed as a STRING so tsx/esbuild does not inject __name helpers that break
  // inside the browser context.
  const browserScript = `(async () => {
    const draw = (w, h, hue) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'hsl(' + hue + ',70%,55%)');
      g.addColorStop(1, 'hsl(' + ((hue + 80) % 360) + ',70%,35%)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'white';
      ctx.font = 'bold ' + Math.round(w / 10) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('TEST', w / 2, h / 2);
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 40, 0, Math.PI * 2);
        ctx.fillStyle = 'hsla(' + (Math.random() * 360) + ',80%,60%,0.4)';
        ctx.fill();
      }
      return c;
    };
    // No randomness: the same picture on every run.
    const drawPlain = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'hsl(30,70%,55%)');
      g.addColorStop(1, 'hsl(200,70%,35%)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 4;
      for (let x = 0; x <= w; x += 250) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y <= h; y += 250) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      return c;
    };
    // Grain from a seeded generator (mulberry32): the same picture on every run.
    const drawDetailed = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'hsl(25,60%,60%)');
      g.addColorStop(1, 'hsl(210,60%,30%)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      let s = 0x2f6e2b1;
      const rnd = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      for (let i = 0; i < 400; i++) {
        ctx.beginPath();
        ctx.arc(rnd() * w, rnd() * h, 20 + rnd() * 160, 0, Math.PI * 2);
        ctx.fillStyle = 'hsla(' + Math.floor(rnd() * 360) + ',70%,55%,0.35)';
        ctx.fill();
      }
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = (rnd() - 0.5) * 60;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
      ctx.putImageData(img, 0, 0);
      return c;
    };
    const toB64 = async (c, type, q) => {
      const blob = await new Promise((res) => c.toBlob((b) => res(b), type, q));
      const buf = await blob.arrayBuffer();
      let bin = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    };
    return {
      jpg: await toB64(draw(1200, 800, 210), 'image/jpeg', 0.92),
      jpg2: await toB64(draw(900, 1200, 20), 'image/jpeg', 0.9),
      png: await toB64(draw(800, 800, 140), 'image/png'),
      webp: await toB64(draw(1000, 700, 300), 'image/webp', 0.9),
      large: await toB64(drawPlain(4000, 3000), 'image/jpeg', 0.85),
      detailed: await toB64(drawDetailed(4000, 3000), 'image/jpeg', 0.9),
    };
  })()`;
  const encoded = await page.evaluate(browserScript) as Record<'jpg' | 'jpg2' | 'png' | 'webp' | 'large' | 'detailed', string>;
  const signPhoto = await page.evaluate(signaturePhotoScript()) as string;
  await browser.close();

  await writeFile(FIXTURE.jpg, Buffer.from(encoded.jpg, 'base64'));
  await writeFile(FIXTURE.jpg2, Buffer.from(encoded.jpg2, 'base64'));
  await writeFile(FIXTURE.png, Buffer.from(encoded.png, 'base64'));
  await writeFile(FIXTURE.webp, Buffer.from(encoded.webp, 'base64'));
  await writeFile(FIXTURE.jpgLarge, Buffer.from(encoded.large, 'base64'));
  await writeFile(FIXTURE.jpgDetailed, Buffer.from(encoded.detailed, 'base64'));
  await writeFile(FIXTURE.jpgLarge300dpi, withJfifDpi(Buffer.from(encoded.large, 'base64'), 300));
  await writeFile(FIXTURE.signPhoto, Buffer.from(signPhoto, 'base64'));

  // ── Image-heavy PDF (node) ─────────────────────────────────────────────────
  // Embeds the high-quality JPEGs full-page so image recompression has real work
  // to do — text-only PDFs have nothing to shrink.
  await writeFile(FIXTURE.pdfPhoto, await makePhotoPdf(encoded.jpg, encoded.jpg2));

  // ── AcroForm PDF ───────────────────────────────────────────────────────────
  await writeFile(FIXTURE.pdfForm, await makeFormPdf());
  await writeFile(FIXTURE.pdfBookmarks, await makeBookmarkedPdf('Alpha'));
  await writeFile(FIXTURE.pdfBookmarks2, await makeBookmarkedPdf('Beta'));
  await writeFile(FIXTURE.pdfLinkedForm, await makeLinkedFormPdf());
  await writeFile(FIXTURE.pdfXmp, await makeXmpPdf());
  await writeFile(
    FIXTURE.pdfMaskedImages,
    await makeMaskedImagesPdf({ logo: Buffer.from(encoded.jpg, 'base64'), logoMasked: Buffer.from(encoded.jpg2, 'base64') })
  );
  await writeFile(FIXTURE.pdfOnlyMasked, await makeOnlyMaskedPdf());
  await writeFile(FIXTURE.pdfSoftMasked, await makeSoftMaskedPdf());
  await writeFile(FIXTURE.pdfDuplicateImages, await makeDuplicateImagesPdf(Buffer.from(encoded.jpg, 'base64')));

  // ── Place-on-page geometry ─────────────────────────────────────────────────
  await writeFile(FIXTURE.pdfRotate90, await makeRotatedPdf());
  await writeFile(FIXTURE.pdfCropOffset, await makeCropOffsetPdf());
  await writeFile(FIXTURE.pdfUnbalanced, await makeUnbalancedPdf());
  await writeFile(FIXTURE.pdfMixedPages, await makeMixedPagesPdf());
  await writeFile(FIXTURE.signMarker, makeMarkerPng());
  await writeFile(FIXTURE.bigOverlay, makeBigOverlayPng());
  await writeFile(FIXTURE.avif, await makeMarkerAvif());

  // ── P7 corpus ──────────────────────────────────────────────────────────────
  await writeFile(FIXTURE.pdfCmyk, await makeCmykPdf());
  await writeFile(FIXTURE.jpgExif, withExif(Buffer.from(encoded.jpg, 'base64')));
  await writeFile(FIXTURE.jpgRotated, withOrientation(Buffer.from(encoded.jpg, 'base64'), 6));
  // ── Remove Photo Location ──────────────────────────────────────────────────
  const photoJpg = Buffer.from(encoded.jpg, 'base64');
  const phoneMeta = { xmp: FIXTURE_XMP, iptc: true, comment: 'taken at the Eiffel Tower', trailer: 200 };
  await writeFile(FIXTURE.jpgGps, jpegWith(photoJpg, { ...phoneMeta, tiff: exifTiff({ gps: true, thumbnail: true }) }));
  await writeFile(FIXTURE.jpgGpsIcc, jpegWith(photoJpg, { tiff: exifTiff({ gps: true }), icc: true }));
  await writeFile(FIXTURE.jpgGpsRotated, jpegWith(photoJpg, { tiff: exifTiff({ gps: true, orientation: 6 }) }));
  await writeFile(FIXTURE.pngGps, pngWith(Buffer.from(encoded.png, 'base64'), { tiff: exifTiff({ gps: true }), text: true, time: true, icc: true }));
  await writeFile(FIXTURE.webpGps, webpWith(Buffer.from(encoded.webp, 'base64'), { tiff: exifTiff({ gps: true }), xmp: true }));
  //    Remove PDF Metadata                                                     
  await writeFile(FIXTURE.pdfMeta, await makeMetadataPdf());
  await writeFile(FIXTURE.pdfMetaBasic, await makeMetadataPdf({ extras: false }));
  await writeFile(FIXTURE.pdfMetaPlain, await makeMetadataPdf({ plain: true }));
  // CJK/RTL need a font with those glyphs. Generated when one is present on the
  // host; the corpus tests skip themselves when the fixture is absent rather
  // than pretending to cover a script they never rendered.
  const cjkFont = await findFont(CJK_FONTS);
  if (cjkFont) await writeFile(FIXTURE.pdfCjk, await makeScriptPdf(cjkFont, CJK_TEXT));
  const rtlFont = await findFont(RTL_FONTS);
  if (rtlFont) await writeFile(FIXTURE.pdfRtl, await makeScriptPdf(rtlFont, RTL_TEXT));
}

/** Korean + Han sample. */
export const CJK_TEXT = '한국어 문서 漢字';
/** Hebrew sample (RTL script; pdf-lib applies no bidi reordering or shaping). */
export const RTL_TEXT = 'שלום עולם';

const CJK_FONTS = [
  'C:/Windows/Fonts/malgun.ttf',
  'C:/Windows/Fonts/SimsunExtG.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/System/Library/Fonts/Supplemental/AppleGothic.ttf',
];

const RTL_FONTS = [
  'C:/Windows/Fonts/arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
];

async function findFont(candidates: string[]): Promise<string | null> {
  for (const c of candidates) if (await exists(c)) return c;
  return null;
}

/**
 * A PDF whose text is drawn in a real embedded font covering the given script.
 * Subsetted, so the fixture stays small. No bidi reordering or contextual
 * shaping is applied — the point is that the *script and its codepoints* survive
 * our tools, not that the fixture is typographically perfect.
 */
async function makeScriptPdf(fontPath: string, text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(await readFile(fontPath), { subset: true });
  const latin = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1}`, { x: 50, y: 800, size: 12, font: latin, color: rgb(0, 0, 0) });
    page.drawText(text, { x: 50, y: 720, size: 24, font, color: rgb(0, 0, 0) });
    page.drawText(text, { x: 50, y: 660, size: 14, font, color: rgb(0.2, 0.2, 0.2) });
  }
  return doc.save();
}

/**
 * A PDF drawn entirely in DeviceCMYK. Print-origin documents use CMYK, and a
 * renderer that assumes RGB either shifts the colours or fails outright.
 */
async function makeCmykPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('CMYK colour test', { x: 50, y: 780, size: 20, font, color: cmyk(0, 0, 0, 1) });
  const swatches = [cmyk(1, 0, 0, 0), cmyk(0, 1, 0, 0), cmyk(0, 0, 1, 0), cmyk(0, 0, 0, 0.5)];
  swatches.forEach((c, i) => {
    page.drawRectangle({ x: 50 + i * 120, y: 600, width: 100, height: 100, color: c });
  });
  page.drawText('Rich black', { x: 50, y: 540, size: 14, font, color: cmyk(0.6, 0.4, 0.4, 1) });
  return doc.save();
}

/**
 * A PDF with real interactive form fields. Premium tools are expected to carry
 * these through (or to say plainly that they flatten them); a tool that drops
 * them silently is losing user data.
 */
async function makeFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();

  page.drawText('Application Form', { x: 50, y: 780, size: 20, font, color: rgb(0, 0, 0) });

  page.drawText('Full name', { x: 50, y: 720, size: 12, font });
  const name = form.createTextField('applicant.name');
  name.setText('Ada Lovelace');
  name.addToPage(page, { x: 50, y: 690, width: 300, height: 24 });

  page.drawText('Subscribe', { x: 50, y: 640, size: 12, font });
  const subscribe = form.createCheckBox('applicant.subscribe');
  subscribe.addToPage(page, { x: 130, y: 638, width: 16, height: 16 });
  subscribe.check();

  page.drawText('Plan', { x: 50, y: 590, size: 12, font });
  const plan = form.createDropdown('applicant.plan');
  plan.addOptions(['Free', 'Pro', 'Enterprise']);
  plan.select('Pro');
  plan.addToPage(page, { x: 130, y: 585, width: 160, height: 24 });

  return doc.save();
}

/**
 * A PDF carrying a real outline (bookmarks) and an internal link.
 *
 * pdf-lib has no outline API, so the /Outlines tree is written with its
 * low-level object API: a root, two top-level items, and one nested child, all
 * chained by /Prev and /Next the way the spec requires. Page 1 also gets a Link
 * annotation targeting page 3, so a merge can be checked for keeping *both*
 * halves of "preserve bookmarks & internal links".
 */
async function makeBookmarkedPdf(titlePrefix: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const pages = Array.from({ length: 3 }, (_, i) => {
    const page = doc.addPage([612, 792]);
    page.drawText(`${titlePrefix} — page ${i + 1}`, { x: 60, y: 700, size: 18, font, color: rgb(0, 0, 0) });
    return page;
  });

  const ctx = doc.context;
  const refs = pages.map((p) => p.ref);
  const dest = (i: number) => [refs[i], PDFName.of('Fit')];

  // Reserve every ref first, so the cross-links (/Parent, /Prev, /Next) can all
  // be written inline instead of patched in afterwards.
  const outlinesRef = ctx.nextRef();
  const chapter1Ref = ctx.nextRef();
  const chapter2Ref = ctx.nextRef();
  const sectionRef = ctx.nextRef();

  ctx.assign(
    sectionRef,
    ctx.obj({
      Title: PDFString.of(`${titlePrefix} Section 1.1`),
      Parent: chapter1Ref,
      Dest: dest(1),
    })
  );

  ctx.assign(
    chapter1Ref,
    ctx.obj({
      Title: PDFString.of(`${titlePrefix} Chapter 1`),
      Parent: outlinesRef,
      Next: chapter2Ref,
      Dest: dest(0),
      First: sectionRef,
      Last: sectionRef,
      Count: PDFNumber.of(-1),
    })
  );

  ctx.assign(
    chapter2Ref,
    ctx.obj({
      Title: PDFString.of(`${titlePrefix} Chapter 2`),
      Parent: outlinesRef,
      Prev: chapter1Ref,
      Dest: dest(2),
    })
  );

  ctx.assign(
    outlinesRef,
    ctx.obj({
      Type: PDFName.of('Outlines'),
      First: chapter1Ref,
      Last: chapter2Ref,
      Count: PDFNumber.of(2),
    })
  );
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

  // Internal link on page 1 pointing at page 3.
  const linkRef = ctx.register(
    ctx.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Link'),
      Rect: [60, 640, 300, 670],
      Border: [0, 0, 0],
      Dest: dest(2),
    })
  );
  pages[0].node.set(PDFName.of('Annots'), ctx.obj([linkRef]));
  pages[0].drawText('Jump to page 3', { x: 60, y: 648, size: 12, font, color: rgb(0, 0, 0.8) });

  return doc.save();
}

/**
 * A PDF whose identifying metadata lives in three separate places: the Info
 * dictionary, an XMP packet, and an embedded file attachment.
 *
 * Stripping only the Info dictionary leaves the XMP copy of the same author and
 * title sitting in the file, which is exactly the gap "full metadata strip" is
 * supposed to close — so the fixture has to carry all three to test it.
 */
async function makeXmpPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('Quarterly figures', { x: 60, y: 700, size: 18, font, color: rgb(0, 0, 0) });
  page.drawText('Prepared by Ada Lovelace', { x: 60, y: 660, size: 12, font });

  doc.setTitle('Confidential Q3 Report');
  doc.setAuthor('Ada Lovelace');

  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Confidential Q3 Report</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>Ada Lovelace</rdf:li></rdf:Seq></dc:creator>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

  const metadataRef = doc.context.register(
    doc.context.stream(xmp, { Type: PDFName.of('Metadata'), Subtype: PDFName.of('XML') })
  );
  doc.catalog.set(PDFName.of('Metadata'), metadataRef);

  await doc.attach(Buffer.from('internal notes: do not distribute'), 'notes.txt', {
    mimeType: 'text/plain',
    description: 'Reviewer notes',
  });

  return doc.save();
}

async function makePhotoPdf(jpgB64: string, jpg2B64: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const a = await doc.embedJpg(Buffer.from(jpgB64, 'base64'));
  const b = await doc.embedJpg(Buffer.from(jpg2B64, 'base64'));
  // Four full-page images → a few hundred KB of DCTDecode streams to recompress.
  for (const img of [a, b, a, b]) {
    const page = doc.addPage([612, 792]);
    page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }
  return doc.save();
}

// Allow running standalone: `tsx tests/e2e/fixtures/generate.ts`
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('generate.ts')) {
  const already = await exists(FIXTURE.pdf3page);
  await generateFixtures();
  console.log(already ? 'Fixtures regenerated.' : 'Fixtures generated.');
}

/**
 * Splice a minimal but valid EXIF APP1 segment into a JPEG, carrying a GPS
 * latitude tag. Enough for a stripping test to be meaningful: if the tool
 * preserved metadata, these bytes would survive into the output.
 */
function withExif(jpeg: Buffer): Buffer {
  const tiff: number[] = [];
  const push16 = (v: number) => tiff.push((v >> 8) & 0xff, v & 0xff);
  const push32 = (v: number) => tiff.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);

  push16(0x4d4d); // big-endian
  push16(0x002a); // TIFF magic
  push32(8); // offset of IFD0

  const entries: Array<[number, number, number, number]> = [
    // tag, type (2=ASCII), count, value/offset
    [0x010f, 2, 8, 0], // Make -> filled below
  ];
  push16(entries.length);
  const makeOffset = 8 + 2 + entries.length * 12 + 4;
  for (const [tag, type, count] of entries) {
    push16(tag);
    push16(type);
    push32(count);
    push32(makeOffset);
  }
  push32(0); // no next IFD
  for (const ch of 'DocuKit ') tiff.push(ch.charCodeAt(0));
  // A recognisable GPS marker so the assertion has something specific to look for.
  for (const ch of 'GPSLatitude 51.5074') tiff.push(ch.charCodeAt(0));

  const payload = Buffer.concat([Buffer.from('Exif  ', 'latin1'), Buffer.from(tiff)]);
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff]),
    payload,
  ]);
  // Insert directly after the SOI marker.
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

/**
 * Give a JPEG a JFIF density in dots per inch: rewrite its JFIF APP0 segment
 * when it has one (a canvas JPEG does, with an aspect ratio only), else add one.
 */
function withJfifDpi(jpeg: Buffer, dpi: number): Buffer {
  const out = Buffer.from(jpeg);
  if (out[2] === 0xff && out[3] === 0xe0 && out.toString('latin1', 6, 11) === 'JFIF\0') {
    out[13] = 1; // units: dots per inch
    out.writeUInt16BE(dpi, 14);
    out.writeUInt16BE(dpi, 16);
    return out;
  }
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x01, dpi >> 8, dpi & 0xff, dpi >> 8, dpi & 0xff, 0, 0]);
  return Buffer.concat([out.subarray(0, 2), app0, out.subarray(2)]);
}

/**
 * Splice an EXIF APP1 segment holding only an Orientation tag into a JPEG
 * (1 = as stored, 6 = turn a quarter clockwise to show, 8 = anticlockwise).
 */
function withOrientation(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF, IFD0 at 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT, count 1
    0x00, orientation, 0x00, 0x00, // its value, left-justified
    0x00, 0x00, 0x00, 0x00, // no next IFD
  ]);
  const payload = Buffer.concat([Buffer.from([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), tiff]);
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff]),
    payload,
  ]);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}
