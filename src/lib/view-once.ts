/**
 * View-Once Image: what is encrypted, what is uploaded, and what the link holds.
 *
 *   plaintext  = uint16 (big-endian) length of the type · the type (UTF-8) · the image bytes
 *   ciphertext = AES-256-GCM(plaintext) under a new random key and 12-byte IV
 *
 * Only the ciphertext is uploaded (POST /api/view-once, with the expiry in an
 * `X-TTL` header). The server answers with an id. The link is
 *
 *   https://docukit.uk/view/<id>#<key>.<iv>
 *
 * with the key and IV in base64url after the `#`. Browsers do not send the part
 * after `#` to the server, so the server holds bytes it cannot decrypt, and the
 * link alone opens the image. The first GET of the id returns the ciphertext and
 * deletes it (functions/api/view-once).
 *
 * Several files in one link. The plaintext is then a container, told apart from
 * the single form above by its first byte (the single form starts with 0x00,
 * the high byte of a short type length; the container starts with the version
 * byte 0x01):
 *
 *   plaintext = 0x01 · uint32 (big-endian) manifest length · manifest · the files' bytes, joined
 *   manifest  = UTF-8 JSON {"items":[{"t": type, "n": name, "s": byte length}, ...]}
 *
 * Types, names, sizes and the count are all inside the encrypted payload, so the
 * server sees one opaque ciphertext. A single image is still sent in the
 * single form, and links made before the container existed open as before.
 *
 * Links made before base64url (standard base64 with + / =) still open.
 *
 * Optional password. With one, the link is
 *
 *   https://docukit.uk/view/<id>#<key>.<iv>.<salt>.<check>.<rounds>
 *
 * and the AES key is not the link key but HKDF-SHA-256 over the link key joined
 * with PBKDF2-SHA-256(password, salt, rounds). The link alone cannot decrypt,
 * and the password alone cannot either. `check` is 16 bytes from a second HKDF
 * output (a different `info`, so it reveals nothing of the AES key): the
 * recipient's page recomputes it from the typed password BEFORE asking the
 * server for anything, so a wrong password never uses up the one view. The
 * check lives in the link, not on the server, so the server code is unchanged
 * and still sees only ciphertext. The cost: whoever holds the link can test
 * passwords against `check` without using the view (each try costs `rounds` of
 * PBKDF2), so the password should be long. Links without a password keep the
 * two-part form above and open as before.
 */

import { bytesToBase64, base64ToBytes, LOCK_ITERATIONS } from './lock-image';

export const VIEW_ONCE_API = '/api/view-once';

/** PBKDF2 rounds for the password part (the same figure Lock Image uses). */
export const PASSWORD_ROUNDS = LOCK_ITERATIONS;
const SALT_BYTES = 16;
const CHECK_BYTES = 16;
/** A link can be made by anyone; refuse round counts that would hang or weaken the page. */
const MIN_ROUNDS = 100_000;
const MAX_ROUNDS = 2_000_000;

