import { useEffect, useRef, useState } from 'react';
import { useFileDrop, type DropZoneState } from '@/hooks/use-file-drop';
import {
  acceptsFile,
  clearHandoffHash,
  cleanupExpiredHandoff,
  deleteHandoff,
  peekHandoff,
  readHandoff,
  tokenFromHash,
  type HandoffMeta,
} from '@/lib/handoff';
import HandoffCard from './HandoffCard';
import PdfPasswordPrompt from './PdfPasswordPrompt';
import { cn } from '@/lib/utils';

interface DropZoneProps {
  accept: string[];
  maxFiles?: number;
  maxSize?: number;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  hint?: string;
  /** What to drop, in place of "Drop your file(s) here": "Drop the PDF you want to sign". */
  prompt?: string;
  className?: string;
  children?: React.ReactNode;
  /** Render a slim "add more" bar instead of the full drop target.
   *  Use once files are already queued so the big empty box isn't wasted space. */
  compact?: boolean;
  /** In the compact bar, what there is to add: "Add images". Defaults to
   *  "Add more files" (or "Add a different file"). */
  compactLabel?: string;
  /** Show the "Files added" confirmation although the files did not arrive
   *  through this box — they came from another dropzone or an "Add" button.
   *  The owner sets it for the same 1.5s the box itself would show it. */
  showAccepted?: boolean;
  /**
   * Offer a file carried over from another tool ("Use "x.pdf" from Redact PDF?")
   * when the address holds one. On by default for the full drop target, never
   * for the slim "add more" bar; pass false for a secondary drop target.
   */
  handoff?: boolean;
  /**
   * Ask for the password of a locked PDF in place, and give `onFiles` the unlocked
   * file. On by default when PDFs are accepted; pass false for a tool with a flow of its own.
   */
  lockAware?: boolean;
}

type HandoffState =
  | { status: 'none' }
  | { status: 'checking' }
  | { status: 'offer'; meta: HandoffMeta }
  | { status: 'failed' };

const stateClasses: Record<DropZoneState, string> = {
  idle: 'border-[var(--color-border)] bg-[var(--color-background)]',
  'drag-over': 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 scale-[1.005]',
  accepted: 'border-[var(--color-success)] bg-[var(--color-success)]/5',
  rejected: 'border-[var(--color-error)] bg-[var(--color-error)]/5',
};

