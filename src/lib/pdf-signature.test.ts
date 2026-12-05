import { describe, expect, it } from 'vitest';
import { bytesHaveSignature, fileHasSignature } from './pdf-signature';

const enc = (s: string) => new TextEncoder().encode(s);

describe('bytesHaveSignature', () => {
  it('finds a signature dictionary', () => {
    expect(bytesHaveSignature(enc('<< /Type /Sig /Filter /Adobe.PPKLite /ByteRange [0 100 200 50] /Contents <00> >>'))).toBe(true);
    expect(bytesHaveSignature(enc('<</Type/Sig/ByteRange[ 0 1 2 3]>>'))).toBe(true);
  });
  it('ignores a plain PDF and a bare form-signature flag', () => {
    expect(bytesHaveSignature(enc('%PDF-1.7 << /Type /Page >>'))).toBe(false);
    expect(bytesHaveSignature(enc('<< /SigFlags 3 /Fields [] >>'))).toBe(false);
    expect(bytesHaveSignature(enc('/ByteRange mentioned in prose'))).toBe(false);
  });
  it('finds a signature far into a large file', () => {
    const big = new Uint8Array(20 * 1024 * 1024);
    const tail = enc('<< /Type /Sig /ByteRange [0 1 2 3] >>');
    big.set(tail, big.length - tail.length);
    expect(bytesHaveSignature(big)).toBe(true);
  });
  it('works on a File too', async () => {
    expect(await fileHasSignature(new Blob([enc('/Type /Sig /ByteRange [0 1 2 3]')]))).toBe(true);
    expect(await fileHasSignature(new Blob([enc('hello')]))).toBe(false);
  });
});
