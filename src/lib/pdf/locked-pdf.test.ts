import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { isPdfFile, relockOutput, screenPdfFile } from './locked-pdf';

describe('screening added files', () => {
  it('leaves a file that is not a PDF alone', async () => {
    const file = new File(['not a pdf'], 'photo.jpg', { type: 'image/jpeg' });
    const screened = await screenPdfFile(file);
    expect(screened).toEqual({ status: 'plain', file });
  });

  it('leaves a PDF with no encryption alone, without unlocking anything', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    const file = new File([(await doc.save()) as BlobPart], 'plain.pdf', { type: 'application/pdf' });
    const screened = await screenPdfFile(file);
    expect(screened.status).toBe('plain');
    expect(screened.file).toBe(file);
  });

  it('recognises a PDF by type or by name', () => {
    expect(isPdfFile({ name: 'a.PDF', type: '' })).toBe(true);
    expect(isPdfFile({ name: 'a', type: 'application/pdf' })).toBe(true);
    expect(isPdfFile({ name: 'a.png', type: 'image/png' })).toBe(false);
  });
});

describe('locking a result again', () => {
  it('returns the result itself when the file it was made from was never locked', async () => {
    const out = new File(['x'], 'out.pdf', { type: 'application/pdf' });
    expect(await relockOutput(new File(['y'], 'in.pdf'), out)).toBe(out);
    expect(await relockOutput(null, out)).toBe(out);
  });
});
