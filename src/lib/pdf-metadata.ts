/**
 * Read and remove a PDF's document metadata.
 *
 * What is removed: the document information dictionary (/Info: Title, Author,
 * Subject, Keywords, Creator, Producer, CreationDate, ModDate and any other
 * entry in it), the catalog's XMP metadata stream and every other XMP
 * stream (/Type /Metadata) on pages, images, fonts and the like, along with the
 * /Metadata entries that point to them. The objects are deleted from the file,
 * not just emptied, so their text is not left in the bytes. pdf-lib's own habit of writing Producer and ModDate when it saves is
 * switched off (updateMetadata: false).
 *
 * What is only reported: embedded files, annotation author names, filled-in form fields,
 * JavaScript, and application-private /PieceInfo data. Removing those would
 * change the document's content or behaviour, so they are named and left alone.
 *
 * Pages are not re-drawn: pdf-lib copies every object's bytes as they are.
 */
import type { PDFContext, PDFDict, PDFObject } from 'pdf-lib';

type PdfLib = typeof import('pdf-lib');

export interface MetaField {
  key: string;
  /** "Author", "Creation date", … in plain words. */
  label: string;
  value: string;
}

export interface LeftAlone {
  key: 'attachments' | 'annotation-authors' | 'form-values' | 'signature' | 'javascript' | 'piece-info' | 'file-id';
  /** One plain sentence: what it is and how many. */
  text: string;
}

export interface PdfMetaReport {
  /** The file asks for a password or has restrictions: it cannot be read or cleaned here. */
  encrypted: boolean;
  /** Info dictionary entries, in the order they are stored. */
  info: MetaField[];
  /** XMP metadata stream on the catalog. */
  xmp: { bytes: number; details: MetaField[] } | null;
  /** XMP streams on pages, images and other parts (removed too), with what they say. */
  otherXmp: { count: number; details: MetaField[] } | null;
  /** Found, and not removed. */
  leftAlone: LeftAlone[];
  pageCount: number;
}