/** Expiry choices; the server accepts exactly these and falls back to 24 hours. */
export const VIEW_ONCE_TTLS = [
  { label: '1 hour', seconds: 3600 },
  { label: '6 hours', seconds: 21600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
] as const;

export const DEFAULT_TTL = 86400;

/**
 * Types the recipient's page will hand to the browser as an image. Anything
 * else in a decrypted payload (a link can be made by anyone, with any bytes in
 * it) is treated as plain data, so it can never be opened as a page or script
 * on this site.
 */
export const VIEW_ONCE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

/**
 * One-Time Note puts a short text in the same payload, typed `text/plain`. It is
 * the only non-image type the recipient's page accepts, and it is always shown
 * as text (`textContent`), never parsed as HTML.
 */
/** A PDF can be carried in a multi-file link (and only there); the recipient is offered it as a download. */
export const PDF_TYPE = 'application/pdf';

/** Most files in one link. */
export const BUNDLE_MAX_ITEMS = 10;
/**
 * The most the files in one link may add up to. The server accepts a body of
 * 12 MiB (functions/api/view-once) and stores it as base64 (about 16 MiB, under
 * KV's 25 MiB value limit); the container and encryption add well under 2 MiB
 * to this.
 */
export const BUNDLE_MAX_BYTES = 10 * 1024 * 1024;

export const NOTE_TYPE = 'text/plain';

/** The longest note the creator accepts, in characters (encrypted as UTF-8: at most 4 bytes each). */
export const NOTE_MAX_CHARS = 5000;

export function isNoteType(type: string): boolean {
  return type === NOTE_TYPE;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function safeImageType(type: string): string | null {
  return Object.prototype.hasOwnProperty.call(VIEW_ONCE_TYPES, type) ? type : null;
}

/* ── base64url ──────────────────────────────────────────────────────────── */

export function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Accepts base64url and standard base64. */
export function fromBase64Any(s: string): Uint8Array {
  let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return base64ToBytes(b64);
}

/* ── payload ────────────────────────────────────────────────────────────── */

export function packPayload(type: string, image: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(2 + typeBytes.length + image.length);
  new DataView(out.buffer).setUint16(0, typeBytes.length, false);
  out.set(typeBytes, 2);
  out.set(image, 2 + typeBytes.length);
  return out;
}

export function unpackPayload(plain: Uint8Array): { type: string; image: Uint8Array } {
  if (plain.length < 2) throw new Error('The image data is incomplete.');
  const len = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint16(0, false);
  if (2 + len > plain.length) throw new Error('The image data is incomplete.');
  const type = new TextDecoder().decode(plain.subarray(2, 2 + len));
  return { type, image: plain.slice(2 + len) };
}

/* ── container (several files) ─────────────────────────────────────────── */

export interface BundleItem {
  type: string;
  name: string;
  bytes: Uint8Array;
}

const CONTAINER_VERSION = 1;
const MAX_MANIFEST_BYTES = 64 * 1024;

/** True for a type the container may hold: a plain image type or a PDF. */
export function isBundleType(type: string): boolean {
  return safeImageType(type) !== null || type === PDF_TYPE;
}

export function packBundle(items: BundleItem[]): Uint8Array {
  const manifest = new TextEncoder().encode(
    JSON.stringify({ items: items.map((i) => ({ t: i.type, n: i.name, s: i.bytes.length })) }),
  );
  const total = items.reduce((sum, i) => sum + i.bytes.length, 0);
  const out = new Uint8Array(5 + manifest.length + total);
  out[0] = CONTAINER_VERSION;
  new DataView(out.buffer).setUint32(1, manifest.length, false);
  out.set(manifest, 5);
  let at = 5 + manifest.length;
  for (const i of items) {
    out.set(i.bytes, at);
    at += i.bytes.length;
  }
  return out;
}

const BROKEN = 'The files in this link are incomplete or damaged.';

export function unpackBundle(plain: Uint8Array): BundleItem[] {
  if (plain.length < 5 || plain[0] !== CONTAINER_VERSION) throw new Error(BROKEN);
  const mlen = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(1, false);
  if (mlen > MAX_MANIFEST_BYTES || 5 + mlen > plain.length) throw new Error(BROKEN);
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain.subarray(5, 5 + mlen)));
  } catch {
    throw new Error(BROKEN);
  }
  const list = (manifest as { items?: unknown } | null)?.items;
  if (!Array.isArray(list) || list.length < 1 || list.length > BUNDLE_MAX_ITEMS) throw new Error(BROKEN);
  const items: BundleItem[] = [];
  let at = 5 + mlen;
  for (const entry of list as { t?: unknown; n?: unknown; s?: unknown }[]) {
    if (
      typeof entry?.t !== 'string' ||
      typeof entry.n !== 'string' ||
      typeof entry.s !== 'number' ||
      !Number.isInteger(entry.s) ||
      entry.s < 0 ||
      !isBundleType(entry.t)
    ) {
      throw new Error(BROKEN);
    }
    if (at + entry.s > plain.length) throw new Error(BROKEN);
    items.push({ type: entry.t, name: entry.n, bytes: plain.slice(at, at + entry.s) });
    at += entry.s;
  }
  if (at !== plain.length) throw new Error(BROKEN);
  return items;
}

