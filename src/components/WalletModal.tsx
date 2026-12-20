import React, { useRef } from 'react';
import { X, CreditCard, Check, Sparkles } from 'lucide-react';
import { CardProfile } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardProfile[];
  onToggleCard: (id: string) => void;
  isRentDay?: boolean;
  onToggleRentDay?: () => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  cards,
  onToggleCard,
  isRentDay = false,
  onToggleRentDay,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
  });

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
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
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 id="wallet-modal-title" className="font-bold text-white text-base flex items-center gap-2 text-balance">
              <CreditCard className="w-4 h-4 text-blue-400" aria-hidden="true" />
              My Card Wallet
            </h2>
            <p className="text-xs text-zinc-400 text-pretty">
              Select the cards you carry to optimize dining multipliers
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close card wallet dialog"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg bg-zinc-800 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 overflow-y-auto">
          {cards.map((card) => {
            const isEnabled = card.enabled !== false;
            const hasRentDayControl = Boolean(card.rentDayMultiplier && onToggleRentDay);
            return (
              <div
                key={card.id}
                className={`rounded-xl control-toggle overflow-hidden ${
                  isEnabled
                    ? 'bg-zinc-950 border-blue-500/50 shadow-sm'
                    : 'bg-zinc-900'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={isEnabled}
                  onClick={() => onToggleCard(card.id)}
                  className="w-full flex items-center justify-between p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`font-semibold text-sm ${isEnabled ? 'text-white' : 'text-zinc-300'}`}>{card.name}</span>
                      {card.rentDayMultiplier && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                          {card.rentDayMultiplier}x Rent Day
                        </span>
                      )}
                    </div>
                    <p className={`text-xs mt-0.5 tabular-nums ${isEnabled ? 'text-zinc-400' : 'text-text-muted-neutral'}`}>
                      {card.diningMultiplier}x on dining ({card.pointType})
                    </p>
                  </div>

                  <div
                    aria-hidden="true"
                    className={`w-6 h-6 rounded-lg flex items-center justify-center control-checkbox ${
                      isEnabled
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-zinc-800 text-transparent'
                    }`}
                  >
                    <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                  </div>
                </button>

                {hasRentDayControl && (
                  <div className="px-3.5 py-2.5 border-t border-zinc-800/80 flex items-center justify-between gap-2 bg-zinc-950/60">
                    <span className="text-[11px] text-zinc-400">
                      Rent Day (1st of month: 2x pts up to 1,000 bonus)
                    </span>
                    <button
                      type="button"
                      onClick={onToggleRentDay}
                      disabled={!isEnabled}
                      aria-pressed={Boolean(isRentDay && isEnabled)}
                      aria-label={isRentDay ? 'Bilt Rent Day 2x enabled' : 'Enable Bilt Rent Day 2x'}
                      title="Bilt Rent Day (1st of month: 2x points up to 1,000 bonus pts)"
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed ${
                        isRentDay && isEnabled
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-zinc-800/80 border-zinc-700 text-zinc-300 hover:text-white hover:bg-zinc-800'
                      }`}
                    >
                      <Sparkles
                        className={`w-3.5 h-3.5 ${isRentDay && isEnabled ? 'text-amber-300' : 'text-zinc-400'}`}
                        aria-hidden="true"
                      />
                      <span>{isRentDay && isEnabled ? 'Rent Day 2x' : 'Rent Day'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="p-4 border-t border-zinc-800 bg-zinc-900/60">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 font-semibold text-white text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Save Wallet Setup
          </button>
        </div>
      </div>
    </div>
  );
};
