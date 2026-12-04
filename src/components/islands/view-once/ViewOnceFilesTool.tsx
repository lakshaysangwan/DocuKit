import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, FileText, Link2, X } from 'lucide-react';
import DropZone from '@/components/islands/shared/DropZone';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { loadImage } from '@/components/islands/workspace/load-image';
import { useMediaQuery } from '@/hooks/use-media-query';
import { decodeToBitmap } from '@/lib/image-codec';
import { canvasToBlob, createCanvas2D } from '@/lib/canvas-2d';
import { formatName, sniffImageMime } from '@/lib/compress-image';
import {
  BUNDLE_MAX_BYTES,
  BUNDLE_MAX_ITEMS,
  DEFAULT_TTL,
  PDF_TYPE,
  UUID,
  VIEW_ONCE_API,
  VIEW_ONCE_TYPES,
  sealBundle,
  shareLink,
  ttlLabel,
  type BundleItem,
} from '@/lib/view-once';
import { formatBytes } from '@/lib/utils';
import { expiryText, useOnline } from './shared';
import { TtlSection, PasswordSection, HEADING, NOTE } from './OptionSections';
import { ReportAbuseLine } from './ReportAbuseLine';

/**
 * View-Once with several files: images (HEIC photos are converted to JPEG here)
 * and PDFs in one link. The sender lists them, can reorder or remove them, and
 * sees the total against the cap (BUNDLE_MAX_BYTES). Everything is sealed in
 * the browser as ONE container (src/lib/view-once.ts) and uploaded as one
 * opaque ciphertext: the server cannot see names, types or how many.
 *
 * Test ids: `files-list`, `files-row` (with `data-name`), `files-up-N`,
 * `files-down-N`, `files-remove-N`, `files-meter`, `files-cap-error`, plus the
 * workspace's own (`tool-action`, `share-link`, `download-button`, …).
 */

export const FILES_ACCEPT = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'application/pdf',
];
export const FILES_INPUTS = 'JPEG, PNG, WebP, GIF, AVIF, BMP, HEIC, PDF';
const CAP = formatBytes(BUNDLE_MAX_BYTES, 0);

interface Entry {
  id: number;
  /** Shown in the list. */
  name: string;
  /** What is sealed: the file as it is, or the JPEG a HEIC photo was converted to. */
  blob: Blob;
  type: string;
  thumb: string | null;
  note: string;
}

interface Result {
  link: string;
  withPassword: boolean;
  expiresAt: number;
  ttl: number;
  uploaded: number;
  count: number;
}

async function sniff(file: File): Promise<'pdf' | string | null> {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  if (head.length >= 5 && String.fromCharCode(...head.subarray(0, 5)) === '%PDF-') return 'pdf';
  return sniffImageMime(head);
}

