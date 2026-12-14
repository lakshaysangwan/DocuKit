/**
 * Make a PDF built from copied pages (pdf-lib's `copyPages`) hold ONLY those
 * pages, and carry over what belongs to them.
 *
 * `copyPages` copies a page together with everything it points at. A link
 * annotation's destination is a reference to another page of the source, so that
 * whole page (content and all) was dragged into the output as an object outside
 * the page tree: invisible in a viewer, but still in the file, so a page the
 * visitor removed could be read back out of it. The same happened through a form
 * field's other widgets (their /P). Form fields, bookmarks and named destinations
 * were not copied at all.
 *
 * `finishPageSubset`, run once the output's pages are in place:
 *   1. re-points every link at the output page it targets, or drops the link when
 *      that page is not in the output;
 *   2. rebuilds the form: the fields whose widgets are on the kept pages, values
 *      intact, with the other widgets cut off;
 *   3. rebuilds the bookmarks for the kept pages (entries for removed pages go,
 *      their kept children move up);
 *   4. cuts any remaining reference to a page that is not in the output and
 *      deletes every object nothing reaches any more.
 *
 * Runs wherever pdf-lib runs (the PDF worker, and unit tests).
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObjectCopier,
  PDFPageLeaf,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';

export interface PlacedPage {
  /** The document the page was copied from. */
  src: PDFDocument;
  /** Its 0-based index there. */
  srcIndex: number;
  /** The copy, already added to the output. */
  page: PDFPage;
}

const N = (name: string) => PDFName.of(name);
const MAX_OUTLINE_DEPTH = 64;

interface SrcInfo {
  pageOf: Map<string, number>;
  named?: Map<string, PDFObject>;
}
const infos = new WeakMap<PDFDocument, SrcInfo>();

function infoOf(src: PDFDocument): SrcInfo {
  let info = infos.get(src);
  if (!info) {
    info = { pageOf: new Map(src.getPages().map((p, i) => [p.ref.tag, i])) };
    infos.set(src, info);
  }
  return info;
}

