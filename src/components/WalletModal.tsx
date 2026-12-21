import React, { useRef, useState } from 'react';
import { X, Wallet, Check } from 'lucide-react';
import { CardProfile, DiningProgram } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardProfile[];
  onToggleCard: (id: string) => void;
  enabledPrograms: ReadonlySet<DiningProgram>;
  onToggleProgram: (program: DiningProgram) => void;
}

const DINING_PROGRAM_ITEMS: ReadonlyArray<{
  id: DiningProgram;
  label: string;
  subtitle: string;
}> = [
  { id: 'inKind', label: 'inKind', subtitle: 'In-app prepaid check payment · 20-25% back' },
  { id: 'Seated', label: 'Seated', subtitle: 'Activate or book for dining rewards · up to 30% back' },
  { id: 'Bilt', label: 'Bilt Dining', subtitle: 'Card-linked neighborhood dining · 3x-6x points' },
  { id: 'Blackbird', label: 'Blackbird', subtitle: 'Table tap check-in · earn $FLY and perks' },
  { id: 'Resy Rewards', label: 'Resy Rewards', subtitle: 'Amex card-linked Resy bonus · +4x points' },
];

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  cards,
  onToggleCard,
  enabledPrograms,
  onToggleProgram,
}) => {
  const [activeTab, setActiveTab] = useState<'cards' | 'programs'>('cards');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cardsTabRef = useRef<HTMLButtonElement>(null);
  const programsTabRef = useRef<HTMLButtonElement>(null);

  useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
  });

  if (!isOpen) return null;

  const enabledCardCount = cards.filter((c) => c.enabled !== false).length;

  const tabs: ReadonlyArray<{ id: 'cards' | 'programs'; label: string; ref: React.RefObject<HTMLButtonElement | null> }> = [
    { id: 'cards', label: `Cards (${enabledCardCount})`, ref: cardsTabRef },
    { id: 'programs', label: `Dining Programs (${enabledPrograms.size})`, ref: programsTabRef },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowLeft'
        ? activeTab === 'cards' ? 'programs' : 'cards'
        : e.key === 'Home' ? 'cards'
        : e.key === 'End' ? 'programs'
        : null;
    if (!next) return;
    e.preventDefault();
    setActiveTab(next);
    (next === 'cards' ? cardsTabRef : programsTabRef).current?.focus();
  };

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
        <div className="p-4 border-b border-zinc-800 flex items-start justify-between gap-3">
          <div>
            <h2 id="wallet-modal-title" className="font-bold text-white text-base flex items-center gap-2 text-balance">
              <Wallet className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
              My Wallet
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 text-pretty">
              Select your cards and dining programs to personalize rankings
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close card wallet dialog"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg bg-zinc-800 transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-1">
          <div role="tablist" aria-label="Wallet categories" className="grid grid-cols-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={tab.ref}
                  id={`wallet-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`wallet-tabpanel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={handleTabKeyDown}
                  className={`py-1.5 px-2 sm:px-3 rounded-lg text-xs font-medium transition-colors duration-150 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    selected ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={activeTab === 'cards' ? 'wallet-tabpanel-cards' : 'wallet-tabpanel-programs'}
          role="tabpanel"
          aria-labelledby={activeTab === 'cards' ? 'wallet-tab-cards' : 'wallet-tab-programs'}
          className="p-4 space-y-2.5 overflow-y-auto"
        >
          {activeTab === 'cards' && cards.map((card) => {
            const isEnabled = card.enabled !== false;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={isEnabled}
                onClick={() => onToggleCard(card.id)}
                className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl control-toggle text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isEnabled
                    ? 'bg-zinc-950 border-blue-500/50 shadow-sm'
                    : 'bg-zinc-900'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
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
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 control-checkbox ${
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
          {activeTab === 'programs' && DINING_PROGRAM_ITEMS.map((program) => {
            const isEnabled = enabledPrograms.has(program.id);
            return (
              <button
                key={program.id}
                type="button"
                aria-pressed={isEnabled}
                onClick={() => onToggleProgram(program.id)}
                className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl control-toggle text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isEnabled ? 'bg-zinc-950 border-blue-500/50 shadow-sm' : 'bg-zinc-900'
                }`}
              >
                <div className="min-w-0">
                  <span className={`block font-semibold text-sm ${isEnabled ? 'text-white' : 'text-zinc-300'}`}>{program.label}</span>
                  <p className={`text-xs mt-0.5 text-pretty ${isEnabled ? 'text-zinc-400' : 'text-text-muted-neutral'}`}>{program.subtitle}</p>
                </div>
                <div
                  aria-hidden="true"
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 control-checkbox ${
                    isEnabled ? 'bg-blue-600 border-blue-500 text-white' : 'bg-zinc-800 text-transparent'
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
