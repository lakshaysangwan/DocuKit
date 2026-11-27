import { bufferToImageData, encodeImageData } from './image-codec';
import { sniffImageMime } from './compress-image';
import {
  cleanFileName,
  cleanFormatOf,
  readPhotoMetadata,
  stripPhotoMetadata,
  type PhotoReport,
} from './strip-photo-metadata';

/** Quality of the JPEG a HEIC photo is saved as. */
export const HEIC_JPEG_QUALITY = 92;

/** The formats this tool takes: JPEG, PNG and WebP are cleaned in place; HEIC is saved as a JPEG. */
export const CLEAN_INPUTS = 'JPEG, PNG, WebP, HEIC';
export const CLEAN_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

export interface CleanedPhoto {
  name: string;
  mime: string;
  bytes: Uint8Array;
  /** What the original held. */
  before: PhotoReport;
  /** What the new file holds, read back from its bytes. */
  after: PhotoReport;
  /** True when the picture was re-saved (HEIC); false when it was copied as it was. */
  resaved: boolean;
}

/** The real format of a photo from its first bytes, if this tool takes it; HEIF counts as HEIC. */
export function photoMime(head: Uint8Array): string | null {
  const mime = sniffImageMime(head);
  return mime && CLEAN_TYPES.includes(mime) ? mime : null;
}

/** Read a photo's metadata in plain words, without changing anything. */
export async function inspectPhoto(file: Blob): Promise<{ mime: string; report: PhotoReport } | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = photoMime(bytes);
  if (!mime) return null;
  return { mime, report: readPhotoMetadata(bytes, mime) };
}

/**
 * Make the clean copy of a photo and read it back. JPEG, PNG and WebP are
 * rewritten without decoding; HEIC is decoded and saved as a JPEG.
 */
export async function cleanPhoto(name: string, file: Blob): Promise<CleanedPhoto> {
  const input = new Uint8Array(await file.arrayBuffer());
  const mime = photoMime(input);
  if (!mime) throw new Error('This is not a JPEG, PNG, WebP or HEIC photo.');
  const before = readPhotoMetadata(input, mime);
  let out: Uint8Array;
  let outMime: string;
  let resaved = false;
  if (cleanFormatOf(mime)) {
    out = stripPhotoMetadata(input, mime);
    outMime = mime;
  } else {
    const pixels = await bufferToImageData(input.buffer as ArrayBuffer, '#ffffff');
    out = new Uint8Array(await encodeImageData(pixels, 'jpeg', HEIC_JPEG_QUALITY));
    outMime = 'image/jpeg';
    resaved = true;
  }
  return { name: cleanFileName(name, outMime), mime: outMime, bytes: out, before, after: readPhotoMetadata(out, outMime), resaved };
}
