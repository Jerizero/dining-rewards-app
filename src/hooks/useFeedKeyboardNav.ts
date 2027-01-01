import { RefObject, useEffect, useRef } from 'react';
import type { Venue } from '../types';

interface UseFeedKeyboardNavOptions {
  mainRef: RefObject<HTMLElement | null>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  visibleVenues: ReadonlyArray<{ venue: Venue }>;
  isModalOpen: boolean;
  onOpenDetails: (venue: Venue) => void;
  enableCharacterShortcuts?: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"], [contenteditable=""]')) return true;
  return false;
}

function isNativeInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('a[href], button, input, select, textarea, [role="button"], [role="link"]')) {
    return true;
  }
  return false;
}

export function useFeedKeyboardNav({
  mainRef,
  searchInputRef,
  visibleVenues,
  isModalOpen,
  onOpenDetails,
  enableCharacterShortcuts = true,
}: UseFeedKeyboardNavOptions) {
  const venuesRef = useRef(visibleVenues);
  venuesRef.current = visibleVenues;
  const isModalOpenRef = useRef(isModalOpen);
  isModalOpenRef.current = isModalOpen;
  const onOpenDetailsRef = useRef(onOpenDetails);
  onOpenDetailsRef.current = onOpenDetails;
  const enableCharacterShortcutsRef = useRef(enableCharacterShortcuts);
  enableCharacterShortcutsRef.current = enableCharacterShortcuts;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (isModalOpenRef.current) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        const input = searchInputRef.current;
        if (!input || !input.isConnected) return;
        e.preventDefault();
        input.focus();
        if (typeof input.select === 'function') {
          input.select();
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const active = document.activeElement;
      if (isEditableElement(e.target) || isEditableElement(active)) return;

      if (enableCharacterShortcutsRef.current) {
        if (e.key === '/') {
          const input = searchInputRef.current;
          if (!input || !input.isConnected) return;
          e.preventDefault();
          input.focus();
          if (typeof input.select === 'function') {
            input.select();
          }
          return;
        }

        if (e.key === 'j' || e.key === 'k') {
          const container = mainRef.current;
          if (!container) return;
          const items = Array.from(container.querySelectorAll<HTMLElement>('[data-venue-item]'));
          if (items.length === 0) return;

          e.preventDefault();
          const activeVenueItem =
            active instanceof HTMLElement ? active.closest<HTMLElement>('[data-venue-item]') : null;
          const currentIndex = activeVenueItem ? items.indexOf(activeVenueItem) : -1;

          let nextIndex: number;
          if (currentIndex === -1) {
            nextIndex = e.key === 'j' ? 0 : items.length - 1;
          } else {
            nextIndex =
              e.key === 'j'
                ? Math.min(currentIndex + 1, items.length - 1)
                : Math.max(currentIndex - 1, 0);
          }

          const nextItem = items[nextIndex];
          if (nextItem) {
            nextItem.focus();
            if (typeof nextItem.scrollIntoView === 'function') {
              nextItem.scrollIntoView({ block: 'nearest' });
            }
          }
          return;
        }
      }

      if (e.key === 'Enter') {
        if (isNativeInteractiveControl(e.target) || isNativeInteractiveControl(active)) {
          return;
        }
        const activeItem =
          active instanceof HTMLElement && active.hasAttribute('data-venue-item') ? active : null;
        if (!activeItem) return;
        const venueId = activeItem.getAttribute('data-venue-item');
        if (!venueId) return;
        const match = venuesRef.current.find((entry) => entry.venue.id === venueId);
        if (!match) return;
        e.preventDefault();
        onOpenDetailsRef.current(match.venue);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mainRef, searchInputRef]);
}
