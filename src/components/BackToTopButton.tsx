import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronUp } from 'lucide-react';

export const BACK_TO_TOP_SCROLL_THRESHOLD = 600;

const BOTTOM_OVERLAY_OFFSET_VAR = '--bottom-overlay-offset';
const DEFAULT_BOTTOM_INSET_REM = 1.5; // Tailwind bottom-6
const UNDO_TOAST_BOTTOM_INSET_REM = 6; // Tailwind bottom-24
const DEFAULT_BOTTOM_OVERLAY_OFFSET = '4.5rem';
const UNDO_TOAST_BOTTOM_OVERLAY_OFFSET = '9rem';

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

function getBottomInsetPx(hasUndoToast: boolean): number {
  let rootFontSize = 16;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const parsed = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize);
    if (Number.isFinite(parsed) && parsed > 0) {
      rootFontSize = parsed;
    }
  }
  const insetRem = hasUndoToast ? UNDO_TOAST_BOTTOM_INSET_REM : DEFAULT_BOTTOM_INSET_REM;
  return insetRem * rootFontSize;
}

function handoffFocus(focusTargetRef?: RefObject<HTMLElement | null>): void {
  const target = focusTargetRef?.current;
  if (target && target.isConnected) {
    target.focus({ preventScroll: true });
    return;
  }
  if (typeof document !== 'undefined') {
    const main = document.querySelector<HTMLElement>('main#main-content');
    if (main && main.isConnected) {
      main.focus({ preventScroll: true });
    }
  }
}

interface BackToTopButtonProps {
  hasUndoToast?: boolean;
  hidden?: boolean;
  focusTargetRef?: RefObject<HTMLElement | null>;
}

export const BackToTopButton: React.FC<BackToTopButtonProps> = ({
  hasUndoToast = false,
  hidden = false,
  focusTargetRef,
}) => {
  const [visible, setVisible] = useState(
    () => typeof window !== 'undefined' && window.scrollY > BACK_TO_TOP_SCROLL_THRESHOLD
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const focusTargetRefLatest = useRef(focusTargetRef);
  focusTargetRefLatest.current = focusTargetRef;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScroll = () => {
      const next = window.scrollY > BACK_TO_TOP_SCROLL_THRESHOLD;
      if (
        !next &&
        typeof document !== 'undefined' &&
        buttonRef.current &&
        document.activeElement === buttonRef.current
      ) {
        handoffFocus(focusTargetRefLatest.current);
      }
      setVisible((prev) => (prev === next ? prev : next));
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const rootStyle = document.documentElement.style;
    const fallbackOffset = hasUndoToast
      ? UNDO_TOAST_BOTTOM_OVERLAY_OFFSET
      : DEFAULT_BOTTOM_OVERLAY_OFFSET;

    const el = visible && !hidden ? buttonRef.current : null;
    if (!el) {
      rootStyle.setProperty(BOTTOM_OVERLAY_OFFSET_VAR, fallbackOffset);
      return () => {
        rootStyle.removeProperty(BOTTOM_OVERLAY_OFFSET_VAR);
      };
    }

    const syncOffset = (entry?: ResizeObserverEntry) => {
      const height = measureElementHeight(el, entry);
      if (height > 0) {
        const bottomInsetPx = getBottomInsetPx(hasUndoToast);
        rootStyle.setProperty(
          BOTTOM_OVERLAY_OFFSET_VAR,
          `${Math.ceil(bottomInsetPx + height)}px`
        );
      } else {
        rootStyle.setProperty(BOTTOM_OVERLAY_OFFSET_VAR, fallbackOffset);
      }
    };

    syncOffset();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        rootStyle.removeProperty(BOTTOM_OVERLAY_OFFSET_VAR);
      };
    }

    const observer = new ResizeObserver((entries) => {
      syncOffset(entries[0]);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      rootStyle.removeProperty(BOTTOM_OVERLAY_OFFSET_VAR);
    };
  }, [visible, hidden, hasUndoToast]);

  if (!visible || hidden) {
    return null;
  }

  const handleClick = () => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
    handoffFocus(focusTargetRef);
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleClick}
      data-back-to-top
      className={`fixed right-4 sm:right-6 ${
        hasUndoToast ? 'bottom-24' : 'bottom-6'
      } z-30 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-9 text-xs font-medium text-slate-200 bg-[#161e2e]/95 hover:bg-slate-800 hover:text-white border border-slate-700/80 rounded-full shadow-lg backdrop-blur-md transition-[color,background-color,bottom,transform] duration-150 motion-safe:active:scale-95 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400`}
    >
      <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      <span>Back to top</span>
    </button>
  );
};
