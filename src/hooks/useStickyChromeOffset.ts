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

/**
 * Measures the rendered height of the sticky chrome container and syncs it to
 * `--sticky-chrome-offset` on `document.documentElement` so CSS `scroll-margin-top`
 * on main feed content keeps keyboard-focused elements unobstructed below the sticky bar.
 */
export function useStickyChromeOffset(elementRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = elementRef.current;
    if (!el) return;

    const rootStyle = document.documentElement.style;

    const syncOffset = (entry?: ResizeObserverEntry) => {
      const height = measureElementHeight(el, entry);
      if (height > 0) {
        rootStyle.setProperty(STICKY_CHROME_OFFSET_VAR, `${height}px`);
      }
    };

    syncOffset();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        rootStyle.removeProperty(STICKY_CHROME_OFFSET_VAR);
      };
    }

    const observer = new ResizeObserver((entries) => {
      syncOffset(entries[0]);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      rootStyle.removeProperty(STICKY_CHROME_OFFSET_VAR);
    };
  }, [elementRef]);
}
