import { useEffect, useId, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { hashFor, isCoarsePointer, probeHandoffStorage, putHandoff, sizeCap } from '@/lib/handoff';
import { suggestionsFor, type Chip } from '@/lib/handoff-suggestions';
import { lockedResultNote } from '@/lib/pdf/lock-registry';
import { formatBytes, cn } from '@/lib/utils';

/** A finished result, as the "Next?" row needs it. */
export interface ContinueFile {
  blob: Blob;
  name: string;
  /** Page count, when the tool knows it; shown on the next tool's card. */
  pages?: number;
  /** A line to show under the buttons, e.g. that only the first of several files is carried. */
  note?: string;
  /** A caution the next tool repeats on its card, so it is not lost along the chain. */
  warning?: string;
}

interface ContinueRowProps {
  file: ContinueFile;
  /** The tool that made it (its slug). */
  fromSlug: string;
}

const CHIP =
  'inline-flex h-8 pointer-coarse:h-11 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-background)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] pointer-coarse:h-11 pointer-coarse:px-3 pointer-coarse:text-sm';

function typeOf(file: ContinueFile): string {
  if (file.blob.type) return file.blob.type;
  if (/\.pdf$/i.test(file.name)) return 'application/pdf';
  if (/\.jpe?g$/i.test(file.name)) return 'image/jpeg';
  if (/\.png$/i.test(file.name)) return 'image/png';
  if (/\.webp$/i.test(file.name)) return 'image/webp';
  return '';
}

/**
 * "Next? (this file stays in your browser)": task-named buttons that carry the
 * result straight into the next tool, drawn under the options of every
 * workspace tool by `ActionBar` once a result is ready. Download stays the main
 * button; this row only adds a way on.
 *
 * It appears only when the browser has passed a write-then-read test of its
 * storage, and says why when the file is too big to carry. Test ids:
 * `continue-row`, `continue-chip` (with `data-tool`), `continue-more`,
 * `continue-note`.
 */
export default function ContinueRow({ file, fromSlug }: ContinueRowProps) {
  const type = typeOf(file);
  const { primary, more } = suggestionsFor(fromSlug, type);
  const [storageOk, setStorageOk] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const moreId = useId();
  const hasChips = primary.length + more.length > 0;
  const cap = sizeCap(isCoarsePointer());
  const tooBig = file.blob.size > cap;
  // A result locked again says so, and offers Unlock PDF whatever else it suggests.
  const lockedNote = lockedResultNote(file.blob);

  useEffect(() => {
    if (!hasChips && !lockedNote) return;
    let alive = true;
    void probeHandoffStorage().then((ok) => alive && setStorageOk(ok));
    return () => {
      alive = false;
    };
  }, [hasChips, lockedNote]);

  if (!lockedNote && (!hasChips || !storageOk)) return null;

  const go = async (event: React.MouseEvent<HTMLAnchorElement>, chip: Chip) => {
    // A new tab, a window or a download keeps the plain link: nothing is carried.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (busy) return;
    setBusy(chip.slug);
    setFailed(false);
    const token = await putHandoff({
      buffer: await file.blob.arrayBuffer(),
      name: file.name,
      type,
      fromSlug,
      pages: file.pages,
      warning: file.warning,
    });
    if (!token) {
      setBusy(null);
      setFailed(true);
      return;
    }
    window.location.assign(`${chip.href}${hashFor(token)}`);
  };

  const link = (chip: Chip) => (
    <a
      key={chip.slug}
      href={chip.href}
      onClick={(e) => void go(e, chip)}
      data-testid="continue-chip"
      data-tool={chip.slug}
      aria-busy={busy === chip.slug || undefined}
      className={cn(CHIP, busy && busy !== chip.slug && 'opacity-50')}
    >
      {busy === chip.slug ? 'Carrying the file…' : chip.label}
      {busy !== chip.slug && <ArrowRight className="size-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />}
    </a>
  );

  if (lockedNote) {
    // Unlock PDF carries the (still locked) file with the same hand-off as the other buttons.
    const unlock: Chip = { slug: 'unlock-pdf', label: 'Unlock PDF', href: '/unlock-pdf/' };
    const others = [...primary, ...more].filter((c) => c.slug !== 'unlock-pdf');
    return (
      <section
        aria-label="What to do next"
        data-testid="continue-row"
        className="flex flex-col gap-1.5 border-t border-[var(--color-border)] px-3 py-2 sm:px-4"
      >
        <p data-testid="locked-result-note" className="text-xs text-[var(--color-text-secondary)]">
          {lockedNote}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {!tooBig && storageOk ? (
            [unlock, ...others].map(link)
          ) : (
            <a href={unlock.href} data-testid="continue-chip" data-tool={unlock.slug} className={CHIP}>
              {unlock.label}
            </a>
          )}
        </div>
        {failed && (
          <p role="status" data-testid="continue-note" className="text-xs text-[var(--color-text-secondary)]">
            We could not carry the file over. Download it, then choose it in the next tool.
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="What to do next"
      data-testid="continue-row"
      className="flex flex-col gap-1.5 border-t border-[var(--color-border)] px-3 py-2 sm:px-4"
    >
      <p className="text-xs font-medium text-[var(--color-text-secondary)]">Next? (this file stays in your browser)</p>
      {tooBig ? (
        <p data-testid="continue-note" className="text-xs text-[var(--color-text-secondary)]">
          This file is {formatBytes(file.blob.size)}, over the {formatBytes(cap)} that can be carried to another tool. Download it,
          then add it in the next tool.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {primary.map(link)}
            {more.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                aria-expanded={showMore}
                aria-controls={moreId}
                data-testid="continue-more"
                className={CHIP}
              >
                More
              </button>
            )}
          </div>
          {more.length > 0 && (
            <div id={moreId} hidden={!showMore} className="flex flex-wrap items-center gap-1.5">
              {showMore && more.map(link)}
            </div>
          )}
          {file.note && (
            <p data-testid="continue-note" className="text-xs text-[var(--color-text-secondary)]">
              {file.note}
            </p>
          )}
          {failed && (
            <p role="status" data-testid="continue-note" className="text-xs text-[var(--color-text-secondary)]">
              We could not carry the file over. Download it, then choose it in the next tool.
            </p>
          )}
        </>
      )}
    </section>
  );
}
