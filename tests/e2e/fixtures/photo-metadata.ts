/**
 * Photos that carry metadata, built byte by byte for Remove Photo Location's
 * tests (the unit tests in src/lib import this too, so there is one builder).
 *
 * A browser's canvas writes JPEG, PNG and WebP with no metadata at all, so the
 * metadata is spliced into those files here: a real EXIF block (GPS position,
 * phone model, date taken, serial numbers, an embedded preview), an XMP packet
 * that names a position, IPTC, a comment, an ICC colour profile, and the PNG and
 * WebP counterparts. The picture bytes are never touched, which is what lets a
 * test prove they come out unchanged.
 */

/** A value in an IFD entry. */
type Val =
  | { t: 'ascii'; v: string }
  | { t: 'short'; v: number[] }
  | { t: 'long'; v: number[] }
  | { t: 'byte'; v: number[] }
  | { t: 'rational'; v: Array<[number, number]> };

type Ifd = Array<[tag: number, val: Val]>;

const ascii = (v: string): Val => ({ t: 'ascii', v });
const short = (...v: number[]): Val => ({ t: 'short', v });
const rational = (...v: Array<[number, number]>): Val => ({ t: 'rational', v });

const TYPE = { byte: 1, ascii: 2, short: 3, long: 4, rational: 5 } as const;
const SIZE = { byte: 1, ascii: 1, short: 2, long: 4, rational: 8 } as const;

const count = (val: Val) => (val.t === 'ascii' ? val.v.length + 1 : val.v.length);

