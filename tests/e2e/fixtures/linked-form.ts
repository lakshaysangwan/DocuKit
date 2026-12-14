import { PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts } from 'pdf-lib';

/**
 * Four pages, each with its own marker word, a link from page 1 to page 3, form
 * fields (a text field and a checked checkbox on page 1, a text field on page
 * 2) and two bookmarks (page 1 and page 3). Everything a page subset has to
 * keep, drop or re-point, in one small file.
 */
export async function makeLinkedFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3, 4].map((n) => {
    const page = doc.addPage([612, 792]);
    page.drawText(`Linked form page ${n} of 4 LEAKWORD${n}`, { x: 60, y: 720, size: 16, font });
    return page;
  });
  const form = doc.getForm();
  const name = form.createTextField('full.name');
  name.setText('Ada Lovelace');
  name.addToPage(pages[0], { x: 60, y: 560, width: 240, height: 22 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(pages[0], { x: 60, y: 520, width: 16, height: 16 });
  agree.check();
  const city = form.createTextField('city');
  city.setText('Delhi');
  city.addToPage(pages[1], { x: 60, y: 560, width: 240, height: 22 });

  const ctx = doc.context;
  const dest = (i: number) => [pages[i].ref, PDFName.of('Fit')];
  const outlinesRef = ctx.nextRef();
  const firstRef = ctx.nextRef();
  const secondRef = ctx.nextRef();
  ctx.assign(firstRef, ctx.obj({ Title: PDFString.of('Intro'), Parent: outlinesRef, Next: secondRef, Dest: dest(0) }));
  ctx.assign(secondRef, ctx.obj({ Title: PDFString.of('Third'), Parent: outlinesRef, Prev: firstRef, Dest: dest(2) }));
  ctx.assign(outlinesRef, ctx.obj({ Type: PDFName.of('Outlines'), First: firstRef, Last: secondRef, Count: PDFNumber.of(2) }));
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

  const linkRef = ctx.register(
    ctx.obj({ Type: PDFName.of('Annot'), Subtype: PDFName.of('Link'), Rect: [60, 640, 300, 670], Border: [0, 0, 0], Dest: dest(2) })
  );
  const annots = pages[0].node.Annots();
  annots?.push(linkRef);
  pages[0].drawText('Page 3 of 4', { x: 60, y: 648, size: 12, font });
  return doc.save();
}
