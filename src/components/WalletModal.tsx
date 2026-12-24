import React, { useEffect, useRef, useState } from 'react';
import { X, Wallet, Check, Trash, RotateCcw, TriangleAlert } from 'lucide-react';
import { CardProfile, DiningProgram, PointType, PointValuations } from '../types';
import { ALL_DINING_PROGRAMS } from '../utils/storage';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { DEFAULT_POINT_VALUATIONS, MIN_MULTIPLIER, MAX_MULTIPLIER, clampMultiplier, clampValuation, getPointCpp } from '../utils/calculator';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: CardProfile[];
  valuations?: PointValuations;
  onToggleCard: (id: string) => void;
  enabledPrograms?: ReadonlySet<DiningProgram>;
  onToggleProgram?: (program: DiningProgram) => void;
  initialTab?: 'cards' | 'programs' | 'valuations';
  onUpdateCardMultiplier?: (id: string, multiplier: number) => void;
  onAddCustomCard?: (card: CardProfile) => void;
  onDeleteCustomCard?: (id: string) => void;
  onUpdateValuations?: (valuations: PointValuations) => void;
}

const DEFAULT_ENABLED_PROGRAMS: ReadonlySet<DiningProgram> = new Set<DiningProgram>(ALL_DINING_PROGRAMS);
const NOOP = () => {};

const POINT_TYPES = Object.keys(DEFAULT_POINT_VALUATIONS) as PointType[];

const VALUATION_PRESETS: Array<{ label: string; values: PointValuations }> = [
  { label: 'Cash 1.0¢', values: { 'Amex MR': 1.0, 'Bilt Points': 1.0, 'Chase UR': 1.0, 'CapOne Miles': 1.0, 'Cash Back': 1.0 } },
  { label: 'Balanced 1.5¢', values: { 'Amex MR': 1.5, 'Bilt Points': 1.5, 'Chase UR': 1.5, 'CapOne Miles': 1.5, 'Cash Back': 1.0 } },
  { label: 'Transfer Max', values: { 'Amex MR': 2.0, 'Bilt Points': 2.0, 'Chase UR': 2.0, 'CapOne Miles': 1.85, 'Cash Back': 1.0 } },
];

const PRIMARY_BLUE_BUTTON_CLASSES =
  'rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400';

function formatCpp(cpp: number): string {
  return Number.isInteger(cpp * 10) ? cpp.toFixed(1) : cpp.toFixed(2);
}