/** A big-endian TIFF with IFD0, an Exif IFD, a GPS IFD and (optionally) a preview picture in IFD1. */
function buildTiff(ifd0: Ifd, exif: Ifd, gps: Ifd, thumbnail?: Uint8Array): Uint8Array {
  const ifd1: Ifd = thumbnail ? [[0x0201, { t: 'long', v: [0] }], [0x0202, { t: 'long', v: [thumbnail.length] }]] : [];
  const withPointers = [...ifd0];
  if (exif.length) withPointers.push([0x8769, { t: 'long', v: [0] }]);
  if (gps.length) withPointers.push([0x8825, { t: 'long', v: [0] }]);
  withPointers.sort((a, b) => a[0] - b[0]);

  const ifdSize = (e: Ifd) => 2 + e.length * 12 + 4;
  const offsets = { ifd0: 8, exif: 0, gps: 0, ifd1: 0, data: 0 };
  offsets.exif = offsets.ifd0 + ifdSize(withPointers);
  offsets.gps = offsets.exif + (exif.length ? ifdSize(exif) : 0);
  offsets.ifd1 = offsets.gps + (gps.length ? ifdSize(gps) : 0);
  offsets.data = offsets.ifd1 + (thumbnail ? ifdSize(ifd1) : 0);

  const out: number[] = [];
  const u16 = (v: number) => out.push((v >> 8) & 0xff, v & 0xff);
  const u32 = (v: number) => out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const dataBlocks: number[][] = [];
  let dataAt = offsets.data;
  let thumbAt = 0;

  const writeIfd = (entries: Ifd, next: number) => {
    u16(entries.length);
    for (const [tag, val] of entries) {
      u16(tag);
      u16(TYPE[val.t]);
      u32(count(val));
      let valueBytes: number[];
      if (val.t === 'ascii') valueBytes = [...Buffer.from(val.v, 'latin1'), 0];
      else if (val.t === 'byte') valueBytes = val.v;
      else if (val.t === 'short') valueBytes = val.v.flatMap((n) => [(n >> 8) & 0xff, n & 0xff]);
      else if (val.t === 'long') valueBytes = val.v.flatMap((n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
      else valueBytes = val.v.flatMap(([n, d]) => [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, d >>> 24, (d >>> 16) & 0xff, (d >>> 8) & 0xff, d & 0xff]);
      if (tag === 0x8769) u32(offsets.exif);
      else if (tag === 0x8825) u32(offsets.gps);
      else if (tag === 0x0201) u32(thumbAt);
      else if (valueBytes.length <= 4) out.push(...valueBytes, ...Array(4 - valueBytes.length).fill(0));
      else {
        u32(dataAt);
        dataBlocks.push(valueBytes);
        dataAt += valueBytes.length + (valueBytes.length & 1);
      }
    }
    u32(next);
  };

  out.push(0x4d, 0x4d, 0x00, 0x2a);
  u32(8);
  // Pre-compute where the thumbnail goes: after every value block, so write the IFDs twice.
  const total = (() => {
    let n = 0;
    for (const [, val] of [...withPointers, ...exif, ...gps, ...ifd1]) {
      const b = count(val) * SIZE[val.t];
      if (b > 4) n += b + (b & 1);
    }
    return n;
  })();
  thumbAt = offsets.data + total;
  writeIfd(withPointers, thumbnail ? offsets.ifd1 : 0);
  if (exif.length) writeIfd(exif, 0);
  if (gps.length) writeIfd(gps, 0);
  if (thumbnail) writeIfd(ifd1, 0);
  for (const block of dataBlocks) {
    out.push(...block);
    if (block.length & 1) out.push(0);
  }
  const bytes = new Uint8Array(out);
  return thumbnail ? Buffer.concat([bytes, thumbnail]) : bytes;
}

export interface TiffOptions {
  orientation?: number;
  /** Add a GPS block: Paris, 48.858370 N, 2.294481 E, 35 m. */
  gps?: boolean;
  camera?: boolean;
  /** An embedded preview picture (IFD1). */
  thumbnail?: boolean;
  /** Write the position as south and west instead of north and east. */
  southWest?: boolean;
}

/** The position every fixture claims, so tests can look for it. */
export const FIXTURE_POSITION = { lat: 48.85837, lon: 2.294481 };

/** An EXIF TIFF block with GPS and camera details, as a phone writes it. */
export function exifTiff(opts: TiffOptions = {}): Uint8Array {
  const ifd0: Ifd = [];
  if (opts.camera !== false) {
    ifd0.push([0x010f, ascii('Apple')], [0x0110, ascii('iPhone 14 Pro')], [0x0131, ascii('17.4.1')], [0x0132, ascii('2024:05:12 14:30:05')], [0x013b, ascii('Jane Q. Example')]);
  }
  if (opts.orientation) ifd0.push([0x0112, short(opts.orientation)]);
  const exif: Ifd =
    opts.camera !== false
      ? [
          [0x829a, rational([1, 120])],
          [0x829d, rational([18, 10])],
          [0x8827, short(100)],
          [0x9003, ascii('2024:05:12 14:30:05')],
          [0x9004, ascii('2024:05:12 14:30:05')],
          [0x920a, rational([69, 10])],
          [0xa431, ascii('SN-4471-8890')],
          [0xa434, ascii('iPhone 14 Pro back camera 6.86mm f/1.78')],
        ]
      : [];
  const gps: Ifd = opts.gps
    ? [
        [0x0001, ascii(opts.southWest ? 'S' : 'N')],
        [0x0002, rational([48, 1], [51, 1], [30134, 1000])],
        [0x0003, ascii(opts.southWest ? 'W' : 'E')],
        [0x0004, rational([2, 1], [17, 1], [40132, 1000])],
        [0x0005, { t: 'byte', v: [0] }],
        [0x0006, rational([35, 1])],
      ]
    : [];
  return buildTiff(ifd0, exif, gps, opts.thumbnail ? new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) : undefined);
}

const bytes = (...parts: Array<ArrayLike<number>>) => Buffer.concat(parts.map((p) => Buffer.from(p as ArrayLike<number> as Uint8Array)));

const jpegSegment = (marker: number, payload: Uint8Array) => {
  const length = payload.length + 2;
  return bytes([0xff, marker, length >> 8, length & 0xff], payload);
};

export interface JpegMetadata {
  tiff?: Uint8Array;
  xmp?: string;
  iptc?: boolean;
  comment?: string;
  icc?: boolean;
  /** Extra data after the end of the picture. */
  trailer?: number;
}

/** A stand-in ICC profile: valid in size and signature, enough to be kept or lost. */
export const FIXTURE_ICC = (() => {
  const profile = Buffer.alloc(256, 0x5a);
  profile.writeUInt32BE(256, 0);
  profile.write('acsp', 36, 'latin1');
  return profile;
})();

/** Splice metadata segments into a JPEG after its SOI marker (and an ICC profile after JFIF). */
export function jpegWith(jpeg: Buffer, m: JpegMetadata): Buffer {
  const parts: Buffer[] = [];
  if (m.tiff) parts.push(jpegSegment(0xe1, bytes(Buffer.from('Exif\0\0', 'latin1'), m.tiff)));
  if (m.xmp) parts.push(jpegSegment(0xe1, bytes(Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(m.xmp, 'utf8'))));
  if (m.iptc) parts.push(jpegSegment(0xed, bytes(Buffer.from('Photoshop 3.0\0', 'latin1'), Buffer.from('8BIM\x04\x04\0\0\0\0\0\x0aCaption: x', 'latin1'))));
  if (m.comment) parts.push(jpegSegment(0xfe, Buffer.from(m.comment, 'latin1')));
  if (m.icc) parts.push(jpegSegment(0xe2, bytes(Buffer.from('ICC_PROFILE\0', 'latin1'), [1, 1], FIXTURE_ICC)));
  let out = bytes(jpeg.subarray(0, 2), ...parts, jpeg.subarray(2));
  if (m.trailer) out = bytes(out, Buffer.alloc(m.trailer, 0x7a));
  return out;
}

/** An XMP packet that names the position, as editors and some phones write it. */
export const FIXTURE_XMP =
  '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Lightroom 13" ' +
  'exif:GPSLatitude="48,51.502N" exif:GPSLongitude="2,17.668E"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';

/* ── PNG ─────────────────────────────────────────────────────────────────── */

let table: Uint32Array | undefined;
function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of data) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function pngChunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(bytes(head.subarray(4), data)), 0);
  return bytes(head, data, crc);
}

