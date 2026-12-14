/**
 * What the page remembers about locked PDFs, in memory only.
 *
 * A locked PDF a visitor adds to a tool is unlocked in memory so the tool can
 * work on it (see `locked-pdf.ts`). Two things are remembered, keyed by the
 * file objects themselves so they vanish with them:
 *
 *   • for the unlocked file the tool holds: the encrypted original and the
 *     password that opened it, which is how the result is locked again;
 *   • for a result that has been locked again: the password that opens it, so
 *     the preview opens it without asking.
 *
 * Passwords live here and nowhere else: never logged, never written to storage,
 * never carried by "Continue with this file" (which carries the file only).
 */

export interface InputLock {
  /** The encrypted file as it was added. Its encryption is copied onto the result. */
  original: Blob;
  /** Whatever password opened it. Empty for a file that carries restrictions but no open password. */
  password: string;
  /** The name it was added under. */
  name: string;
}

const inputLocks = new WeakMap<object, InputLock>();
const lockedOutputs = new WeakMap<object, { password: string }>();

export function rememberUnlockedInput(unlocked: Blob, lock: InputLock): void {
  inputLocks.set(unlocked, lock);
}

/** How the file a tool holds was locked, or undefined when it was never locked. */
export function lockOfInput(file: object | null | undefined): InputLock | undefined {
  return file ? inputLocks.get(file) : undefined;
}

export function rememberLockedOutput(output: Blob, password: string): void {
  lockedOutputs.set(output, { password });
}

/** The password that opens a result this page locked again; undefined for any other file. */
export function passwordOfLockedOutput(file: object | null | undefined): string | undefined {
  return file ? lockedOutputs.get(file)?.password : undefined;
}

/** True for a result this page locked again. */
export function isLockedOutput(file: object | null | undefined): boolean {
  return !!file && lockedOutputs.has(file);
}

/** True when the locked original had an open password (not just restrictions). */
export function hasOpenPassword(file: object | null | undefined): boolean {
  return !!file && (lockedOutputs.get(file)?.password ?? '') !== '';
}

/* ── What the page says ───────────────────────────────────────────────────── */

/** Under a result that is locked again with an open password. */
export const LOCKED_RESULT_NOTE =
  'Still locked with the same password. To remove the password for good, use Unlock PDF.';
/** Under a result whose original had restrictions but no open password. */
export const RESTRICTED_RESULT_NOTE =
  'The same restrictions are still on this file. To remove them for good, use Unlock PDF.';
/** Under images made from a locked PDF. */
export const UNLOCKED_IMAGES_NOTE =
  'The PDF was password-protected. The images are not: they open without a password.';

/** The note for a result locked again, by what its original had. */
export function lockedResultNote(file: object | null | undefined): string | null {
  if (!isLockedOutput(file)) return null;
  return hasOpenPassword(file) ? LOCKED_RESULT_NOTE : RESTRICTED_RESULT_NOTE;
}

/** Said while asking for a password. */
export const PASSWORD_PROMPT_TEXT =
  'This PDF is locked. Enter the password that opens it. It is used here only, to open the file; the result is locked again with the same password.';
