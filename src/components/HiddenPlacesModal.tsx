import React, { RefObject, useEffect, useRef, useState } from 'react';
import { X, Eye, RotateCcw, MapPin } from 'lucide-react';
import { Venue } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface HiddenPlacesModalProps {
  isOpen: boolean;
  onClose: () => void;
  hiddenVenues: Venue[];
  onUnhide: (id: string) => void;
  onRestoreAll: () => void;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
}

export const HiddenPlacesModal: React.FC<HiddenPlacesModalProps> = ({
  isOpen,
  onClose,
  hiddenVenues,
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

  useDialogA11y({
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

  useEffect(() => {
    if (!isOpen || pendingFocusIndex === null) return;

    if (hiddenVenues.length === 0) {
      if (closeButtonRef.current?.isConnected) {
        closeButtonRef.current.focus();
      }
    } else {
      const nextIndex = Math.min(pendingFocusIndex, hiddenVenues.length - 1);
      const nextVenue = hiddenVenues[nextIndex];
      const targetButton = nextVenue ? unhideButtonRefs.current.get(nextVenue.id) : undefined;
      if (targetButton?.isConnected) {
        targetButton.focus();
      } else if (closeButtonRef.current?.isConnected) {
        closeButtonRef.current.focus();
      }
    }

    setPendingFocusIndex(null);
  }, [isOpen, pendingFocusIndex, hiddenVenues]);

  if (!isOpen) return null;

  const handleUnhideClick = (venue: Venue, index: number) => {
    setPendingFocusIndex(index);
    setStatusAnnouncement((prev) => ({
      text: `Restored ${venue.name} to feed`,
      seq: prev.seq + 1,
    }));
    onUnhide(venue.id);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hidden-places-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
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
        <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
          {hiddenVenues.length === 0 ? (
            <div className="text-center py-8 text-text-muted-neutral text-sm text-pretty">
              No hidden places right now.
            </div>
          ) : (
            <ul className="list-none m-0 p-0 space-y-2.5">
              {hiddenVenues.map((venue, index) => (
                <li
                  key={venue.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-zinc-950 border border-zinc-800/80"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-white">{venue.name}</h3>
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5">
                      <MapPin className="w-3 h-3 text-blue-400" aria-hidden="true" />
                      <span>{venue.neighborhood}</span>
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
                    onClick={() => handleUnhideClick(venue, index)}
                    aria-label={`Unhide ${venue.name}`}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Unhide</span>
                  </button>
                </li>
              ))}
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