/** Splice an eXIf chunk, text chunks, an XMP iTXt and a tIME chunk after a PNG's IHDR. */
export function pngWith(png: Buffer, opts: { tiff?: Uint8Array; text?: boolean; time?: boolean; icc?: boolean }): Buffer {
  const parts: Buffer[] = [];
  if (opts.icc) parts.push(pngChunk('iCCP', bytes(Buffer.from('fixture\0\0', 'latin1'), FIXTURE_ICC)));
  if (opts.tiff) parts.push(pngChunk('eXIf', opts.tiff));
  if (opts.text) {
    parts.push(pngChunk('tEXt', Buffer.from('Software\0Fixture Editor 9.1', 'latin1')));
    parts.push(pngChunk('tEXt', Buffer.from('Comment\0taken at the Eiffel Tower', 'latin1')));
    parts.push(pngChunk('iTXt', bytes(Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'latin1'), Buffer.from(FIXTURE_XMP, 'utf8'))));
    parts.push(pngChunk('zTXt', bytes(Buffer.from('Note\0\0', 'latin1'), [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])));
  }
  if (opts.time) parts.push(pngChunk('tIME', bytes([0x07, 0xe8, 5, 12, 14, 30, 5])));
  const ihdrEnd = 8 + 12 + 13;
  return bytes(png.subarray(0, ihdrEnd), ...parts, png.subarray(ihdrEnd));
}

/** The concatenated data of a PNG's IDAT chunks: the picture. */
export function pngPictureData(png: Uint8Array): Buffer {
  const b = Buffer.from(png);
  const out: Buffer[] = [];
  let pos = 8;
  while (pos + 12 <= b.length) {
    const length = b.readUInt32BE(pos);
    if (b.toString('latin1', pos + 4, pos + 8) === 'IDAT') out.push(b.subarray(pos + 8, pos + 8 + length));
    pos += 12 + length;
  }
  return Buffer.concat(out);
}

