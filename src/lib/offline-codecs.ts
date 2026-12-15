/**
 * The AVIF and HEIC codecs are big and few jobs need them, so they are not saved
 * with a tool for offline use. The service worker keeps them the first time they
 * are used online. These helpers ask it what is kept, so the tool can say so in
 * plain words instead of failing.
 */

export interface CodecStatus {
  avif: boolean;
  heic: boolean;
}

export const AVIF_NOT_SAVED_REASON =
  "AVIF isn't saved for offline use yet. Use it once while online, or pick another format.";

export const HEIC_NOT_SAVED_MESSAGE =
  "HEIC photos aren't saved for offline use yet. Open one while you are online first, or use a JPG or PNG.";

/** What the service worker has kept, or null when there is no worker to ask (nothing is then known). */
export function askCodecs(): Promise<CodecStatus | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return resolve(null);
    const timer = setTimeout(() => resolve(null), 2000);
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!reg.active) return resolve(null);
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => {
          clearTimeout(timer);
          const d = e.data;
          resolve(d && d.type === 'codecs' ? { avif: !!d.avif, heic: !!d.heic } : null);
        };
        reg.active.postMessage({ type: 'codecs', path: location.pathname }, [ch.port2]);
      })
      .catch(() => resolve(null));
  });
}
