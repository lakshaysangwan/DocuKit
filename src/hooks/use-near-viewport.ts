import { useEffect, useState } from 'react';
import { PRIORITY_BACKGROUND, PRIORITY_NEAR, PRIORITY_VISIBLE } from '@/lib/pdf/render-scheduler';

/** How far outside the scroll area a page counts as "near": about a screen or two. */
export const NEAR_MARGIN_PX = 900;

/** The nearest ancestor that scrolls, or null (the page itself). A margin only reaches past a scroller when it is the observer's root. */
function scrollParent(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

export interface NearViewport {
  /** Pass to the element's `ref`. */
  ref: (el: Element | null) => void;
  /** True once the element has been within `NEAR_MARGIN_PX` of the visible area. Stays true. */
  near: boolean;
  /** `PRIORITY_VISIBLE` while on screen, `PRIORITY_NEAR` when only close, else background. */
  priority: number;
}

/**
 * Lets a long list of pages ask for thumbnails only as they are scrolled close,
 * instead of queueing all of them at once (a 120-page PDF would otherwise keep
 * the main thread busy rendering pages nobody has looked at). Where
 * IntersectionObserver is missing, everything counts as near.
 */
export function useNearViewport(): NearViewport {
  const supported = typeof IntersectionObserver !== 'undefined';
  const [el, setEl] = useState<Element | null>(null);
  const [near, setNear] = useState(!supported);
  const [onScreen, setOnScreen] = useState(false);

  useEffect(() => {
    if (!el || !supported) return;
    const root = scrollParent(el);
    const nearObs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { root, rootMargin: `${NEAR_MARGIN_PX}px 0px` },
    );
    const visibleObs = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (last) setOnScreen(last.isIntersecting);
      },
      { root },
    );
    nearObs.observe(el);
    visibleObs.observe(el);
    return () => {
      nearObs.disconnect();
      visibleObs.disconnect();
    };
  }, [el, supported]);

  return { ref: setEl, near, priority: onScreen ? PRIORITY_VISIBLE : near ? PRIORITY_NEAR : PRIORITY_BACKGROUND };
}
