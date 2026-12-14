import { useEffect, useState } from 'react';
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

/** True while AVIF output cannot work: offline, in a WebKit browser. */
export function useAvifUnavailable(): boolean {
  const online = useOnline();
  const [webkit, setWebkit] = useState(false);
  useEffect(() => setWebkit(isWebKit(navigator.userAgent)), []);
  return !online && webkit;
}
