/**
 * Locked PDFs in every PDF tool: one shared path.
 *
 *     const screened = await screenPdfFiles(files);         // when files are added
 *     const output   = await relockOutput(inputFile, out);  // when a result is made
 *
 * A PDF with an open password (or restrictions) that is added to a tool is
 * unlocked in memory with qpdf, so the tool works on an ordinary PDF; the
 * visitor is asked for the password in the tool itself. What the tool makes is
 * then locked again by copying the original's encryption onto it, so the same
 * password opens it and the same permissions apply (see `qpdfCopyEncryption`).
 *
 * Nothing here logs, stores or sends a password. Unlock PDF and Protect PDF do
 * not use this: they have their own flows.
 */
import { readEncryptionInfo } from '../pdf-encryption-info';
import { WRONG_PASSWORD_MESSAGE } from '../pdf-protect';
import { workerPool } from '../../workers/worker-pool';
import type { WorkerRequest } from '../../types/worker-messages';
import {
  lockOfInput,
  type InputLock,
  rememberLockedOutput,
  rememberUnlockedInput,
} from './lock-registry';

/** How much of each end of a file is looked at for an /Encrypt entry before reading all of it. */
const SCAN_BYTES = 256 * 1024;

const PDF_TYPE = 'application/pdf';

export function isPdfFile(file: { name: string; type: string }): boolean {
  return file.type === PDF_TYPE || /\.pdf$/i.test(file.name);
}

/**
 * Whether a PDF is encrypted, from the ends of the file only. The trailer
 * (or, in a linearized file, the first-page trailer) holds `/Encrypt`, so the
 * middle of a large file is never read. A miss leaves the file as it is: the
 * tool then reports it as a locked file exactly as before.
 */
export async function looksEncrypted(file: Blob): Promise<boolean> {
  const head = file.slice(0, Math.min(file.size, SCAN_BYTES));
  const tail = file.slice(Math.max(0, file.size - SCAN_BYTES));
  const test = async (part: Blob) => /\/Encrypt\b/.test(latin1(new Uint8Array(await part.arrayBuffer())));
  return (await test(tail)) || (file.size > SCAN_BYTES && (await test(head)));
}

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

type Message = WorkerRequest extends infer R ? (R extends { progressPort: MessagePort } ? Omit<R, 'progressPort'> : never) : never;

/** One qpdf job in the PDF worker; resolves with the bytes or rejects with a message for the visitor. */
async function runQpdf(message: Message, transfer: ArrayBuffer[]): Promise<ArrayBuffer> {
  if (!workerPool) throw new Error('This page cannot work with locked PDFs here.');
  const { port1, port2 } = new MessageChannel();
  try {
    const response = await workerPool.submit({
      module: 'pdf',
      message: { ...message, progressPort: port2 } as WorkerRequest,
      transfer: [...transfer, port2],
    });
    if (response.status === 'error') throw new Error(response.message);
    if (response.status !== 'success') throw new Error('The PDF could not be unlocked.');
    return response.result;
  } finally {
    port1.close();
  }
}

/** The outcome of opening one encrypted file. */
export type UnlockResult =
  | { status: 'unlocked'; file: File }
  | { status: 'wrong-password' }
  | { status: 'failed'; message: string };

/**
 * Open an encrypted PDF with `password` (empty for a file with restrictions
 * only). On success the returned file is an ordinary PDF with the same name,
 * remembered with how it was locked so the result can be locked again.
 */
export async function unlockPdf(file: File, password: string): Promise<UnlockResult> {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = await runQpdf({ op: 'decrypt', buffer, password }, [buffer]);
    const unlocked = new File([bytes], file.name, { type: PDF_TYPE, lastModified: file.lastModified });
    rememberUnlockedInput(unlocked, { original: file, password, name: file.name });
    return { status: 'unlocked', file: unlocked };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === WRONG_PASSWORD_MESSAGE) return { status: 'wrong-password' };
    return { status: 'failed', message };
  }
}

/** What happened to one added file. */
export type ScreenedFile =
  /** Hand it to the tool as it is (not a PDF, not locked, or locked in a way that is left to the tool to report). */
  | { status: 'plain'; file: File }
  /** It was locked and opened without asking: the tool gets the unlocked copy. */
  | { status: 'unlocked'; file: File }
  /** It needs the visitor's password. */
  | { status: 'needs-password'; file: File };

/**
 * Look at one added file: a PDF that carries encryption is opened with an empty
 * password first (a file with restrictions only opens that way); anything that
 * does not open is asked about.
 */
export async function screenPdfFile(file: File): Promise<ScreenedFile> {
  if (!isPdfFile(file)) return { status: 'plain', file };
  try {
    if (!(await looksEncrypted(file))) return { status: 'plain', file };
    const head = readEncryptionInfo(new Uint8Array(await file.arrayBuffer()));
    if (!head.encrypted) return { status: 'plain', file };
  } catch {
    return { status: 'plain', file };
  }
  const opened = await unlockPdf(file, '');
  if (opened.status === 'unlocked') return { status: 'unlocked', file: opened.file };
  if (opened.status === 'wrong-password') return { status: 'needs-password', file };
  return { status: 'plain', file };
}

/**
 * Lock a result again like the file it was made from. Returns `output`
 * itself when `source` was never locked, so a tool can call this on every
 * result. The returned file is remembered as locked, so previews open it.
 */
export async function relockOutput<T extends Blob>(source: Blob | null | undefined, output: T): Promise<T> {
  const lock = lockOfInput(source);
  return lock ? relockWith(lock, output) : output;
}

async function relockWith<T extends Blob>(
  lock: InputLock,
  output: T,
  detail: { from?: string; others?: boolean } = {},
): Promise<T> {
  const buffer = await output.arrayBuffer();
  const original = await lock.original.arrayBuffer();
  const bytes = await runQpdf({ op: 'relock', buffer, original, password: lock.password }, [buffer, original]);
  const locked = output instanceof File ? new File([bytes], output.name, { type: PDF_TYPE }) : new Blob([bytes], { type: PDF_TYPE });
  rememberLockedOutput(locked, lock.password, detail);
  return locked as unknown as T;
}


/**
 * Merge PDF holds its files as they were added, locked or not, with the
 * password each was opened with. A merged file made from locked ones is locked
 * like the first locked file in the merge; with no locked file it is returned
 * as it is.
 */
export async function relockMerged<T extends Blob>(
  inputs: { file: File; password: string }[],
  output: T,
): Promise<T> {
  const locked: { file: File; password: string }[] = [];
  for (const input of inputs) {
    try {
      if (!(await looksEncrypted(input.file))) continue;
      if (!readEncryptionInfo(new Uint8Array(await input.file.arrayBuffer())).encrypted) continue;
    } catch {
      continue;
    }
    locked.push(input);
  }
  if (locked.length === 0) return output;
  const { file, password } = locked[0];
  // The result says whose lock it copied, and that the others' were not used.
  return relockWith(
    { original: file, password, name: file.name },
    output,
    { from: file.name, others: locked.length > 1 },
  );
}
