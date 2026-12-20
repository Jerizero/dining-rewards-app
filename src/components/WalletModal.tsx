import React from 'react';
import { CreditCard, Check } from 'lucide-react';
import { CardProfile } from '../types';
import { ModalDialog } from './ModalDialog';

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
  return (
    <ModalDialog
      isOpen={isOpen} onClose={onClose} titleId="wallet-modal-title"
      title={<><CreditCard className="w-4 h-4 text-blue-400" aria-hidden="true" />My Card Wallet</>}
      titleClassName="font-bold text-white text-base flex items-center gap-2 text-balance"
      subtitle="Select the cards you carry to optimize dining multipliers"
      closeLabel="Close card wallet dialog"
    >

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
                    ? 'bg-zinc-950 border-blue-500/50 shadow-sm'
                    : 'bg-zinc-900'
                }`}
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
    </ModalDialog>
  );
};
