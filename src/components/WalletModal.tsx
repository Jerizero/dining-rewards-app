import React, { useRef, useState } from 'react';
import { X, CreditCard, Check, Trash, RotateCcw, TriangleAlert } from 'lucide-react';
import { CardProfile, PointType, PointValuations } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { DEFAULT_POINT_VALUATIONS, MIN_MULTIPLIER, MAX_MULTIPLIER, clampMultiplier, clampValuation, getPointCpp } from '../utils/calculator';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardProfile[];
  valuations: PointValuations;
  onToggleCard: (id: string) => void;
  onUpdateCardMultiplier: (id: string, multiplier: number) => void;
  onAddCustomCard: (card: CardProfile) => void;
  onDeleteCustomCard: (id: string) => void;
  onUpdateValuations: (valuations: PointValuations) => void;
}

const POINT_TYPES: PointType[] = ['Amex MR', 'Bilt Points', 'Chase UR', 'CapOne Miles', 'Cash Back'];

const VALUATION_PRESETS: Array<{ label: string; values: PointValuations }> = [
  { label: 'Cash 1.0¢', values: { 'Amex MR': 1.0, 'Bilt Points': 1.0, 'Chase UR': 1.0, 'CapOne Miles': 1.0, 'Cash Back': 1.0 } },
  { label: 'Balanced 1.5¢', values: { 'Amex MR': 1.5, 'Bilt Points': 1.5, 'Chase UR': 1.5, 'CapOne Miles': 1.5, 'Cash Back': 1.0 } },
  { label: 'Transfer Max', values: { 'Amex MR': 2.0, 'Bilt Points': 2.0, 'Chase UR': 2.0, 'CapOne Miles': 1.85, 'Cash Back': 1.0 } },
];

