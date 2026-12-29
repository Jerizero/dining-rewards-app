import React, { RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Eye, EyeOff, RotateCcw, X } from 'lucide-react';

interface UndoToastProps {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
  autoDismissMs?: number | null;
  resetKey?: string | number;
  announce?: boolean;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  variant?: 'hide' | 'restore';
}

function isPositiveTimeout(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFocusableElement(el: HTMLElement | null | undefined): el is HTMLElement {
  return Boolean(
    el &&
      el.isConnected &&
      el !== document.body &&
      el !== document.documentElement &&
      !el.hasAttribute('disabled') &&
      !el.hidden &&
      el.getAttribute('aria-hidden') !== 'true' &&
      !el.closest('[hidden], [aria-hidden="true"], [inert]') &&
      typeof el.focus === 'function'
  );
}

function tryFocusElement(
  el: HTMLElement | null | undefined,
  excludedContainer: HTMLElement | null
): boolean {
  if (!isFocusableElement(el)) return false;
  if (excludedContainer && excludedContainer.contains(el)) return false;
  el.focus();
  return document.activeElement === el;
}

export const UndoToast: React.FC<UndoToastProps> = ({
  message,
  onUndo,
  onDismiss,
  autoDismissMs = null,
  resetKey,
  announce = true,
  fallbackFocusRef,
  variant = 'hide',
}) => {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const fallbackFocusRefLatest = useRef(fallbackFocusRef);
  fallbackFocusRefLatest.current = fallbackFocusRef;

  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remainingMsRef = useRef<number>(0);
  const startedAtRef = useRef<number | null>(null);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const hasDismissedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const restoreFocusBeforeDismiss = useCallback(() => {
    const container = containerRef.current;
    const active = document.activeElement;
    if (!container || !active || !container.contains(active)) {
      return;
    }

    const previousFocus = previousFocusRef.current;
    previousFocusRef.current = null;

    if (tryFocusElement(previousFocus, container)) {
      return;
    }

    const fallback = fallbackFocusRefLatest.current?.current;
    if (tryFocusElement(fallback, container)) {
      return;
    }

    const main = document.querySelector<HTMLElement>('main[tabindex], main#main-content');
    tryFocusElement(main, container);
  }, []);

  const triggerDismiss = useCallback(() => {
    if (hasDismissedRef.current) return;
    hasDismissedRef.current = true;
    clearTimer();
    startedAtRef.current = null;
    remainingMsRef.current = 0;
    restoreFocusBeforeDismiss();
    onDismissRef.current();
  }, [clearTimer, restoreFocusBeforeDismiss]);

  useLayoutEffect(() => {
    return () => {
      if (!hasDismissedRef.current) {
        restoreFocusBeforeDismiss();
      }
    };
  }, [restoreFocusBeforeDismiss]);

  const startTimer = useCallback(() => {
    if (
      !isPositiveTimeout(autoDismissMs) ||
      hasDismissedRef.current ||
      isHoveredRef.current ||
      isFocusedRef.current ||
      timerRef.current !== null
    ) {
      return;
    }
    const delay = Math.max(0, remainingMsRef.current);
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      startedAtRef.current = null;
      remainingMsRef.current = 0;
      triggerDismiss();
    }, delay);
  }, [autoDismissMs, triggerDismiss]);

  const pauseTimer = useCallback(() => {
    if (timerRef.current === null) return;
    if (startedAtRef.current !== null) {
      const elapsed = Math.max(0, Date.now() - startedAtRef.current);
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    }
    clearTimer();
    startedAtRef.current = null;
  }, [clearTimer]);

  useEffect(() => {
    clearTimer();
    hasDismissedRef.current = false;
    startedAtRef.current = null;

    if (isPositiveTimeout(autoDismissMs)) {
      remainingMsRef.current = autoDismissMs;
      startTimer();
    } else {
      remainingMsRef.current = 0;
    }

    return () => {
      clearTimer();
    };
  }, [autoDismissMs, resetKey, clearTimer, startTimer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      triggerDismiss();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [triggerDismiss]);

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    pauseTimer();
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    if (!isFocusedRef.current) {
      startTimer();
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const prevTarget = e.relatedTarget;
    if (prevTarget instanceof HTMLElement && !e.currentTarget.contains(prevTarget)) {
      previousFocusRef.current = prevTarget;
    } else if (!isFocusedRef.current) {
      previousFocusRef.current = null;
    }
    isFocusedRef.current = true;
    pauseTimer();
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && e.currentTarget.contains(nextTarget)) {
      return;
    }
    previousFocusRef.current = null;
    isFocusedRef.current = false;
    if (!isHoveredRef.current) {
      startTimer();
    }
  };

  return (
    <div
      ref={containerRef}
      role={announce ? 'status' : undefined}
      aria-live={announce ? 'polite' : undefined}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] w-[90%] max-w-sm"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[#141923] border border-slate-700/80 text-slate-100 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2 text-xs min-w-0 truncate">
          {variant === 'restore' ? (
            <Eye className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          ) : (
            <EyeOff className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{message}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            className="flex items-center gap-1 text-xs font-bold text-amber-400 bg-amber-950/80 hover:bg-amber-900/80 px-2.5 py-1 rounded-lg border border-amber-500/40 shrink-0 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Undo</span>
          </button>
          <span className="h-4 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={triggerDismiss}
            aria-label="Dismiss notification"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition-colors duration-150 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
