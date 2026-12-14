import { describe, expect, it } from 'vitest';
import {
  LOCKED_RESULT_NOTE,
  RESTRICTED_RESULT_NOTE,
  hasOpenPassword,
  isLockedOutput,
  lockOfInput,
  lockedResultNote,
  passwordOfLockedOutput,
  rememberLockedOutput,
  rememberUnlockedInput,
} from './lock-registry';

const blob = () => new Blob(['x'], { type: 'application/pdf' });

describe('lock registry', () => {
  it('remembers how an unlocked file was locked, by the file itself', () => {
    const unlocked = blob();
    const original = blob();
    rememberUnlockedInput(unlocked, { original, password: 'pw', name: 'a.pdf' });
    expect(lockOfInput(unlocked)).toEqual({ original, password: 'pw', name: 'a.pdf' });
    expect(lockOfInput(blob())).toBeUndefined();
    expect(lockOfInput(null)).toBeUndefined();
  });

  it('knows a result that was locked again, and the password that opens it', () => {
    const out = blob();
    expect(isLockedOutput(out)).toBe(false);
    expect(passwordOfLockedOutput(out)).toBeUndefined();
    rememberLockedOutput(out, 'secret');
    expect(isLockedOutput(out)).toBe(true);
    expect(passwordOfLockedOutput(out)).toBe('secret');
    // An ArrayBuffer (a preview opened from bytes) is never a locked result.
    expect(passwordOfLockedOutput(new ArrayBuffer(4))).toBeUndefined();
  });

  it('says "same password" for a file that opens with one, and "same restrictions" for restrictions only', () => {
    const withPassword = blob();
    rememberLockedOutput(withPassword, 'pw');
    expect(hasOpenPassword(withPassword)).toBe(true);
    expect(lockedResultNote(withPassword)).toBe(LOCKED_RESULT_NOTE);
    expect(LOCKED_RESULT_NOTE).toBe('Still locked with the same password. To remove the password for good, use Unlock PDF.');

    const restrictionsOnly = blob();
    rememberLockedOutput(restrictionsOnly, '');
    expect(hasOpenPassword(restrictionsOnly)).toBe(false);
    expect(lockedResultNote(restrictionsOnly)).toBe(RESTRICTED_RESULT_NOTE);
  });

  it('names the file whose lock a merge copied, and that the others were not used', () => {
    const one = blob();
    rememberLockedOutput(one, 'pw', { from: 'report.pdf', others: false });
    expect(lockedResultNote(one)).toBe('Locked with the same password as "report.pdf". To remove the password for good, use Unlock PDF.');
    const many = blob();
    rememberLockedOutput(many, 'pw', { from: 'report.pdf', others: true });
    expect(lockedResultNote(many)).toBe(
      `Locked with the same password as "report.pdf". Other files' passwords are not used. To remove the password for good, use Unlock PDF.`,
    );
    expect(lockedResultNote(many)).not.toContain('pw');
  });

  it('has no note for a file that was never locked again', () => {
    expect(lockedResultNote(blob())).toBeNull();
    expect(lockedResultNote(undefined)).toBeNull();
  });

  it('never puts a password into any message', () => {
    const out = blob();
    rememberLockedOutput(out, 'hunter2-password');
    expect(lockedResultNote(out)).not.toContain('hunter2');
  });
});
