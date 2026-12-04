import { useEffect, useRef, useState } from 'react';
import {
  VIEW_ONCE_API,
  PDF_TYPE,
  VIEW_ONCE_TYPES,
  decryptContent,
  isNoteType,
  noteText,
  parseLink,
  safeImageType,
  unlockLink,
  type ParsedLink,
} from '@/lib/view-once';
import { formatBytes } from '@/lib/utils';
import { ReportAbuseLine } from './ReportAbuseLine';

/**
 * The page a view-once link opens (/view/<id>#<key>.<iv>).
 *
 * Nothing is fetched until the recipient presses "Open image": the first fetch
 * deletes the image from the server, so a link preview, a prefetch or an
 * accidental reload must not use it up. The image is then decrypted here with
 * the key from the link (which never leaves this page) and shown.
 *
 * A link made with a password also asks for it here. The password is checked
 * on this page, against a value held in the link, before anything is fetched,
 * so a wrong password never uses up the view (src/lib/view-once.ts).
 *
 * A link can be made by anyone with any bytes in it, so the decrypted type is
 * trusted only if it is one of the plain image types or `text/plain`; anything
 * else is refused rather than handed to the browser. Text is put on the page
 * as a React text child of a <pre> (a text node, never HTML), so a note that
 * looks like markup or script is only shown as characters.
 *
 * The same page serves /view/ (an image) and /note/ (a One-Time Note): `kind`
 * only changes the words before the link is opened, because the server cannot
 * say what a link holds. Either kind shows whatever the link really holds.
 *
 * A link can also hold several files (a container, see src/lib/view-once.ts):
 * images and PDFs. Images are shown in a simple gallery. A PDF is not rendered
 * on the page: it is listed with its name and size and offered as a Save
 * button (the same "save it or screenshot it" the images allow). Names come
 * from the encrypted payload, are shown as text, and are cleaned before they
 * become a download name. Each item has its own Save link.
 *
 * Test ids: `view-once-ready`, `view-once-open`, `view-once-image`,
 * `view-once-save`, `view-once-error`, `view-once-password`, and for a
 * note `note-text` and `note-copy`.
 */

export type RecipientKind = 'image' | 'note';

const WORDS = {
  image: { thing: 'image', open: 'Open image', make: '/view-once-image/', makeLabel: 'Make a view-once link' },
  note: { thing: 'note', open: 'Show note', make: '/one-time-note/', makeLabel: 'Write a one-time note' },
} as const;

type State =
  | { kind: 'start' }
  | { kind: 'ready'; link: ParsedLink; problem?: string }
  | { kind: 'opening'; withPassword: boolean }
  | { kind: 'shown'; url: string; name: string }
  | { kind: 'text'; text: string }
  | { kind: 'files'; files: ShownFile[] }
  | { kind: 'error'; title: string; message: string };

const gone = (thing: string): State => ({
  kind: 'error',
  title: `This ${thing} is no longer available`,
  message: 'It has already been opened, or its link expired before anyone opened it. Ask the sender for a new link.',
});

/** Thrown for a wrong password: nothing has been fetched, so the view is intact. */
class WrongPassword extends Error {}

interface ShownFile {
  url: string;
  /** What the sender called it, for display (text only). */
  label: string;
  /** A safe download name. */
  download: string;
  pdf: boolean;
  size: number;
}

type Opened = { url: string; name: string } | { text: string } | { files: ShownFile[] };

/** A name from inside a payload, reduced to something safe to download as: no path, no odd characters. */
function downloadName(name: string, index: number, ext: string): string {
  const base = name
    .replace(/[/\\]+/g, ' ')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '')
    .replace(/^[. ]+/, '')
    .trim()
    .slice(0, 80);
  if (!base) return `file-${index + 1}.${ext}`;
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

