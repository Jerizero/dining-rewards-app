import React, { useRef } from 'react';
import { X, CreditCard, Check } from 'lucide-react';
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06080C]/85 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-md bg-[#141923] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="p-4 bg-[#10141D] border-b border-slate-800/90 flex items-center justify-between gap-3">
          <div>
            <h2 id="wallet-modal-title" className="font-display text-xl tracking-wide text-slate-50 leading-tight flex items-center gap-2 text-balance">
              <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              My Card Wallet
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 text-pretty">
              Select the cards you carry to optimize dining multipliers
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close card wallet dialog"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 overflow-y-auto">
          {cards.map((card) => {
            const isEnabled = card.enabled !== false;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={isEnabled}
                onClick={() => onToggleCard(card.id)}
                className={`w-full flex items-center justify-between p-3.5 rounded-xl control-toggle text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isEnabled
                    ? 'bg-[#10141D] border-emerald-500/60 shadow-sm'
                    : 'bg-[#141923]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`font-semibold text-sm ${isEnabled ? 'text-slate-50' : 'text-slate-300'}`}>{card.name}</span>
                    {card.rentDayMultiplier && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                        {card.rentDayMultiplier}x Rent Day
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-0.5 tabular-nums ${isEnabled ? 'text-slate-400' : 'text-text-muted'}`}>
                    {card.diningMultiplier}x on dining ({card.pointType})
                  </p>
                </div>

                <div
                  aria-hidden="true"
                  className={`w-6 h-6 rounded-lg flex items-center justify-center control-checkbox ${
                    isEnabled
                      ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                      : 'bg-[#0B0E14] text-transparent'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-slate-800/90 bg-[#10141D]">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 font-semibold text-slate-950 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Save Wallet Setup
          </button>
        </div>
      </div>
    </div>
  );
};
