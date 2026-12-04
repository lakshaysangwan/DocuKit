import { useCallback, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import ActionBar from '@/components/islands/workspace/ActionBar';
import TextToolFrame from '@/components/islands/workspace/TextToolFrame';
import { type PromptTone } from '@/components/islands/workspace/StepPrompt';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import {
  DEFAULT_TTL,
  NOTE_MAX_CHARS,
  UUID,
  VIEW_ONCE_API,
  VIEW_ONCE_TTLS,
  PASSWORD_ROUNDS,
  sealNote,
  shareLink,
  ttlLabel,
} from '@/lib/view-once';
import { passwordStrength } from '@/lib/lock-image';
import { formatBytes } from '@/lib/utils';
import { choice, expiryText, useOnline, STRENGTH_COLOUR } from './shared';
import { ReportAbuseLine } from './ReportAbuseLine';

/**
 * One-Time Note: the text sibling of View-Once Image.
 *
 * The note is encrypted in this browser under a new random key (the same scheme
 * as the image tool, src/lib/view-once.ts, with the type `text/plain` inside the
 * ciphertext), only the ciphertext is uploaded to the same /api/view-once, and
 * the key goes in the link after the `#`. An optional password is mixed into the
 * key and never sent anywhere. The action slot holds "Create note link", then
 * "Copy link". The recipient opens /note/<id>#… (ViewOnceRecipient).
 *
 * Not in the file workspace (tests/e2e/workspace/migrated.ts): that frame is
 * built around a file and a document to look at, and a note has neither. It sits
 * in TextToolFrame instead, held to tests/e2e/workspace/text-contract.spec.ts,
 * and keeps what the workspace rules are about: one filled button in one action
 * slot (ActionBar), a prompt at every step, and a stated reason on every
 * disabled action.
 */

interface Result {
  link: string;
  withPassword: boolean;
  expiresAt: number;
  ttl: number;
  uploaded: number;
}

/** Task pages open the same tool with a preset. */
interface Props {
  initialTtl?: number;
  /** Lead with the password step. */
  askPassword?: boolean;
}

const ROUNDS = PASSWORD_ROUNDS.toLocaleString('en-US');
const LIMIT = NOTE_MAX_CHARS.toLocaleString('en-US');

export default function OneTimeNoteTool({ initialTtl = DEFAULT_TTL, askPassword = false }: Props = {}) {
  const online = useOnline();
  const [text, setText] = useState('');
  const [ttl, setTtl] = useState<number>(initialTtl);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<'encrypting' | 'uploading'>('encrypting');
  const [progress, setProgress] = useState(0);
  const [copyFailed, setCopyFailed] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const run = useToolRun<Result>();
  const { invalidate } = run;

  const running = run.phase === 'running';
  const done = run.phase === 'done' && !!run.result;
  const result = run.result;
  // Characters as people count them; a few emoji or accents are fine, 4 bytes each at most.
  const length = text.length;
  const empty = text.trim().length === 0;
  const tooLong = length > NOTE_MAX_CHARS;

  const create = useCallback(() => {
    if (empty || tooLong) return;
    const note = text;
    const seconds = ttl;
    const secret = password;
    setCopyFailed(false);
    void run.start(async () => {
      setStep('encrypting');
      setProgress(10);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const sealed = await sealNote(note, secret || undefined);
      setStep('uploading');
      setProgress(50);
      let res: Response;
      try {
        res = await fetch(VIEW_ONCE_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-TTL': String(seconds) },
          body: sealed.cipher as BufferSource,
        });
      } catch {
        throw new Error('Could not reach docukit.uk to store the encrypted note. Check the connection and try again.');
      }
      if (!res.ok) {
        throw new Error(
          res.status === 413
            ? 'The server refused the note as too large.'
            : `The server did not store the encrypted note (error ${res.status}). Try again later.`,
        );
      }
      const body = (await res.json().catch(() => null)) as { id?: unknown; expiresIn?: unknown } | null;
      const id = typeof body?.id === 'string' ? body.id : '';
      if (!UUID.test(id)) throw new Error('The server gave an answer this page does not understand. Try again later.');
      const expiresIn = typeof body?.expiresIn === 'number' ? body.expiresIn : seconds;
      setProgress(100);
      return {
        link: shareLink(window.location.origin, id, sealed.fragment, 'note'),
        withPassword: !!secret,
        expiresAt: Date.now() + expiresIn * 1000,
        ttl: expiresIn,
        uploaded: sealed.cipher.length,
      };
    });
  }, [empty, tooLong, text, ttl, password, run]);

  const copy = useCallback(async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
      linkRef.current?.focus();
      linkRef.current?.select();
      throw new Error('copy refused');
    }
  }, [result]);

  const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';
  const note = 'text-xs leading-5 text-[var(--color-text-secondary)]';
  const list = 'flex list-disc flex-col gap-1.5 pl-4 text-xs leading-5 text-[var(--color-text-secondary)]';
  const strength = passwordStrength(password);

  let prompt: string;
  let tone: PromptTone = 'info';
  if (!online) {
    prompt = 'You are offline. One-Time Note needs a connection to store the encrypted note: reconnect, then create the link.';
    tone = 'error';
  } else if (tooLong) {
    const over = length - NOTE_MAX_CHARS;
    prompt = `The note is ${over.toLocaleString('en-US')} character${over === 1 ? '' : 's'} over the ${LIMIT} limit: shorten it.`;
    tone = 'error';
  } else if (running) prompt = step === 'uploading' ? 'Uploading the encrypted note…' : 'Encrypting your note…';
  else if (run.phase === 'error') {
    prompt = 'The link could not be made. Try again.';
    tone = 'error';
  } else if (done) {
    prompt = 'Copy the link and send it to one person. It opens once.';
    tone = 'success';
  } else if (empty) prompt = 'Write or paste your note, then press Create note link.';
  else if (askPassword) prompt = 'Choose a password below, and when the link expires, then press Create note link.';
  else prompt = 'Choose when the link expires, optionally add a password, then press Create note link.';

  const disabledReason = !online
    ? 'You are offline: One-Time Note needs a connection'
    : empty
      ? 'Write a note first'
      : tooLong
        ? `The note is over the ${LIMIT}-character limit`
        : null;

  const bytes = new TextEncoder().encode(text).length;

  return (
    <>
    <TextToolFrame
      testId="note-tool"
      label="One-Time Note"
      prompt={prompt}
      promptTone={tone}
      busy={running}
      banner={
        !online && (
          <p
            role="alert"
            data-testid="view-once-offline"
            className="rounded-lg border border-[var(--color-error)]/40 px-3 py-2 text-sm font-medium text-[var(--color-error)]"
          >
            You are offline. One-Time Note needs a connection to store the encrypted note, so it cannot make a link right
            now. Your other Docukit tools keep working offline.
          </p>
        )
      }
      input={
        <section className="flex flex-col gap-2" aria-labelledby="note-text-heading">
          <h2 id="note-text-heading" className={heading}>
            Your note
          </h2>
          <label htmlFor="note-input" className="sr-only">
            The note to share
          </label>
          <textarea
            id="note-input"
            data-testid="note-input"
            value={text}
            onChange={(e) => {
              invalidate();
              setText(e.target.value);
            }}
            rows={8}
            spellCheck={false}
            autoComplete="off"
            placeholder="A password, a message, an address…"
            aria-describedby="note-count"
            className="w-full resize-y rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)]"
          />
          <p
            id="note-count"
            data-testid="note-count"
            className={`text-xs ${tooLong ? 'font-medium text-[var(--color-error)]' : 'text-[var(--color-text-secondary)]'}`}
          >
            {length.toLocaleString('en-US')} of {LIMIT} characters
          </p>
        </section>
      }
      controls={
        <>
          <section className="flex flex-col gap-2" aria-labelledby="note-ttl-heading">
            <h2 id="note-ttl-heading" className={heading}>
              Link expires after
            </h2>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="note-ttl-heading">
              {VIEW_ONCE_TTLS.map((t) => (
                <button
                  key={t.seconds}
                  type="button"
                  aria-pressed={ttl === t.seconds}
                  data-testid={`ttl-${t.seconds}`}
                  onClick={() => {
                    invalidate();
                    setTtl(t.seconds);
                  }}
                  className={choice(ttl === t.seconds)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className={note}>If nobody opens the link by then, the encrypted note is deleted from the server.</p>
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="note-password-heading">
            <h2 id="note-password-heading" className={heading}>
              Password (optional)
            </h2>
            <label htmlFor="note-password" className="sr-only">
              Password for the link
            </label>
            <input
              id="note-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                invalidate();
                setPassword(e.target.value);
              }}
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
                onChange={(e) => setShowPassword(e.target.checked)}
                data-testid="show-password"
                className="size-4 accent-[var(--color-primary)]"
              />
              Show password
            </label>
            <ul data-testid="password-explainer" className={list}>
              <li>
                With a password, the link alone cannot open the note: the key is made from the link and the password
                together (PBKDF2-SHA-256, {ROUNDS} rounds). The password is never sent to the server and is not in the
                link.
              </li>
              <li>
                Send the password a different way from the link, such as a call or another app. If it is lost, nobody
                can open the note.
              </li>
              <li>
                The recipient&apos;s page checks the password before it asks the server for anything, so a typo does not
                use up the view. That check is stored in the link, so whoever has the link can try passwords against it
                without using the view: choose a long password.
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="note-sent-heading">
            <h2 id="note-sent-heading" className={heading}>
              What leaves your browser
            </h2>
            <ul data-testid="upload-explainer" className={list}>
              <li>Your note is encrypted here, with a new random key (AES-256-GCM), before anything is sent.</li>
              <li>
                Sent to docukit.uk: the encrypted note (about {formatBytes(bytes + 34)}) and the expiry you chose. As
                with any website, the server also sees your connection&apos;s IP address.
              </li>
              <li>
                Not sent: the key, the note itself{password ? ', the password' : ''}. The key is put in the link after
                the #, a part browsers never send to a server.
              </li>
              <li>The first time the link is opened, the encrypted note is handed over and deleted from the server.</li>
            </ul>
          </section>
        </>
      }
      result={
        done && result ? (
          <>
            <h2 className={heading}>
              <label htmlFor="note-link">Your note link</label>
            </h2>
            <input
              ref={linkRef}
              id="note-link"
              readOnly
              value={result.link}
              data-testid="share-link"
              onFocus={(e) => e.target.select()}
              className="h-11 w-full min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-mono text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)]"
            />
            <p data-testid="sender-tip" className="text-sm font-medium text-[var(--color-text-primary)]">
              Tell them: it opens once, so don&rsquo;t open it yourself to test.
            </p>
            {copyFailed && (
              <p data-testid="copy-failed" role="alert" className="text-xs font-medium text-[var(--color-error)]">
                This browser did not allow copying. The link is selected above: copy it with Ctrl+C (⌘C on a Mac), or
                press and hold it on a phone.
              </p>
            )}
            <ul data-testid="link-facts" className="flex list-disc flex-col gap-1.5 pl-4 text-sm text-[var(--color-text-secondary)]">
              <li data-testid="fact-once">
                Opens once. The first time it is opened, the server hands over the encrypted note and deletes it; after
                that the link only says the note is gone.
              </li>
              <li data-testid="fact-expiry">
                If nobody opens it, it is deleted after {ttlLabel(result.ttl)} ({expiryText(result.expiresAt)}).
              </li>
              <li data-testid="fact-copy">
                The key is the part after the #: anyone who has the whole link can open the note, so send it only to the
                person it is for. They can still copy the text or take a screenshot.
              </li>
              {result.withPassword && (
                <li data-testid="fact-password">
                  Password-protected: the recipient needs the password as well as the link, and you must send it
                  separately. It is not stored anywhere, so if it is lost the note cannot be opened. A wrong password
                  does not use up the view: it is checked in the recipient&apos;s browser before anything is fetched.
                </li>
              )}
              <li>This is the only time the link is shown. Copy it before you leave this page.</li>
              <li data-testid="fact-uploaded">
                Uploaded: {formatBytes(result.uploaded)} of encrypted data and the expiry. Not uploaded: the key, the
                note{result.withPassword ? ', the password' : ''}.
              </li>
            </ul>
          </>
        ) : null
      }
      action={
        <ActionBar
          phase={run.phase}
          label="Create note link"
          runningLabel={step === 'uploading' ? 'Uploading…' : 'Encrypting…'}
          onRun={create}
          disabledReason={disabledReason}
          hint={`Encrypts the note here, uploads only the encrypted bytes, and gives you a link that opens once within ${ttlLabel(ttl)}. The encrypted copy is stored until the link is opened or expires.`}
          progress={progress}
          progressLabel={step === 'uploading' ? 'Uploading the encrypted note' : 'Encrypting'}
          // No Cancel: once the upload has started the note is stored, and a
          // cancelled run would leave it there with no link to it.
          download={
            result
              ? {
                  label: 'Copy link',
                  onDownload: copy,
                  ariaLabel: 'Copy the note link',
                  busyLabel: 'Copying…',
                  doneLabel: 'Link copied',
                  icon: <Link2 className="size-4" aria-hidden="true" />,
                }
              : undefined
          }
          summary={result ? `Link ready · opens once · expires in ${ttlLabel(result.ttl)}` : undefined}
          onEditAgain={invalidate}
          editAgainLabel="Make another link"
          error={run.error}
        />
      }
    />
    <ReportAbuseLine className="mt-4" />
    </>
  );
}