function textOf(value: PDFObject | undefined): string | undefined {
  if (value instanceof PDFName || value instanceof PDFString || value instanceof PDFHexString) {
    try {
      return value.decodeText();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Every named destination of `src`: the old /Dests dictionary and the /Names tree. */
function namedDests(src: PDFDocument): Map<string, PDFObject> {
  const info = infoOf(src);
  if (info.named) return info.named;
  const named = new Map<string, PDFObject>();
  info.named = named;
  const ctx = src.context;
  try {
    const old = src.catalog.lookupMaybe(N('Dests'), PDFDict);
    if (old) for (const [key, value] of old.entries()) named.set(key.decodeText(), value);

    const names = src.catalog.lookupMaybe(N('Names'), PDFDict);
    const root = names?.lookupMaybe(N('Dests'), PDFDict);
    const seen = new Set<PDFDict>();
    const walk = (node: PDFDict | undefined, depth: number) => {
      if (!node || seen.has(node) || depth > MAX_OUTLINE_DEPTH) return;
      seen.add(node);
      const pairs = node.lookupMaybe(N('Names'), PDFArray);
      if (pairs) {
        for (let i = 0; i + 1 < pairs.size(); i += 2) {
          const key = textOf(ctx.lookup(pairs.get(i)));
          if (key !== undefined) named.set(key, pairs.get(i + 1));
        }
      }
      const kids = node.lookupMaybe(N('Kids'), PDFArray);
      if (kids) for (let i = 0; i < kids.size(); i++) walk(ctx.lookupMaybe(kids.get(i), PDFDict), depth + 1);
    };
    walk(root, 0);
  } catch {
    // A damaged name tree leaves its links unresolved, which drops them: safe.
  }
  return named;
}

/** A destination of `src` as the page it targets and its explicit array. */
function resolveDest(src: PDFDocument, raw: PDFObject | undefined, depth = 0): { index: number; array: PDFArray } | null {
  if (raw === undefined || depth > 4) return null;
  const value = src.context.lookup(raw);
  const key = textOf(value);
  if (key !== undefined) {
    const target = namedDests(src).get(key);
    return target === undefined ? null : resolveDest(src, target, depth + 1);
  }
  if (value instanceof PDFDict) return resolveDest(src, value.get(N('D')), depth + 1);
  if (!(value instanceof PDFArray) || value.size() === 0) return null;
  const first = value.get(0);
  if (!(first instanceof PDFRef)) return null;
  const index = infoOf(src).pageOf.get(first.tag);
  return index === undefined ? null : { index, array: value };
}

type Retarget = (src: PDFDocument, raw: PDFObject | undefined) => PDFArray | null;

function makeRetarget(out: PDFDocument, placed: PlacedPage[]): Retarget {
  // The first output copy of each source page.
  const firstOut = new Map<PDFDocument, Map<number, PDFRef>>();
  for (const p of placed) {
    let map = firstOut.get(p.src);
    if (!map) firstOut.set(p.src, (map = new Map()));
    if (!map.has(p.srcIndex)) map.set(p.srcIndex, p.page.ref);
  }
  return (src, raw) => {
    const dest = resolveDest(src, raw);
    const ref = dest ? firstOut.get(src)?.get(dest.index) : undefined;
    if (!dest || !ref) return null;
    const rest = dest.array.asArray().slice(1).map((entry) => (entry instanceof PDFRef ? PDFNull : entry));
    return out.context.obj([ref, ...rest]) as PDFArray;
  };
}

// ─── 1. Links ────────────────────────────────────────────────────────────────

function carryLinks(out: PDFDocument, placed: PlacedPage[], retarget: Retarget): void {
  const dest = N('Dest');
  const action = N('A');
  for (const p of placed) {
    const srcAnnots = p.src.getPage(p.srcIndex).node.Annots();
    const outAnnots = p.page.node.Annots();
    if (!srcAnnots || !outAnnots) continue;
    const drop: number[] = [];
    for (let j = 0; j < outAnnots.size() && j < srcAnnots.size(); j++) {
      const srcAnnot = p.src.context.lookupMaybe(srcAnnots.get(j), PDFDict);
      const outAnnot = out.context.lookupMaybe(outAnnots.get(j), PDFDict);
      if (!srcAnnot || !outAnnot) continue;
      if (outAnnot.has(N('P'))) outAnnot.set(N('P'), p.page.ref);

      if (srcAnnot.has(dest)) {
        const target = retarget(p.src, srcAnnot.get(dest));
        if (target) outAnnot.set(dest, target);
        else drop.push(j);
      }
      const srcAction = srcAnnot.lookupMaybe(action, PDFDict);
      const outAction = outAnnot.lookupMaybe(action, PDFDict);
      if (srcAction && outAction && srcAction.lookupMaybe(N('S'), PDFName)?.decodeText() === 'GoTo') {
        const target = retarget(p.src, srcAction.get(N('D')));
        if (target) outAction.set(N('D'), target);
        else drop.push(j);
      }
    }
    for (const j of [...new Set(drop)].sort((a, b) => b - a)) outAnnots.remove(j);
  }
}

// ─── 2. Form fields ──────────────────────────────────────────────────────────

function carryForm(out: PDFDocument, placed: PlacedPage[]): void {
  const ctx = out.context;
  const keep = new Set<string>();
  const roots: PDFRef[] = [];
  const ancestors: PDFDict[] = [];

  for (const p of placed) {
    const annots = p.page.node.Annots();
    if (!annots) continue;
    for (let j = 0; j < annots.size(); j++) {
      const entry = annots.get(j);
      if (!(entry instanceof PDFRef)) continue;
      const widget = ctx.lookupMaybe(entry, PDFDict);
      if (widget?.lookupMaybe(N('Subtype'), PDFName)?.decodeText() !== 'Widget') continue;

      let ref: PDFRef = entry;
      let node: PDFDict = widget;
      for (let guard = 0; guard < MAX_OUTLINE_DEPTH; guard++) {
        if (keep.has(ref.tag)) break;
        keep.add(ref.tag);
        const parentRef = node.get(N('Parent'));
        const parent = parentRef instanceof PDFRef ? ctx.lookupMaybe(parentRef, PDFDict) : undefined;
        if (!(parentRef instanceof PDFRef) || !parent) {
          roots.push(ref);
          break;
        }
        ancestors.push(parent);
        ref = parentRef;
        node = parent;
      }
    }
  }
  if (roots.length === 0) return;

  // Cut off the widgets that are not on a kept page.
  for (const field of ancestors) {
    const kids = field.lookupMaybe(N('Kids'), PDFArray);
    if (!kids) continue;
    for (let i = kids.size() - 1; i >= 0; i--) {
      const kid = kids.get(i);
      if (!(kid instanceof PDFRef) || !keep.has(kid.tag)) kids.remove(i);
    }
  }

  // Two separate copies of the same field would share a name, and so a value.
  const taken = new Set<string>();
  for (const ref of roots) {
    const field = ctx.lookupMaybe(ref, PDFDict);
    const title = field?.get(N('T'));
    const name = textOf(title);
    if (!field || name === undefined) continue;
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name}_${n}`;
    taken.add(unique);
    if (unique !== name) field.set(N('T'), PDFHexString.fromText(unique));
  }

  // The form's own defaults, from the first source that has them.
  const form = ctx.obj({ Fields: roots }) as PDFDict;
  const fonts = ctx.obj({}) as PDFDict;
  const resources = ctx.obj({}) as PDFDict;
  let first = true;
  for (const src of new Set(placed.map((p) => p.src))) {
    const srcForm = src.catalog.lookupMaybe(N('AcroForm'), PDFDict);
    if (!srcForm) continue;
    const copier = PDFObjectCopier.for(src.context, ctx);
    const dr = srcForm.lookupMaybe(N('DR'), PDFDict);
    if (dr) {
      const copy = copier.copy(dr) as PDFDict;
      const copiedFonts = copy.lookupMaybe(N('Font'), PDFDict);
      if (copiedFonts) for (const [key, value] of copiedFonts.entries()) if (!fonts.has(key)) fonts.set(key, value);
      if (first) for (const [key, value] of copy.entries()) if (key !== N('Font')) resources.set(key, value);
    }
    if (first) {
      for (const key of ['DA', 'Q', 'NeedAppearances']) {
        const value = srcForm.get(N(key));
        if (value !== undefined && !(value instanceof PDFRef)) form.set(N(key), value.clone());
      }
      first = false;
    }
  }
  if (fonts.keys().length > 0) resources.set(N('Font'), fonts);
  if (resources.keys().length > 0) form.set(N('DR'), resources);
  out.catalog.set(N('AcroForm'), ctx.register(form));
}

// ─── 3. Bookmarks ────────────────────────────────────────────────────────────

interface Bookmark {
  source: PDFDict;
  dest: PDFArray | null;
  children: Bookmark[];
}

function collectBookmarks(src: PDFDocument, retarget: Retarget): Bookmark[] {
  const ctx = src.context;
  const root = src.catalog.lookupMaybe(N('Outlines'), PDFDict);
  if (!root) return [];
  const seen = new Set<PDFDict>();

  const walk = (parent: PDFDict, depth: number): Bookmark[] => {
    const result: Bookmark[] = [];
    if (depth > MAX_OUTLINE_DEPTH) return result;
    let item = ctx.lookupMaybe(parent.get(N('First')), PDFDict);
    while (item && !seen.has(item)) {
      seen.add(item);
      const children = walk(item, depth + 1);
      const rawDest = item.get(N('Dest')) ?? item.lookupMaybe(N('A'), PDFDict)?.get(N('D'));
      const hasTarget = item.has(N('Dest')) || item.lookupMaybe(N('A'), PDFDict)?.has(N('D'));
      const dest = hasTarget ? retarget(src, rawDest) : null;
      if (dest) result.push({ source: item, dest, children });
      else if (!hasTarget && !item.has(N('A')) && children.length > 0) result.push({ source: item, dest: null, children });
      else result.push(...children); // a removed page's entry goes; its kept children move up
      item = ctx.lookupMaybe(item.get(N('Next')), PDFDict);
    }
    return result;
  };
  return walk(root, 0);
}

function carryOutlines(out: PDFDocument, placed: PlacedPage[], retarget: Retarget): void {
  const entries = [...new Set(placed.map((p) => p.src))].flatMap((src) => collectBookmarks(src, retarget));
  if (entries.length === 0) return;
  const ctx = out.context;
  const rootRef = ctx.nextRef();

  const write = (items: Bookmark[], parent: PDFRef): { first: PDFRef; last: PDFRef; visible: number } => {
    const refs = items.map(() => ctx.nextRef());
    let visible = 0;
    items.forEach((item, i) => {
      const dict = ctx.obj({ Parent: parent }) as PDFDict;
      const title = item.source.get(N('Title'));
      dict.set(N('Title'), title && !(title instanceof PDFRef) ? title.clone() : PDFString.of(''));
      if (item.dest) dict.set(N('Dest'), item.dest);
      for (const key of ['C', 'F']) {
        const value = item.source.get(N(key));
        if (value !== undefined && !(value instanceof PDFRef)) dict.set(N(key), value.clone());
      }
      if (i > 0) dict.set(N('Prev'), refs[i - 1]);
      if (i < items.length - 1) dict.set(N('Next'), refs[i + 1]);
      visible += 1;
      if (item.children.length > 0) {
        const kids = write(item.children, refs[i]);
        dict.set(N('First'), kids.first);
        dict.set(N('Last'), kids.last);
        const open = (item.source.lookupMaybe(N('Count'), PDFNumber)?.asNumber() ?? 0) >= 0;
        dict.set(N('Count'), PDFNumber.of(open ? kids.visible : -kids.visible));
        if (open) visible += kids.visible;
      }
      ctx.assign(refs[i], dict);
    });
    return { first: refs[0], last: refs[refs.length - 1], visible };
  };

  const top = write(entries, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.visible }));
  out.catalog.set(N('Outlines'), rootRef);
}

// ─── 4. Orphans ──────────────────────────────────────────────────────────────

/**
 * Cut every reference to a page that is not in the output, then delete every
 * object that nothing reaches. After this the file's /Page objects are exactly
 * its page tree, and the removed pages' content streams are gone.
 */
export function pruneUnreachable(out: PDFDocument): void {
  const ctx = out.context;
  const pageTags = new Set(out.getPages().map((p) => p.ref.tag));
  const isForeignPage = (ref: PDFRef) => !pageTags.has(ref.tag) && ctx.lookup(ref) instanceof PDFPageLeaf;

  const reached = new Set<string>();
  const stack: PDFObject[] = [];
  const roots = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.ID, ctx.trailerInfo.Encrypt];
  for (const root of roots) if (root) stack.push(root);

  while (stack.length > 0) {
    let obj = stack.pop()!;
    if (obj instanceof PDFRef) {
      if (reached.has(obj.tag)) continue;
      reached.add(obj.tag);
      const target = ctx.lookup(obj);
      if (!target) continue;
      obj = target;
    }
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : undefined;
    if (dict) {
      for (const [key, value] of dict.entries()) {
        if (value instanceof PDFRef && isForeignPage(value)) dict.delete(key);
        else stack.push(value);
      }
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const value = obj.get(i);
        if (value instanceof PDFRef && isForeignPage(value)) obj.set(i, PDFNull);
        else stack.push(value);
      }
    }
  }

  for (const [ref] of ctx.enumerateIndirectObjects()) if (!reached.has(ref.tag)) ctx.delete(ref);
}

/** See the file comment. Call once the output's pages are all in place. */
export function finishPageSubset(out: PDFDocument, placed: PlacedPage[]): void {
  const retarget = makeRetarget(out, placed);
  carryLinks(out, placed, retarget);
  carryForm(out, placed);
  carryOutlines(out, placed, retarget);
  pruneUnreachable(out);
}
