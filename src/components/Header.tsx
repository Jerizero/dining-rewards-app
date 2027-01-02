import React from 'react';
import { Sparkles, EyeOff, Navigation, CreditCard, Calculator } from 'lucide-react';

interface HeaderProps {
  isNearMeActive?: boolean;
  locationLoading: boolean;
  onLocateMe: () => void;
  isRentDay: boolean;
  isBiltEnabled?: boolean;
  hiddenCount: number;
  onOpenHiddenModal: () => void;
  onOpenWalletModal: () => void;
  onOpenQuickStack?: () => void;
  activeCardCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  isNearMeActive = false,
  locationLoading,
  onLocateMe,
  isRentDay,
  isBiltEnabled,
  hiddenCount,
  onOpenHiddenModal,
  onOpenWalletModal,
  onOpenQuickStack,
  activeCardCount,
}) => {
  const biltEnabled = isBiltEnabled ?? true;
  const rentDayActive = isRentDay && biltEnabled;

  return (
    <header className="min-h-14 sm:h-14 py-2.5 sm:py-0 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center">
      <div className="max-w-7xl mx-auto w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 gap-y-2">
        <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0">
          <h1 className="font-display text-[22px] sm:text-2xl tracking-normal text-slate-50 italic text-balance sm:truncate sm:whitespace-nowrap">
            Dining Arbitrage
          </h1>
          <span className="hidden sm:inline-block text-[10px] font-mono tracking-widest uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
            NYC
          </span>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 w-full sm:w-auto shrink-0">
          {rentDayActive && (
            <button
              type="button"
              onClick={onOpenWalletModal}
              aria-label="Rent Day 2x, Bilt bonus active"
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-full sm:rounded-lg border bg-amber-500/20 border-amber-400/60 text-amber-200 transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              title="Bilt Rent Day 2x active — manage in Wallet"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Rent Day 2x</span>
            </button>
          )}

        <button
          type="button"
          onClick={onOpenWalletModal}
          aria-label={
            activeCardCount !== undefined
              ? `Wallet ${activeCardCount} active ${activeCardCount === 1 ? 'card' : 'cards'}`
              : 'Wallet'
          }
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-full sm:rounded-lg bg-[#151B26] sm:bg-slate-800/70 border border-slate-700/80 text-slate-200 hover:text-white hover:bg-slate-800 transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          title="Configure cards and point valuations"
        >
          <CreditCard className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Wallet</span>
          {activeCardCount !== undefined && (
            <>
              {' '}
              <span className="tabular-nums text-[11px] font-semibold px-1.5 py-0.2 rounded bg-slate-700/80 text-slate-100">
                {activeCardCount}
              </span>
            </>
          )}
        </button>

        {onOpenQuickStack && (
          <button
            type="button"
            onClick={onOpenQuickStack}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-full sm:rounded-lg bg-[#151B26] sm:bg-slate-800/70 border border-slate-700/80 text-emerald-300 hover:text-emerald-200 hover:bg-slate-800 hover:border-emerald-500/40 transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            title="Quick Stack Check for unlisted restaurants or live offers"
            aria-label="Stack Check"
          >
            <Calculator className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Stack Check</span>
          </button>
        )}

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={onOpenHiddenModal}
            aria-label={`Manage ${hiddenCount} hidden ${hiddenCount === 1 ? 'place' : 'places'}`}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1 text-xs font-medium px-3 sm:px-2 py-2 sm:py-1.5 rounded-full sm:rounded-lg bg-[#151B26] sm:bg-slate-800/70 border border-slate-700/80 text-slate-200 sm:text-slate-300 hover:text-white transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
            title="Manage hidden venues"
          >
            <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{hiddenCount}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onLocateMe}
          disabled={locationLoading}
          aria-busy={locationLoading}
          aria-pressed={isNearMeActive}
          aria-label={locationLoading ? 'Locating nearby venues' : 'Near Me'}
          title="Near Me"
          className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-full sm:rounded-lg border transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            isNearMeActive
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-[#151B26] sm:bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-100'
          }`}
        >
          <Navigation className={`w-3.5 h-3.5 shrink-0 ${locationLoading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
          <span className="whitespace-nowrap">{locationLoading ? '...' : 'Near Me'}</span>
        </button>
        </div>
      </div>
    </header>
  );
};
