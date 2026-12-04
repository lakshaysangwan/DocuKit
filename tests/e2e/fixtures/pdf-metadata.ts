/**
 * Fixture: a two-page PDF that carries identifying metadata in every place a
 * document keeps it, so Remove PDF Metadata can be shown to clear the two it
 * promises (the Info dictionary and the catalog XMP) and to name, and leave, the
 * rest: XMP on a page, an attachment, a comment signed with a name, a filled-in
 * form field.
 *
 * Seeded by construction (fixed dates and text), no Playwright import: unit tests
 * build the same document.
 */
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';

/** Text found only in metadata: none of it may survive in the clean file. */
export const PDF_META_MARKERS = {
  title: 'Board Minutes Draft 7',
  author: 'Priya Natarajan',
  subject: 'Salary review',
  keywords: 'confidential hr',
  creator: 'Fixture Writer 3.1',
  producer: 'Fixture PDF Engine 9.9',
  custom: 'Acme Legal Dept',
  xmpAuthor: 'Priya N. (XMP copy)',
  xmpTool: 'Fixture XMP Tool',
  pageXmp: 'PageLevelSecret-77',
  attachment: 'attached-notes.txt',
  commenter: 'Reviewer Rita',
  formValue: 'Employee-ID-55120',
} as const;

/** Text drawn on the pages: it must still be there afterwards. */
export const PDF_META_PAGE_TEXT = ['Page one body text', 'Page two body text'];

export interface MetaPdfOptions {
  /** Add the things Remove PDF Metadata reports but does not remove. */
  extras?: boolean;
  /** Write no Info dictionary and no XMP at all. */
  plain?: boolean;
}

const xmpPacket = (m: typeof PDF_META_MARKERS, extra = '') => `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${m.title}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${m.xmpAuthor}</rdf:li></rdf:Seq></dc:creator>
   <xmp:CreatorTool>${m.xmpTool}</xmp:CreatorTool>${extra}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

export async function makeMetadataPdf({ extras = true, plain = false }: MetaPdfOptions = {}): Promise<Uint8Array> {
  const m = PDF_META_MARKERS;
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of PDF_META_PAGE_TEXT) {
    doc.addPage([612, 792]).drawText(text, { x: 60, y: 700, size: 18, font, color: rgb(0, 0, 0) });
  }
  if (plain) return doc.save({ useObjectStreams: false });

  doc.setTitle(m.title);
  doc.setAuthor(m.author);
  doc.setSubject(m.subject);
  doc.setKeywords(m.keywords.split(' '));
  doc.setCreator(m.creator);
  doc.setProducer(m.producer);
  doc.setCreationDate(new Date(Date.UTC(2024, 4, 12, 14, 30, 5)));
  doc.setModificationDate(new Date(Date.UTC(2024, 5, 1, 9, 0, 0)));
  const info = doc.context.lookup(doc.context.trailerInfo.Info!) as import('pdf-lib').PDFDict;
  info.set(PDFName.of('Company'), PDFString.of(m.custom));

  const ctx = doc.context;
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(ctx.stream(xmpPacket(m), { Type: PDFName.of('Metadata'), Subtype: PDFName.of('XML') })));

  if (extras) {
    const first = doc.getPages()[0];
    first.node.set(
      PDFName.of('Metadata'),
      ctx.register(ctx.stream(xmpPacket(m, `<xmp:Label>${m.pageXmp}</xmp:Label>`), { Type: PDFName.of('Metadata'), Subtype: PDFName.of('XML') })),
    );
    await doc.attach(Buffer.from('internal notes: do not distribute'), m.attachment, { mimeType: 'text/plain' });
    const note = ctx.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [400, 700, 420, 720],
      Contents: PDFHexString.fromText('Check this figure'),
      T: PDFHexString.fromText(m.commenter),
    });
    first.node.addAnnot(ctx.register(note));
    const form = doc.getForm();
    form.createTextField('employee').setText(m.formValue);
    form.getTextField('employee').addToPage(first, { x: 60, y: 600, width: 200, height: 24 });
  }
  return doc.save({ useObjectStreams: false });
}
