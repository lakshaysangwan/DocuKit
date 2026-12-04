import { describe, expect, it } from 'vitest';
import { peekBlobSize, peekImageSize } from './image-codec';

function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

function jpeg(width: number, height: number): Uint8Array<ArrayBuffer> {
  // SOI, an APP0 segment of 16 bytes, then SOF0.
  const b = new Uint8Array(2 + 18 + 19);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const o = 20;
  b.set([0xff, 0xc0, 0x00, 0x11, 0x08], o);
  const v = new DataView(b.buffer);
  v.setUint16(o + 5, height);
  v.setUint16(o + 7, width);
  return b;
}

function webpLossless(width: number, height: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(30);
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
  b.set([...'VP8L'].map((c) => c.charCodeAt(0)), 12);
  b[20] = 0x2f;
  new DataView(b.buffer).setUint32(21, (width - 1) | ((height - 1) << 14), true);
  return b;
}

describe('peekImageSize', () => {
  it('reads PNG', () => expect(peekImageSize(png(8000, 6000))).toEqual({ width: 8000, height: 6000 }));
  it('reads JPEG', () => expect(peekImageSize(jpeg(9000, 7000))).toEqual({ width: 9000, height: 7000 }));
  it('reads lossless WebP', () => expect(peekImageSize(webpLossless(5000, 4000))).toEqual({ width: 5000, height: 4000 }));
  it('gives up on unknown bytes', () => expect(peekImageSize(new Uint8Array(40))).toBeNull());
});

describe('peekBlobSize', () => {
  it('reads a 48 MP photo without refusing it', async () => {
    expect(await peekBlobSize(new Blob([jpeg(8000, 6000)]))).toEqual({ width: 8000, height: 6000 });
  });
  it('is null for unknown formats', async () => {
    expect(await peekBlobSize(new Blob([new Uint8Array(40)]))).toBeNull();
  });
});