async function fetchAndOpen(link: ParsedLink, password: string, thing: string): Promise<Opened> {
  // Before the server is asked for anything: a wrong password costs nothing.
  const key = await unlockLink(link, password);
  if (!key) throw new WrongPassword();
  let res: Response;
  try {
    res = await fetch(`${VIEW_ONCE_API}/${link.id}`, { cache: 'no-store' });
  } catch {
    const message = navigator.onLine
      ? 'Could not reach docukit.uk. Check the connection and try again.'
      : `You are offline. This ${thing} is fetched from the server when you open the link, so reconnect and try again.`;
    throw Object.assign(new Error(message), { retry: true });
  }
  if (res.status === 404 || res.status === 410) throw Object.assign(new Error('gone'), { gone: true });
  if (!res.ok) throw Object.assign(new Error(`The server could not hand over the ${thing} (error ${res.status}).`), { retry: true });
  const cipher = new Uint8Array(await res.arrayBuffer());

  let opened: Awaited<ReturnType<typeof decryptContent>>;
  try {
    opened = await decryptContent(cipher, link, key);
  } catch {
    throw new Error(
      `The ${thing} could not be decrypted: the link may be incomplete or changed. It has now been deleted from the server, so ask the sender for a new link.`,
    );
  }
  if ('items' in opened) {
    return {
      files: opened.items.map((item, i) => {
        const pdf = item.type === PDF_TYPE;
        const type = pdf ? PDF_TYPE : safeImageType(item.type)!;
        const ext = pdf ? 'pdf' : VIEW_ONCE_TYPES[type];
        return {
          url: URL.createObjectURL(new Blob([item.bytes as BlobPart], { type })),
          label: item.name.slice(0, 120) || `File ${i + 1}`,
          download: downloadName(item.name, i, ext),
          pdf,
          size: item.bytes.length,
        };
      }),
    };
  }
  if (isNoteType(opened.type)) return { text: noteText(opened.image) };
  const type = safeImageType(opened.type);
  if (!type) throw new Error('This link does not hold an image or a note this page can show.');
  const url = URL.createObjectURL(new Blob([opened.image as BlobPart], { type }));
  return { url, name: `image.${VIEW_ONCE_TYPES[type]}` };
}

