/**
 * The phone layout of the tool workspace: Options is a closed-by-default panel and the
 * action bar is pinned. A narrow screen has it, and so does a phone held on its side
 * (a touch screen under 500 px high, however wide), where the desktop layout would not fit.
 * The same condition is in global.css (`.ws-*`) and its `roomy` variant.
 */
export const PHONE_QUERY = '(max-width: 767px), ((pointer: coarse) and (max-height: 500px))';

/** True on a phone-layout screen (see `PHONE_QUERY`). */
export function isPhone(): boolean {
  return typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
}

/** True when the main pointer is a finger. */
export function isCoarsePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}
