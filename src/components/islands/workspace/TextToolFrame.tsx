import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import StepPrompt, { type PromptTone } from './StepPrompt';

/**
 * The frame for tools that start from typed text instead of a file (One-Time
 * Note). It is the text sibling of ToolWorkspace: the same card, the same
 * StepPrompt on top, the same single action slot at the bottom, so a text tool
 * sits in the page at the same width and reads the same way as a file tool.
 * Held to tests/e2e/workspace/text-contract.spec.ts (listed in text-tools.ts).
 *
 * Contract:
 *   • `input` is the typed content: give it a <section> with an <h2> and a
 *     labelled <textarea> (or input). It sits in a focus target
 *     `data-testid="ws-input"` (the skip link goes there).
 *   • `controls` is the options area (expiry, password, explanations), in a
 *     focusable region `data-testid="ws-controls"` that is labelled "Options".
 *   • `result` appears under them once there is one, `data-testid="result-panel"`.
 *   • `action` is the one action slot, normally an <ActionBar>; the frame gives
 *     it a fixed height so nothing moves when the button is replaced by the
 *     download or copy button, and pins it to the bottom of the viewport
 *     (`data-testid="ws-action"`, sticky) so the primary action is always on
 *     screen, however long the options are.
 *   • Two skip links ("Skip to options", "Skip to input") appear on focus.
 *   • Headings start at h2 (the page has the h1) and never skip a level.
 *   • `busy` makes the input and controls inert while a run is in flight.
 *   • `banner` is for a message above the card (e.g. offline).
 */
interface Props {
  /** data-testid of the outermost element. */
  testId: string;
  /** Accessible name of the whole frame. */
  label: string;
  prompt: string;
  promptTone?: PromptTone;
  banner?: ReactNode;
  input: ReactNode;
  controls?: ReactNode;
  result?: ReactNode;
  action: ReactNode;
  busy?: boolean;
}

const skipLink =
  'sr-only rounded-md bg-[var(--color-surface)] px-2 py-1 text-xs font-medium text-[var(--color-primary)] focus:not-sr-only';

export default function TextToolFrame({
  testId,
  label,
  prompt,
  promptTone = 'info',
  banner,
  input,
  controls,
  result,
  action,
  busy = false,
}: Props) {
  const inputId = useId();
  const controlsId = useId();
  const inputRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLElement>(null);
  const [hydrated, setHydrated] = useState(false);

  // The text boxes are in the static HTML, so someone can type in them before
  // this island has loaded. React starts from empty state and would never hear
  // about that text (the counter stays at 0 and the action stays disabled).
  // Hand whatever is already in a box to its own onChange, once, on mount.
  useEffect(() => {
    const boxes = frameRef.current?.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(
      'textarea, input:not([type]), input[type="text"], input[type="password"]',
    );
    boxes?.forEach((box) => {
      const typed = box.value;
      if (!typed) return;
      // React already recorded this value when it hydrated, so a plain input
      // event would look like "no change". Writing through the element resets
      // React's record; the native setter then puts the text back unseen.
      box.value = '';
      const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(box, typed);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    setHydrated(true);
  }, []);

  const skipTo = (ref: typeof inputRef) => (e: MouseEvent) => {
    e.preventDefault();
    ref.current?.focus();
  };

  return (
    <div data-testid={testId} className="flex flex-col gap-5">
      {banner}
      <section
        ref={frameRef}
        aria-label={label}
        data-testid="text-frame"
        data-hydrated={hydrated ? 'true' : undefined}
        className="overflow-clip rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]"
      >
        <div className="flex gap-3 px-3 pt-1 empty:hidden sm:px-4">
          <a href={`#${controlsId}`} onClick={skipTo(controlsRef)} className={skipLink}>
            Skip to options
          </a>
          <a href={`#${inputId}`} onClick={skipTo(inputRef)} className={skipLink}>
            Skip to input
          </a>
        </div>
        <StepPrompt text={prompt} tone={promptTone} />

        <div className="flex flex-col gap-6 p-3 sm:p-4" inert={busy}>
          <div
            ref={inputRef}
            id={inputId}
            data-testid="ws-input"
            tabIndex={-1}
            className="outline-none"
          >
            {input}
          </div>
          {controls && (
            <div
              ref={controlsRef}
              id={controlsId}
              data-testid="ws-controls"
              role="region"
              aria-label="Options"
              tabIndex={-1}
              className="flex flex-col gap-6 outline-none"
            >
              {controls}
            </div>
          )}
        </div>

        {result && (
          <div className="flex flex-col gap-2 border-t border-[var(--color-border)] p-3 sm:p-4" data-testid="result-panel">
            {result}
          </div>
        )}

        <div
          data-testid="ws-action"
          className="sticky bottom-0 z-10 h-36 border-t border-[var(--color-border)] bg-[var(--color-surface)]"
        >
          {action}
        </div>
      </section>
    </div>
  );
}
