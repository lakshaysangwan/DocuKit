import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ICC,
  FIXTURE_POSITION,
  FIXTURE_XMP,
  exifTiff,
  jpegPictureData,
  jpegSegments,
  jpegWith,
  pngChunk,
  pngChunkTypes,
  pngPictureData,
  pngWith,
  webpChunkTypes,
  webpWith,
} from '../../tests/e2e/fixtures/photo-metadata';
import { describeExif, formatExifDate } from './photo-exif';
import { cleanFileName, readPhotoMetadata, stripJpeg, stripPhotoMetadata, stripPng, stripWebp } from './strip-photo-metadata';

/* A JPEG that is structurally real (tables, frame, a scan with stuffed bytes and a restart marker) but tiny. */
const PICTURE = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00, 0x78]);
function baseJpeg(): Buffer {
  const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  return Buffer.from([
    0xff, 0xd8,
    ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xdb, [0, ...Array(64).fill(8)]),
    ...seg(0xc0, [8, 0, 8, 0, 8, 1, 1, 0x11, 0]),
    ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]),
    ...PICTURE,
    0xff, 0xd9,
  ]);
}

function basePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])),
    pngChunk('IDAT', Buffer.from([9, 10, 11])),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function baseWebp(): Buffer {
  const payload = Buffer.alloc(14, 7);
  payload[0] = 0x2f;
  payload.writeUInt32LE(99 | (49 << 14), 1); // 100 × 50
  const chunk = Buffer.concat([Buffer.from('VP8L'), Buffer.from([14, 0, 0, 0]), payload]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(chunk.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, chunk]);
}

describe('describeExif', () => {
  const d = describeExif(exifTiff({ gps: true, thumbnail: true }));
  const value = (key: string) => d.items.find((i) => i.key === key)?.value;

  it('reads the position as signed decimal degrees', () => {
    expect(d.position!.lat).toBeCloseTo(FIXTURE_POSITION.lat, 5);
    expect(d.position!.lon).toBeCloseTo(FIXTURE_POSITION.lon, 5);
    expect(value('location')).toBe('48.85837° N, 2.29448° E');
    expect(value('altitude')).toBe('35 m');
  });

  it('reads the south and west signs', () => {
    const sw = describeExif(exifTiff({ gps: true, southWest: true }));
    expect(sw.position!.lat).toBeCloseTo(-FIXTURE_POSITION.lat, 5);
    expect(sw.position!.lon).toBeCloseTo(-FIXTURE_POSITION.lon, 5);
    expect(sw.items.find((i) => i.key === 'location')?.value).toBe('48.85837° S, 2.29448° W');
  });

  it('puts date, phone, settings, software and serial numbers in plain words', () => {
    expect(value('date-taken')).toBe('12 May 2024, 14:30:05');
    expect(value('camera')).toBe('Apple iPhone 14 Pro');
    expect(value('settings')).toBe('f/1.8, 1/120 s, ISO 100, 6.9 mm');
    expect(value('software')).toBe('17.4.1');
    expect(value('artist')).toBe('Jane Q. Example');
    expect(value('body-serial')).toBe('SN-4471-8890');
    expect(value('thumbnail')).toBeTruthy();
  });

  it('reads the orientation', () => {
    expect(describeExif(exifTiff({ orientation: 6 })).orientation).toBe(6);
    expect(describeExif(exifTiff({})).orientation).toBe(1);
  });

  it('survives garbage and truncation without throwing', () => {
    const tiff = exifTiff({ gps: true });
    for (let n = 0; n < tiff.length; n += 7) expect(() => describeExif(tiff.subarray(0, n))).not.toThrow();
    expect(describeExif(new Uint8Array([1, 2, 3])).items).toEqual([]);
    expect(describeExif(new Uint8Array(64).fill(0xff)).items).toEqual([]);
  });

  it('formats dates', () => {
    expect(formatExifDate('2024:12:01 09:05:00')).toBe('1 December 2024, 09:05:00');
    expect(formatExifDate('not a date')).toBe('not a date');
  });
});

