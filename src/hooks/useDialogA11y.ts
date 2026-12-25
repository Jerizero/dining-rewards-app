import { MouseEvent, PointerEvent, RefObject, useEffect, useMemo, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
  );
}

function isFocusableElement(el: HTMLElement | null | undefined): el is HTMLElement {
  return Boolean(
    el &&
      el.isConnected &&
      el !== document.body &&
      el !== document.documentElement &&
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      typeof el.focus === 'function'
  );
}

interface UseDialogA11yOptions {
  isOpen: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Shared accessible dialog behavior:
 * - Captures trigger element on open and restores focus on close (with fallback chain)
 * - Moves initial focus inside the dialog
 * - Traps Tab / Shift+Tab within the dialog
 * - Dismisses on Escape
 * - Prevents background page scroll while open
 */
export function useDialogA11y({
  isOpen,
  onClose,
  containerRef,
  initialFocusRef,
  fallbackFocusRef,
}: UseDialogA11yOptions) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const fallbackFocusRefLatest = useRef(fallbackFocusRef);
  fallbackFocusRefLatest.current = fallbackFocusRef;
  const pointerDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const mountedContainer = containerRef.current;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const rafId = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (container && document.activeElement && container.contains(document.activeElement)) {
        return;
      }
      const preferred = initialFocusRef?.current;
      if (preferred && typeof preferred.focus === 'function') {
        preferred.focus();
        return;
      }
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      pointerDownOnBackdropRef.current = false;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;

      const active = document.activeElement;
      const shouldRestoreFocus =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        (mountedContainer !== null && mountedContainer.contains(active));

      if (!shouldRestoreFocus) return;

      if (isFocusableElement(previouslyFocused)) {
        previouslyFocused.focus();
        return;
      }

      const fallback = fallbackFocusRefLatest.current?.current;
      if (isFocusableElement(fallback)) {
        fallback.focus();
        return;
      }

      const main = document.querySelector<HTMLElement>('main[tabindex], main#main-content');
      if (isFocusableElement(main)) {
        main.focus();
        if (document.activeElement === main) return;
      }

      const header = document.querySelector<HTMLElement>('header');
      const headerFocusable = header ? getFocusableElements(header)[0] : null;
      if (isFocusableElement(headerFocusable)) {
        headerFocusable.focus();
      }
    };
  }, [isOpen, containerRef, initialFocusRef]);

  const backdropProps = useMemo(
    () => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        pointerDownOnBackdropRef.current = e.button === 0 && e.target === e.currentTarget;
      },
      onMouseDown: (e: MouseEvent<HTMLElement>) => {
        pointerDownOnBackdropRef.current = e.button === 0 && e.target === e.currentTarget;
      },
      onClick: (e: MouseEvent<HTMLElement>) => {
        const startedOnBackdrop = pointerDownOnBackdropRef.current;
        pointerDownOnBackdropRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          onCloseRef.current();
        }
      },
    }),
    []
  );

  return { backdropProps };
}