/** What a decrypted payload holds: the single form (image or note) or a container. */
export type Content = { type: string; image: Uint8Array } | { items: BundleItem[] };

export function unpackContent(plain: Uint8Array): Content {
  return plain[0] === CONTAINER_VERSION ? { items: unpackBundle(plain) } : unpackPayload(plain);
}

/* ── seal / open ────────────────────────────────────────────────────────── */

export interface Sealed {
  /** What is uploaded. */
  cipher: Uint8Array;
  /** What goes in the link, after the `#`: `<key>.<iv>`, plus `.<salt>.<check>.<rounds>` with a password. */
  fragment: string;
}

const enc = new TextEncoder();

/** What a password link carries besides the link key. */
export interface PasswordPart {
  salt: Uint8Array;
  check: Uint8Array;
  rounds: number;
}

/**
 * The AES key (and, for a password link, the check value) for a link key and an
 * optional password. Without a password the AES key is the link key itself.
 */
async function deriveKeys(
  linkKey: Uint8Array,
  usage: KeyUsage,
  password?: { text: string; salt: Uint8Array; rounds: number },
): Promise<{ key: CryptoKey; check: Uint8Array | null }> {
  if (!password) {
    return {
      key: await crypto.subtle.importKey('raw', linkKey as BufferSource, { name: 'AES-GCM' }, false, [usage]),
      check: null,
    };
  }
  const material = await crypto.subtle.importKey('raw', enc.encode(password.text.normalize('NFC')), { name: 'PBKDF2' }, false, [
    'deriveBits',
  ]);
  const fromPassword = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: password.salt as BufferSource, iterations: password.rounds, hash: 'SHA-256' },
      material,
      256,
    ),
  );
  const joined = new Uint8Array(linkKey.length + fromPassword.length);
  joined.set(linkKey);
  joined.set(fromPassword, linkKey.length);
  const hkdf = await crypto.subtle.importKey('raw', joined, { name: 'HKDF' }, false, ['deriveBits']);
  const bits = (info: string, length: number) =>
    crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: password.salt as BufferSource, info: enc.encode(info) },
      hkdf,
      length,
    );
  const aes = new Uint8Array(await bits('docukit view-once v2 key', 256));
  const check = new Uint8Array(await bits('docukit view-once v2 password check', CHECK_BYTES * 8));
  return { key: await crypto.subtle.importKey('raw', aes as BufferSource, { name: 'AES-GCM' }, false, [usage]), check };
}

/** Encrypt an image under a new random key, and under the password too when one is given. */
export function sealImage(image: Uint8Array, type: string, password?: string): Promise<Sealed> {
  return sealPlain(packPayload(type, image), password);
}

/** Encrypt several files (a container) the same way. */
export function sealBundle(items: BundleItem[], password?: string): Promise<Sealed> {
  return sealPlain(packBundle(items), password);
}

async function sealPlain(plain: Uint8Array, password?: string): Promise<Sealed> {
  const linkKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let fragment = `${toBase64Url(linkKey)}.${toBase64Url(iv)}`;
  let keys: Awaited<ReturnType<typeof deriveKeys>>;
  if (password) {
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    keys = await deriveKeys(linkKey, 'encrypt', { text: password, salt, rounds: PASSWORD_ROUNDS });
    fragment += `.${toBase64Url(salt)}.${toBase64Url(keys.check!)}.${PASSWORD_ROUNDS}`;
  } else {
    keys = await deriveKeys(linkKey, 'encrypt');
  }
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.key, plain as BufferSource),
  );
  return { cipher, fragment };
}

/** Encrypt a note: the same scheme as an image, with the text as UTF-8 and the type `text/plain`. */
export function sealNote(text: string, password?: string): Promise<Sealed> {
  return sealImage(enc.encode(text), NOTE_TYPE, password);
}