describe('JPEG', () => {
  const tiff = exifTiff({ gps: true, thumbnail: true });
  const dirty = jpegWith(baseJpeg(), { tiff, xmp: FIXTURE_XMP, iptc: true, comment: 'shot at home', icc: true, trailer: 200 });

  it('lists what the file holds', () => {
    const r = readPhotoMetadata(dirty, 'image/jpeg');
    const keys = r.items.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['location', 'date-taken', 'camera', 'xmp', 'xmp-location', 'iptc', 'comment', 'trailer']));
    expect(r.hasLocation).toBe(true);
    expect(r.kept).toContain('colour profile');
  });

  it('removes every metadata segment and keeps the picture bytes exactly', () => {
    const clean = stripJpeg(dirty);
    expect(jpegPictureData(clean).equals(jpegPictureData(baseJpeg()))).toBe(true);
    // Ends at the picture's own EOI: the 200 trailing bytes are gone.
    expect(clean.subarray(-2)).toEqual(new Uint8Array([0xff, 0xd9]));
    const markers = jpegSegments(clean).map((s) => s.marker);
    expect(markers).not.toContain(0xe1);
    expect(markers).not.toContain(0xed);
    expect(markers).not.toContain(0xfe);
    expect(Buffer.from(clean).includes('GPS')).toBe(false);
    expect(Buffer.from(clean).includes('Apple')).toBe(false);
    expect(Buffer.from(clean).includes('xpacket')).toBe(false);
    expect(Buffer.from(clean).includes('shot at home')).toBe(false);
  });

  it('keeps the ICC profile and the JFIF header byte for byte', () => {
    const clean = stripJpeg(dirty);
    const icc = jpegSegments(clean).find((s) => s.marker === 0xe2)!;
    expect(icc.payload.subarray(14).equals(FIXTURE_ICC)).toBe(true);
    expect(jpegSegments(clean).map((s) => s.marker)).toContain(0xe0);
  });

  it('reads back as holding nothing', () => {
    const r = readPhotoMetadata(stripJpeg(dirty), 'image/jpeg');
    expect(r.items).toEqual([]);
    expect(r.hasLocation).toBe(false);
    expect(r.position).toBeNull();
  });

  it('keeps only a rotation note when the photo is stored sideways', () => {
    const rotated = jpegWith(baseJpeg(), { tiff: exifTiff({ gps: true, orientation: 6 }) });
    const clean = stripJpeg(rotated);
    const exif = jpegSegments(clean).filter((s) => s.marker === 0xe1);
    expect(exif).toHaveLength(1);
    expect(exif[0].payload.length).toBeLessThan(40);
    const r = readPhotoMetadata(clean, 'image/jpeg');
    expect(r.orientation).toBe(6);
    expect(r.items).toEqual([]);
    expect(r.hasLocation).toBe(false);
    expect(r.kept).toContain('rotation note');
    expect(jpegPictureData(clean).equals(jpegPictureData(baseJpeg()))).toBe(true);
  });

  it('writes no EXIF at all when no turning is needed', () => {
    const clean = stripJpeg(jpegWith(baseJpeg(), { tiff: exifTiff({ gps: true, orientation: 1 }) }));
    expect(jpegSegments(clean).some((s) => s.marker === 0xe1)).toBe(false);
  });

  it('is idempotent', () => {
    const once = stripJpeg(dirty);
    expect(Buffer.from(stripJpeg(once)).equals(Buffer.from(once))).toBe(true);
  });

  it('handles a progressive file with several scans', () => {
    const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
    const scan = (n: number) => [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), n, 0xff, 0x00, n];
    const prog = Buffer.from([0xff, 0xd8, ...seg(0xc2, [8, 0, 8, 0, 8, 1, 1, 0x11, 0]), ...scan(1), ...seg(0xc4, [0, 1, 2]), ...scan(2), 0xff, 0xd9]);
    const clean = stripJpeg(jpegWith(prog, { tiff }));
    expect(Buffer.from(clean).equals(prog)).toBe(true);
  });

  it('rejects files that are not complete JPEGs', () => {
    expect(() => stripJpeg(new Uint8Array([1, 2, 3, 4]))).toThrow(/not a JPEG/);
    expect(() => stripJpeg(baseJpeg().subarray(0, 30))).toThrow();
  });
});

