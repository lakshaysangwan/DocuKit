/**
 * Take the personal data out of a photo without touching its picture.
 *
 * - JPEG: the segment list is rewritten. The compressed picture bytes are copied
 *   as they are (no decoding, no re-encoding), so the pixels cannot change. The
 *   Exif / XMP / IPTC / comment / maker segments and anything stored after the
 *   end of the picture go; the colour profile (ICC) stays so colours look the
 *   same, and so does Adobe's colour-transform marker, which decoding needs.
 * - PNG: the eXIf, tEXt, iTXt, zTXt and tIME chunks go; the picture's chunks are
 *   copied byte for byte.
 * - WebP: the EXIF and XMP chunks go and the header's flags are updated.
 *
 * One thing is kept on purpose when the photo is stored sideways: a tiny
 * rotation note (the EXIF Orientation tag and nothing else) so it still opens
 * the right way up. A photo that needs no turning gets no EXIF block at all.
 *
 * `readPhotoMetadata` lists what a file holds, in plain words, and is what the
 * tool runs again on its own output to confirm nothing remains.
 */
import { describeExif, orientationOnlyTiff, type MetaItem } from './photo-exif';
import { suffixedName } from './output-name';

export type { MetaItem } from './photo-exif';

export type CleanFormat = 'jpeg' | 'png' | 'webp';

export interface PhotoReport {
  format: CleanFormat | 'heic' | null;
  /** Everything personal or technical the file holds, in plain words. */
  items: MetaItem[];
  /** Decimal degrees, when the file holds a position. */
  position: { lat: number; lon: number } | null;
  hasLocation: boolean;
  /** EXIF Orientation (1 = upright). */
  orientation: number;
  /** What a clean copy keeps: the colour profile, the rotation note. */
  kept: string[];
}

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
const XMP_JPEG = 'http://ns.adobe.com/xap/1.0/\0';

const ascii = (b: Uint8Array, from: number, to: number) => {
  let s = '';
  for (let i = from; i < Math.min(to, b.length); i++) s += String.fromCharCode(b[i]);
  return s;
};
const startsWith = (b: Uint8Array, sig: ArrayLike<number>, at = 0) => {
  for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig[i]) return false;
  return true;
};
const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const NEEDLE_TIFF = [
  [0x49, 0x49, 0x2a, 0x00],
  [0x4d, 0x4d, 0x00, 0x2a],
];

/* ── Names ──────────────────────────────────────────────────────────────── */

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** "IMG_1234.JPG" + JPEG → "IMG_1234-clean.jpg". HEIC and other formats come out as JPEG. */
export function cleanFileName(inputName: string, outputMime: string): string {
  return suffixedName(inputName, 'clean', EXT[outputMime] ?? 'jpg', 'photo');
}

/* ── JPEG ───────────────────────────────────────────────────────────────── */

interface Segment {
  marker: number;
  start: number;
  /** Exclusive. For the scan (SOS), includes its entropy-coded data. */
  end: number;
}

interface JpegWalk {
  segments: Segment[];
  /** Index just after the EOI marker; null when there is none. */
  eoi: number | null;
}

/** Split a JPEG into its marker segments, with each scan's picture data attached to its SOS. */
function walkJpeg(b: Uint8Array): JpegWalk {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('This is not a JPEG file.');
  const segments: Segment[] = [];
  let pos = 2;
  while (pos < b.length) {
    if (b[pos] !== 0xff) throw new Error('This JPEG is damaged: a marker is out of place.');
    while (pos + 1 < b.length && b[pos + 1] === 0xff) pos++;
    const marker = b[pos + 1];
    if (marker === undefined) break;
    if (marker === 0xd9) {
      segments.push({ marker, start: pos, end: pos + 2 });
      return { segments, eoi: pos + 2 };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      segments.push({ marker, start: pos, end: pos + 2 });
      pos += 2;
      continue;
    }
    if (pos + 4 > b.length) throw new Error('This JPEG is cut short.');
    let end = pos + 2 + ((b[pos + 2] << 8) | b[pos + 3]);
    if (end > b.length) throw new Error('This JPEG is cut short.');
    if (marker === 0xda) {
      // The picture's compressed data runs until the next real marker.
      while (end < b.length) {
        if (b[end] !== 0xff) {
          end++;
          continue;
        }
        const next = b[end + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) end += 2;
        else if (next === 0xff) end++;
        else break;
      }
    }
    segments.push({ marker, start: pos, end });
    pos = end;
  }
  return { segments, eoi: null };
}