/** The chunk types of a PNG, in order. */
export function pngChunkTypes(png: Uint8Array): string[] {
  const b = Buffer.from(png);
  const out: string[] = [];
  let pos = 8;
  while (pos + 12 <= b.length) {
    out.push(b.toString('latin1', pos + 4, pos + 8));
    pos += 12 + b.readUInt32BE(pos);
  }
  return out;
}

/* ── WebP ────────────────────────────────────────────────────────────────── */

function riffChunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return bytes(head, data, data.length & 1 ? [0] : []);
}

/** The chunk types of a WebP, in order. */
export function webpChunkTypes(webp: Uint8Array): string[] {
  const b = Buffer.from(webp);
  const out: string[] = [];
  let pos = 12;
  while (pos + 8 <= b.length) {
    out.push(b.toString('latin1', pos, pos + 4));
    const size = b.readUInt32LE(pos + 4);
    pos += 8 + size + (size & 1);
  }
  return out;
}

function webpSize(webp: Buffer): { width: number; height: number } {
  const type = webp.toString('latin1', 12, 16);
  if (type === 'VP8X') return { width: 1 + webp.readUIntLE(24, 3), height: 1 + webp.readUIntLE(27, 3) };
  if (type === 'VP8 ') return { width: webp.readUInt16LE(26) & 0x3fff, height: webp.readUInt16LE(28) & 0x3fff };
  const bits = webp.readUInt32LE(21);
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
}

/** Make a WebP extended (VP8X) and give it EXIF and XMP chunks. A VP8X file keeps its other chunks. */
export function webpWith(webp: Buffer, opts: { tiff?: Uint8Array; xmp?: boolean; icc?: boolean }): Buffer {
  const { width, height } = webpSize(webp);
  const existing: Buffer[] = [];
  let pos = 12;
  while (pos + 8 <= webp.length) {
    const size = webp.readUInt32LE(pos + 4);
    const end = pos + 8 + size + (size & 1);
    if (webp.toString('latin1', pos, pos + 4) !== 'VP8X') existing.push(webp.subarray(pos, end));
    pos = end;
  }
  const flags = (opts.icc ? 0x20 : 0) | (opts.tiff ? 0x08 : 0) | (opts.xmp ? 0x04 : 0);
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(width - 1, 4, 3);
  vp8x.writeUIntLE(height - 1, 7, 3);
  const body = bytes(
    Buffer.from('WEBP', 'latin1'),
    riffChunk('VP8X', vp8x),
    opts.icc ? riffChunk('ICCP', FIXTURE_ICC) : Buffer.alloc(0),
    ...existing,
    opts.tiff ? riffChunk('EXIF', bytes(Buffer.from('Exif\0\0', 'latin1'), opts.tiff)) : Buffer.alloc(0),
    opts.xmp ? riffChunk('XMP ', Buffer.from(FIXTURE_XMP, 'utf8')) : Buffer.alloc(0),
  );
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return bytes(head, body);
}

/* ── Reading a JPEG back, for tests ──────────────────────────────────────── */

/** The marker segments of a JPEG up to its picture: [marker, payload] pairs. */
export function jpegSegments(jpeg: Uint8Array): Array<{ marker: number; payload: Buffer }> {
  const b = Buffer.from(jpeg);
  const out: Array<{ marker: number; payload: Buffer }> = [];
  let pos = 2;
  while (pos + 4 <= b.length && b[pos] === 0xff) {
    const marker = b[pos + 1];
    if (marker === 0xda) break;
    const length = b.readUInt16BE(pos + 2);
    out.push({ marker, payload: b.subarray(pos + 4, pos + 2 + length) });
    pos += 2 + length;
  }
  return out;
}

/** A JPEG's compressed picture: from its first SOS marker to the end-of-image marker (nothing stored after it). */
export function jpegPictureData(jpeg: Uint8Array): Buffer {
  const b = Buffer.from(jpeg);
  let pos = 2;
  while (pos + 4 <= b.length && b[pos] === 0xff && b[pos + 1] !== 0xda) pos += 2 + b.readUInt16BE(pos + 2);
  const eoi = b.indexOf(Buffer.from([0xff, 0xd9]), pos);
  return b.subarray(pos, eoi < 0 ? b.length : eoi + 2);
}