/** HEIC photos cannot be shown by the recipient's browser everywhere, so they are sent as JPEG. */
async function heicToJpeg(file: File): Promise<Blob> {
  const bitmap = await decodeToBitmap(file);
  const { canvas, ctx } = createCanvas2D(bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvasToBlob(canvas, 'image/jpeg', 0.92);
}

interface Props {
  initialFiles: File[];
  initialTtl?: number;
  askPassword?: boolean;
  /** Everything was removed: go back to the first dropzone. */
  onExit: () => void;
}

export default function ViewOnceFilesTool({ initialFiles, initialTtl = DEFAULT_TTL, askPassword = false, onExit }: Props) {
  const online = useOnline();
  const [entries, setEntries] = useState<Entry[]>([]);
  const entriesRef = useRef<Entry[]>([]);
  const nextId = useRef(1);
  const [busy, setBusy] = useState(false);
  const [capError, setCapError] = useState<string | null>(null);
  const [ttl, setTtl] = useState<number>(initialTtl);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(askPassword);
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState<'encrypting' | 'uploading'>('encrypting');
  const [copyFailed, setCopyFailed] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery('(max-width: 767px)');
  const run = useToolRun<Result>();
  const { invalidate } = run;

  const commit = useCallback((next: Entry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const total = entries.reduce((sum, e) => sum + e.blob.size, 0);

  /* ── Adding, removing, ordering ───────────────────────────────────────── */

  const addFiles = useCallback(
    async (files: File[]) => {
      invalidate();
      setCopyFailed(false);
      setCapError(null);
      setBusy(true);
      try {
        for (const file of files) {
          const list = entriesRef.current;
          if (list.length >= BUNDLE_MAX_ITEMS) {
            const msg = `A link holds up to ${BUNDLE_MAX_ITEMS} files. ${file.name} and any after it were not added.`;
            setCapError(msg);
            toast.error(msg);
            break;
          }
          let kind: string | null = null;
          try {
            kind = await sniff(file);
          } catch {
            kind = null;
          }
          const isImage = kind === 'image/heic' || (!!kind && kind !== 'pdf' && !!VIEW_ONCE_TYPES[kind]);
          if (!kind || (kind !== 'pdf' && !isImage)) {
            toast.error(`${file.name} is not a file View-Once can share (${FILES_INPUTS}).`);
            continue;
          }
          let blob: Blob = file;
          let type = kind === 'pdf' ? PDF_TYPE : kind;
          let name = file.name;
          let thumb: string | null = null;
          let note = kind === 'pdf' ? 'PDF' : formatName(kind);
          try {
            if (kind === 'image/heic') {
              blob = await heicToJpeg(file);
              type = 'image/jpeg';
              name = file.name.replace(/\.(heic|heif)$/i, '') + '.jpg';
              note = 'HEIC, sent as JPEG';
              thumb = URL.createObjectURL(blob);
            } else if (kind !== 'pdf') {
              thumb = (await loadImage(file)).url;
            }
          } catch {
            toast.error(`${file.name} could not be read as an image, so it was not added.`);
            continue;
          }
          const used = entriesRef.current.reduce((sum, e) => sum + e.blob.size, 0);
          if (used + blob.size > BUNDLE_MAX_BYTES) {
            if (thumb) URL.revokeObjectURL(thumb);
            const msg = `${name} (${formatBytes(blob.size)}) does not fit: a link holds ${CAP} in all and ${formatBytes(
              used,
            )} is already used. It was not added.`;
            setCapError(msg);
            toast.error(msg);
            continue;
          }
          commit([...entriesRef.current, { id: nextId.current++, name, blob, type, thumb, note }]);
        }
      } finally {
        setBusy(false);
      }
    },
    [commit, invalidate],
  );

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void addFiles(initialFiles).then(() => {
      if (!entriesRef.current.length) onExit();
    });
  }, [addFiles, initialFiles, onExit]);

  useEffect(
    () => () => {
      entriesRef.current.forEach((e) => e.thumb && URL.revokeObjectURL(e.thumb));
    },
    [],
  );

  // Once the first batch has been read, an empty list means the visitor removed everything.
  const seenAny = useRef(false);
  useEffect(() => {
    if (entries.length) seenAny.current = true;
    else if (seenAny.current && !busy) onExit();
  }, [entries.length, busy, onExit]);

  const remove = (id: number) => {
    invalidate();
    setCapError(null);
    const gone = entriesRef.current.find((e) => e.id === id);
    if (gone?.thumb) URL.revokeObjectURL(gone.thumb);
    commit(entriesRef.current.filter((e) => e.id !== id));
  };

  const removeAll = () => {
    invalidate();
    entriesRef.current.forEach((e) => e.thumb && URL.revokeObjectURL(e.thumb));
    commit([]);
  };

  const move = (index: number, by: -1 | 1) => {
    const list = entriesRef.current.slice();
    const to = index + by;
    if (to < 0 || to >= list.length) return;
    [list[index], list[to]] = [list[to], list[index]];
    invalidate();
    commit(list);
  };

  /* ── The run ──────────────────────────────────────────────────────────── */

  const running = run.phase === 'running';
  const done = run.phase === 'done' && !!run.result;
  const result = run.result;
  const ready = entries.length > 0 && !busy;

  const create = useCallback(() => {
    if (!ready) return;
    const list = entriesRef.current;
    const seconds = ttl;
    const secret = password;
    setCopyFailed(false);
    void run.start(async () => {
      setStep('encrypting');
      setProgress(10);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const items: BundleItem[] = [];
      for (const e of list) items.push({ type: e.type, name: e.name, bytes: new Uint8Array(await e.blob.arrayBuffer()) });
      const sealed = await sealBundle(items, secret || undefined);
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
        throw new Error('Could not reach docukit.uk to store the encrypted files. Check the connection and try again.');
      }
      if (!res.ok) {
        throw new Error(
          res.status === 413
            ? 'The server refused the files as too large.'
            : `The server did not store the encrypted files (error ${res.status}). Try again later.`,
        );
      }
      const body = (await res.json().catch(() => null)) as { id?: unknown; expiresIn?: unknown } | null;
      const id = typeof body?.id === 'string' ? body.id : '';
      if (!UUID.test(id)) throw new Error('The server gave an answer this page does not understand. Try again later.');
      const expiresIn = typeof body?.expiresIn === 'number' ? body.expiresIn : seconds;
      setProgress(100);
      return {
        link: shareLink(window.location.origin, id, sealed.fragment),
        withPassword: !!secret,
        expiresAt: Date.now() + expiresIn * 1000,
        ttl: expiresIn,
        uploaded: sealed.cipher.length,
        count: list.length,
      };
    });
  }, [ready, ttl, password, run]);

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

  /* ── Stage: the list ──────────────────────────────────────────────────── */

  const pct = Math.min(100, Math.round((total / BUNDLE_MAX_BYTES) * 100));
  const icon = 'inline-flex size-8 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-background)] disabled:opacity-40';

  const stage = (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 sm:p-4">
      <div className="flex flex-col gap-1" data-testid="files-meter" data-bytes={total}>
        <div className="flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
          <span>
            {formatBytes(total)} of {CAP}
          </span>
          <span>
            {entries.length} of {BUNDLE_MAX_ITEMS} files
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Space used in this link"
          aria-valuemin={0}
          aria-valuemax={BUNDLE_MAX_BYTES}
          aria-valuenow={total}
          className="h-2 overflow-hidden rounded-full bg-[var(--color-border)]"
        >
          <div className="h-full rounded-full bg-[var(--color-primary)]" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {capError && (
        <p role="alert" data-testid="files-cap-error" className="text-sm font-medium text-[var(--color-error)]">
          {capError}
        </p>
      )}
      <ul data-testid="files-list" className="flex flex-col gap-2">
        {entries.map((e, i) => (
          <li
            key={e.id}
            data-testid="files-row"
            data-name={e.name}
            className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] p-2"
          >
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded bg-[var(--color-background)]">
              {e.thumb ? (
                <img src={e.thumb} alt="" className="size-full object-cover" />
              ) : (
                <FileText className="size-6 text-[var(--color-text-muted)]" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[var(--color-text-primary)]">{e.name}</p>
              <p className="text-xs text-[var(--color-text-secondary)]">
                {e.note} · {formatBytes(e.blob.size)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1" inert={running}>
              <button type="button" className={icon} disabled={i === 0} onClick={() => move(i, -1)} data-testid={`files-up-${i}`} aria-label={`Move ${e.name} up`}>
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={icon} disabled={i === entries.length - 1} onClick={() => move(i, 1)} data-testid={`files-down-${i}`} aria-label={`Move ${e.name} down`}>
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={icon} onClick={() => remove(e.id)} data-testid={`files-remove-${i}`} aria-label={`Remove ${e.name}`}>
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className={NOTE}>
        The recipient sees the images in this order. PDFs are not shown on the page: each one is offered to them as a
        Save button.
      </p>
    </div>
  );

  /* ── Controls ─────────────────────────────────────────────────────────── */

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={running}>
      <section className="flex flex-col gap-2" aria-labelledby="vo-add-heading">
        <h3 id="vo-add-heading" className={HEADING}>
          Add more files
        </h3>
        <DropZone
          accept={FILES_ACCEPT}
          multiple
          compact
          compactLabel="Add images or PDFs"
          onFiles={(f) => void addFiles(f)}
          hint={`${FILES_INPUTS} · ${CAP} in all`}
        />
      </section>

      <TtlSection
        ttl={ttl}
        noun="files"
        onTtl={(seconds) => {
          invalidate();
          setTtl(seconds);
        }}
      />

      <PasswordSection
        noun="files"
        password={password}
        onPassword={(value) => {
          invalidate();
          setPassword(value);
        }}
        showPassword={showPassword}
        onShowPassword={setShowPassword}
      />

      <section className="flex flex-col gap-2" aria-labelledby="vo-sent-heading">
        <h3 id="vo-sent-heading" className={HEADING}>
          What leaves your browser
        </h3>
        <ul data-testid="upload-explainer" className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-5 text-[var(--color-text-secondary)]">
          <li>All the files are encrypted here together, as one copy, with a new random key (AES-256-GCM), before anything is sent.</li>
          <li>
            Sent to docukit.uk: the encrypted copy (about {formatBytes(total)}) and the expiry you chose. As with any
            website, the server also sees your connection&apos;s IP address.
          </li>
          <li>
            Not sent: the key, the files themselves, their names, types or how many there are{password ? ', the password' : ''}.
            Those are inside the encrypted copy. The key is put in the link after the #, a part browsers never send to a
            server.
          </li>
          <li>
            The encrypted copy is stored until the link is first opened, when it is deleted from the server, or until the
            link expires.
          </li>
        </ul>
      </section>
    </div>
  );

  /* ── Result ───────────────────────────────────────────────────────────── */

  const resultPanel =
    done && result ? (
      <div className="flex flex-col gap-4 p-3 sm:p-4" data-testid="result-panel">
        <section aria-labelledby="vo-link-heading" className="flex flex-col gap-2">
          <h3 id="vo-link-heading" className={HEADING}>
            <label htmlFor="view-once-link">Your view-once link</label>
          </h3>
          <input
            ref={linkRef}
            id="view-once-link"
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
              Opens once, with all {result.count} {result.count === 1 ? 'file' : 'files'}. The first time it is opened,
              the server hands over the encrypted copy and deletes it; after that the link only says it is gone.
            </li>
            <li data-testid="fact-expiry">
              If nobody opens it, it is deleted after {ttlLabel(result.ttl)} ({expiryText(result.expiresAt)}).
            </li>
            <li>
              The key is the part after the #: anyone who has the whole link can open the files, so send it only to the
              person it is for. They can still save the files or screenshot the images.
            </li>
            {result.withPassword && (
              <li data-testid="fact-password">
                Password-protected: the recipient needs the password as well as the link, and you must send it
                separately. It is not stored anywhere, so if it is lost the files cannot be opened. A wrong password does
                not use up the view: it is checked in the recipient&apos;s browser before anything is fetched.
              </li>
            )}
            <li>This is the only time the link is shown. Copy it before you leave this page.</li>
            <li data-testid="fact-uploaded">
              Uploaded: {formatBytes(result.uploaded)} of encrypted data and the expiry. Not uploaded: the key, the files
              {result.withPassword ? ', the password' : ''} or their names.
            </li>
          </ul>
        </section>
      </div>
    ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (!online) {
    prompt = 'You are offline. View-Once needs a connection to store the encrypted files: reconnect, then create the link.';
    promptTone = 'error';
  } else if (busy) prompt = 'Reading your files…';
  else if (capError) {
    prompt = 'Something did not fit: see the message above the list. Remove a file or send it in another link.';
    promptTone = 'error';
  } else if (running) prompt = step === 'uploading' ? 'Uploading the encrypted files…' : 'Encrypting your files…';
  else if (run.phase === 'error') {
    prompt = 'The link could not be made. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = 'Copy the link and send it to one person. It opens once.';
    promptTone = 'success';
  } else if (phone && !optionsOpen)
    prompt = 'Open Options to add more files, choose when the link expires and, if you like, a password, then press Create view-once link.';
  else prompt = `Check the list, choose when the link expires ${beside}, optionally add a password, then press Create view-once link.`;

  const disabledReason = !online
    ? 'You are offline: View-Once needs a connection'
    : busy
      ? 'Reading the files…'
      : !entries.length
        ? 'Add a file first'
        : null;

  return (
    <>
      {!online && (
        <p
          role="alert"
          data-testid="view-once-offline"
          className="mb-4 rounded-lg border border-[var(--color-error)]/40 px-3 py-2 text-sm font-medium text-[var(--color-error)]"
        >
          You are offline. View-Once needs a connection to store the encrypted files, so it cannot make a link right now.
          Your other Docukit tools keep working offline.
        </p>
      )}
      <ToolWorkspace
        toolId="view-once-image"
        active
        empty={null}
        title="Share these files once"
        prompt={prompt}
        promptTone={promptTone}
        optionsOpen={optionsOpen}
        onOptionsOpenChange={setOptionsOpen}
        fileBar={
          <WorkspaceFileBar
            files={entries.map((e) => new File([e.blob], e.name))}
            noun="file"
            onAdd={(f) => void addFiles(f)}
            onRemove={removeAll}
            accept={FILES_ACCEPT}
            disabled={running}
          />
        }
        stage={stage}
        controls={controls}
        result={resultPanel}
        action={
          <ActionBar
            phase={run.phase}
            label="Create view-once link"
            runningLabel={step === 'uploading' ? 'Uploading…' : 'Encrypting…'}
            onRun={create}
            disabledReason={disabledReason}
            hint={`Encrypts the files here, uploads only the encrypted bytes, and gives you a link that opens once within ${ttlLabel(ttl)}. The encrypted copy is stored until the link is opened or expires.`}
            progress={progress}
            progressLabel={step === 'uploading' ? 'Uploading the encrypted files' : 'Encrypting'}
            download={
              result
                ? {
                    label: 'Copy link',
                    onDownload: copy,
                    ariaLabel: 'Copy the view-once link',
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
