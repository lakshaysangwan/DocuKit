import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { makeLinkedFormPdf } from '../../../tests/e2e/fixtures/linked-form';
import { readPdfStructure } from '../../../tests/e2e/helpers/pdf-structure';
import { organizePdf } from '../organize-write';
import { finishPageSubset, type PlacedPage } from './page-subset';

async function subset(indices: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(await makeLinkedFormPdf());
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  const placed: PlacedPage[] = copied.map((p, i) => ({ src, srcIndex: indices[i], page: out.addPage(p) }));
  finishPageSubset(out, placed);
  return out.save({ useObjectStreams: false });
}

describe('finishPageSubset', () => {
  it('the source fixture is what the tests assume', async () => {
    const s = await readPdfStructure(await makeLinkedFormPdf());
    expect(s.pageCount).toBe(4);
    expect(s.pageObjects).toBe(4);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'city']);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }, { title: 'Third', page: 2 }]);
    expect(s.linkTargets).toEqual([2]);
  });

  it('removing page 3 leaves no trace of it and drops the link and bookmark that pointed there', async () => {
    const s = await readPdfStructure(await subset([0, 1, 3]));
    expect(s.pageCount).toBe(3);
    expect(s.pageObjects).toBe(3);
    expect(s.text).not.toContain('LEAKWORD3');
    expect(s.text).toContain('LEAKWORD1');
    expect(s.linkTargets).toEqual([]);
    expect(s.outline).toEqual([{ title: 'Intro', page: 0 }]);
    expect(s.fields).toEqual([
      { name: 'full.name', value: 'Ada Lovelace' },
      { name: 'agree', value: 'true' },
      { name: 'city', value: 'Delhi' },
    ]);
  });

  it('extracting page 1 keeps its fields but nothing of page 2 or 3', async () => {
    const s = await readPdfStructure(await subset([0]));
    expect(s.pageObjects).toBe(1);
    for (const word of ['LEAKWORD2', 'LEAKWORD3', 'LEAKWORD4']) expect(s.text).not.toContain(word);
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree']);
    expect(s.linkTargets).toEqual([]);
  });

  it('keeping pages 1 and 3 re-points the link and bookmarks at their new positions', async () => {
    const s = await readPdfStructure(await subset([2, 0]));
    expect(s.linkTargets).toEqual([0]); // page 1's link, now on output page 2, targets output page 1
    expect(s.outline).toEqual([{ title: 'Intro', page: 1 }, { title: 'Third', page: 0 }]);
    expect(s.pageObjects).toBe(2);
  });

  it('an untouched Rearrange keeps the same fields, link and bookmarks', async () => {
    const src = await PDFDocument.load(await makeLinkedFormPdf());
    const out = await organizePdf(src, { order: [0, 1, 2, 3], rotations: [0, 0, 0, 0] });
    const a = await readPdfStructure(await makeLinkedFormPdf());
    const b = await readPdfStructure(await out.save({ useObjectStreams: false }));
    expect(b.fields).toEqual(a.fields);
    expect(b.outline).toEqual(a.outline);
    expect(b.linkTargets).toEqual(a.linkTargets);
    expect(b.pageObjects).toBe(4);
  });

  it('a duplicated page gets its own copy of the field, not a shared value', async () => {
    const src = await PDFDocument.load(await makeLinkedFormPdf());
    const out = await organizePdf(src, { order: [0, 0], rotations: [0, 0] });
    const s = await readPdfStructure(await out.save({ useObjectStreams: false }));
    expect(s.fields.map((f) => f.name)).toEqual(['full.name', 'agree', 'full_2.name', 'agree_2']);
    expect(s.pageObjects).toBe(2);
  });
});
