import React from 'react';
import { Sparkles, EyeOff, Navigation, CreditCard, MessageSquarePlus, Calculator } from 'lucide-react';

interface HeaderProps {
  userLocation?: { lat: number; lng: number } | null;
  isNearMeActive?: boolean;
  locationLoading: boolean;
  onLocateMe: () => void;
  isRentDay: boolean;
  onToggleRentDay: () => void;
  hiddenCount: number;
  onOpenHiddenModal: () => void;
  onOpenWalletModal: () => void;
  onOpenQuickStack?: () => void;
  onOpenImprove: () => void;
  activeCardCount?: number;
  hasBiltCard?: boolean;
  improveButtonRef?: React.RefObject<HTMLButtonElement | null>;
}

export const Header: React.FC<HeaderProps> = ({
  isNearMeActive = false,
  locationLoading,
  onLocateMe,
  isRentDay,
  onToggleRentDay,
  hiddenCount,
  onOpenHiddenModal,
  onOpenWalletModal,
  onOpenQuickStack,
  onOpenImprove,
  activeCardCount = 0,
  hasBiltCard = true,
  improveButtonRef,
}) => {
  const rentDayActive = isRentDay && hasBiltCard;

  return (
    <header className="min-h-14 sm:h-14 py-2 sm:py-0 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 gap-y-2">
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
          disabled={!hasBiltCard}
          aria-pressed={rentDayActive}
          aria-label={
            !hasBiltCard
              ? 'Rent Day, unavailable without Bilt Mastercard'
              : rentDayActive
                ? 'Rent Day 2x, Bilt bonus enabled'
                : 'Rent Day, enable Bilt 2x bonus'
          }
          className={`flex items-center gap-1 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg border transition-[color,background-color,border-color,transform] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            !hasBiltCard
              ? 'bg-slate-800/40 border-slate-800 text-slate-500 opacity-50 cursor-not-allowed'
              : rentDayActive
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 motion-safe:active:scale-95'
                : 'bg-slate-800/70 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 motion-safe:active:scale-95'
          }`}
          title={
            hasBiltCard
              ? 'Bilt Rent Day (1st of month: 2x points up to 1,000 bonus pts)'
              : 'Enable Bilt Mastercard in Wallet to use Rent Day 2x'
          }
        >
          <Sparkles className={`w-3.5 h-3.5 ${rentDayActive ? 'text-amber-300' : 'text-slate-400'}`} aria-hidden="true" />
          <span className="hidden sm:inline">{rentDayActive ? 'Rent Day 2x' : 'Rent Day'}</span>
          <span className="sm:hidden">Rent Day</span>
        </button>

        <button
          type="button"
          onClick={onOpenWalletModal}
          aria-label={`Wallet ${activeCardCount} active ${activeCardCount === 1 ? 'card' : 'cards'}`}
          className="flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-200 hover:text-white hover:bg-slate-800 transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          title="Configure cards and point valuations"
        >
          <CreditCard className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
          <span className="hidden sm:inline">Wallet</span>{' '}
          <span className="tabular-nums text-[11px] font-semibold px-1.5 py-0.2 rounded bg-slate-700/80 text-slate-100">
            {activeCardCount}
          </span>
        </button>

        {onOpenQuickStack && (
          <button
            type="button"
            onClick={onOpenQuickStack}
            className="flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-emerald-300 hover:text-emerald-200 hover:bg-slate-800 hover:border-emerald-500/40 transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            title="Quick Stack Check for unlisted restaurants or live offers"
            aria-label="Stack Check"
          >
            <Calculator className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span className="hidden sm:inline">Stack Check</span>
          </button>
        )}

        <button
          ref={improveButtonRef}
          type="button"
          onClick={onOpenImprove}
          className="flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
            className="flex items-center gap-1 text-xs font-medium px-2 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/80 text-slate-300 hover:text-white transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
            title="Manage hidden venues"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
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
          className={`flex items-center gap-1.5 text-xs font-semibold px-2 sm:px-2.5 py-1.5 rounded-lg border transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            isNearMeActive
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-100'
          }`}
        >
          <Navigation className={`w-3.5 h-3.5 ${locationLoading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
          <span className="hidden sm:inline">{locationLoading ? '...' : 'Near Me'}</span>
        </button>
      </div>
    </header>
  );
};