/** The note a decrypted payload holds (undecodable bytes become U+FFFD). */
export function noteText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** `/view/<id>#…` for an image, `/note/<id>#…` for a note. */
export function shareLink(origin: string, id: string, fragment: string, kind: 'image' | 'note' = 'image'): string {
  return `${origin}/${kind === 'note' ? 'note' : 'view'}/${id}#${fragment}`;
}

export interface ParsedLink {
  id: string;
  key: Uint8Array;
  iv: Uint8Array;
  /** Present when the link was made with a password. */
  password?: PasswordPart;
}

/** Read `/view/<id>` and `#<key>.<iv>[.<salt>.<check>.<rounds>]`. Returns a reason when the link is not whole. */
export function parseLink(pathname: string, hash: string): ParsedLink | { error: string } {
  const id = pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  const fragment = hash.replace(/^#/, '');
  if (!UUID.test(id)) return { error: 'This link is not complete: the part after /view/ is missing or changed.' };
  const parts = fragment.split('.');
  if (!fragment || !parts[0] || (parts.length !== 2 && parts.length !== 5)) {
    return { error: 'This link is not complete: the key after the # is missing. Ask for the whole link.' };
  }
  try {
    const key = fromBase64Any(parts[0]);
    const iv = fromBase64Any(parts[1]);
    if (key.length !== 32 || iv.length !== 12) throw new Error('size');
    if (parts.length === 2) return { id, key, iv };
    const salt = fromBase64Any(parts[2]);
    const check = fromBase64Any(parts[3]);
    const rounds = Number(parts[4]);
    if (salt.length !== SALT_BYTES || check.length !== CHECK_BYTES) throw new Error('size');
    if (!/^\d+$/.test(parts[4]) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) throw new Error('rounds');
    return { id, key, iv, password: { salt, check, rounds } };
  } catch {
    return { error: 'This link is not complete: the key after the # is damaged. Ask for the whole link.' };
  }
}

/**
 * The key that opens a link's image. For a password link this runs PBKDF2 and
 * compares the result with the check stored in the link; it returns null when
 * the password is wrong. No network is involved, so a wrong password costs
 * nothing: the image stays on the server.
 */
export async function unlockLink(link: ParsedLink, password = ''): Promise<CryptoKey | null> {
  if (!link.password) return (await deriveKeys(link.key, 'decrypt')).key;
  const { key, check } = await deriveKeys(link.key, 'decrypt', {
    text: password,
    salt: link.password.salt,
    rounds: link.password.rounds,
  });
  const want = link.password.check;
  let diff = want.length ^ check!.length;
  for (let i = 0; i < want.length; i++) diff |= want[i] ^ (check![i] ?? 0);
  return diff === 0 ? key : null;
}

/** Decrypt what the server returned with an unlocked key. Throws when it does not fit. */
export async function decryptSealed(
  cipher: Uint8Array,
  link: ParsedLink,
  key: CryptoKey,
): Promise<{ type: string; image: Uint8Array }> {
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: link.iv as BufferSource }, key, cipher as BufferSource),
  );
  return unpackPayload(plain);
}

/** Like decryptSealed, but also understands a container of several files. */
export async function decryptContent(cipher: Uint8Array, link: ParsedLink, key: CryptoKey): Promise<Content> {
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: link.iv as BufferSource }, key, cipher as BufferSource),
  );
  return unpackContent(plain);
}

/** Unlock and decrypt in one step. Throws when the link or password does not fit. */
export async function openSealed(
  cipher: Uint8Array,
  link: ParsedLink,
  password = '',
): Promise<{ type: string; image: Uint8Array }> {
  const key = await unlockLink(link, password);
  if (!key) throw new Error('Wrong password.');
  return decryptSealed(cipher, link, key);
}

/** "24 hours" for 86400. */
export function ttlLabel(seconds: number): string {
  return VIEW_ONCE_TTLS.find((t) => t.seconds === seconds)?.label ?? `${Math.round(seconds / 3600)} hours`;
}
