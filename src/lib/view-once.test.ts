import { describe, it, expect } from 'vitest';
import {
  NOTE_MAX_CHARS,
  NOTE_TYPE,
  fromBase64Any,
  isNoteType,
  noteText,
  openSealed,
  packPayload,
  parseLink,
  safeImageType,
  sealImage,
  sealNote,
  shareLink,
  toBase64Url,
  unlockLink,
  unpackPayload,
} from './view-once';

const IMAGE = new Uint8Array(Array.from({ length: 500 }, (_, i) => (i * 13) & 255));
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('view-once sealing', () => {
  it('uploads only ciphertext and the link opens it', async () => {
    const sealed = await sealImage(IMAGE, 'image/png');
    // The ciphertext is the payload plus a 16-byte tag, and does not contain the image.
    expect(sealed.cipher.length).toBe(2 + 'image/png'.length + IMAGE.length + 16);
    expect(Buffer.from(sealed.cipher).includes(Buffer.from(IMAGE.subarray(0, 32)))).toBe(false);

    const url = new URL(shareLink('https://docukit.test', ID, sealed.fragment));
    expect(url.pathname).toBe(`/view/${ID}`);
    // Key and IV only after the '#', in base64url.
    expect(url.hash).toMatch(/^#[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}$/);

    const link = parseLink(url.pathname, url.hash);
    if ('error' in link) throw new Error(link.error);
    const opened = await openSealed(sealed.cipher, link);
    expect(opened.type).toBe('image/png');
    expect(opened.image).toEqual(IMAGE);
  });

  it('a different key does not open it', async () => {
    const a = await sealImage(IMAGE, 'image/png');
    const b = await sealImage(IMAGE, 'image/png');
    const link = parseLink(`/view/${ID}`, `#${b.fragment}`);
    if ('error' in link) throw new Error(link.error);
    await expect(openSealed(a.cipher, link)).rejects.toThrow();
  });
});

describe('one-time note', () => {
  const NOTE = 'p@ss <script>alert(1)</script> "quoted" éè 🔒\nsecond line';

  it('seals the text under the note type and opens to the exact text, at a /note/ link', async () => {
    const sealed = await sealNote(NOTE);
    const bytes = new TextEncoder().encode(NOTE);
    expect(sealed.cipher.length).toBe(2 + NOTE_TYPE.length + bytes.length + 16);
    expect(Buffer.from(sealed.cipher).includes(Buffer.from('p@ss'))).toBe(false);
    expect(Buffer.from(sealed.cipher).includes(Buffer.from('script'))).toBe(false);

    const url = new URL(shareLink('https://docukit.test', ID, sealed.fragment, 'note'));
    expect(url.pathname).toBe(`/note/${ID}`);
    const link = parseLink(url.pathname, url.hash);
    if ('error' in link) throw new Error(link.error);
    const opened = await openSealed(sealed.cipher, link);
    expect(isNoteType(opened.type)).toBe(true);
    expect(noteText(opened.image)).toBe(NOTE);
  });

  it('opens with the password only, and a wrong password is refused without any server', async () => {
    const sealed = await sealNote(NOTE, 'correct horse battery staple');
    const link = parseLink(`/note/${ID}`, `#${sealed.fragment}`);
    if ('error' in link) throw new Error(link.error);
    expect(await unlockLink(link, 'wrong')).toBeNull();
    await expect(openSealed(sealed.cipher, link, 'wrong')).rejects.toThrow('Wrong password');
    expect(noteText((await openSealed(sealed.cipher, link, 'correct horse battery staple')).image)).toBe(NOTE);
  });

  it('only text/plain is a note, and an image path still defaults to /view/', () => {
    expect(isNoteType('text/plain')).toBe(true);
    for (const t of ['text/html', 'image/png', 'application/javascript', 'text/plain;charset=utf-8', '']) {
      expect(isNoteType(t), t).toBe(false);
    }
    expect(shareLink('https://x.test', ID, 'a.b')).toBe(`https://x.test/view/${ID}#a.b`);
    expect(NOTE_MAX_CHARS).toBe(5000);
  });
});

describe('parseLink', () => {
  it('reads links made before base64url', () => {
    const key = new Uint8Array(32).fill(251);
    const iv = new Uint8Array(12).fill(255);
    const std = `${Buffer.from(key).toString('base64')}.${Buffer.from(iv).toString('base64')}`;
    const link = parseLink(`/view/${ID}`, `#${std}`);
    expect('error' in link).toBe(false);
    if (!('error' in link)) {
      expect(link.key).toEqual(key);
      expect(link.iv).toEqual(iv);
    }
  });

  it('says what is wrong with an incomplete link', () => {
    expect(parseLink('/view/', '#abc.def')).toHaveProperty('error');
    expect(parseLink(`/view/${ID}`, '')).toHaveProperty('error');
    expect(parseLink(`/view/${ID}`, '#short.iv')).toHaveProperty('error');
    expect('error' in parseLink(`/view/${ID}/`, `#${toBase64Url(new Uint8Array(32))}.${toBase64Url(new Uint8Array(12))}`)).toBe(false);
  });
});

describe('payload', () => {
  it('packs and unpacks the type with the bytes', () => {
    const p = unpackPayload(packPayload('image/webp', IMAGE));
    expect(p.type).toBe('image/webp');
    expect(p.image).toEqual(IMAGE);
    expect(() => unpackPayload(new Uint8Array([0, 50, 1]))).toThrow();
  });

  it('only image types are treated as images', () => {
    expect(safeImageType('image/jpeg')).toBe('image/jpeg');
    expect(safeImageType('text/html')).toBeNull();
    expect(safeImageType('image/svg+xml')).toBeNull();
    expect(safeImageType('constructor')).toBeNull();
  });

  it('base64url round-trips', () => {
    const bytes = new Uint8Array([251, 255, 254, 0, 1]);
    expect(fromBase64Any(toBase64Url(bytes))).toEqual(bytes);
  });
});

describe('password links', () => {
  const PW = 'correct horse battery staple';

  it('open with the right password and not with another, without needing the server', async () => {
    const sealed = await sealImage(IMAGE, 'image/png', PW);
    const url = new URL(shareLink('https://docukit.test', ID, sealed.fragment));
    expect(url.hash).toMatch(/^#[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\.600000$/);
    // Neither the password nor the AES key is in the link or the upload.
    expect(url.hash).not.toContain(PW);
    expect(Buffer.from(sealed.cipher).includes(Buffer.from(IMAGE.subarray(0, 32)))).toBe(false);

    const link = parseLink(url.pathname, url.hash);
    if ('error' in link) throw new Error(link.error);
    expect(link.password?.rounds).toBe(600_000);

    // A wrong (or empty) password is caught before any decryption: no key comes back.
    expect(await unlockLink(link, 'not the password')).toBeNull();
    expect(await unlockLink(link, '')).toBeNull();

    const opened = await openSealed(sealed.cipher, link, PW);
    expect(opened.type).toBe('image/png');
    expect(opened.image).toEqual(IMAGE);
    await expect(openSealed(sealed.cipher, link, 'not the password')).rejects.toThrow();
  });

  it('the link key alone does not decrypt a password upload', async () => {
    const sealed = await sealImage(IMAGE, 'image/png', PW);
    const link = parseLink(`/view/${ID}`, `#${sealed.fragment}`);
    if ('error' in link) throw new Error(link.error);
    const bare = { id: link.id, key: link.key, iv: link.iv };
    await expect(openSealed(sealed.cipher, bare)).rejects.toThrow();
  });

  it('two links with the same password get different salts and keys', async () => {
    const a = await sealImage(IMAGE, 'image/png', PW);
    const b = await sealImage(IMAGE, 'image/png', PW);
    expect(a.fragment.split('.')[2]).not.toBe(b.fragment.split('.')[2]);
    expect(a.fragment.split('.')[3]).not.toBe(b.fragment.split('.')[3]);
  });

  it('a link without a password still has two parts and opens', async () => {
    const sealed = await sealImage(IMAGE, 'image/jpeg');
    expect(sealed.fragment.split('.')).toHaveLength(2);
    const link = parseLink(`/view/${ID}`, `#${sealed.fragment}`);
    if ('error' in link) throw new Error(link.error);
    expect(link.password).toBeUndefined();
    expect((await openSealed(sealed.cipher, link)).image).toEqual(IMAGE);
  });

  it('refuses a link with a damaged password part or a silly round count', async () => {
    const sealed = await sealImage(IMAGE, 'image/png', PW);
    const [key, iv, salt, check] = sealed.fragment.split('.');
    for (const rounds of ['1', '99999', '2000001', '1e6', 'x']) {
      expect(parseLink(`/view/${ID}`, `#${key}.${iv}.${salt}.${check}.${rounds}`), rounds).toHaveProperty('error');
    }
    expect(parseLink(`/view/${ID}`, `#${key}.${iv}.${salt}`)).toHaveProperty('error');
    expect(parseLink(`/view/${ID}`, `#${key}.${iv}.short.${check}.600000`)).toHaveProperty('error');
  });
});
