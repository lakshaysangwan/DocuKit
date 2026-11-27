/**
 * Reading the EXIF block of a photo, in plain words.
 *
 * EXIF is a small TIFF file stored inside a JPEG (an APP1 segment), a PNG (an
 * eXIf chunk), a WebP (an EXIF chunk) or a HEIC. This reads the parts a person
 * cares about before sharing a photo: where it was taken, when, with what, and
 * by whom. Nothing is written back here; `strip-photo-metadata.ts` removes the
 * block and uses `describeExif` to say what it held.
 *
 * Every read is bounds-checked: a damaged or hand-made block never throws, it
 * just yields less.
 */

export type MetaKind = 'location' | 'date' | 'camera' | 'software' | 'person' | 'description' | 'other';

export interface MetaItem {
  /** Stable key, for tests and React. */
  key: string;
  kind: MetaKind;
  /** Plain-words label, e.g. "Location (GPS)". */
  label: string;
  /** What it says, e.g. "48.85837° N, 2.29448° E". */
  value: string;
}

export interface ExifDescription {
  items: MetaItem[];
  /** EXIF Orientation, 1–8; 1 when absent. */
  orientation: number;
  /** Latitude and longitude in decimal degrees, when the block holds a position. */
  position: { lat: number; lon: number } | null;
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Where the value's bytes start (inside the entry when it fits in four). */
  at: number;
}

