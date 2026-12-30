import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Navigation, Search, X } from 'lucide-react';
import {
  LocationAnchor,
  LocationCatalog,
  resolveManualAnchor,
  validateLocationQuery,
} from '../utils/location';

interface LocationPickerProps {
  userLocation: LocationAnchor | null;
  locationLoading: boolean;
  catalog: LocationCatalog;
  onUseMyLocation: () => void;
  onSelectManualAnchor: (anchor: LocationAnchor) => void;
  onClearLocation: () => void;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}

export const LocationPicker: React.FC<LocationPickerProps> = ({
  userLocation,
  locationLoading,
  catalog,
  onUseMyLocation,
  onSelectManualAnchor,
  onClearLocation,
  onClose,
  triggerRef,
}) => {
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const closeAndReturnFocus = () => {
    onClose();
    triggerRef?.current?.focus();
  };

  useEffect(() => {
    inputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef?.current?.focus();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !dialogRef.current?.contains(target) &&
        !triggerRef?.current?.contains(target)
      ) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [onClose, triggerRef]);

  const trimmed = query.trim();
  const matchedZip = useMemo(
    () => (/^\d{5}$/.test(trimmed) ? resolveManualAnchor({ anchorType: 'zip', value: trimmed }, catalog) : null),
    [trimmed, catalog]
  );

  const filteredNeighborhoods = useMemo(() => {
    if (!trimmed) return catalog.neighborhoodNames;
    const lower = trimmed.toLowerCase();
    return catalog.neighborhoodNames.filter((n) => n.toLowerCase().includes(lower));
  }, [trimmed, catalog.neighborhoodNames]);

  const handleSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const result = validateLocationQuery(query, catalog);
    if (result.anchor) {
      setError(null);
      onSelectManualAnchor(result.anchor);
    } else {
      setError(result.error);
    }
  };

  const activeLabel = userLocation?.kind === 'manual' ? userLocation.label : null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label="Choose starting point"
      className="absolute right-3 sm:right-0 top-full z-50 mt-1.5 sm:mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-700/80 bg-[#121826] p-3.5 shadow-2xl shadow-black/70"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-slate-200">
          Choose starting point
        </h2>
        <button
          type="button"
          onClick={closeAndReturnFocus}
          aria-label="Close location picker"
          className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 transition hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        onClick={onUseMyLocation}
        disabled={locationLoading}
        aria-busy={locationLoading}
        className="flex w-full items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-left text-xs font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <Navigation className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
        <span>{locationLoading ? 'Locating...' : 'Use my location'}</span>
      </button>

      <div className="my-3 border-t border-slate-800" />
      <p className="mb-2 text-[11px] font-medium text-slate-400">Start somewhere else</p>

      <form onSubmit={handleSubmit} className="mb-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            aria-label="Neighborhood or NYC ZIP"
            aria-invalid={error !== null}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Neighborhood or NYC ZIP (e.g. 10014)"
            className="w-full rounded-lg border border-slate-700/80 bg-[#0b0f19] py-1.5 pl-8 pr-2.5 text-xs text-slate-200 placeholder-slate-500 focus:border-sky-500/60 focus:outline-hidden focus:ring-1 focus:ring-sky-500/40"
          />
        </div>
        {error && (
          <p role="alert" className="mt-1.5 text-[11px] text-amber-300 leading-snug">
            {error}
          </p>
        )}
      </form>

      {matchedZip && (
        <button
          type="button"
          onClick={() => onSelectManualAnchor(matchedZip)}
          className="mb-2 flex w-full items-center gap-2 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-left text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
          <span>Use ZIP {matchedZip.kind === 'manual' ? matchedZip.label : trimmed}</span>
        </button>
      )}

      <ul aria-label="NYC Neighborhoods" className="max-h-48 overflow-y-auto space-y-0.5 text-xs">
        {filteredNeighborhoods.map((name) => {
          const isActive = activeLabel === name;
          return (
            <li key={name}>
              <button
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => {
                  const anchor = resolveManualAnchor({ anchorType: 'neighborhood', value: name }, catalog);
                  if (anchor) onSelectManualAnchor(anchor);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isActive
                    ? 'bg-slate-800/90 font-medium text-slate-100'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-slate-100'
                }`}
              >
                <span className="truncate">{name}</span>
              </button>
            </li>
          );
        })}
        {filteredNeighborhoods.length === 0 && !matchedZip && (
          <li className="px-2.5 py-2 text-[11px] text-slate-400">
            {/^\d+$/.test(trimmed)
              ? 'Press Enter to validate ZIP code.'
              : 'No matching NYC neighborhood.'}
          </li>
        )}
      </ul>

      {userLocation && (
        <div className="mt-2.5 border-t border-slate-800 pt-2">
          <button
            type="button"
            onClick={onClearLocation}
            className="w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Clear location
          </button>
        </div>
      )}
    </div>
  );
};