describe('PNG', () => {
  const dirty = pngWith(basePng(), { tiff: exifTiff({ gps: true }), text: true, time: true, icc: true });

  it('lists the chunks', () => {
    const r = readPhotoMetadata(dirty, 'image/png');
    const keys = r.items.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['location', 'camera', 'software', 'xmp', 'modified', 'text-Comment']));
    expect(r.hasLocation).toBe(true);
  });

  it('drops eXIf, text and time chunks and keeps every picture chunk byte for byte', () => {
    const clean = stripPng(dirty);
    expect(pngChunkTypes(clean)).toEqual(['IHDR', 'iCCP', 'IDAT', 'IDAT', 'IEND']);
    expect(pngPictureData(clean).equals(pngPictureData(basePng()))).toBe(true);
    expect(Buffer.from(clean).includes('Eiffel')).toBe(false);
    expect(readPhotoMetadata(clean, 'image/png').items).toEqual([]);
  });

  it('keeps a rotation note only when needed', () => {
    const rotated = stripPng(pngWith(basePng(), { tiff: exifTiff({ gps: true, orientation: 8 }) }));
    expect(pngChunkTypes(rotated)).toEqual(['IHDR', 'eXIf', 'IDAT', 'IDAT', 'IEND']);
    const r = readPhotoMetadata(rotated, 'image/png');
    expect(r.orientation).toBe(8);
    expect(r.items).toEqual([]);
  });

  it('rejects other files', () => {
    expect(() => stripPng(baseJpeg())).toThrow(/not a PNG/);
  });
});

describe('WebP', () => {
  const dirty = webpWith(baseWebp(), { tiff: exifTiff({ gps: true }), xmp: true, icc: true });

  it('lists the chunks', () => {
    const r = readPhotoMetadata(dirty, 'image/webp');
    expect(r.items.map((i) => i.key)).toEqual(expect.arrayContaining(['location', 'camera', 'xmp', 'xmp-location']));
  });

  it('drops EXIF and XMP, fixes the flags and the size, and keeps the rest', () => {
    const clean = stripWebp(dirty);
    expect(webpChunkTypes(clean)).toEqual(['VP8X', 'ICCP', 'VP8L']);
    const b = Buffer.from(clean);
    expect(b.readUInt32LE(4)).toBe(b.length - 8);
    expect(b[20] & 0x0c).toBe(0); // no EXIF or XMP flag
    expect(b[20] & 0x20).toBe(0x20); // ICC flag kept
    expect(readPhotoMetadata(clean, 'image/webp').items).toEqual([]);
  });

  it('keeps a rotation note and its flag when needed', () => {
    const clean = stripWebp(webpWith(baseWebp(), { tiff: exifTiff({ gps: true, orientation: 6 }) }));
    expect(webpChunkTypes(clean)).toEqual(['VP8X', 'VP8L', 'EXIF']);
    expect(Buffer.from(clean)[20] & 0x08).toBe(0x08);
    const r = readPhotoMetadata(clean, 'image/webp');
    expect(r.orientation).toBe(6);
    expect(r.items).toEqual([]);
  });

  it('leaves a plain WebP as it is', () => {
    const plain = baseWebp();
    expect(Buffer.from(stripWebp(plain)).equals(plain)).toBe(true);
  });
});

describe('names and dispatch', () => {
  it('adds -clean and keeps the stem', () => {
    expect(cleanFileName('IMG_1234.JPG', 'image/jpeg')).toBe('IMG_1234-clean.jpg');
    expect(cleanFileName('a.b.png', 'image/png')).toBe('a.b-clean.png');
    expect(cleanFileName('IMG_0001.HEIC', 'image/jpeg')).toBe('IMG_0001-clean.jpg');
    expect(cleanFileName('photo.webp', 'image/webp')).toBe('photo-clean.webp');
    expect(cleanFileName('noext', 'image/jpeg')).toBe('noext-clean.jpg');
  });

  it('reads the Exif inside a HEIC-like container', () => {
    const heic = Buffer.concat([Buffer.alloc(40, 1), Buffer.from([0, 0, 0, 6]), Buffer.from('Exif\0\0'), Buffer.from(exifTiff({ gps: true })), Buffer.alloc(20)]);
    const r = readPhotoMetadata(heic, 'image/heic');
    expect(r.hasLocation).toBe(true);
    expect(r.items.find((i) => i.key === 'camera')?.value).toBe('Apple iPhone 14 Pro');
  });

  it('only strips formats it can strip without re-saving', () => {
    expect(() => stripPhotoMetadata(new Uint8Array(20), 'image/heic')).toThrow();
  });
});