const DINING_PROGRAM_ITEMS: ReadonlyArray<{ id: DiningProgram; label: string; subtitle: string }> = [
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
  valuations = DEFAULT_POINT_VALUATIONS,
  onToggleCard,
  enabledPrograms = DEFAULT_ENABLED_PROGRAMS,
  onToggleProgram = NOOP,
  initialTab = 'cards',
  onUpdateCardMultiplier = NOOP,
  onAddCustomCard = NOOP,
  onDeleteCustomCard = NOOP,
  onUpdateValuations = NOOP,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Record<'cards' | 'programs' | 'valuations', HTMLButtonElement | null>>({ cards: null, programs: null, valuations: null });
  const [activeTab, setActiveTab] = useState<'cards' | 'programs' | 'valuations'>(initialTab);
  const prevIsOpenRef = useRef(isOpen);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setActiveTab(initialTab);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialTab]);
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

  const tabs: ReadonlyArray<{ id: 'cards' | 'programs' | 'valuations'; label: string }> = [
    { id: 'cards', label: `Cards (${activeCount})` },
    { id: 'programs', label: `Programs (${enabledPrograms.size})` },
    { id: 'valuations', label: 'Point Values' },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    const nextIdx =
      e.key === 'ArrowRight' ? (idx + 1) % tabs.length
      : e.key === 'ArrowLeft' ? (idx - 1 + tabs.length) % tabs.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? tabs.length - 1
      : -1;
    if (nextIdx === -1) return;
    e.preventDefault();
    const target = tabs[nextIdx].id;
    setActiveTab(target);
    tabRefs.current[target]?.focus();
  };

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-md bg-zinc-900 border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl focus:outline-hidden overflow-hidden"
      >
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="wallet-modal-title" className="font-bold text-white text-base flex items-center gap-2 text-balance">
              <Wallet className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
              My Wallet
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 text-pretty">
              Customize your cards, dining programs, and point values
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close card wallet dialog"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg bg-zinc-800 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 pb-3">
          <div
            role="tablist"
            aria-label="Wallet configuration views"
            className="grid grid-cols-3 p-1 bg-zinc-950 border border-zinc-800 rounded-xl"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => { tabRefs.current[tab.id] = el; }}
                  id={`wallet-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`wallet-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={handleTabKeyDown}
                  className={`py-1.5 px-2 text-xs font-medium rounded-lg transition-colors duration-150 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    selected
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === 'programs' ? (
          <div
            id="wallet-panel-programs"
            role="tabpanel"
            aria-labelledby="wallet-tab-programs"
            className="px-5 pb-4 space-y-2.5 overflow-y-auto flex-1"
          >
            {DINING_PROGRAM_ITEMS.map((program) => {
              const isEnabled = enabledPrograms.has(program.id);
              return (
                <button
                  key={program.id}
                  type="button"
                  aria-pressed={isEnabled}
                  onClick={() => onToggleProgram(program.id)}
                  className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl control-toggle text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
        ) : activeTab === 'cards' ? (
          <div
            id="wallet-panel-cards"
            role="tabpanel"
            aria-labelledby="wallet-tab-cards"
            className="px-5 pb-4 space-y-2.5 overflow-y-auto flex-1"
          >
            {activeCount === 0 && (
              <div
                role="status"
                className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200"
              >
                <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>All cards are off. Card earn is 0% (recommended card: None); program-only bonuses still appear until you enable a card.</span>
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
                      ? 'bg-zinc-950 border-blue-500/45 shadow-sm'
                      : 'bg-zinc-900 border-zinc-800'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-semibold text-sm ${isEnabled ? 'text-white' : 'text-zinc-300'}`}>
                        {card.name}
                      </span>
                      {card.rentDayMultiplier && card.rentDayMultiplier > card.diningMultiplier && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 tabular-nums">
                          {card.rentDayMultiplier}x Rent Day
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`text-xs tabular-nums ${isEnabled ? 'text-zinc-400' : 'text-text-muted-neutral'}`}>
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
                          className="w-16 px-1.5 py-0.5 rounded-md text-xs font-medium bg-zinc-800 text-white border border-blue-500 tabular-nums focus:outline-hidden"
                        />
                      ) : (
                        <button
                          type="button"
                          aria-label={`${card.diningMultiplier}x, edit ${card.name} dining multiplier`}
                          onClick={() => {
                            setEditingCardId(card.id);
                            setEditingMultValue(String(card.diningMultiplier));
                          }}
                          className="inline-flex items-center min-h-6 px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                        className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <Trash className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-pressed={isEnabled}
                      aria-label={`${isEnabled ? 'Disable' : 'Enable'} ${card.name}`}
                      onClick={() => onToggleCard(card.id)}
                      className={`w-6 h-6 rounded-md flex items-center justify-center control-checkbox focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isEnabled
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-zinc-800 text-transparent'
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
                className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-700 space-y-2.5"
              >
                <div>
                  <label htmlFor="custom-card-name" className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Card name
                  </label>
                  <input
                    id="custom-card-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Citi Custom Cash"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white placeholder:text-zinc-500 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="custom-card-mult" className="block text-[11px] font-medium text-zinc-300 mb-1">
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
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white tabular-nums focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="custom-card-type" className="block text-[11px] font-medium text-zinc-300 mb-1">
                      Point ecosystem
                    </label>
                    <select
                      id="custom-card-type"
                      value={newPointType}
                      onChange={(e) => setNewPointType(e.target.value as PointType)}
                      className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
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
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`px-3 py-1.5 ${PRIMARY_BLUE_BUTTON_CLASSES}`}
                  >
                    Add Card
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="w-full py-2.5 px-4 rounded-xl border border-dashed border-white/15 hover:border-white/30 bg-transparent hover:bg-white/[0.03] text-xs font-medium text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
            className="px-5 pb-4 space-y-3 overflow-y-auto flex-1"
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
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                  >
                    <div>
                      <label htmlFor={inputId} className="text-sm font-medium text-white">
                        {pt}
                      </label>
                      <p className="text-[11px] text-text-muted-neutral tabular-nums">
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
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-right text-white tabular-nums focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-xs text-zinc-400 w-8">¢/pt</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-4">
          <span className="text-xs text-text-muted-neutral">Changes saved automatically</span>
          <button
            type="button"
            onClick={onClose}
            className={`px-5 py-2 shadow-sm ${PRIMARY_BLUE_BUTTON_CLASSES}`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
