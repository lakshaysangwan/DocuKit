import { useEffect, useState } from 'react';
import { AVIF_NOT_SAVED_REASON, askCodecs } from '../lib/offline-codecs';
import { useOnline } from './use-online';

export const AVIF_OFFLINE_REASON =
  'AVIF cannot be made while you are offline in this browser. Choose WebP or JPG, or reconnect.';

/**
 * WebKit (Safari, and every browser on iPhone and iPad). Its service worker does not
 * answer the AVIF encoder's helper-thread script, so with no network that script
 * cannot load and the encoder fails. Decided from the browser's own name, because it
 * is the engine that is the cause.
 */
export function isWebKit(ua: string): boolean {
  if (!/AppleWebKit/.test(ua)) return false;
  return !/Chrome|Chromium|Edg\//.test(ua) || /CriOS|FxiOS|EdgiOS/.test(ua);
}

/**
 * The plain reason AVIF output cannot be used right now, or null when it can.
 * Offline only: in WebKit it cannot work at all; elsewhere it works when the
 * encoder has been kept (used once online), and not otherwise. When there is no
 * service worker to ask, nothing is known and AVIF is left on.
 */
export function useAvifOfflineReason(): string | null {
  const online = useOnline();
  const [webkit, setWebkit] = useState(false);
  const [saved, setSaved] = useState<boolean | null>(null);
  useEffect(() => setWebkit(isWebKit(navigator.userAgent)), []);
  useEffect(() => {
    if (online) return;
    let live = true;
    askCodecs().then((c) => live && setSaved(c ? c.avif : null));
    return () => {
      live = false;
    };
  }, [online]);
  if (online) return null;
  if (webkit) return AVIF_OFFLINE_REASON;
  return saved === false ? AVIF_NOT_SAVED_REASON : null;
}
