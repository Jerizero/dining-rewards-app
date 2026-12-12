import React, { useRef } from 'react';
import { X, CreditCard, Check, Info, Lock } from 'lucide-react';
import { CardProfile } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardProfile[];
  onToggleCard: (id: string) => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  cards,
  onToggleCard,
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

  const activeCount = cards.filter((c) => c.enabled !== false).length;
  const isAtMinimum = activeCount <= 1;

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
          {isAtMinimum && (
            <div
              id="wallet-min-card-notice"
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-950/50 border border-amber-500/30 text-amber-200 text-xs leading-snug"
            >
              <Info className="w-3.5 h-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="font-medium text-pretty">
                At least one card must remain active to calculate card stacks.
              </span>
            </div>
          )}

          {cards.map((card) => {
            const isEnabled = card.enabled !== false;
            const isOnlyActive = isEnabled && isAtMinimum;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={isEnabled}
                aria-describedby={isOnlyActive ? 'wallet-min-card-notice' : undefined}
                onClick={() => onToggleCard(card.id)}
                className={`w-full flex items-center justify-between p-3.5 rounded-xl border text-left transition-[color,background-color,border-color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isOnlyActive
                    ? 'bg-zinc-950 border-blue-500/80 shadow-[0_0_0_1px_rgba(37,99,235,0.2)]'
                    : isEnabled
                      ? 'bg-zinc-950 border-blue-500/50 shadow-sm'
                      : 'bg-zinc-900/70 border-zinc-800/80 opacity-80 hover:opacity-100 hover:border-zinc-700'
                }`}
              >
                <div className="min-w-0 pr-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-semibold text-sm ${isEnabled ? 'text-white' : 'text-zinc-300'}`}>{card.name}</span>
                    {card.rentDayMultiplier && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                        {card.rentDayMultiplier}x Rent Day
                      </span>
                    )}
                    {isOnlyActive && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-zinc-800 text-zinc-300 border border-zinc-700 leading-none">
                        <Lock className="w-2.5 h-2.5 text-zinc-300" aria-hidden="true" />
                        Min 1
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-0.5 tabular-nums ${isEnabled ? 'text-zinc-400' : 'text-text-muted-neutral'}`}>
                    {card.diningMultiplier}x on dining ({card.pointType})
                  </p>
                </div>

                <div
                  aria-hidden="true"
                  className={`w-6 h-6 rounded-lg flex items-center justify-center border shrink-0 transition-colors duration-150 ${
                    isEnabled
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'border-zinc-700 bg-zinc-800 text-transparent'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                </div>
              </button>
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
