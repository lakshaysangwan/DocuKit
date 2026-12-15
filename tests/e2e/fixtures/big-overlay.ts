import { deflateSync } from 'node:zlib';

/** Pixel size of the oversized watermark image: 4.8 million pixels, about twice what a watermark needs. */
export const BIG_OVERLAY_SIZE = { width: 2200, height: 2200 };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let v = 0xffffffff;
  for (const byte of buf) v = CRC_TABLE[(v ^ byte) & 0xff] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}

/**
 * A large, grainy PNG: what a logo photographed or exported at the wrong size
 * looks like, and does not shrink much when stored as it is. The grain comes
 * from a seeded generator (mulberry32), so every run writes the same file.
 */
export function makeBigOverlayPng(): Buffer {
  const { width, height } = BIG_OVERLAY_SIZE;
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  let seed = 0x5eed1234;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * row + 1 + x * 3;
      raw[at] = Math.min(255, Math.floor((x / width) * 240) + Math.floor(next() * 12));
      raw[at + 1] = Math.min(255, Math.floor((y / height) * 240) + Math.floor(next() * 12));
      raw[at + 2] = 90 + Math.floor(next() * 12);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
