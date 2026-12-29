import React, { RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { X, Eye, RotateCcw, MapPin } from 'lucide-react';
import { Venue } from '../types';
import { normalizeNeighborhood } from '../utils/neighborhoods';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface HiddenPlacesModalProps {
  isOpen: boolean;
  onClose: () => void;
  hiddenVenues: Venue[];
  matchingIds?: readonly string[];
  onUnhide: (id: string) => void;
  onRestoreAll: () => void;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
}

export const HiddenPlacesModal: React.FC<HiddenPlacesModalProps> = ({
  isOpen,
  onClose,
  hiddenVenues,
  matchingIds,
  onUnhide,
  onRestoreAll,
  fallbackFocusRef,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const unhideButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [statusAnnouncement, setStatusAnnouncement] = useState<{ text: string; seq: number }>({
    text: '',
    seq: 0,
  });
  const [pendingFocusIndex, setPendingFocusIndex] = useState<number | null>(null);

  const { backdropProps } = useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
    fallbackFocusRef,
  });

  useEffect(() => {
    if (!isOpen) {
      setStatusAnnouncement((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));
      setPendingFocusIndex(null);
    }
  }, [isOpen]);

  const { matchingVenues, otherHiddenVenues, orderedVenues } = useMemo(() => {
    if (!matchingIds || matchingIds.length === 0) {
      return {
        matchingVenues: [] as Venue[],
        otherHiddenVenues: hiddenVenues,
        orderedVenues: hiddenVenues,
      };
    }
    const matchSet = new Set(matchingIds);
    const matching: Venue[] = [];
    const others: Venue[] = [];
    for (const venue of hiddenVenues) {
      if (matchSet.has(venue.id)) {
        matching.push(venue);
      } else {
        others.push(venue);
      }
    }
    return {
      matchingVenues: matching,
      otherHiddenVenues: others,
      orderedVenues: [...matching, ...others],
    };
  }, [hiddenVenues, matchingIds]);

  useEffect(() => {
    if (!isOpen || pendingFocusIndex === null) return;

    if (orderedVenues.length === 0) {
      if (closeButtonRef.current?.isConnected) {
        closeButtonRef.current.focus();
      }
    } else {
      const nextIndex = Math.min(pendingFocusIndex, orderedVenues.length - 1);
      const nextVenue = orderedVenues[nextIndex];
      const targetButton = nextVenue ? unhideButtonRefs.current.get(nextVenue.id) : undefined;
      if (targetButton?.isConnected) {
        targetButton.focus();
      } else if (closeButtonRef.current?.isConnected) {
        closeButtonRef.current.focus();
      }
    }

    setPendingFocusIndex(null);
  }, [isOpen, pendingFocusIndex, orderedVenues]);

  if (!isOpen) return null;

  const handleUnhideClick = (venue: Venue, index: number) => {
    setPendingFocusIndex(index);
    setStatusAnnouncement((prev) => ({
      text: `Restored ${venue.name} to feed`,
      seq: prev.seq + 1,
    }));
    onUnhide(venue.id);
  };

  const renderVenueRow = (venue: Venue, orderedIndex: number, isMatch: boolean) => (
    <li
      key={venue.id}
      data-matching-filter={isMatch ? 'true' : undefined}
      className={
        isMatch
          ? 'flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/40'
          : 'flex items-center justify-between gap-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800/80'
      }
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-sm font-semibold text-white break-words">{venue.name}</h3>
          {isMatch && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 shrink-0">
              Matches current filters
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 mt-0.5">
          <MapPin className="w-3 h-3 text-blue-400 shrink-0" aria-hidden="true" />
          <span>{normalizeNeighborhood(venue.neighborhood)}</span>
          <span aria-hidden="true">•</span>
          <span>{venue.cuisine}</span>
        </div>
      </div>

      <button
        ref={(el) => {
          if (el) {
            unhideButtonRefs.current.set(venue.id, el);
          } else {
            unhideButtonRefs.current.delete(venue.id);
          }
        }}
        type="button"
        onClick={() => handleUnhideClick(venue, orderedIndex)}
        aria-label={`Unhide ${venue.name}`}
        className="shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Unhide</span>
      </button>
    </li>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hidden-places-title"
      {...backdropProps}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-md bg-zinc-900 border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl focus:outline-none"
      >
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {statusAnnouncement.text ? (
            <span key={statusAnnouncement.seq}>{statusAnnouncement.text}</span>
          ) : null}
        </div>

        {/* Header */}
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 id="hidden-places-title" className="font-bold text-white text-base text-balance">Hidden Places</h2>
            <p className="text-xs text-zinc-400 text-pretty">
              {hiddenVenues.length} {hiddenVenues.length === 1 ? 'place' : 'places'} hidden from your feed
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close hidden places dialog"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg bg-zinc-800 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content list */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {hiddenVenues.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-text-muted-neutral text-sm text-pretty">
                No hidden places right now.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Back to feed
              </button>
            </div>
          ) : matchingVenues.length > 0 ? (
            <>
              <section aria-labelledby="hidden-matches-heading" className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <h3
                    id="hidden-matches-heading"
                    className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300"
                  >
                    Matches current filters
                  </h3>
                  <span className="text-[11px] font-medium text-emerald-300/80 tabular-nums">
                    {matchingVenues.length}
                  </span>
                </div>
                <ul className="list-none m-0 p-0 space-y-2.5">
                  {matchingVenues.map((venue, index) => renderVenueRow(venue, index, true))}
                </ul>
              </section>

              {otherHiddenVenues.length > 0 && (
                <section aria-labelledby="hidden-others-heading" className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <h3
                      id="hidden-others-heading"
                      className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                    >
                      Other hidden places
                    </h3>
                    <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                      {otherHiddenVenues.length}
                    </span>
                  </div>
                  <ul className="list-none m-0 p-0 space-y-2.5">
                    {otherHiddenVenues.map((venue, index) =>
                      renderVenueRow(venue, matchingVenues.length + index, false)
                    )}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <ul className="list-none m-0 p-0 space-y-2.5">
              {hiddenVenues.map((venue, index) => renderVenueRow(venue, index, false))}
            </ul>
          )}
        </div>

        {/* Footer */}
        {hiddenVenues.length > 0 && (
          <div className="p-4 border-t border-zinc-800 bg-zinc-900/50">
            <button
              type="button"
              onClick={onRestoreAll}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Unhide All Places</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