export default function ViewOnceRecipient({ kind = 'image' }: { kind?: RecipientKind } = {}) {
  const words = WORDS[kind];
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [state, setState] = useState<State>({ kind: 'start' });
  const shownUrl = useRef<string[]>([]);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const link = parseLink(window.location.pathname, window.location.hash);
    if ('error' in link) setState({ kind: 'error', title: 'This link is not complete', message: link.error });
    else setState({ kind: 'ready', link });
    return () => {
      shownUrl.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const open = async (link: ParsedLink) => {
    if (link.password && !password) {
      setState({ kind: 'ready', link, problem: `Type the password the sender gave you, then press ${words.open}.` });
      return;
    }
    setState({ kind: 'opening', withPassword: !!link.password });
    try {
      const shown = await fetchAndOpen(link, password, words.thing);
      if ('text' in shown) setState({ kind: 'text', text: shown.text });
      else if ('files' in shown) {
        shownUrl.current = shown.files.map((f) => f.url);
        setState({ kind: 'files', files: shown.files });
      } else {
        shownUrl.current = [shown.url];
        setState({ kind: 'shown', ...shown });
      }
    } catch (err) {
      const e = err as Error & { gone?: boolean; retry?: boolean };
      if (e instanceof WrongPassword)
        setState({
          kind: 'ready',
          link,
          problem: `That password is not right. The ${words.thing} has not been opened and is still waiting, so you can try again.`,
        });
      else if (e.gone) setState(gone(words.thing));
      else if (e.retry) setState({ kind: 'ready', link, problem: e.message });
      else setState({ kind: 'error', title: `The ${words.thing} could not be shown`, message: e.message });
    }
  };

  if (state.kind === 'start' || state.kind === 'opening') {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center" role="status">
        <svg className="h-10 w-10 animate-spin text-[var(--color-primary)]" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        <p className="text-sm text-[var(--color-text-secondary)]">
          {state.kind === 'opening'
            ? state.withPassword
              ? `Checking the password, then fetching and decrypting the ${words.thing}…`
              : `Fetching and decrypting the ${words.thing}…`
            : 'Reading the link…'}
        </p>
      </div>
    );
  }

  if (state.kind === 'ready') {
    return (
      <div className="flex flex-col items-center gap-5 py-12 text-center" data-testid="view-once-ready">
        <div className="max-w-md">
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
            Someone sent you {kind === 'note' ? 'a note' : 'an image, or several files,'} that opens once
          </h2>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
            When you open it, it is deleted from the server: this link will not work again, here or anywhere else. Open
            it when you are ready to look at it.
          </p>
        </div>
        {state.problem && (
          <p role="alert" data-testid="view-once-problem" className="max-w-md text-sm font-medium text-[var(--color-error)]">
            {state.problem}
          </p>
        )}
        {state.link.password && (
          <form
            className="flex w-full max-w-xs flex-col gap-2 text-left"
            onSubmit={(e) => {
              e.preventDefault();
              void open(state.link);
            }}
          >
            <label htmlFor="view-once-password" className="text-sm font-medium text-[var(--color-text-primary)]">
              Password
            </label>
            <input
              id="view-once-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              data-testid="view-once-password"
              className="h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)]"
            />
            <label className="flex items-center gap-2 text-sm text-[var(--color-text-primary)]">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Show password
            </label>
            <p className="text-xs text-[var(--color-text-muted)]">
              The sender chose a password for this {words.thing}. It is checked here, before anything is fetched, so a wrong
              one does not use up the view.
            </p>
          </form>
        )}
        <button
          type="button"
          onClick={() => void open(state.link)}
          data-testid="view-once-open"
          className="h-11 rounded-lg bg-[var(--color-text-primary)] px-6 text-sm font-medium text-[var(--color-background)] hover:opacity-80"
        >
          {words.open}
        </button>
        <p className="max-w-md text-xs text-[var(--color-text-muted)]">
          The {words.thing} is decrypted in this browser with the key in the link. The key is never sent to the server.
        </p>
        <ReportAbuseLine className="max-w-md text-center" />
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="flex flex-col items-center gap-6 py-16 text-center" data-testid="view-once-error">
        <div className="max-w-md">
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{state.title}</h2>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">{state.message}</p>
        </div>
        <a
          href={words.make}
          className="rounded-lg border border-[var(--color-border)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-primary)] hover:border-[var(--color-primary)]"
        >
          {words.makeLabel}
        </a>
      </div>
    );
  }

  if (state.kind === 'text') {
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(state.text);
        setCopied('yes');
      } catch {
        setCopied('failed');
      }
    };
    return (
      <div className="flex flex-col items-center gap-5 py-6">
        <p className="text-center text-sm text-[var(--color-text-secondary)]" role="status">
          Decrypted in this browser. The note has been deleted from the server; this link will not open it again.
        </p>
        <pre
          data-testid="note-text"
          tabIndex={0}
          aria-label="The note you were sent"
          className="max-h-[60vh] w-full overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-4 font-sans text-sm text-[var(--color-text-primary)]"
        >
          {state.text}
        </pre>
        <button
          type="button"
          onClick={() => void copy()}
          data-testid="note-copy"
          className="inline-flex h-11 items-center rounded-lg bg-[var(--color-text-primary)] px-6 text-sm font-medium text-[var(--color-background)] hover:opacity-80"
        >
          {copied === 'yes' ? 'Copied' : 'Copy note'}
        </button>
        {copied === 'failed' && (
          <p role="alert" data-testid="note-copy-failed" className="text-xs font-medium text-[var(--color-error)]">
            This browser did not allow copying. Select the text above and copy it with Ctrl+C (⌘C on a Mac).
          </p>
        )}
        <p className="text-xs text-[var(--color-text-muted)]">
          Copy what you need now: leaving or reloading this page closes the note for good.
        </p>
        <ReportAbuseLine />
      </div>
    );
  }

  if (state.kind === 'files') {
    const SAVE = 'inline-flex h-10 items-center rounded-lg bg-[var(--color-text-primary)] px-5 text-sm font-medium text-[var(--color-background)] hover:opacity-80';
    return (
      <div className="flex flex-col items-center gap-5 py-6" data-testid="view-once-files">
        <p className="text-center text-sm text-[var(--color-text-secondary)]" role="status">
          Decrypted in this browser. The files have been deleted from the server; this link will not open them again.
        </p>
        <ul className="flex w-full max-w-2xl flex-col gap-4">
          {state.files.map((f, i) => (
            <li
              key={f.url}
              data-testid="view-once-file"
              data-kind={f.pdf ? 'pdf' : 'image'}
              className="flex flex-col items-center gap-3 rounded-lg border border-[var(--color-border)] p-3"
            >
              {f.pdf ? (
                <p className="text-sm font-medium text-[var(--color-text-primary)]">PDF document</p>
              ) : (
                <img
                  src={f.url}
                  alt={`Image ${i + 1} of ${state.files.length}: ${f.label}`}
                  data-testid="view-once-file-image"
                  className="max-h-[60vh] max-w-full rounded-lg object-contain shadow-lg"
                />
              )}
              <p className="max-w-full break-words text-center text-xs text-[var(--color-text-secondary)]">
                <span data-testid="view-once-file-name">{f.label}</span> · {formatBytes(f.size)}
              </p>
              <a href={f.url} download={f.download} data-testid="view-once-file-save" className={SAVE}>
                {f.pdf ? 'Save PDF' : 'Save image'}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--color-text-muted)]">
          PDFs are not shown on this page: use Save PDF to open one. Leaving or reloading this page closes everything for
          good.
        </p>
        <ReportAbuseLine />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-5 py-6">
      <p className="text-center text-sm text-[var(--color-text-secondary)]" role="status">
        Decrypted in this browser. The image has been deleted from the server; this link will not open it again.
      </p>
      <img
        src={state.url}
        alt="The image you were sent"
        data-testid="view-once-image"
        className="max-h-[70vh] max-w-full rounded-lg object-contain shadow-lg"
      />
      <a
        href={state.url}
        download={state.name}
        data-testid="view-once-save"
        className="inline-flex h-11 items-center rounded-lg bg-[var(--color-text-primary)] px-6 text-sm font-medium text-[var(--color-background)] hover:opacity-80"
      >
        Save image
      </a>
      <p className="text-xs text-[var(--color-text-muted)]">Leaving or reloading this page closes the image for good.</p>
      <ReportAbuseLine />
    </div>
  );
}
