const UNFOCUSABLE_ANCESTOR_SELECTOR = '[hidden], [aria-hidden="true"], [inert]';
const MAIN_FALLBACK_SELECTOR = 'main[tabindex], main#main-content';

export interface TryFocusOptions {
  excludedContainer?: HTMLElement | null;
  preventScroll?: boolean;
}

export interface RestoreFocusOptions extends TryFocusOptions {
  fallbackToMain?: boolean;
}

export function isFocusableRestoreTarget(
  el: HTMLElement | null | undefined
): el is HTMLElement {
  if (typeof document === 'undefined' || !el) {
    return false;
  }

  return Boolean(
    el.isConnected &&
      el !== document.body &&
      el !== document.documentElement &&
      !el.hasAttribute('disabled') &&
      !el.hidden &&
      !(el as HTMLElement & { inert?: boolean }).inert &&
      el.getAttribute('aria-hidden') !== 'true' &&
      (!el.closest || !el.closest(UNFOCUSABLE_ANCESTOR_SELECTOR)) &&
      typeof el.focus === 'function'
  );
}

export function tryFocusElement(
  el: HTMLElement | null | undefined,
  options?: TryFocusOptions
): boolean {
  if (!isFocusableRestoreTarget(el)) return false;
  if (options?.excludedContainer && options.excludedContainer.contains(el)) return false;

  if (options?.preventScroll) {
    el.focus({ preventScroll: true });
  } else {
    el.focus();
  }

  return document.activeElement === el;
}

export function restoreFocusWithFallback(
  candidates: Iterable<HTMLElement | null | undefined>,
  options?: RestoreFocusOptions
): boolean {
  for (const candidate of candidates) {
    if (tryFocusElement(candidate, options)) {
      return true;
    }
  }

  if (options?.fallbackToMain && typeof document !== 'undefined') {
    const main = document.querySelector<HTMLElement>(MAIN_FALLBACK_SELECTOR);
    if (tryFocusElement(main, options)) {
      return true;
    }
  }

  return false;
}
