import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } from 'pdf-lib';

/**
 * What is actually inside a PDF's bytes, for tests that must prove a page is
 * GONE rather than merely hidden: every object is read, not just the page tree.
 */
export interface PdfStructure {
  /** Pages in the page tree. */
  pageCount: number;
  /** Objects whose /Type is /Page (a count above pageCount means orphan pages). */
  pageObjects: number;
  /** All readable text in every object: decoded streams plus literal and hex strings. */
  text: string;
  fields: { name: string; value: string }[];
  outline: { title: string; page: number | null }[];
  /** Target page index of each link annotation that has one. */
  linkTargets: number[];
}

function hexToText(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  return out;
}

export async function readPdfStructure(bytes: Uint8Array | Buffer): Promise<PdfStructure> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const pageRefs = doc.getPages().map((p) => p.ref.tag);

  let pageObjects = 0;
  let text = '';
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : undefined;
    if (dict?.get(PDFName.of('Type'))?.toString() === '/Page') pageObjects++;
    text += obj.toString().slice(0, 4000);
    if (obj instanceof PDFRawStream) {
      let decoded: string;
      try {
        decoded = Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
      } catch {
        decoded = Buffer.from(obj.contents).toString('latin1');
      }
      text += decoded;
      // pdf-lib writes text as hex strings: <48656C6C6F> Tj
      for (const m of decoded.matchAll(/<([0-9A-Fa-f\s]+)>/g)) text += hexToText(m[1]);
    }
  }
  for (const m of text.matchAll(/<([0-9A-Fa-f]{4,})>/g)) text += hexToText(m[1]);

  const fields = doc
    .getForm()
    .getFields()
    .map((f) => {
      const anyField = f as unknown as { getText?: () => string | undefined; isChecked?: () => boolean };
      const value = anyField.getText ? (anyField.getText() ?? '') : anyField.isChecked ? String(anyField.isChecked()) : '';
      return { name: f.getName(), value };
    });

  const outline: PdfStructure['outline'] = [];
  const root = doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const walk = (firstRef: unknown) => {
    let item = firstRef instanceof PDFRef ? ctx.lookupMaybe(firstRef, PDFDict) : undefined;
    for (let guard = 0; item && guard < 500; guard++) {
      const title = item.lookup(PDFName.of('Title'));
      const dest = item.lookup(PDFName.of('Dest'));
      const target = dest instanceof PDFArray ? dest.get(0) : undefined;
      const idx = target instanceof PDFRef ? pageRefs.indexOf(target.tag) : -1;
      outline.push({
        title: title instanceof PDFString || title instanceof PDFHexString ? title.decodeText() : '',
        page: idx === -1 ? null : idx,
      });
      walk(item.get(PDFName.of('First')));
      const next = item.get(PDFName.of('Next'));
      item = next instanceof PDFRef ? ctx.lookupMaybe(next, PDFDict) : undefined;
    }
  };
  if (root) walk(root.get(PDFName.of('First')));

  const linkTargets: number[] = [];
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    for (let j = 0; annots && j < annots.size(); j++) {
      const annot = ctx.lookupMaybe(annots.get(j), PDFDict);
      if (annot?.lookup(PDFName.of('Subtype'))?.toString() !== '/Link') continue;
      const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
      const dest = annot.lookup(PDFName.of('Dest')) ?? action?.lookup(PDFName.of('D'));
      const target = dest instanceof PDFArray ? dest.get(0) : undefined;
      if (target instanceof PDFRef) linkTargets.push(pageRefs.indexOf(target.tag));
    }
  }

  return { pageCount: pageRefs.length, pageObjects, text, fields, outline, linkTargets };
}