const isExif = (b: Uint8Array, s: Segment) => s.marker === 0xe1 && startsWith(b, EXIF_HEADER, s.start + 4);
const isXmp = (b: Uint8Array, s: Segment) => s.marker === 0xe1 && ascii(b, s.start + 4, s.start + 4 + XMP_JPEG.length) === XMP_JPEG;
const isIcc = (b: Uint8Array, s: Segment) => s.marker === 0xe2 && ascii(b, s.start + 4, s.start + 16) === 'ICC_PROFILE\0';
const isJfif = (b: Uint8Array, s: Segment) => s.marker === 0xe0 && ascii(b, s.start + 4, s.start + 9) === 'JFIF\0';
const isAdobe = (b: Uint8Array, s: Segment) => s.marker === 0xee && ascii(b, s.start + 4, s.start + 9) === 'Adobe';

/** Is this segment one a clean copy keeps? */
function jpegKeeps(b: Uint8Array, s: Segment): boolean {
  if (s.marker === 0xfe) return false; // a comment
  if (s.marker < 0xe0 || s.marker > 0xef) return true; // tables, frame, scan, restart markers
  if (s.marker === 0xe0) return isJfif(b, s); // a JFXX thumbnail goes
  if (s.marker === 0xe2) return isIcc(b, s);
  if (s.marker === 0xee) return isAdobe(b, s);
  return false; // APP1 (Exif, XMP), APP3–APP13, APP15
}

const app1 = (payload: Uint8Array): Uint8Array => {
  const length = payload.length + 2;
  return concat([new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff]), payload]);
};

/** The rotation note as a JPEG APP1 segment. */
const jpegRotationNote = (orientation: number) => app1(concat([new Uint8Array(EXIF_HEADER), orientationOnlyTiff(orientation)]));

function describeJpeg(b: Uint8Array): PhotoReport {
  const walk = walkJpeg(b);
  const report: PhotoReport = { format: 'jpeg', items: [], position: null, hasLocation: false, orientation: 1, kept: [] };
  for (const s of walk.segments) {
    if (isExif(b, s)) {
      const d = describeExif(b.subarray(s.start + 10, s.end));
      report.items.push(...d.items);
      report.orientation = d.orientation;
      report.position = d.position;
    } else if (isXmp(b, s)) {
      addXmp(report, ascii(b, s.start + 4 + XMP_JPEG.length, s.end));
    } else if (s.marker === 0xe2 && ascii(b, s.start + 4, s.start + 8) === 'MPF\0') {
      report.items.push({ key: 'extra-pictures', kind: 'other', label: 'Extra pictures', value: 'Multi-picture data (a depth map or a second photo)' });
    } else if (s.marker === 0xed) {
      report.items.push({ key: 'iptc', kind: 'description', label: 'Captions and keywords', value: 'Photoshop / IPTC data (caption, keywords, credit) is stored' });
    } else if (s.marker === 0xfe) {
      const text = ascii(b, s.start + 4, Math.min(s.end, s.start + 84)).replace(/[^\x20-\x7e]/g, '').trim();
      report.items.push({ key: 'comment', kind: 'description', label: 'Comment', value: text ? `"${text}"` : 'A comment is stored' });
    } else if (s.marker === 0xe0 && !isJfif(b, s)) {
      report.items.push({ key: 'jfxx', kind: 'other', label: 'Small preview picture', value: 'A thumbnail is stored in an extra header' });
    } else if (s.marker >= 0xe3 && s.marker <= 0xef && !isAdobe(b, s)) {
      report.items.push({ key: `app${s.marker - 0xe0}`, kind: 'other', label: 'Other embedded data', value: `${s.end - s.start} bytes the camera or an editor stored (APP${s.marker - 0xe0})` });
    } else if (isIcc(b, s) && !report.kept.includes('colour profile')) {
      report.kept.push('colour profile');
    }
  }
  const after = walk.eoi === null ? 0 : b.length - walk.eoi;
  if (after > 16) {
    report.items.push({ key: 'trailer', kind: 'other', label: 'Extra data after the picture', value: `${after} bytes stored after the end of the photo (some phones keep a video or a second picture here)` });
  }
  finish(report);
  return report;
}

/** A JPEG with its personal data removed and the picture bytes untouched. */
export function stripJpeg(b: Uint8Array): Uint8Array {
  const walk = walkJpeg(b);
  let orientation = 1;
  const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  const exif = walk.segments.find((s) => isExif(b, s));
  if (exif) orientation = describeExif(b.subarray(exif.start + 10, exif.end)).orientation;
  if (orientation > 1) parts.push(jpegRotationNote(orientation));
  for (const s of walk.segments) {
    if (s.marker === 0xd8) continue;
    if (jpegKeeps(b, s)) parts.push(b.subarray(s.start, s.end));
  }
  if (walk.eoi === null) throw new Error('This JPEG is cut short: it has no end marker.');
  return concat(parts);
}

/* ── PNG ────────────────────────────────────────────────────────────────── */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROPPED = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

interface Chunk {
  type: string;
  start: number;
  /** Exclusive: after the CRC. */
  end: number;
}

