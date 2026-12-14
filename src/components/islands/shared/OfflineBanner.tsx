import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useOnline } from '@/hooks/use-online';
import { cn } from '@/lib/utils';

/**
 * One slim bar, above the workspace, for when the network goes away. It is plain
 * page content (not sticky, not a toast), so it never covers or moves the tool.
 *
 *   needsConnection  View-Once, One-Time Note and their recipient pages: the real
 *                    work is a server call, so the bar is amber and always shown.
 *   other tools      a neutral bar, and only when it matters: this tool is not
 *                    saved for offline use (the service worker says so).
 *
 * "Back online." shows for three seconds after the connection returns.
 */

export const OFFLINE_TEXT_MAKE =
  'You are offline. Making or opening a link needs the internet. Your writing and photos are kept here; reconnect and it will work.';
export const OFFLINE_TEXT_OPEN =
  'You are offline. Opening this link needs the internet. Nothing is used up until you press Open.';
export const OFFLINE_TEXT_UNSAVED =
  'You are offline. This tool works only with parts it has already downloaded. To use it offline next time, press "Make this tool work offline" at the bottom of the page.';
export const BACK_ONLINE_TEXT = 'Back online.';

interface Props {
  /** True for tools whose real work is a server call. */
  needsConnection?: boolean;
  /** True on the page a recipient opens: the wording is about opening, not making. */
  recipient?: boolean;
}

type Saved = 'unknown' | 'saved' | 'unsaved';

/** Ask the service worker whether this page's tool is fully kept for offline use. */
function askSaved(): Promise<Saved> {
  return new Promise((resolve) => {
    if (!('serviceWorker' in navigator)) return resolve('unknown');
    const timer = setTimeout(() => resolve('unknown'), 2000);
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!reg.active) return resolve('unknown');
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => {
          clearTimeout(timer);
          const d = e.data;
          resolve(!d || !d.supported ? 'unknown' : d.state === 'ready' ? 'saved' : 'unsaved');
        };
        reg.active.postMessage({ type: 'status', path: location.pathname }, [ch.port2]);
      })
      .catch(() => resolve('unknown'));
  });
}

export default function OfflineBanner({ needsConnection = false, recipient = false }: Props) {
  const online = useOnline();
  const [saved, setSaved] = useState<Saved>('unknown');
  const [dismissed, setDismissed] = useState(false);
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setDismissed(false);
      setBackOnline(false);
      if (!needsConnection) {
        let live = true;
        askSaved().then((s) => live && setSaved(s));
        return () => {
          live = false;
        };
      }
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setBackOnline(true);
      const t = setTimeout(() => setBackOnline(false), 3000);
      return () => clearTimeout(t);
    }
  }, [online, needsConnection]);

  let text = '';
  let tone: 'amber' | 'neutral' = 'neutral';
  if (!online && !dismissed) {
    if (needsConnection) {
      text = recipient ? OFFLINE_TEXT_OPEN : OFFLINE_TEXT_MAKE;
      tone = 'amber';
    } else if (saved === 'unsaved') text = OFFLINE_TEXT_UNSAVED;
  } else if (online && backOnline) text = BACK_ONLINE_TEXT;

  return (
    // The live region is always present, so a screen reader hears each change.
    <div role="status" aria-live="polite" data-testid="offline-banner-region" data-ready={ready ? 'true' : undefined}>
      {text && (
        <div
          data-testid="offline-banner"
          data-tone={online ? 'online' : tone}
          className={cn(
            'mb-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm leading-5',
            !online && tone === 'amber'
              ? 'border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-100'
              : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]',
          )}
        >
          <p className="min-w-0 flex-1 self-center">{text}</p>
          {!online && (
            <button
              type="button"
              aria-label="Dismiss this message"
              onClick={() => setDismissed(true)}
              className="-my-1 -mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
