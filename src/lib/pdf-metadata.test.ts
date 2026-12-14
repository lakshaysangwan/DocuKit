import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, PDFString, type PDFArray, type PDFRawStream } from 'pdf-lib';
import { formatPdfDate, inspectPdfMetadata, removePdfMetadata, removableCount } from './pdf-metadata';
import { makeMetadataPdf, PDF_META_MARKERS, PDF_META_PAGE_TEXT } from '../../tests/e2e/fixtures/pdf-metadata';

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1');

describe('formatPdfDate', () => {
  it('reads PDF dates in plain words', () => {
    expect(formatPdfDate('D:20240512143005Z')).toBe('12 May 2024, 14:30:05 (UTC)');
    expect(formatPdfDate("D:20240512143005+02'00'")).toBe('12 May 2024, 14:30:05 (+02:00)');
    expect(formatPdfDate('D:2024')).toBe('2024');
    expect(formatPdfDate('last Tuesday')).toBe('last Tuesday');
  });
});

describe('inspectPdfMetadata', () => {
  it('lists every Info field, the XMP and what it does not remove', async () => {
    const report = await inspectPdfMetadata(await makeMetadataPdf());
    const byKey = Object.fromEntries(report.info.map((f) => [f.key, f.value]));
    expect(byKey.Title).toBe(PDF_META_MARKERS.title);
    expect(byKey.Author).toBe(PDF_META_MARKERS.author);
    expect(byKey.Subject).toBe(PDF_META_MARKERS.subject);
    expect(byKey.Keywords).toBe(PDF_META_MARKERS.keywords);
    expect(byKey.Creator).toBe(PDF_META_MARKERS.creator);
    expect(byKey.Producer).toBe(PDF_META_MARKERS.producer);
    expect(byKey.CreationDate).toBe('12 May 2024, 14:30:05 (UTC)');
    expect(byKey.ModDate).toBe('1 Jun 2024, 09:00:00 (UTC)');
    expect(byKey.Company).toBe(PDF_META_MARKERS.custom);
    expect(report.info.find((f) => f.key === 'Company')!.label).toBe('Other field: Company');
    expect(report.xmp!.details.map((d) => d.value)).toEqual(expect.arrayContaining([PDF_META_MARKERS.title, PDF_META_MARKERS.xmpAuthor, PDF_META_MARKERS.xmpTool]));
    const left = report.leftAlone.map((l) => l.key);
    expect(left).toEqual(expect.arrayContaining(['attachments', 'annotation-authors', 'form-values']));
    expect(report.otherXmp!.count).toBe(1);
    expect(report.leftAlone.find((l) => l.key === 'annotation-authors')!.text).toContain(PDF_META_MARKERS.commenter);
    expect(report.pageCount).toBe(2);
  });

  it('says nothing is there for a file without metadata', async () => {
    const report = await inspectPdfMetadata(await makeMetadataPdf({ plain: true }));
    expect(report.info).toEqual([]);
    expect(report.xmp).toBeNull();
    expect(removableCount(report)).toBe(0);
    expect(report.otherXmp).toBeNull();
  });

  it('finds JavaScript', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage();
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') }));
    const report = await inspectPdfMetadata(await doc.save());
    expect(report.leftAlone.map((l) => l.key)).toContain('javascript');
  });

  it('reports a password-protected file as encrypted', async () => {
    const fake = Buffer.from('%PDF-1.7\n1 0 obj<</Filter/Standard/V 5/R 6/O(a)/U(b)/P -4>>endobj\ntrailer<</Encrypt 1 0 R>>\n%%EOF');
    expect((await inspectPdfMetadata(new Uint8Array(fake))).encrypted).toBe(true);
  });
});

describe('removePdfMetadata', () => {
  it('leaves no Info entries and no catalog /Metadata, and the text of neither anywhere in the bytes', async () => {
    const original = await makeMetadataPdf({ extras: false });
    const out = await removePdfMetadata(original);
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(doc.context.trailerInfo.Info).toBeUndefined();
    expect(doc.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
    const text = latin1(out);
    for (const m of ['title', 'author', 'subject', 'creator', 'producer', 'custom', 'xmpAuthor', 'xmpTool'] as const) {
      expect(text.includes(PDF_META_MARKERS[m]), m).toBe(false);
    }
    expect(/\/(Producer|ModDate|CreationDate|Author)\b/.test(text)).toBe(false);
    const report = await inspectPdfMetadata(out);
    expect(removableCount(report)).toBe(0);
  });

  it('keeps pages, their content and what it only reports', async () => {
    const original = await makeMetadataPdf();
    const out = await removePdfMetadata(original);
    const before = await PDFDocument.load(original, { updateMetadata: false });
    const after = await PDFDocument.load(out, { updateMetadata: false });
    expect(after.getPageCount()).toBe(2);
    const content = (d: PDFDocument, i: number) => {
      const refs = (d.getPages()[i].node.Contents() as PDFArray).asArray();
      return refs.map((r) => Buffer.from((d.context.lookup(r) as PDFRawStream).getContents()).toString('latin1')).join('|');
    };
    for (let i = 0; i < 2; i++) {
      expect(content(after, i)).toBe(content(before, i));
      expect(content(after, i).length).toBeGreaterThan(20);
    }
    expect(PDF_META_PAGE_TEXT).toHaveLength(2);
    const report = await inspectPdfMetadata(out);
    expect(report.leftAlone.map((l) => l.key)).toEqual(expect.arrayContaining(['attachments', 'annotation-authors', 'form-values']));
  });

  it('also deletes XMP on pages, so no author or title text is left anywhere in the bytes', async () => {
    const out = await removePdfMetadata(await makeMetadataPdf());
    const text = latin1(out);
    for (const m of ['title', 'author', 'xmpAuthor', 'xmpTool', 'pageXmp'] as const) {
      expect(text.includes(PDF_META_MARKERS[m]), m).toBe(false);
    }
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(doc.getPages()[0].node.get(PDFName.of('Metadata'))).toBeUndefined();
    const report = await inspectPdfMetadata(out);
    expect(report.otherXmp).toBeNull();
    expect(removableCount(report)).toBe(0);
  });

  it('does not add Producer or a modified date when saving a file that had no metadata', async () => {
    const out = await removePdfMetadata(await makeMetadataPdf({ plain: true }));
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(doc.context.trailerInfo.Info).toBeUndefined();
    expect(latin1(out)).not.toMatch(/\/Producer|\/ModDate/);
  });
});

describe('a signed PDF', () => {
  it('reports its signature as a signature, not as a filled-in form field', async () => {
    const { makeSignedPdf } = await import('../../tests/e2e/fixtures/signed-pdf');
    const signed = await makeSignedPdf();
    for (const bytes of [signed, await removePdfMetadata(signed)]) {
      const left = (await inspectPdfMetadata(bytes)).leftAlone;
      expect(left.map((l) => l.key)).toContain('signature');
      expect(left.map((l) => l.key)).not.toContain('form-values');
    }
  });
});