function walkPng(b: Uint8Array): Chunk[] {
  if (b.length < 20 || !startsWith(b, PNG_SIGNATURE)) throw new Error('This is not a PNG file.');
  const chunks: Chunk[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 8;
  while (pos + 12 <= b.length) {
    const length = view.getUint32(pos);
    const end = pos + 12 + length;
    if (end > b.length) throw new Error('This PNG is cut short.');
    chunks.push({ type: ascii(b, pos + 4, pos + 8), start: pos, end });
    pos = end;
    if (chunks[chunks.length - 1].type === 'IEND') break;
  }
  if (!chunks.some((c) => c.type === 'IEND')) throw new Error('This PNG is cut short: it has no end chunk.');
  return chunks;
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([new Uint8Array([...type].map((ch) => ch.charCodeAt(0))), data]);
  const out = new Uint8Array(8 + data.length + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return out;
}

const textOf = (b: Uint8Array, from: number, to: number) => ascii(b, from, to).replace(/[^\x20-\x7e]/g, ' ').trim();

function describePng(b: Uint8Array): PhotoReport {
  const report: PhotoReport = { format: 'png', items: [], position: null, hasLocation: false, orientation: 1, kept: [] };
  for (const c of walkPng(b)) {
    const data = [c.start + 8, c.end - 4] as const;
    if (c.type === 'eXIf') {
      const d = describeExif(b.subarray(...data));
      report.items.push(...d.items);
      report.orientation = d.orientation;
      report.position = d.position;
    } else if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
      let end = data[0];
      while (end < data[1] && b[end] !== 0) end++;
      const keyword = ascii(b, data[0], end);
      if (keyword === 'XML:com.adobe.xmp') addXmp(report, c.type === 'iTXt' ? ascii(b, end, data[1]) : '');
      else if (keyword === 'Software') {
        const value = c.type === 'tEXt' ? textOf(b, end + 1, data[1]) : 'Stored';
        report.items.push({ key: 'software', kind: 'software', label: 'Software', value });
      } else {
        const value = c.type === 'tEXt' ? textOf(b, end + 1, Math.min(data[1], end + 81)) : '';
        report.items.push({ key: `text-${keyword}`, kind: 'description', label: `Text note: ${keyword || 'unnamed'}`, value: value || 'Stored (compressed)' });
      }
    } else if (c.type === 'tIME') {
      const v = new DataView(b.buffer, b.byteOffset + data[0], 7);
      const pad = (n: number) => String(n).padStart(2, '0');
      report.items.push({ key: 'modified', kind: 'date', label: 'Date last changed', value: `${v.getUint16(0)}-${pad(v.getUint8(2))}-${pad(v.getUint8(3))} ${pad(v.getUint8(4))}:${pad(v.getUint8(5))}` });
    } else if (c.type === 'iCCP') report.kept.push('colour profile');
  }
  finish(report);
  return report;
}

/** A PNG without its eXIf, text and time chunks; the picture's chunks are copied byte for byte. */
export function stripPng(b: Uint8Array): Uint8Array {
  const chunks = walkPng(b);
  const exif = chunks.find((c) => c.type === 'eXIf');
  const orientation = exif ? describeExif(b.subarray(exif.start + 8, exif.end - 4)).orientation : 1;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  for (const c of chunks) {
    if (!PNG_DROPPED.has(c.type)) parts.push(b.subarray(c.start, c.end));
    if (c.type === 'IHDR' && orientation > 1) parts.push(pngChunk('eXIf', orientationOnlyTiff(orientation)));
  }
  return concat(parts);
}

/* ── WebP ───────────────────────────────────────────────────────────────── */

interface RiffChunk {
  type: string;
  start: number;
  dataStart: number;
  size: number;
  /** Exclusive, including the pad byte. */
  end: number;
}

function walkWebp(b: Uint8Array): RiffChunk[] {
  if (b.length < 20 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 12) !== 'WEBP') throw new Error('This is not a WebP file.');
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const chunks: RiffChunk[] = [];
  let pos = 12;
  while (pos + 8 <= b.length) {
    const size = view.getUint32(pos + 4, true);
    const end = Math.min(b.length, pos + 8 + size + (size & 1));
    if (pos + 8 + size > b.length) throw new Error('This WebP is cut short.');
    chunks.push({ type: ascii(b, pos, pos + 4), start: pos, dataStart: pos + 8, size, end });
    pos = end;
  }
  return chunks;
}

/** Where the TIFF bytes start in an EXIF chunk (it may or may not begin with "Exif\0\0"). */
const tiffIn = (b: Uint8Array, from: number, to: number) => b.subarray(startsWith(b, EXIF_HEADER, from) ? from + 6 : from, to);

