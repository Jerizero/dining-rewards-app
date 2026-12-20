import React from 'react';
import { Sparkles, EyeOff, Navigation, MapPin, CreditCard, MessageSquarePlus } from 'lucide-react';
import { LocationAnchor, LocationCatalog } from '../utils/location';
import { LocationPicker } from './LocationPicker';

interface HeaderProps {
  userLocation: LocationAnchor | { lat: number; lng: number } | null;
  locationLoading: boolean;
  onLocateMe: () => void;
  isRentDay: boolean;
  onToggleRentDay: () => void;
  hiddenCount: number;
  onOpenHiddenModal: () => void;
  onOpenWalletModal: () => void;
  onOpenImprove: () => void;
  improveButtonRef?: React.RefObject<HTMLButtonElement | null>;
  isLocationPickerOpen?: boolean;
  onToggleLocationPicker?: () => void;
  onCloseLocationPicker?: () => void;
  onSelectManualAnchor?: (anchor: LocationAnchor) => void;
  onClearLocation?: () => void;
  locationCatalog?: LocationCatalog;
  locationTriggerRef?: React.RefObject<HTMLButtonElement | null>;
}

export const Header: React.FC<HeaderProps> = ({
  userLocation,
  locationLoading,
  onLocateMe,
  isRentDay,
  onToggleRentDay,
  hiddenCount,
  onOpenHiddenModal,
  onOpenWalletModal,
  onOpenImprove,
  improveButtonRef,
  isLocationPickerOpen = false,
  onToggleLocationPicker,
  onCloseLocationPicker,
  onSelectManualAnchor,
  onClearLocation,
  locationCatalog,
  locationTriggerRef,
}) => {
  const manualLabel =
    userLocation && 'kind' in userLocation && userLocation.kind === 'manual'
      ? userLocation.label
      : null;
  const nearLabel = manualLabel ? `Near ${manualLabel}` : 'Near Me';
  const anchorForPicker: LocationAnchor | null =
    userLocation && 'kind' in userLocation
      ? userLocation
      : userLocation
        ? { kind: 'gps', ...userLocation }
        : null;

  return (
    <header className="relative z-20 min-h-14 sm:h-14 py-2 sm:py-0 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 gap-y-2">
      <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0">
        <h1 className="font-display text-lg sm:text-2xl tracking-normal text-slate-50 italic text-balance sm:truncate sm:whitespace-nowrap">
          Dining Arbitrage
        </h1>
        <span className="hidden sm:inline-block text-[10px] font-mono tracking-widest uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
          NYC
        </span>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleRentDay}
          aria-pressed={isRentDay}
          aria-label={isRentDay ? 'Bilt Rent Day 2x enabled' : 'Enable Bilt Rent Day 2x'}
          className={`flex items-center gap-1 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg border transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            isRentDay
              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
              : 'bg-slate-800/70 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800'
          }`}
          title="Bilt Rent Day (1st of month: 2x points up to 1,000 bonus pts)"
        >
          <Sparkles className={`w-3.5 h-3.5 ${isRentDay ? 'text-amber-300' : 'text-slate-400'}`} aria-hidden="true" />
          <span className="hidden sm:inline">{isRentDay ? 'Rent Day 2x' : 'Rent Day'}</span>
          <span className="sm:hidden">2x</span>
        </button>

        <button
          type="button"
          onClick={onOpenWalletModal}
          aria-label="Open card wallet"
          className="flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-200 hover:text-white hover:bg-slate-800 transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          title="Configure cards"
        >
          <CreditCard className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
          <span className="hidden sm:inline">Wallet</span>
        </button>

        <button
          ref={improveButtonRef}
          type="button"
          onClick={onOpenImprove}
          className="flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          title="Improve app / report an issue"
          aria-label="Improve"
        >
          <MessageSquarePlus className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
          <span className="hidden sm:inline">Improve</span>
        </button>

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={onOpenHiddenModal}
            aria-label={`Manage ${hiddenCount} hidden ${hiddenCount === 1 ? 'place' : 'places'}`}
            className="flex items-center gap-1 text-xs font-medium px-2 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-300 hover:text-white transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
            title="Manage hidden venues"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{hiddenCount}</span>
          </button>
        )}

        <div className="relative">
          <button
            ref={locationTriggerRef}
            type="button"
            onClick={onToggleLocationPicker ?? onLocateMe}
            disabled={locationLoading}
            aria-busy={locationLoading}
            aria-haspopup={onToggleLocationPicker ? 'dialog' : undefined}
            aria-expanded={onToggleLocationPicker ? isLocationPickerOpen : undefined}
            aria-label={locationLoading ? 'Locating nearby venues' : nearLabel}
            title={nearLabel}
            className={`flex items-center gap-1.5 text-xs font-semibold px-2 sm:px-2.5 py-1.5 rounded-lg border transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              userLocation || isLocationPickerOpen
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-100'
            }`}
          >
            {manualLabel && !locationLoading ? (
              <MapPin className="w-3.5 h-3.5 shrink-0 text-sky-300" aria-hidden="true" />
            ) : (
              <Navigation className={`w-3.5 h-3.5 shrink-0 ${locationLoading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            )}
            <span className="hidden sm:inline max-w-[140px] truncate">
              {locationLoading ? '...' : nearLabel}
            </span>
          </button>

          {isLocationPickerOpen &&
            locationCatalog &&
            onSelectManualAnchor &&
            onClearLocation &&
            onCloseLocationPicker && (
              <LocationPicker
                userLocation={anchorForPicker}
                locationLoading={locationLoading}
                catalog={locationCatalog}
                onUseMyLocation={onLocateMe}
                onSelectManualAnchor={onSelectManualAnchor}
                onClearLocation={onClearLocation}
                onClose={onCloseLocationPicker}
                triggerRef={locationTriggerRef}
              />
            )}
        </div>
      </div>
    </header>
  );
};