export const INFO_LABELS: Record<string, string> = {
  Title: 'Title',
  Author: 'Author',
  Subject: 'Subject',
  Keywords: 'Keywords',
  Creator: 'Created with (Creator)',
  Producer: 'Made by (Producer)',
  CreationDate: 'Created on',
  ModDate: 'Last changed',
  Trapped: 'Trapped',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "D:20240512143005+02'00'" → "12 May 2024, 14:30:05 (+02:00)"; anything else is shown as it is. */
export function formatPdfDate(raw: string): string {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:(Z)|([+-])(\d{2})'?(\d{2})?'?)?/.exec(raw.trim());
  if (!m) return raw;
  const [, y, mo, d, h, mi, s, z, sign, th, tm] = m;
  const month = mo ? MONTHS[Number(mo) - 1] : undefined;
  if (mo && !month) return raw;
  let out = [d ? Number(d) : null, month, y].filter((x) => x !== null && x !== undefined).join(' ');
  if (h) out += `, ${h}:${mi ?? '00'}${s ? `:${s}` : ''}`;
  if (z) out += ' (UTC)';
  else if (sign) out += ` (${sign}${th}:${tm ?? '00'})`;
  return out;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function textOf(lib: PdfLib, obj: PDFObject | undefined): string | null {
  if (!obj) return null;
  if (obj instanceof lib.PDFString || obj instanceof lib.PDFHexString) return obj.decodeText();
  if (obj instanceof lib.PDFName) return obj.decodeText();
  if (obj instanceof lib.PDFNumber) return String(obj.asNumber());
  if (obj instanceof lib.PDFBool) return obj.asBoolean() ? 'true' : 'false';
  return null;
}

const nameOf = (key: { asString(): string }) => key.asString().replace(/^\//, '').replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** A few plain facts from an XMP packet: who, what and with which program. */
function xmpDetails(xml: string): MetaField[] {
  const tags: [string, string, string][] = [
    ['dc:title', 'Title', 'xmp-title'],
    ['dc:creator', 'Author', 'xmp-author'],
    ['dc:description', 'Description', 'xmp-description'],
    ['pdf:Keywords', 'Keywords', 'xmp-keywords'],
    ['xmp:CreatorTool', 'Created with', 'xmp-tool'],
    ['pdf:Producer', 'Made by', 'xmp-producer'],
    ['xmp:CreateDate', 'Created on', 'xmp-created'],
    ['xmp:ModifyDate', 'Last changed', 'xmp-modified'],
  ];
  const out: MetaField[] = [];
  for (const [tag, label, key] of tags) {
    const block = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
    if (!block) continue;
    const parts = [...block[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((x) => x[1]);
    const value = (parts.length ? parts.join(', ') : block[1]).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (value) out.push({ key, label, value });
  }
  return out;
}

function decodeXmp(lib: PdfLib, obj: PDFObject | undefined): { bytes: number; xml: string } | null {
  if (!obj) return null;
  const stream = obj as { dict?: PDFDict; contents?: Uint8Array };
  if (!stream.dict) return { bytes: 0, xml: '' };
  let data: Uint8Array | undefined;
  try {
    data = lib.decodePDFRawStream(obj as never).decode();
  } catch {
    data = stream.contents;
  }
  if (!data) return { bytes: 0, xml: '' };
  return { bytes: data.length, xml: new TextDecoder('utf-8', { fatal: false }).decode(data) };
}

/** The dictionary of an object: itself, or a stream's. (A PDFDict has a `dict` field of its own: a Map, not this.) */
function dictOf(lib: PdfLib, obj: PDFObject): PDFDict | null {
  if (obj instanceof lib.PDFDict) return obj;
  const d = (obj as { dict?: unknown }).dict;
  return d instanceof lib.PDFDict ? d : null;
}

/** Every dictionary in the file, including ones written directly inside another (an /OpenAction, a /A action). */
function allDicts(lib: PdfLib, context: PDFContext): PDFDict[] {
  const out: PDFDict[] = [];
  const walk = (obj: PDFObject | undefined, depth: number) => {
    if (!obj || depth > 6) return;
    if (obj instanceof lib.PDFArray) {
      for (const item of obj.asArray()) walk(item, depth + 1);
      return;
    }
    const d = dictOf(lib, obj);
    if (!d) return;
    out.push(d);
    for (const [, value] of d.entries()) walk(value, depth + 1);
  };
  for (const [, obj] of context.enumerateIndirectObjects()) walk(obj, 0);
  return out;
}

/** What the file holds that this tool does not remove. */
/** Every XMP stream that is not the catalog's, with its object reference. */
function otherXmpStreams(lib: PdfLib, context: PDFContext, catalogXmpRef: PDFObject | undefined) {
  const out: { ref: PDFObject; obj: PDFObject }[] = [];
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    const dict = dictOf(lib, obj);
    const type = dict?.get(lib.PDFName.of('Type'));
    if (dict && type instanceof lib.PDFName && type.asString() === '/Metadata' && ref !== catalogXmpRef) out.push({ ref, obj });
  }
  return out;
}

function findLeftAlone(lib: PdfLib, context: PDFContext, hasId: boolean): LeftAlone[] {
  const { PDFName, PDFString, PDFHexString } = lib;
  const dicts = allDicts(lib, context);
  const has = (d: PDFDict, key: string) => d.get(PDFName.of(key)) !== undefined;
  const nameValue = (d: PDFDict, key: string) => {
    const v = d.lookup(PDFName.of(key));
    return v instanceof PDFName ? v.asString() : null;
  };

  const attachments = dicts.filter((d) => has(d, 'EF') && (nameValue(d, 'Type') === '/Filespec' || nameValue(d, 'Type') === '/F' || has(d, 'F') || has(d, 'UF'))).length;
  const fileAttachAnnots = dicts.filter((d) => nameValue(d, 'Subtype') === '/FileAttachment').length;
  const authors = new Set<string>();
  for (const d of dicts) {
    const sub = nameValue(d, 'Subtype');
    if (!sub || sub === '/Widget' || sub === '/Link' || nameValue(d, 'Type') === '/Font' || nameValue(d, 'Type') === '/XObject') continue;
    if (!has(d, 'Rect')) continue;
    const t = d.lookup(PDFName.of('T'));
    if (t instanceof PDFString || t instanceof PDFHexString) {
      const name = t.decodeText().trim();
      if (name) authors.add(name);
    }
  }
  // A signature field's value is the signature itself, not something typed into a form.
  const isSigField = (d: PDFDict) => nameValue(d, 'FT') === '/Sig';
  const filled = dicts.filter((d) => has(d, 'FT') && !isSigField(d) && d.lookup(PDFName.of('V')) !== undefined).length;
  const signatures = dicts.filter((d) => isSigField(d) && d.lookup(PDFName.of('V')) !== undefined).length;
  const js = dicts.filter((d) => nameValue(d, 'S') === '/JavaScript' || (has(d, 'JS') && has(d, 'S'))).length;
  const piece = dicts.filter((d) => has(d, 'PieceInfo')).length;

  const out: LeftAlone[] = [];
  const files = Math.max(attachments, fileAttachAnnots);
  if (files > 0) out.push({ key: 'attachments', text: `${plural(files, 'embedded file')} (attachments) (not removed).` });
  if (authors.size > 0) {
    const names = [...authors].slice(0, 5).join(', ');
    out.push({ key: 'annotation-authors', text: `Comments or notes signed by ${names}${authors.size > 5 ? ' and others' : ''} (not removed).` });
  }
  if (filled > 0) out.push({ key: 'form-values', text: `${plural(filled, 'form field')} with a value filled in (not removed).` });
  if (signatures > 0) {
    out.push({
      key: 'signature',
      text: `${plural(signatures, 'digital signature')} (not removed). The file has changed, so the signature no longer verifies.`,
    });
  }
  if (js > 0) out.push({ key: 'javascript', text: `${plural(js, 'JavaScript action')} (not removed).` });
  if (piece > 0) out.push({ key: 'piece-info', text: `Private data saved by the program that made the file, in ${plural(piece, 'place')} (not removed).` });
  if (hasId) out.push({ key: 'file-id', text: 'The file ID, a code in the file that is not shown in any viewer (not removed).' });
  return out;
}

export async function loadPdfLib(): Promise<PdfLib> {
  return import('pdf-lib');
}

export async function inspectPdfMetadata(bytes: Uint8Array, lib?: PdfLib): Promise<PdfMetaReport> {
  const pdf = lib ?? (await loadPdfLib());
  const { readEncryptionInfo } = await import('./pdf-encryption-info');
  if (readEncryptionInfo(bytes).encrypted) return { encrypted: true, info: [], xmp: null, otherXmp: null, leftAlone: [], pageCount: 0 };
  let doc;
  try {
    doc = await pdf.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (err) {
    if (err instanceof pdf.EncryptedPDFError) return { encrypted: true, info: [], xmp: null, otherXmp: null, leftAlone: [], pageCount: 0 };
    throw err;
  }
  const { context } = doc;
  const { PDFName, PDFDict } = pdf;

  const info: MetaField[] = [];
  const infoDict = context.trailerInfo.Info ? context.lookupMaybe(context.trailerInfo.Info, PDFDict) : undefined;
  if (infoDict) {
    for (const [key, raw] of infoDict.entries()) {
      const name = nameOf(key);
      let value = textOf(pdf, context.lookup(raw));
      if (value === null) value = '(set)';
      if (name === 'CreationDate' || name === 'ModDate') value = formatPdfDate(value);
      info.push({ key: name, label: INFO_LABELS[name] ?? `Other field: ${name}`, value: value === '' ? '(empty)' : value });
    }
  }

  const xmpObj = doc.catalog.lookup(PDFName.of('Metadata'));
  const decoded = decodeXmp(pdf, xmpObj);
  const xmp = decoded ? { bytes: decoded.bytes, details: xmpDetails(decoded.xml) } : null;
  const hasId = context.trailerInfo.ID !== undefined;
  const others = otherXmpStreams(pdf, context, doc.catalog.get(PDFName.of('Metadata')) as PDFObject | undefined);
  const seen = new Set<string>();
  const otherDetails: MetaField[] = [];
  for (const { obj } of others) {
    for (const d of xmpDetails(decodeXmp(pdf, obj)?.xml ?? '')) {
      const id = `${d.key}|${d.value}`;
      if (!seen.has(id) && !xmp?.details.some((x) => x.key === d.key && x.value === d.value)) {
        seen.add(id);
        otherDetails.push(d);
      }
    }
  }

  return {
    encrypted: false,
    info,
    xmp,
    otherXmp: others.length ? { count: others.length, details: otherDetails } : null,
    leftAlone: findLeftAlone(pdf, context, hasId),
    pageCount: doc.getPageCount(),
  };
}

/** The same file without its /Info dictionary and any XMP metadata. Pages are copied as they are. */
export async function removePdfMetadata(bytes: Uint8Array, lib?: PdfLib): Promise<Uint8Array> {
  const pdf = lib ?? (await loadPdfLib());
  const doc = await pdf.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  const { context } = doc;
  const { PDFName, PDFRef } = pdf;

  const infoRef = context.trailerInfo.Info;
  if (infoRef instanceof PDFRef) context.delete(infoRef);
  context.trailerInfo.Info = undefined;

  const metaRef = doc.catalog.get(PDFName.of('Metadata'));
  if (metaRef instanceof PDFRef) context.delete(metaRef);
  doc.catalog.delete(PDFName.of('Metadata'));

  // XMP streams on pages, images, fonts and so on: delete each, and the /Metadata entries pointing at it.
  const doomed = otherXmpStreams(pdf, context, undefined);
  if (doomed.length > 0) {
    const key = PDFName.of('Metadata');
    for (const d of allDicts(pdf, context)) if (d.get(key) !== undefined) d.delete(key);
    for (const { ref } of doomed) if (ref instanceof PDFRef) context.delete(ref);
  }

  return doc.save({ updateFieldAppearances: false });
}

/** Whether a report holds anything this tool removes. */
export const removableCount = (r: PdfMetaReport) => r.info.length + (r.xmp ? 1 : 0) + (r.otherXmp ? 1 : 0);