function describeWebp(b: Uint8Array): PhotoReport {
  const report: PhotoReport = { format: 'webp', items: [], position: null, hasLocation: false, orientation: 1, kept: [] };
  for (const c of walkWebp(b)) {
    if (c.type === 'EXIF') {
      const d = describeExif(tiffIn(b, c.dataStart, c.dataStart + c.size));
      report.items.push(...d.items);
      report.orientation = d.orientation;
      report.position = d.position;
    } else if (c.type === 'XMP ') addXmp(report, ascii(b, c.dataStart, c.dataStart + c.size));
    else if (c.type === 'ICCP') report.kept.push('colour profile');
  }
  finish(report);
  return report;
}

/** A WebP without its EXIF and XMP chunks; the picture's chunks are copied byte for byte. */
export function stripWebp(b: Uint8Array): Uint8Array {
  const chunks = walkWebp(b);
  const exif = chunks.find((c) => c.type === 'EXIF');
  const orientation = exif ? describeExif(tiffIn(b, exif.dataStart, exif.dataStart + exif.size)).orientation : 1;
  const parts: Uint8Array[] = [];
  for (const c of chunks) {
    if (c.type === 'EXIF' || c.type === 'XMP ') continue;
    const bytes = b.slice(c.start, c.end);
    if (c.type === 'VP8X' && c.size >= 10) {
      bytes[8] &= ~0x08 & ~0x04; // no EXIF, no XMP
      if (orientation > 1) bytes[8] |= 0x08;
    }
    parts.push(bytes);
  }
  if (orientation > 1 && chunks.some((c) => c.type === 'VP8X')) {
    const note = orientationOnlyTiff(orientation);
    const chunk = new Uint8Array(8 + note.length);
    chunk.set([0x45, 0x58, 0x49, 0x46]); // EXIF
    new DataView(chunk.buffer).setUint32(4, note.length, true);
    chunk.set(note, 8);
    parts.push(chunk);
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  out.set(body, 12);
  return out;
}

/* ── HEIC and the rest ──────────────────────────────────────────────────── */

/** Read a HEIC's Exif by finding its TIFF header after the "Exif" marker. */
function describeHeic(b: Uint8Array): PhotoReport {
  const report: PhotoReport = { format: 'heic', items: [], position: null, hasLocation: false, orientation: 1, kept: [] };
  for (let i = 0; i + 12 < b.length; i++) {
    if (b[i] === 0x45 && startsWith(b, EXIF_HEADER, i)) {
      if (NEEDLE_TIFF.some((n) => startsWith(b, n, i + 6))) {
        const d = describeExif(b.subarray(i + 6, Math.min(b.length, i + 6 + 65_536)));
        report.items.push(...d.items);
        report.position = d.position;
        break;
      }
    }
  }
  // A HEIC's turn is stored in the picture itself and is applied when it is decoded.
  report.orientation = 1;
  finish(report);
  return report;
}

/* ── Shared ─────────────────────────────────────────────────────────────── */

function addXmp(report: PhotoReport, text: string) {
  report.items.push({ key: 'xmp', kind: 'other', label: 'XMP data', value: 'An extra descriptive block (editing software, ratings, labels)' });
  if (/GPSLatitude/i.test(text)) {
    report.items.push({ key: 'xmp-location', kind: 'location', label: 'Location (in the XMP data)', value: 'A position is written in this block too' });
  }
}

function finish(report: PhotoReport) {
  report.hasLocation = report.position !== null || report.items.some((i) => i.kind === 'location');
  if (report.orientation > 1) report.kept.push('rotation note');
}

/* ── Entry points ───────────────────────────────────────────────────────── */

/** The format a clean copy takes: the same one for JPEG, PNG and WebP, JPEG for anything decoded. */
export function cleanFormatOf(mime: string | null): CleanFormat | null {
  if (mime === 'image/jpeg') return 'jpeg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return null;
}

/** List what a photo's file holds. `mime` is the real format (from its first bytes). */
export function readPhotoMetadata(bytes: Uint8Array, mime: string | null): PhotoReport {
  switch (mime) {
    case 'image/jpeg':
      return describeJpeg(bytes);
    case 'image/png':
      return describePng(bytes);
    case 'image/webp':
      return describeWebp(bytes);
    case 'image/heic':
      return describeHeic(bytes);
    default:
      throw new Error('This kind of file is not a photo this tool reads.');
  }
}

/** Remove the metadata from a JPEG, PNG or WebP without re-encoding it. */
export function stripPhotoMetadata(bytes: Uint8Array, mime: string): Uint8Array {
  switch (mime) {
    case 'image/jpeg':
      return stripJpeg(bytes);
    case 'image/png':
      return stripPng(bytes);
    case 'image/webp':
      return stripWebp(bytes);
    default:
      throw new Error('Only JPEG, PNG and WebP are cleaned without re-saving.');
  }
}

