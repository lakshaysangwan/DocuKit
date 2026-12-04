import { PASSWORD_ROUNDS, VIEW_ONCE_TTLS } from '@/lib/view-once';
import { passwordStrength } from '@/lib/lock-image';
import { choice, STRENGTH_COLOUR } from './shared';

/**
 * The expiry and password sections of the View-Once option panel, shared by the
 * single-image flow and the several-files flow. `noun` is how the thing is
 * called in the sentences: "image" or "files".
 */

const ROUNDS = PASSWORD_ROUNDS.toLocaleString('en-US');
export const HEADING = 'text-sm font-semibold text-[var(--color-text-primary)]';
export const NOTE = 'text-xs leading-5 text-[var(--color-text-secondary)]';

export function TtlSection({
  ttl,
  onTtl,
  noun,
}: {
  ttl: number;
  onTtl: (seconds: number) => void;
  noun: 'image' | 'files';
}) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="vo-ttl-heading">
      <h3 id="vo-ttl-heading" className={HEADING}>
        Link expires after
      </h3>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="vo-ttl-heading">
        {VIEW_ONCE_TTLS.map((t) => (
          <button
            key={t.seconds}
            type="button"
            aria-pressed={ttl === t.seconds}
            data-testid={`ttl-${t.seconds}`}
            onClick={() => onTtl(t.seconds)}
            className={choice(ttl === t.seconds)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className={NOTE}>
        If nobody opens the link by then, the encrypted {noun === 'image' ? 'image' : 'copy of the files'} is deleted from
        the server.
      </p>
    </section>
  );
}

export function PasswordSection({
  password,
  onPassword,
  showPassword,
  onShowPassword,
  noun,
}: {
  password: string;
  onPassword: (value: string) => void;
  showPassword: boolean;
  onShowPassword: (on: boolean) => void;
  noun: 'image' | 'files';
}) {
  const strength = passwordStrength(password);
  const them = noun === 'image' ? 'the image' : 'the files';
  return (
    <section className="flex flex-col gap-2" aria-labelledby="vo-password-heading">
      <h3 id="vo-password-heading" className={HEADING}>
        Password (optional)
      </h3>
      <label htmlFor="view-once-password" className="sr-only">
        Password for the link
      </label>
      <input
        id="view-once-password"
        type={showPassword ? 'text' : 'password'}
        value={password}
        onChange={(e) => onPassword(e.target.value)}
        autoComplete="new-password"
        placeholder="Leave empty for a link anyone can open"
        data-testid="password"
        className="h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)]"
      />
      {password && (
        <div className="flex items-center gap-2" data-testid="password-strength" data-score={strength.score}>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]" aria-hidden="true">
            <div
              className="h-full rounded-full"
              style={{ width: `${((strength.score + 1) / 5) * 100}%`, backgroundColor: STRENGTH_COLOUR[strength.score] }}
            />
          </div>
          <span className="shrink-0 text-xs font-medium text-[var(--color-text-secondary)]">{strength.label}</span>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-[var(--color-text-primary)]">
        <input
          type="checkbox"
          checked={showPassword}
          onChange={(e) => onShowPassword(e.target.checked)}
          data-testid="show-password"
          className="size-4 accent-[var(--color-primary)]"
        />
        Show password
      </label>
      <ul data-testid="password-explainer" className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-5 text-[var(--color-text-secondary)]">
        <li>
          With a password, the link alone cannot open {them}: the key is made from the link and the password
          together (PBKDF2-SHA-256, {ROUNDS} rounds). The password is never sent to the server and is not in the link.
        </li>
        <li>
          Send the password a different way from the link, such as a call or another app. If it is lost, nobody can
          open {them}.
        </li>
        <li>
          The recipient&apos;s page checks the password before it asks the server for anything, so a typo does not use
          up the view. That check is stored in the link, so whoever has the link can try passwords against it without
          using the view: choose a long password.
        </li>
      </ul>
    </section>
  );
}
