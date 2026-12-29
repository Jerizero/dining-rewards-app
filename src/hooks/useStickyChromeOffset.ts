import { RefObject, useEffect } from 'react';

const STICKY_CHROME_OFFSET_VAR = '--sticky-chrome-offset';

function measureElementHeight(el: HTMLElement, entry?: ResizeObserverEntry): number {
  const rectHeight = el.getBoundingClientRect().height;
  if (rectHeight > 0) {
    return Math.ceil(rectHeight);
  }

  const borderBoxHeight = entry?.borderBoxSize?.[0]?.blockSize;
  if (borderBoxHeight && borderBoxHeight > 0) {
    return Math.ceil(borderBoxHeight);
  }

  const contentRectHeight = entry?.contentRect?.height;
  if (contentRectHeight && contentRectHeight > 0) {
    return Math.ceil(contentRectHeight);
  }

  return Math.ceil(el.offsetHeight);
}

function isStickyOrFixed(el: HTMLElement): boolean {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return true;
  }
  const position = window.getComputedStyle(el).position;
  // Real browsers always report a CSS position keyword ('static', 'sticky', 'fixed', etc.).
  // Minimal DOM test environments without CSS may report '' for unstyled elements;
  // treat responsive-only sticky/fixed classes (e.g. sm:sticky) as inactive in mobile-first base state.
  if (position === '') {
    const classList = el.classList;
    if (
      classList.length > 0 &&
      !classList.contains('sticky') &&
      !classList.contains('fixed') &&
      Array.from(classList).some((cls) => cls.endsWith(':sticky') || cls.endsWith(':fixed'))
    ) {
      return false;
    }
    return true;
  }
  return position === 'sticky' || position === 'fixed';
}

/**
 * Measures the rendered height of sticky/fixed chrome container(s) and syncs it to
 * `--sticky-chrome-offset` on `document.documentElement` so CSS `scroll-margin-top`
 * on main feed content keeps keyboard-focused elements unobstructed below the sticky bar.
 */
export function useStickyChromeOffset(
  elementRef: RefObject<HTMLElement | null>,
  secondaryRef?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    const primaryEl = elementRef.current;
    const secondaryEl = secondaryRef?.current ?? null;
    const elements = [primaryEl, secondaryEl].filter(
      (el): el is HTMLElement => el !== null
    );
    if (elements.length === 0) return;

    const rootStyle = document.documentElement.style;

    const syncOffset = (entries?: ResizeObserverEntry[]) => {
      const entryByTarget = new Map<Element, ResizeObserverEntry>();
      if (entries) {
        for (const entry of entries) {
          if (entry.target) {
            entryByTarget.set(entry.target, entry);
          }
        }
      }

      let totalStickyHeight = 0;
      for (const el of elements) {
        if (!isStickyOrFixed(el)) continue;
        const entry = entryByTarget.get(el) ?? (elements.length === 1 ? entries?.[0] : undefined);
        totalStickyHeight += measureElementHeight(el, entry);
      }

      rootStyle.setProperty(
        STICKY_CHROME_OFFSET_VAR,
        totalStickyHeight > 0 ? `${totalStickyHeight}px` : '0px'
      );
    };

    syncOffset();

    const handleWindowResize = () => syncOffset();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleWindowResize);
    }

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('resize', handleWindowResize);
        }
        rootStyle.removeProperty(STICKY_CHROME_OFFSET_VAR);
      };
    }

    const observer = new ResizeObserver((entries) => {
      syncOffset(entries);
    });
    for (const el of elements) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleWindowResize);
      }
      rootStyle.removeProperty(STICKY_CHROME_OFFSET_VAR);
    };
  }, [elementRef, secondaryRef]);
}
