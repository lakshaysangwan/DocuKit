import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, StandardFonts, rgb } from 'pdf-lib';

/**
 * A PDF that carries a digital signature in the form a signing tool writes it:
 * a signature field whose value is a /Type /Sig dictionary with a /ByteRange
 * and a /Contents placeholder. The signature is not cryptographically valid (no
 * test needs it to be), only structurally present, which is all a tool's
 * "this file is signed" check can see.
 */
export async function makeSignedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText('Signed agreement', { x: 60, y: 700, size: 28, font, color: rgb(0, 0, 0) });
    page.drawText(`Page ${i} of 2`, { x: 60, y: 660, size: 14, font });
  }
  const { context } = doc;
  const sig = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, 100, 200, 300],
    Contents: PDFHexString.of('00'.repeat(64)),
    Name: PDFString.of('Test Signer'),
  });
  const sigRef = context.register(sig);
  const field = context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    T: PDFString.of('Signature1'),
    V: sigRef,
    Rect: [60, 560, 260, 620],
    F: 132,
    P: doc.getPage(0).ref,
  });
  const fieldRef = context.register(field);
  doc.getPage(0).node.set(PDFName.of('Annots'), context.obj([fieldRef]));
  const fields = PDFArray.withContext(context);
  fields.push(fieldRef);
  const acro = context.obj({ Fields: fields, SigFlags: PDFNumber.of(3) });
  doc.catalog.set(PDFName.of('AcroForm'), acro);
  // No object streams: a real signature's dictionary must stay readable as plain text.
  return doc.save({ useObjectStreams: false });
}