export default function DropZone({
  accept,
  maxFiles,
  maxSize,
  multiple = true,
  onFiles,
  hint,
  prompt,
  className,
  children,
  compact = false,
  compactLabel,
  showAccepted = false,
  handoff = true,
  lockAware,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Marks the island as interactive once React has mounted and wired up the
  // change/drop handlers. Automated tests wait for this before uploading so
  // they don't fire a change event the (not-yet-hydrated) handler would drop.
  const [hydrated, setHydrated] = useState(false);
  const { dropState: ownState, onDragEnter, onDragLeave, onDragOver, onDrop, onInputChange, handleFiles, lock } = useFileDrop({
    accept,
    maxFiles,
    maxSize,
    multiple,
    onFiles,
    lockAware,
  });

  // The input is in the static HTML, so a visitor can pick a file before React
  // has attached onChange; that change event is lost but the file stays in the
  // input. Pick it up here, once, as soon as the island is live.
  const handleFilesRef = useRef(handleFiles);
  handleFilesRef.current = handleFiles;
  useEffect(() => {
    setHydrated(true);
    const input = inputRef.current;
    const early = input?.files ? Array.from(input.files) : [];
    if (input && early.length > 0) {
      input.value = '';
      // After the parent's own mount effects, so they cannot reset the files.
      setTimeout(() => handleFilesRef.current(early), 0);
    }
  }, []);

  // A file carried over from the previous tool. Looked at once, when the island is live.
  const [carried, setCarried] = useState<HandoffState>({ status: 'none' });
  const [carriedBusy, setCarriedBusy] = useState(false);
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  const mayOffer = handoff && !compact;
  useEffect(() => {
    if (!mayOffer) return;
    const token = tokenFromHash(window.location.hash);
    if (!token) {
      cleanupExpiredHandoff();
      return;
    }
    let alive = true;
    setCarried({ status: 'checking' });
    void peekHandoff(token).then(async (found) => {
      // After the look, so an old file is reported as old rather than quietly swept away first.
      cleanupExpiredHandoff();
      if (!alive) return;
      if (found.status === 'foreign') {
        // Another tab, or a shared link: not ours to read or delete.
        clearHandoffHash();
        setCarried({ status: 'none' });
      } else if (found.status === 'failed') {
        clearHandoffHash();
        setCarried({ status: 'failed' });
      } else if (!acceptsFile(acceptRef.current, found.meta)) {
        await deleteHandoff();
        clearHandoffHash();
        setCarried({ status: 'none' });
      } else {
        setCarried({ status: 'offer', meta: found.meta });
      }
    });
    return () => {
      alive = false;
    };
  }, [mayOffer]);

  const acceptCarried = async () => {
    if (carried.status !== 'offer') return;
    setCarriedBusy(true);
    const file = await readHandoff(carried.meta);
    await deleteHandoff();
    clearHandoffHash();
    setCarriedBusy(false);
    if (!file) {
      setCarried({ status: 'failed' });
      return;
    }
    setCarried({ status: 'none' });
    handleFilesRef.current([file]);
  };
  const declineCarried = () => {
    void deleteHandoff();
    clearHandoffHash();
    setCarried({ status: 'none' });
  };
  const redoCarried = (event: React.MouseEvent<HTMLAnchorElement>) => {
    void deleteHandoff();
    clearHandoffHash();
    // Straight back to where the visitor was, if they came from there.
    try {
      if (history.length > 1 && document.referrer && new URL(document.referrer).origin === window.location.origin) {
        event.preventDefault();
        history.back();
      }
    } catch {
      // Follow the link.
    }
  };
  const showCard = carried.status === 'offer';
  const holdBack = carried.status === 'offer' || carried.status === 'checking';
  const hereSlug = typeof window === 'undefined' ? null : (window.location.pathname.split('/').filter(Boolean)[0] ?? null);

  const dropState: DropZoneState = ownState === 'idle' && showAccepted ? 'accepted' : ownState;

  const acceptString = accept.join(',');

  return (
    <>
      {/* File input kept as a sibling (not a child) of the role="button" drop
          zone: nesting a focusable control inside a button-role element trips
          axe's nested-interactive rule. It's opened programmatically via ref. */}
      <input
        ref={inputRef}
        type="file"
        accept={acceptString}
        multiple={multiple}
        className="sr-only"
        onChange={onInputChange}
        aria-hidden="true"
        tabIndex={-1}
      />
      <PdfPasswordPrompt intake={lock} />
      {carried.status === 'failed' && (
        <p role="status" data-testid="handoff-failed" className="text-sm text-[var(--color-text-secondary)]">
          We could not carry the file over. Choose it from your downloads.
        </p>
      )}
      {showCard && (
        <HandoffCard
          meta={carried.meta}
          here={hereSlug}
          busy={carriedBusy}
          onUse={() => void acceptCarried()}
          onDecline={declineCarried}
          onRedo={redoCarried}
        />
      )}
      <div
      role="button"
      tabIndex={0}
      aria-label={`File upload area. ${hint ?? `Accepts ${accept.join(', ')}`}. Click or drag files here.`}
      data-testid="dropzone"
      data-state={dropState}
      data-compact={compact ? 'true' : 'false'}
      data-hydrated={hydrated ? 'true' : 'false'}
      className={cn(
        // Colours only: animating the height made the controls below slide for
        // 150ms after a file was added, and a click made in that window missed.
        'relative flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed transition-colors duration-150',
        compact ? 'min-h-0 py-3' : 'min-h-40',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]',
        stateClasses[dropState],
        className,
        // Held back (not unmounted) while a carried-over file is being offered, so the
        // input stays in place and "Start with a different file" brings it straight back.
        (holdBack || !!lock.waiting) && 'hidden'
      )}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
    >
      {dropState === 'idle' && !children && compact && (
        <div key="idle-compact" className="flex items-center gap-2 text-sm text-[var(--color-text-secondary)]">
          <svg className="h-4 w-4 text-[var(--color-text-muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4" />
          </svg>
          <span>
            {compactLabel ?? `Add ${multiple ? 'more files' : 'a different file'}`}, or{' '}
            <span className="font-medium text-[var(--color-primary)]">browse</span>
          </span>
        </div>
      )}

      {dropState === 'idle' && !children && !compact && (
        <div key="idle" className="flex flex-col items-center gap-4 text-center px-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--color-border)] text-[var(--color-text-muted)]">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          </div>
          <div>
            <p className="text-sm text-[var(--color-text-primary)]">
              {prompt ?? `Drop your file${multiple ? 's' : ''} here`}, or{' '}
              <span className="font-medium text-[var(--color-primary)]">browse</span>
            </p>
            {hint && (
              <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">{hint}</p>
            )}
          </div>
        </div>
      )}

      {dropState === 'drag-over' && (
        <div key="drag-over" className="flex flex-col items-center gap-2 text-[var(--color-primary)]">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
          <p className="text-sm font-medium">Release to upload</p>
        </div>
      )}

      {/* In compact mode the accepted/rejected flashes are one line, the same
          height as the idle compact row. A taller flash made the zone shrink
          again 1.5s after adding files, shifting every control below it just as
          the user reached for one. */}
      {dropState === 'accepted' && (
        <div key="accepted" className={cn('flex items-center gap-2 text-[var(--color-success)]', !compact && 'flex-col')}>
          <svg className={compact ? 'h-4 w-4' : 'h-8 w-8'} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-sm font-medium">Files added</p>
        </div>
      )}

      {dropState === 'rejected' && (
        <div key="rejected" className={cn('flex items-center gap-2 text-[var(--color-error)]', !compact && 'flex-col')}>
          <svg className={compact ? 'h-4 w-4' : 'h-8 w-8'} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-sm font-medium">File not supported</p>
        </div>
      )}

      {children && dropState === 'idle' && (
        <div key="custom" className="w-full">
          {children}
        </div>
      )}
      </div>
    </>
  );
}