function formatCpp(cpp: number): string {
  return Number.isInteger(cpp * 10) ? cpp.toFixed(1) : cpp.toFixed(2);
}

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  cards,
  valuations,
  onToggleCard,
  onUpdateCardMultiplier,
  onAddCustomCard,
  onDeleteCustomCard,
  onUpdateValuations,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<'cards' | 'valuations'>('cards');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editingMultValue, setEditingMultValue] = useState('');
  const [cppDrafts, setCppDrafts] = useState<Partial<Record<PointType, string>>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMultiplier, setNewMultiplier] = useState('3');
  const [newPointType, setNewPointType] = useState<PointType>('Cash Back');

  const { backdropProps } = useDialogA11y({ isOpen, onClose, containerRef: dialogRef, initialFocusRef: closeButtonRef });

  if (!isOpen) return null;

  const activeCount = cards.filter((c) => c.enabled !== false).length;

  const commitMultiplierEdit = (cardId: string) => {
    const parsed = parseFloat(editingMultValue);
    if (Number.isFinite(parsed)) {
      onUpdateCardMultiplier(cardId, clampMultiplier(parsed));
    }
    setEditingCardId(null);
  };

  const handleAddSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const mult = clampMultiplier(parseFloat(newMultiplier), 3);
    onAddCustomCard({ id: `custom-${Date.now()}`, name: trimmed, diningMultiplier: mult, pointType: newPointType, enabled: true, isCustom: true });
    setNewName('');
    setNewMultiplier('3');
    setNewPointType('Cash Back');
    setShowAddForm(false);
  };

  const clearCppDraft = (pt: PointType) => {
    setCppDrafts((prev) => {
      if (!(pt in prev)) return prev;
      const next = { ...prev };
      delete next[pt];
      return next;
    });
  };

  const commitCppEdit = (pt: PointType) => {
    const raw = cppDrafts[pt];
    if (raw === undefined) return;
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed)) {
      onUpdateValuations({ ...valuations, [pt]: clampValuation(parsed, DEFAULT_POINT_VALUATIONS[pt]) });
    }
    clearCppDraft(pt);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      {...backdropProps}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06080C]/85 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-md bg-[#141923] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="p-4 bg-[#10141D] border-b border-slate-800/90 flex items-start justify-between gap-3">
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
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors duration-150 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-2 bg-[#141923]">
          <div
            role="tablist"
            aria-label="Wallet configuration views"
            className="grid grid-cols-2 p-1 bg-[#10141D] border border-slate-800/90 rounded-xl"
          >
            <button
              id="wallet-tab-cards"
              type="button"
              role="tab"
              aria-selected={activeTab === 'cards'}
              aria-controls="wallet-panel-cards"
              onClick={() => setActiveTab('cards')}
              className={`py-1.5 px-3 text-xs font-medium rounded-lg transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                activeTab === 'cards'
                  ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              My Cards
            </button>
            <button
              id="wallet-tab-valuations"
              type="button"
              role="tab"
              aria-selected={activeTab === 'valuations'}
              aria-controls="wallet-panel-valuations"
              onClick={() => setActiveTab('valuations')}
              className={`py-1.5 px-3 text-xs font-medium rounded-lg transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                activeTab === 'valuations'
                  ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Point Values (cpp)
            </button>
          </div>
        </div>

        {activeTab === 'cards' ? (
          <div
            id="wallet-panel-cards"
            role="tabpanel"
            aria-labelledby="wallet-tab-cards"
            className="px-4 pb-4 pt-1 space-y-2.5 overflow-y-auto flex-1"
          >
            {activeCount === 0 && (
              <div
                role="status"
                className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200"
              >
                <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>All cards are off. Rankings fall back to all configured cards until you enable at least one.</span>
              </div>
            )}

            {cards.map((card) => {
              const isEnabled = card.enabled !== false;
              const cpp = getPointCpp(card.pointType, valuations);
              const effectivePct = (card.diningMultiplier * cpp).toFixed(1);
              const isEditing = editingCardId === card.id;

              return (
                <div
                  key={card.id}
                  className={`flex items-center justify-between gap-2 p-3.5 rounded-xl border transition-[color,background-color,border-color] duration-150 ${
                    isEnabled
                      ? 'bg-[#10141D] border-emerald-500/60 shadow-sm'
                      : 'bg-[#141923] border-slate-800/90'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-semibold text-sm ${isEnabled ? 'text-slate-50' : 'text-slate-300'}`}>
                        {card.name}
                      </span>
                      {card.rentDayMultiplier && card.rentDayMultiplier > card.diningMultiplier && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                          {card.rentDayMultiplier}x Rent Day
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`text-xs tabular-nums ${isEnabled ? 'text-slate-400' : 'text-text-muted'}`}>
                        {card.diningMultiplier}x {card.pointType} · ~{effectivePct}% at {formatCpp(cpp)}¢
                      </span>
                      {isEditing ? (
                        <input
                          type="number"
                          aria-label={`Dining multiplier for ${card.name}`}
                          min={MIN_MULTIPLIER}
                          max={MAX_MULTIPLIER}
                          step={0.5}
                          value={editingMultValue}
                          autoFocus
                          onChange={(e) => setEditingMultValue(e.target.value)}
                          onBlur={() => commitMultiplierEdit(card.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitMultiplierEdit(card.id);
                            if (e.key === 'Escape') setEditingCardId(null);
                          }}
                          className="w-16 px-1.5 py-0.5 rounded-md text-xs font-medium bg-[#0B0E14] text-slate-50 border border-emerald-500 tabular-nums focus:outline-hidden"
                        />
                      ) : (
                        <button
                          type="button"
                          aria-label={`Edit ${card.name} dining multiplier (${card.diningMultiplier}x)`}
                          onClick={() => {
                            setEditingCardId(card.id);
                            setEditingMultValue(String(card.diningMultiplier));
                          }}
                          className="inline-flex items-center min-h-6 px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-800/70 hover:bg-slate-800 text-slate-300 border border-slate-700/80 tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                          title="Edit dining multiplier"
                        >
                          {card.diningMultiplier}x
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {card.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomCard(card.id)}
                        aria-label={`Delete ${card.name}`}
                        title="Remove custom card"
                        className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <Trash className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-pressed={isEnabled}
                      aria-label={`${isEnabled ? 'Disable' : 'Enable'} ${card.name}`}
                      onClick={() => onToggleCard(card.id)}
                      className={`w-6 h-6 rounded-lg flex items-center justify-center control-checkbox focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isEnabled
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                          : 'bg-[#0B0E14] text-transparent'
                      }`}
                    >
                      <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}

            {showAddForm ? (
              <form
                onSubmit={handleAddSubmit}
                className="p-3.5 rounded-xl bg-[#10141D] border border-slate-700/80 space-y-2.5"
              >
                <div>
                  <label htmlFor="custom-card-name" className="block text-[11px] font-medium text-slate-300 mb-1">
                    Card name
                  </label>
                  <input
                    id="custom-card-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Citi Custom Cash"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700/80 text-xs text-slate-50 placeholder:text-slate-500 focus:outline-hidden focus:ring-2 focus:ring-emerald-400"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="custom-card-mult" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Dining multiplier
                    </label>
                    <input
                      id="custom-card-mult"
                      type="number"
                      min={MIN_MULTIPLIER}
                      max={MAX_MULTIPLIER}
                      step={0.5}
                      required
                      value={newMultiplier}
                      onChange={(e) => setNewMultiplier(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700/80 text-xs text-slate-50 tabular-nums focus:outline-hidden focus:ring-2 focus:ring-emerald-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="custom-card-type" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Point ecosystem
                    </label>
                    <select
                      id="custom-card-type"
                      value={newPointType}
                      onChange={(e) => setNewPointType(e.target.value as PointType)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700/80 text-xs text-slate-50 focus:outline-hidden focus:ring-2 focus:ring-emerald-400"
                    >
                      {POINT_TYPES.map((pt) => (
                        <option key={pt} value={pt}>
                          {pt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 bg-slate-800 hover:bg-slate-700 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 transition-colors"
                  >
                    Add Card
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="w-full py-2.5 px-4 rounded-xl border border-dashed border-slate-700/80 hover:border-slate-500 bg-transparent hover:bg-slate-800/40 text-xs font-medium text-slate-300 hover:text-slate-100 transition-colors flex items-center justify-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                + Add Custom Card
              </button>
            )}
          </div>
        ) : (
          <div
            id="wallet-panel-valuations"
            role="tabpanel"
            aria-labelledby="wallet-tab-valuations"
            className="px-4 pb-4 pt-1 space-y-3 overflow-y-auto flex-1"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {VALUATION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setCppDrafts({});
                    onUpdateValuations({ ...preset.values });
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#10141D] hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCppDrafts({});
                  onUpdateValuations({ ...DEFAULT_POINT_VALUATIONS });
                }}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reset defaults
              </button>
            </div>

            <div className="space-y-2">
              {POINT_TYPES.map((pt) => {
                const inputId = `cpp-${pt.toLowerCase().replace(/\s+/g, '-')}`;
                return (
                  <div
                    key={pt}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#10141D] border border-slate-800/90"
                  >
                    <div>
                      <label htmlFor={inputId} className="text-sm font-medium text-slate-50">
                        {pt}
                      </label>
                      <p className="text-[11px] text-text-muted tabular-nums">
                        Default {formatCpp(DEFAULT_POINT_VALUATIONS[pt])}¢/pt
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={inputId}
                        type="text"
                        inputMode="decimal"
                        value={cppDrafts[pt] ?? String(valuations[pt])}
                        onChange={(e) =>
                          setCppDrafts((prev) => ({ ...prev, [pt]: e.target.value }))
                        }
                        onBlur={() => commitCppEdit(pt)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitCppEdit(pt);
                          if (e.key === 'Escape') clearCppDraft(pt);
                        }}
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700/80 text-sm text-right text-slate-50 tabular-nums focus:outline-hidden focus:ring-2 focus:ring-emerald-400"
                      />
                      <span className="text-xs text-slate-400 w-8">¢/pt</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="px-4 py-3.5 border-t border-slate-800/90 bg-[#10141D] flex items-center justify-between gap-4">
          <span className="text-xs text-text-muted">Changes saved automatically</span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 font-semibold text-slate-950 text-xs shadow-sm transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
