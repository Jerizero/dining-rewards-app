import { RefObject, useEffect, useRef } from 'react';

export interface UseDesktopWorkbenchKeysOptions {
  enabled: boolean;
  isModalOpen?: boolean;
  venueIds: readonly string[];
  selectedVenueId: string | null;
  onSelectVenue: (venueId: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onClearSearch: () => void;
  onScrollToVenue?: (venueId: string) => void;
}

function isEditableElement(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  const contentEditable = el.getAttribute('contenteditable');
  return contentEditable !== null && contentEditable.toLowerCase() !== 'false';
}

function hasOpenModalDialog(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/**
 * Desktop split-pane keyboard shortcuts:
 * - `/` focuses the search input when focus is outside editable elements and modals.
 * - `ArrowDown` / `ArrowUp` steps through visible venues and scrolls the active card into view.
 * - `Escape` clears active search text (or blurs an empty focused search box) without
 *   interfering with modal `Escape` handling in `useDialogA11y`.
 */
export function useDesktopWorkbenchKeys({
  enabled,
  isModalOpen = false,
  venueIds,
  selectedVenueId,
  onSelectVenue,
  searchInputRef,
  searchQuery,
  onClearSearch,
  onScrollToVenue,
}: UseDesktopWorkbenchKeysOptions): void {
  const latestRef = useRef({
    isModalOpen,
    venueIds,
    selectedVenueId,
    onSelectVenue,
    searchInputRef,
    searchQuery,
    onClearSearch,
    onScrollToVenue,
  });
  latestRef.current = {
    isModalOpen,
    venueIds,
    selectedVenueId,
    onSelectVenue,
    searchInputRef,
    searchQuery,
    onClearSearch,
    onScrollToVenue,
  };

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const {
        isModalOpen: modalOpen,
        venueIds: ids,
        selectedVenueId: activeId,
        onSelectVenue: selectVenue,
        searchInputRef: inputRef,
        searchQuery: query,
        onClearSearch: clearSearch,
        onScrollToVenue: scrollToVenue,
      } = latestRef.current;

      if (modalOpen || hasOpenModalDialog()) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target;
      const activeEl = document.activeElement;
      const searchEl = inputRef.current;

      if (e.key === 'Escape') {
        if (searchEl && activeEl === searchEl) {
          e.preventDefault();
          if (query.length > 0) {
            clearSearch();
          } else {
            searchEl.blur();
          }
          return;
        }
        if (!isEditableElement(target) && !isEditableElement(activeEl) && query.length > 0) {
          e.preventDefault();
          clearSearch();
        }
        return;
      }

      if (isEditableElement(target) || isEditableElement(activeEl)) return;

      if (e.key === '/') {
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
          searchEl.select?.();
        }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (ids.length === 0) return;
        e.preventDefault();
        const currentIndex = activeId ? ids.indexOf(activeId) : -1;
        const nextIndex =
          e.key === 'ArrowDown'
            ? currentIndex < 0
              ? 0
              : Math.min(currentIndex + 1, ids.length - 1)
            : currentIndex <= 0
              ? 0
              : currentIndex - 1;
        const nextId = ids[nextIndex];
        if (nextId && nextId !== activeId) {
          selectVenue(nextId);
          scrollToVenue?.(nextId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