/** A TIFF structure, read lazily. */
class Tiff {
  readonly little: boolean;
  private readonly view: DataView;
  readonly ok: boolean;
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const order = bytes.length >= 8 ? String.fromCharCode(bytes[0], bytes[1]) : '';
    this.little = order === 'II';
    this.ok = (order === 'II' || order === 'MM') && this.u16(2) === 42;
  }
  u16(at: number): number {
    return at >= 0 && at + 2 <= this.bytes.length ? this.view.getUint16(at, this.little) : 0;
  }
  u32(at: number): number {
    return at >= 0 && at + 4 <= this.bytes.length ? this.view.getUint32(at, this.little) : 0;
  }
  i32(at: number): number {
    return at >= 0 && at + 4 <= this.bytes.length ? this.view.getInt32(at, this.little) : 0;
  }
  /** The entries of the IFD at `offset`, and the offset of the next IFD. */
  ifd(offset: number): { entries: Entry[]; next: number } {
    const entries: Entry[] = [];
    if (offset < 8 || offset + 2 > this.bytes.length) return { entries, next: 0 };
    const n = Math.min(this.u16(offset), 512);
    for (let i = 0; i < n; i++) {
      const at = offset + 2 + i * 12;
      if (at + 12 > this.bytes.length) break;
      const type = this.u16(at + 2);
      const count = this.u32(at + 4);
      const size = (TYPE_SIZE[type] ?? 0) * count;
      const valueAt = size <= 4 ? at + 8 : this.u32(at + 8);
      entries.push({ tag: this.u16(at), type, count, at: valueAt });
    }
    return { entries, next: this.u32(offset + 2 + n * 12) };
  }
  /** Do the bytes a value says it occupies lie inside the block? */
  fits(e: Entry): boolean {
    const size = (TYPE_SIZE[e.type] ?? 0) * e.count;
    return size > 0 && e.at >= 0 && e.at + size <= this.bytes.length;
  }
  text(e: Entry): string {
    if (e.type !== 2 && e.type !== 7) return '';
    if (!this.fits(e)) return '';
    let s = '';
    for (let i = 0; i < Math.min(e.count, 512); i++) {
      const c = this.bytes[e.at + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  }
  /** Numbers of a SHORT, LONG or RATIONAL value (a rational as numerator / denominator). */
  numbers(e: Entry): number[] {
    if (!this.fits(e)) return [];
    const out: number[] = [];
    const n = Math.min(e.count, 16);
    for (let i = 0; i < n; i++) {
      if (e.type === 3) out.push(this.u16(e.at + i * 2));
      else if (e.type === 4) out.push(this.u32(e.at + i * 4));
      else if (e.type === 5) {
        const d = this.u32(e.at + i * 8 + 4);
        out.push(d === 0 ? NaN : this.u32(e.at + i * 8) / d);
      } else if (e.type === 10) {
        const d = this.i32(e.at + i * 8 + 4);
        out.push(d === 0 ? NaN : this.i32(e.at + i * 8) / d);
      } else if (e.type === 1) out.push(this.bytes[e.at + i]);
    }
    return out;
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2024:05:12 14:30:05" → "12 May 2024, 14:30:05"; anything else as it is. */
export function formatExifDate(raw: string): string {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
  if (!m) return raw;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month || Number(m[3]) < 1) return raw;
  return `${Number(m[3])} ${month} ${m[1]}, ${m[4]}:${m[5]}:${m[6]}`;
}

const degrees = (parts: number[]): number | null => {
  if (parts.length < 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return parts[0] + parts[1] / 60 + parts[2] / 3600;
};

/** "48.85837° N" from a decimal value and the letters for its two signs. */
export function formatCoordinate(value: number, positive: string, negative: string): string {
  return `${Math.abs(value).toFixed(5)}° ${value < 0 ? negative : positive}`;
}

export const ORIENTATION_TEXT: Record<number, string> = {
  1: 'upright',
  2: 'mirrored',
  3: 'turned upside down',
  4: 'mirrored upside down',
  5: 'mirrored and turned a quarter',
  6: 'turned a quarter clockwise to show it upright',
  7: 'mirrored and turned a quarter',
  8: 'turned a quarter anticlockwise to show it upright',
};

const TAG = {
  ImageDescription: 0x010e,
  Make: 0x010f,
  Model: 0x0110,
  Orientation: 0x0112,
  Software: 0x0131,
  DateTime: 0x0132,
  Artist: 0x013b,
  Copyright: 0x8298,
  ExifIfd: 0x8769,
  GpsIfd: 0x8825,
  ExposureTime: 0x829a,
  FNumber: 0x829d,
  Iso: 0x8827,
  DateTimeOriginal: 0x9003,
  DateTimeDigitized: 0x9004,
  FocalLength: 0x920a,
  MakerNote: 0x927c,
  UserComment: 0x9286,
  CameraOwner: 0xa430,
  BodySerial: 0xa431,
  LensModel: 0xa434,
  LensSerial: 0xa435,
  UniqueId: 0xa420,
  JpegThumbnail: 0x0201,
} as const;

const GPS = { LatRef: 1, Lat: 2, LonRef: 3, Lon: 4, AltRef: 5, Alt: 6, Direction: 17, Area: 28 } as const;

/** Tags this module names; the rest are counted as "other technical details". */
const NAMED = new Set<number>(Object.values(TAG).filter((t) => t !== TAG.ExifIfd && t !== TAG.GpsIfd));

/**
 * Read an EXIF block's TIFF bytes (the bytes after "Exif\0\0" in a JPEG) and
 * describe what it holds.
 */
export function describeExif(tiffBytes: Uint8Array): ExifDescription {
  const out: ExifDescription = { items: [], orientation: 1, position: null };
  const tiff = new Tiff(tiffBytes);
  if (!tiff.ok) return out;

  const add = (key: string, kind: MetaKind, label: string, value: string) => {
    if (value) out.items.push({ key, kind, label, value });
  };

  const ifd0 = tiff.ifd(tiff.u32(4));
  const tags = new Map<number, Entry>();
  for (const e of ifd0.entries) tags.set(e.tag, e);
  let exifEntries: Entry[] = [];
  let gpsEntries: Entry[] = [];
  const exifPtr = tags.get(TAG.ExifIfd);
  if (exifPtr) exifEntries = tiff.ifd(tiff.u32(exifPtr.at)).entries;
  const gpsPtr = tags.get(TAG.GpsIfd);
  if (gpsPtr) gpsEntries = tiff.ifd(tiff.u32(gpsPtr.at)).entries;
  const exif = new Map<number, Entry>(exifEntries.map((e) => [e.tag, e]));
  const gps = new Map<number, Entry>(gpsEntries.map((e) => [e.tag, e]));
  // IFD1 is where a small preview picture is listed.
  const ifd1 = ifd0.next ? tiff.ifd(ifd0.next).entries : [];
  const hasThumbnail = ifd1.some((e) => e.tag === TAG.JpegThumbnail);

  const orientationEntry = tags.get(TAG.Orientation);
  if (orientationEntry) {
    const o = tiff.numbers(orientationEntry)[0];
    if (o >= 1 && o <= 8) out.orientation = o;
  }

  // ── Where ────────────────────────────────────────────────────────────────
  const latRef = gps.get(GPS.LatRef) ? tiff.text(gps.get(GPS.LatRef)!).toUpperCase() : '';
  const lonRef = gps.get(GPS.LonRef) ? tiff.text(gps.get(GPS.LonRef)!).toUpperCase() : '';
  const latParts = gps.get(GPS.Lat) ? degrees(tiff.numbers(gps.get(GPS.Lat)!)) : null;
  const lonParts = gps.get(GPS.Lon) ? degrees(tiff.numbers(gps.get(GPS.Lon)!)) : null;
  if (latParts !== null && lonParts !== null) {
    const lat = latRef === 'S' ? -latParts : latParts;
    const lon = lonRef === 'W' ? -lonParts : lonParts;
    out.position = { lat, lon };
    add('location', 'location', 'Location (GPS)', `${formatCoordinate(lat, 'N', 'S')}, ${formatCoordinate(lon, 'E', 'W')}`);
  } else if (gpsEntries.length > 0) {
    add('location', 'location', 'Location (GPS)', 'A location block is present, but its position could not be read');
  }
  const alt = gps.get(GPS.Alt) ? tiff.numbers(gps.get(GPS.Alt)!)[0] : NaN;
  if (Number.isFinite(alt)) {
    const below = gps.get(GPS.AltRef) ? tiff.numbers(gps.get(GPS.AltRef)!)[0] === 1 : false;
    add('altitude', 'location', 'Altitude', `${below ? '-' : ''}${Math.round(alt)} m`);
  }
  const dir = gps.get(GPS.Direction) ? tiff.numbers(gps.get(GPS.Direction)!)[0] : NaN;
  if (Number.isFinite(dir)) add('direction', 'location', 'Direction the camera faced', `${Math.round(dir)}° from north`);
  const area = gps.get(GPS.Area) ? tiff.text(gps.get(GPS.Area)!) : '';
  if (area) add('place', 'location', 'Place name', area);

  // ── When ─────────────────────────────────────────────────────────────────
  const date = (e: Entry | undefined) => (e ? formatExifDate(tiff.text(e)) : '');
  add('date-taken', 'date', 'Date taken', date(exif.get(TAG.DateTimeOriginal)));
  add('date-digitised', 'date', 'Date digitised', date(exif.get(TAG.DateTimeDigitized)));
  add('date-changed', 'date', 'Date last changed', date(tags.get(TAG.DateTime)));

  // ── With what ────────────────────────────────────────────────────────────
  const make = tags.get(TAG.Make) ? tiff.text(tags.get(TAG.Make)!) : '';
  const model = tags.get(TAG.Model) ? tiff.text(tags.get(TAG.Model)!) : '';
  add('camera', 'camera', 'Camera or phone', model.toLowerCase().startsWith(make.toLowerCase()) ? model || make : [make, model].filter(Boolean).join(' '));
  add('lens', 'camera', 'Lens', exif.get(TAG.LensModel) ? tiff.text(exif.get(TAG.LensModel)!) : '');
  const settings: string[] = [];
  const f = exif.get(TAG.FNumber) ? tiff.numbers(exif.get(TAG.FNumber)!)[0] : NaN;
  if (Number.isFinite(f)) settings.push(`f/${Math.round(f * 10) / 10}`);
  const t = exif.get(TAG.ExposureTime) ? tiff.numbers(exif.get(TAG.ExposureTime)!)[0] : NaN;
  if (Number.isFinite(t) && t > 0) settings.push(t >= 1 ? `${Math.round(t * 10) / 10} s` : `1/${Math.round(1 / t)} s`);
  const iso = exif.get(TAG.Iso) ? tiff.numbers(exif.get(TAG.Iso)!)[0] : NaN;
  if (Number.isFinite(iso)) settings.push(`ISO ${iso}`);
  const mm = exif.get(TAG.FocalLength) ? tiff.numbers(exif.get(TAG.FocalLength)!)[0] : NaN;
  if (Number.isFinite(mm)) settings.push(`${Math.round(mm * 10) / 10} mm`);
  add('settings', 'camera', 'Camera settings', settings.join(', '));
  add('software', 'software', 'Software', tags.get(TAG.Software) ? tiff.text(tags.get(TAG.Software)!) : '');

  // ── Who, and free text ───────────────────────────────────────────────────
  add('artist', 'person', 'Photographer name', tags.get(TAG.Artist) ? tiff.text(tags.get(TAG.Artist)!) : '');
  add('owner', 'person', 'Camera owner name', exif.get(TAG.CameraOwner) ? tiff.text(exif.get(TAG.CameraOwner)!) : '');
  add('copyright', 'person', 'Copyright text', tags.get(TAG.Copyright) ? tiff.text(tags.get(TAG.Copyright)!) : '');
  add('body-serial', 'person', 'Camera serial number', exif.get(TAG.BodySerial) ? tiff.text(exif.get(TAG.BodySerial)!) : '');
  add('lens-serial', 'person', 'Lens serial number', exif.get(TAG.LensSerial) ? tiff.text(exif.get(TAG.LensSerial)!) : '');
  add('unique-id', 'person', 'Unique image ID', exif.get(TAG.UniqueId) ? tiff.text(exif.get(TAG.UniqueId)!) : '');
  add('description', 'description', 'Description', tags.get(TAG.ImageDescription) ? tiff.text(tags.get(TAG.ImageDescription)!) : '');
  const note = exif.get(TAG.MakerNote);
  if (note) add('maker-note', 'other', "Maker's private notes", `${note.count} bytes of data the manufacturer stores`);
  if (exif.get(TAG.UserComment)) add('user-comment', 'description', 'Comment', 'A comment is stored');
  if (hasThumbnail) add('thumbnail', 'other', 'Small preview picture', 'A thumbnail of the photo is stored inside the data');

  const unnamedExif = exifEntries.filter((e) => !NAMED.has(e.tag) && e.tag !== TAG.ExifIfd).length;
  const unnamed = ifd0.entries.filter((e) => !NAMED.has(e.tag) && e.tag !== TAG.ExifIfd && e.tag !== TAG.GpsIfd && e.tag !== TAG.Orientation).length + unnamedExif;
  if (unnamed > 0) add('technical', 'other', 'Other technical details', `${unnamed} more camera fields (resolution, exposure, flash and so on)`);

  return out;
}

/** A TIFF block holding only an Orientation tag: what a rotated photo keeps. */
export function orientationOnlyTiff(orientation: number): Uint8Array {
  return new Uint8Array([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF, IFD0 at 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT, count 1
    0x00, orientation, 0x00, 0x00, // its value, left-justified
    0x00, 0x00, 0x00, 0x00, // no next IFD
  ]);
}
