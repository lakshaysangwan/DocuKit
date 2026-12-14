import { describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';

// The real qpdf, in Node: its wasm is read from disk instead of fetched.
const WASM = fileURLToPath(new URL('../../public/wasm/qpdf.wasm', import.meta.url));
vi.mock('@neslinesli93/qpdf-wasm', async () => {
  const actual = await vi.importActual<{ default: (o: object) => Promise<unknown> }>('@neslinesli93/qpdf-wasm');
  return { default: (opts: object) => actual.default({ ...opts, locateFile: () => WASM }) };
});

import { qpdfCopyEncryption, qpdfDecrypt, qpdfEncrypt } from './qpdf-helper';
import { readEncryptionInfo } from '../lib/pdf-encryption-info';
import { RELOCK_FAILED_MESSAGE, WRONG_PASSWORD_MESSAGE } from '../lib/pdf-protect';
import { looksEncrypted } from '../lib/pdf/locked-pdf';

async function plainPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([200 + i, 300]);
  return doc.save();
}

async function pageCount(bytes: Uint8Array): Promise<number> {
  return (await PDFDocument.load(bytes)).getPageCount();
}

/** What a tool does to the unlocked file: here, add a page. */
async function process(unlocked: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(unlocked);
  doc.addPage([100, 100]);
  return doc.save();
}

const PERMISSIONS = { print: true, copyContents: false, modifyContents: false, annotations: true, fillForms: true, assemble: false };

describe('locking a processed PDF again like its original', () => {
  it('keeps the open password, the permissions password and the /P bits', async () => {
    const original = await qpdfEncrypt(await plainPdf(2), { userPassword: 'open-pw', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    const before = readEncryptionInfo(original);

    const unlocked = await qpdfDecrypt(original, 'open-pw');
    const relocked = await qpdfCopyEncryption(await process(unlocked), original, 'open-pw');

    const after = readEncryptionInfo(relocked);
    expect(after.encrypted).toBe(true);
    expect(after.permissionFlags).toBe(before.permissionFlags);
    // The same open password opens it, and so does the permissions password.
    expect(await pageCount(await qpdfDecrypt(relocked, 'open-pw'))).toBe(3);
    expect(await pageCount(await qpdfDecrypt(relocked, 'owner-pw'))).toBe(3);
    // Nothing else does.
    await expect(qpdfDecrypt(relocked, 'not-it')).rejects.toThrow(WRONG_PASSWORD_MESSAGE);
    await expect(qpdfDecrypt(relocked, '')).rejects.toThrow(WRONG_PASSWORD_MESSAGE);
  });

  it('works when the original was opened with its permissions password', async () => {
    const original = await qpdfEncrypt(await plainPdf(1), { userPassword: 'open-pw', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    const unlocked = await qpdfDecrypt(original, 'owner-pw');
    const relocked = await qpdfCopyEncryption(await process(unlocked), original, 'owner-pw');
    expect(readEncryptionInfo(relocked).permissionFlags).toBe(readEncryptionInfo(original).permissionFlags);
    expect(await pageCount(await qpdfDecrypt(relocked, 'open-pw'))).toBe(2);
  });

  it('re-applies the restrictions of a file with no open password', async () => {
    const original = await qpdfEncrypt(await plainPdf(2), { userPassword: '', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    const unlocked = await qpdfDecrypt(original, '');
    const relocked = await qpdfCopyEncryption(await process(unlocked), original, '');
    const after = readEncryptionInfo(relocked);
    expect(after.encrypted).toBe(true);
    expect(after.permissionFlags).toBe(readEncryptionInfo(original).permissionFlags);
    // It still opens without a password, and the permissions password is unchanged.
    expect(await pageCount(await qpdfDecrypt(relocked, ''))).toBe(3);
    expect(await pageCount(await qpdfDecrypt(relocked, 'owner-pw'))).toBe(3);
  });

  it('refuses to hand back a file that is not locked like the original', async () => {
    const original = await qpdfEncrypt(await plainPdf(1), { userPassword: 'open-pw', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    // The wrong password cannot recover the original's key.
    await expect(qpdfCopyEncryption(await plainPdf(2), original, 'wrong')).rejects.toThrow(RELOCK_FAILED_MESSAGE);
  });
});

describe('unlocking for a tool', () => {
  it('says the password was wrong for both a wrong and a missing password', async () => {
    const original = await qpdfEncrypt(await plainPdf(1), { userPassword: 'open-pw', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    await expect(qpdfDecrypt(original, 'nope')).rejects.toThrow(WRONG_PASSWORD_MESSAGE);
    await expect(qpdfDecrypt(original, '')).rejects.toThrow(WRONG_PASSWORD_MESSAGE);
  });

  it('opens a restrictions-only file with an empty password', async () => {
    const original = await qpdfEncrypt(await plainPdf(1), { userPassword: '', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    expect(readEncryptionInfo(await qpdfDecrypt(original, '')).encrypted).toBe(false);
  });
});

describe('looksEncrypted', () => {
  it('finds /Encrypt from the ends of the file, and sees none in a plain PDF', async () => {
    const plain = await plainPdf(2);
    const locked = await qpdfEncrypt(plain, { userPassword: 'pw', ownerPassword: 'owner-pw', permissions: PERMISSIONS });
    expect(await looksEncrypted(new Blob([plain as BlobPart]))).toBe(false);
    expect(await looksEncrypted(new Blob([locked as BlobPart]))).toBe(true);
  });
});
