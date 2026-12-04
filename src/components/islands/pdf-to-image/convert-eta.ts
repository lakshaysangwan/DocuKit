/** Pages to finish before a time estimate is shown (the first ones are not typical). */
export const ETA_MIN_PAGES = 3;
/** A page that takes longer than this to render marks the device as slow. */
export const SLOW_PAGE_MS = 1500;
/** A "lower the resolution" suggestion only appears for at least this many pages. */
export const LONG_PDF_PAGES = 30;
/** At or below this many logical cores, the device is treated as slow. */
export const SLOW_CORES = 4;

/** "about 2 min 10 s left" from the average time per page so far, or null while too early. */
export function etaLabel(done: number, total: number, elapsedMs: number): string | null {
  if (done < ETA_MIN_PAGES || done >= total || elapsedMs <= 0) return null;
  const secs = Math.max(1, Math.round(((elapsedMs / done) * (total - done)) / 1000));
  if (secs < 60) return `about ${secs} s left`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return s === 0 ? `about ${m} min left` : `about ${m} min ${s} s left`;
}

/** The next resolution down worth suggesting, or null when there is nothing lower to offer. */
export function lowerDpi(dpi: number): 72 | 150 | null {
  if (dpi > 150) return 150;
  if (dpi === 150) return 72;
  return null;
}

/** True when the device is probably slow and the job long enough for that to matter. */
export function shouldSuggestLowerDpi(opts: { pages: number; dpi: number; cores: number | undefined; slowPageMs: number | null }): boolean {
  if (opts.pages < LONG_PDF_PAGES || lowerDpi(opts.dpi) === null) return false;
  const fewCores = opts.cores !== undefined && opts.cores > 0 && opts.cores <= SLOW_CORES;
  const slowPage = opts.slowPageMs !== null && opts.slowPageMs > SLOW_PAGE_MS;
  return fewCores || slowPage;
}
