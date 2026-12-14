import { useCallback, useEffect, useRef, useState } from 'react';
import { isPdfFile, screenPdfFile, unlockPdf } from '@/lib/pdf/locked-pdf';

/** What the password prompt needs. */
export interface LockedIntake {
  /** Pass the files a visitor added; `onFiles` is called with them once none is waiting for a password. */
  screen: (files: File[]) => void;
  /** The file waiting for its password, or null. */
  waiting: { file: File; error: string | null; busy: boolean; attempt: number } | null;
  /** Try a password. Resolves once the answer is known. */
  submit: (password: string) => Promise<void>;
  /** Give up on the waiting file. */
  cancel: () => void;
}

export const WRONG_PASSWORD_RETRY = 'That password does not open this file. Check it and try again.';
const UNLOCK_FAILED = 'This PDF could not be unlocked. It may be damaged, or use a kind of encryption this tool cannot open.';

interface Pending {
  file: File;
  done: File[];
  rest: File[];
}

/**
 * Locked PDFs, asked about where they are added. A PDF that opens without a
 * password (restrictions only) is unlocked straight away; one that needs a
 * password stops here until the visitor types it. `onFiles` then receives
 * ordinary, unlocked files, remembered with how they were locked so the tool's
 * result can be locked again (`relockOutput`).
 *
 * With `enabled` false, or when no added file is a PDF, `onFiles` is called at
 * once with the files untouched. The password is only ever passed to
 * `unlockPdf`: it is not kept in state here.
 */
export function useLockedIntake(options: { enabled: boolean; onFiles: (files: File[]) => void }): LockedIntake {
  const { enabled } = options;
  const onFilesRef = useRef(options.onFiles);
  onFilesRef.current = options.onFiles;
  const [pending, setPending] = useState<Pending | null>(null);
  const [state, setState] = useState<{ error: string | null; busy: boolean; attempt: number }>({
    error: null,
    busy: false,
    attempt: 0,
  });
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Screen `rest` after `done`; stop at the first file that needs a password. */
  const proceed = useCallback(async (done: File[], rest: File[], mine: number) => {
    const out = [...done];
    for (let i = 0; i < rest.length; i++) {
      const screened = await screenPdfFile(rest[i]);
      if (generation.current !== mine || !mounted.current) return;
      if (screened.status === 'needs-password') {
        setState((s) => ({ error: null, busy: false, attempt: s.attempt + 1 }));
        setPending({ file: screened.file, done: out, rest: rest.slice(i + 1) });
        return;
      }
      out.push(screened.file);
    }
    setPending(null);
    onFilesRef.current(out);
  }, []);

  const screen = useCallback(
    (files: File[]) => {
      if (!enabled || !files.some(isPdfFile)) {
        onFilesRef.current(files);
        return;
      }
      const mine = ++generation.current;
      setPending(null);
      void proceed([], files, mine);
    },
    [enabled, proceed],
  );

  const submit = useCallback(
    async (password: string) => {
      if (!pending || state.busy || !password) return;
      const mine = generation.current;
      setState((s) => ({ ...s, busy: true, error: null }));
      const result = await unlockPdf(pending.file, password);
      if (generation.current !== mine || !mounted.current) return;
      if (result.status === 'unlocked') {
        setState((s) => ({ ...s, busy: false }));
        await proceed([...pending.done, result.file], pending.rest, mine);
        return;
      }
      setState((s) => ({
        busy: false,
        attempt: s.attempt + 1,
        error: result.status === 'wrong-password' ? WRONG_PASSWORD_RETRY : UNLOCK_FAILED,
      }));
    },
    [pending, state.busy, proceed],
  );

  const cancel = useCallback(() => {
    generation.current++;
    setPending(null);
    setState({ error: null, busy: false, attempt: 0 });
  }, []);

  return {
    screen,
    waiting: pending ? { file: pending.file, error: state.error, busy: state.busy, attempt: state.attempt } : null,
    submit,
    cancel,
  };
}
