import { useEffect, useId, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import type { LockedIntake } from '@/hooks/use-locked-intake';
import { PASSWORD_PROMPT_TEXT } from '@/lib/pdf/lock-registry';
import { cn } from '@/lib/utils';

/**
 * The password question for a locked PDF, asked in the tool itself.
 *
 * Shown by the dropzone and the file bar while a file waits for its password.
 * The password is typed into an uncontrolled-looking field that is emptied
 * after every try: it is never shown back, in a message or anywhere else.
 * Test ids: `locked-pdf-prompt`, `locked-pdf-password`, `locked-pdf-open`,
 * `locked-pdf-cancel`, `locked-pdf-error`.
 */
export default function PdfPasswordPrompt({ intake }: { intake: LockedIntake }) {
  const waiting = intake.waiting;
  if (!waiting) return null;
  // A new question, or a wrong answer, remounts the form: an empty field with focus in it. (Clearing it from an
  // effect instead could run after the visitor had already typed, and wipe what they typed.)
  return <PasswordForm key={`${waiting.file.name}:${waiting.attempt}`} intake={intake} waiting={waiting} />;
}

function PasswordForm({
  intake,
  waiting,
}: {
  intake: LockedIntake;
  waiting: NonNullable<LockedIntake['waiting']>;
}) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');

  // Focus the empty field when the form appears (it is remounted for each question and each wrong answer).
  useEffect(() => {
    input.current?.focus();
  }, []);

  const { file, error, busy } = waiting;

  return (
    <form
      data-testid="locked-pdf-prompt"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed && !busy) void intake.submit(typed);
      }}
      className="flex flex-col gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--color-text-primary)]">
        <Lock className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{file.name} is locked</span>
      </p>
      <p id={`${uid}-help`} className="text-sm text-[var(--color-text-secondary)]">
        {PASSWORD_PROMPT_TEXT}
      </p>
      <label htmlFor={`${uid}-pw`} className="text-xs font-medium text-[var(--color-text-primary)]">
        Password to open it
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          id={`${uid}-pw`}
          type="password"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-help ${uid}-err` : `${uid}-help`}
          data-testid="locked-pdf-password"
          className={cn(
            'h-10 min-w-0 flex-1 rounded-lg border bg-[var(--color-background)] px-3 text-sm outline-none focus:border-[var(--color-primary)]',
            error ? 'border-[var(--color-error)]' : 'border-[var(--color-border)]',
          )}
        />
        <button
          type="submit"
          disabled={busy || !typed}
          data-testid="locked-pdf-open"
          className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-4 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Opening…' : 'Open PDF'}
        </button>
        <button
          type="button"
          onClick={intake.cancel}
          disabled={busy}
          data-testid="locked-pdf-cancel"
          className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg px-3 text-sm font-medium text-[var(--color-text-secondary)] underline-offset-2 hover:underline disabled:opacity-50"
        >
          Choose another file
        </button>
      </div>
      {error && (
        <p id={`${uid}-err`} role="alert" data-testid="locked-pdf-error" className="text-xs text-[var(--color-error)]">
          {error}
        </p>
      )}
    </form>
  );
}
