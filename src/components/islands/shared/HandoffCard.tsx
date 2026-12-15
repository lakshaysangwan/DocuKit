import { useEffect, useRef, useState } from 'react';
import { getToolBySlug } from '@/lib/tools-registry';
import { DO_THIS_LAST } from '@/lib/handoff-suggestions';
import type { HandoffMeta } from '@/lib/handoff';
import { formatBytes } from '@/lib/utils';

interface HandoffCardProps {
  meta: HandoffMeta;
  /** The slug of the tool this card is shown in. */
  here: string | null;
  onUse: () => void;
  onDecline: () => void;
  onRedo: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  busy: boolean;
}

const BUTTON =
  'inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] pointer-coarse:h-11 disabled:opacity-50';

/**
 * "Use "contract-redacted.pdf" from Redact PDF?": the question the next tool
 * asks when a result was carried over from another tool. Shown by `DropZone`
 * in place of the empty drop target. Test ids: `handoff-card`, `handoff-use`,
 * `handoff-decline`, `handoff-redo`, `handoff-do-last`.
 */
export default function HandoffCard({ meta, here, onUse, onDecline, onRedo, busy }: HandoffCardProps) {
  const from = getToolBySlug(meta.fromSlug);
  const fromName = from?.name ?? 'the previous tool';
  const useRef_ = useRef<HTMLButtonElement>(null);
  const [href] = useState(from ? `/${from.slug}/` : '/');
  const facts = [meta.pages ? `${meta.pages} ${meta.pages === 1 ? 'page' : 'pages'}` : null, formatBytes(meta.size)]
    .filter(Boolean)
    .join(' · ');
  const doLast = here ? DO_THIS_LAST[here] : undefined;

  useEffect(() => {
    useRef_.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      role="region"
      aria-label="File from the previous tool"
      data-testid="handoff-card"
      className="flex flex-col gap-3 rounded-lg border-2 border-[var(--color-primary)]/40 bg-[var(--color-primary)]/5 p-5"
    >
      <div className="flex flex-col gap-1">
        <p className="text-base font-semibold break-words text-[var(--color-text-primary)]" data-testid="handoff-question">
          Use &quot;{meta.name}&quot; from {fromName}?
        </p>
        <p className="text-sm text-[var(--color-text-secondary)]">
          {facts}. Kept only in this browser tab. Nothing is uploaded.
        </p>
        {meta.warning && (
          <p role="note" data-testid="handoff-warning" className="text-sm text-[var(--color-text-primary)]">
            {meta.warning}
          </p>
        )}
        {doLast && (
          <p data-testid="handoff-do-last" className="text-sm text-[var(--color-text-primary)]">
            {doLast}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={useRef_}
          type="button"
          onClick={onUse}
          disabled={busy}
          data-testid="handoff-use"
          className={`${BUTTON} bg-[var(--color-text-primary)] text-[var(--color-background)] hover:opacity-80`}
        >
          Use this file
        </button>
        <button
          type="button"
          onClick={onDecline}
          disabled={busy}
          data-testid="handoff-decline"
          className={`${BUTTON} border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-background)]`}
        >
          Start with a different file
        </button>
      </div>
      <a
        href={href}
        onClick={onRedo}
        data-testid="handoff-redo"
        className="inline-flex w-fit items-center text-sm font-medium text-[var(--color-primary)] underline underline-offset-2 hover:no-underline pointer-coarse:min-h-11"
      >
        ← Redo that step ({fromName})
      </a>
    </div>
  );
}
