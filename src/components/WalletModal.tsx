import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Wallet, X, Check, Sparkles, Trash, RotateCcw, TriangleAlert, Search } from 'lucide-react';
import { CardProfile, DiningProgram, PointType, PointValuations } from '../types';
import { CARD_CATALOG, CatalogCard, ISSUER_FILTERS, IssuerFilter, matchesCardFilter } from '../data/cardCatalog';
import { ALL_DINING_PROGRAMS } from '../utils/storage';
import { formatRuleEndLabel, isBiltRentDayDoubleActive } from '../data/programRules';
import { ModalDialog } from './ModalDialog';
import {
  DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  DEFAULT_POINT_VALUATIONS,
  DEFAULT_TIP_PERCENT,
  MIN_INKIND_CREDIT_DISCOUNT_PCT,
  MAX_INKIND_CREDIT_DISCOUNT_PCT,
  MIN_MULTIPLIER,
  MAX_MULTIPLIER,
  MIN_VALUATION_CPP,
  MAX_VALUATION_CPP,
  MIN_TIP_PERCENT,
  MAX_TIP_PERCENT,
  NYC_SALES_TAX_RATE,
  clampInKindDiscount,
  clampMultiplier,
  clampTipPercent,
  clampValuation,
  formatPercent,
  getPointCpp,
} from '../utils/calculator';

interface WalletModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onDismiss?: () => void;
  onConfirm?: () => void;
  walletConfirmed?: boolean;
  cards: CardProfile[];
  valuations?: PointValuations;
  inKindCreditDiscountPct?: number;
  tipPercent?: number;
  onToggleCard: (id: string) => void;
  enabledPrograms?: ReadonlySet<DiningProgram>;
  onToggleProgram?: (program: DiningProgram) => void;
  onUpdateCardMultiplier?: (id: string, multiplier: number) => void;
  onAddCustomCard?: (card: CardProfile) => void;
  onDeleteCustomCard?: (id: string) => void;
  onClearAllCards?: () => void;
  onResetDefaultCards?: () => void;
  onUpdateValuations?: (valuations: PointValuations) => void;
  onUpdateInKindCreditDiscount?: (discountPct: number) => void;
  onUpdateTipPercent?: (tipPercent: number) => void;
  isRentDay?: boolean;
  onToggleRentDay?: () => void;
  rentDayOfferLive?: boolean;
  now?: Date;
}

const DEFAULT_ENABLED_PROGRAMS: ReadonlySet<DiningProgram> = new Set<DiningProgram>(ALL_DINING_PROGRAMS);
const NOOP = () => {};

const POINT_TYPES = Object.keys(DEFAULT_POINT_VALUATIONS) as PointType[];
const TIP_PRESETS = [15, 18, 20, 25] as const;
const NYC_TAX_PERCENT_DISPLAY = `${(NYC_SALES_TAX_RATE * 100).toFixed(3)}%`;

const VALUATION_PRESETS: Array<{ label: string; values: PointValuations }> = [
  { label: 'Cash 1.0¢', values: { 'Amex MR': 1.0, 'Bilt Points': 1.0, 'Chase UR': 1.0, 'CapOne Miles': 1.0, 'Citi TYP': 1.0, 'Cash Back': 1.0 } },
  { label: 'Balanced 1.5¢', values: { 'Amex MR': 1.5, 'Bilt Points': 1.5, 'Chase UR': 1.5, 'CapOne Miles': 1.5, 'Citi TYP': 1.5, 'Cash Back': 1.0 } },
  { label: 'Transfer Max', values: { 'Amex MR': 2.0, 'Bilt Points': 2.0, 'Chase UR': 2.0, 'CapOne Miles': 1.85, 'Citi TYP': 1.8, 'Cash Back': 1.0 } },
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

function valuationsMatch(a: PointValuations, b: PointValuations): boolean {
  return POINT_TYPES.every((pt) => Math.abs((a[pt] ?? 0) - (b[pt] ?? 0)) < 0.001);
}

type PendingFocusTarget =
  | { type: 'card-edit'; cardId: string }
  | { type: 'new-card-edit'; cardId: string }
  | { type: 'custom-card-name' }
  | { type: 'add-custom-card' }
  | { type: 'after-delete'; candidateCardIds: string[] };

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  onDismiss,
  onConfirm,
  walletConfirmed = true,
  cards,
  valuations = DEFAULT_POINT_VALUATIONS,
  inKindCreditDiscountPct = DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  tipPercent = DEFAULT_TIP_PERCENT,
  onToggleCard,
  enabledPrograms = DEFAULT_ENABLED_PROGRAMS,
  onToggleProgram = NOOP,
  onUpdateCardMultiplier = NOOP,
  onAddCustomCard = NOOP,
  onDeleteCustomCard = NOOP,
  onClearAllCards,
  onResetDefaultCards,
  onUpdateValuations = NOOP,
  onUpdateInKindCreditDiscount,
  onUpdateTipPercent,
  isRentDay = false,
  onToggleRentDay,
  rentDayOfferLive,
  now,
}) => {
  const handleDismiss = onDismiss ?? onClose ?? NOOP;
  const handleConfirm = onConfirm ?? onClose ?? NOOP;
  const rentDayLive = rentDayOfferLive ?? isBiltRentDayDoubleActive(now);
  const rentDayEndLabel = formatRuleEndLabel('bilt-rent-day-double');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<'cards' | 'programs' | 'valuations', HTMLButtonElement | null>>({ cards: null, programs: null, valuations: null });
  const cardEditButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const cardToggleButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const addCustomCardButtonRef = useRef<HTMLButtonElement>(null);
  const customCardNameInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<PendingFocusTarget | null>(null);
  const skipNextMultiplierBlurRef = useRef(false);
  const wasOpenRef = useRef(isOpen);
  const [activeTab, setActiveTab] = useState<'cards' | 'programs' | 'valuations'>('cards');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIssuer, setSelectedIssuer] = useState<IssuerFilter>('All');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editingMultValue, setEditingMultValue] = useState('');
  const [cppDrafts, setCppDrafts] = useState<Partial<Record<PointType, string>>>({});
  const [inKindDiscountDraft, setInKindDiscountDraft] = useState<string | null>(null);
  const [tipDraft, setTipDraft] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [newMultiplier, setNewMultiplier] = useState('3');
  const [newPointType, setNewPointType] = useState<PointType>('Cash Back');
  const [feedbackNotice, setFeedbackNotice] = useState<{ text: string; seq: number }>({ text: '', seq: 0 });

  const walletCardIds = useMemo(() => new Set(cards.map((c) => c.id)), [cards]);
  const filteredWalletCards = useMemo(
    () => cards.filter((c) => matchesCardFilter(c, searchQuery, selectedIssuer)),
    [cards, searchQuery, selectedIssuer]
  );
  const unaddedCatalogCards = useMemo(
    () => CARD_CATALOG.filter((c) => !walletCardIds.has(c.id) && matchesCardFilter(c, searchQuery, selectedIssuer)),
    [walletCardIds, searchQuery, selectedIssuer]
  );

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (wasOpen && !isOpen) {
      pendingFocusRef.current = null;
      skipNextMultiplierBlurRef.current = false;
      setActiveTab('cards');
      setSearchQuery('');
      setSelectedIssuer('All');
      setEditingCardId(null);
      setEditingMultValue('');
      setCppDrafts((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      setInKindDiscountDraft(null);
      setTipDraft(null);
      setShowAddForm(false);
      setNewName('');
      setNameError(null);
      setNewMultiplier('3');
      setNewPointType('Cash Back');
      setFeedbackNotice((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      pendingFocusRef.current = null;
      skipNextMultiplierBlurRef.current = false;
      return;
    }

    if (editingCardId === null) {
      skipNextMultiplierBlurRef.current = false;
    }

    const pending = pendingFocusRef.current;
    if (!pending) return;

    let target: HTMLElement | null = null;
    if (pending.type === 'card-edit') {
      target = cardEditButtonRefs.current.get(pending.cardId) ?? null;
    } else if (pending.type === 'new-card-edit') {
      target =
        cardEditButtonRefs.current.get(pending.cardId) ??
        addCustomCardButtonRef.current;
    } else if (pending.type === 'custom-card-name') {
      target = customCardNameInputRef.current;
    } else if (pending.type === 'add-custom-card') {
      target = addCustomCardButtonRef.current;
    } else if (pending.type === 'after-delete') {
      for (const id of pending.candidateCardIds) {
        const candidate = cardToggleButtonRefs.current.get(id);
        if (candidate && candidate.isConnected) {
          target = candidate;
          break;
        }
      }
      if (!target) {
        target =
          addCustomCardButtonRef.current ??
          customCardNameInputRef.current ??
          closeButtonRef.current;
      }
    }

    pendingFocusRef.current = null;
    if (target && target.isConnected) {
      target.focus();
    }
  }, [isOpen, editingCardId, showAddForm, cards]);

  if (!isOpen) return null;

  const activeCount = cards.filter((c) => c.enabled !== false).length;
  const activePreset = VALUATION_PRESETS.find((preset) => valuationsMatch(valuations, preset.values)) ?? null;
  const isDefaultValuations = valuationsMatch(valuations, DEFAULT_POINT_VALUATIONS);
  const trimmedSearch = searchQuery.trim();

  const announceFeedback = (text: string) => setFeedbackNotice((prev) => ({ text, seq: prev.seq + 1 }));
  const clearFeedback = () => setFeedbackNotice((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));

  const handleAddCatalogCard = (catalogCard: CatalogCard) => {
    if (walletCardIds.has(catalogCard.id)) return;
    onAddCustomCard({
      id: catalogCard.id,
      name: catalogCard.name,
      diningMultiplier: catalogCard.diningMultiplier,
      ...(catalogCard.rentDayMultiplier ? { rentDayMultiplier: catalogCard.rentDayMultiplier } : {}),
      pointType: catalogCard.pointType,
      enabled: true,
      isCustom: true,
    });
  };

  const openCustomForm = (prefillName = '') => {
    if (prefillName) setNewName(prefillName);
    setNameError(null);
    pendingFocusRef.current = { type: 'custom-card-name' };
    setShowAddForm(true);
  };

  const tabs: ReadonlyArray<{ id: 'cards' | 'programs' | 'valuations'; label: string }> = [
    { id: 'cards', label: `Cards (${activeCount})` },
    { id: 'programs', label: `Programs (${enabledPrograms.size})` },
    { id: 'valuations', label: 'Point Values' },
  ];

  const handleTabChange = (tab: 'cards' | 'programs' | 'valuations') => {
    setActiveTab(tab);
    setNameError(null);
    clearFeedback();
  };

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
    handleTabChange(target);
    tabRefs.current[target]?.focus();
  };

  const commitMultiplierEdit = (cardId: string) => {
    const card = cards.find((c) => c.id === cardId);
    const parsed = parseFloat(editingMultValue);
    if (Number.isFinite(parsed)) {
      const clamped = clampMultiplier(parsed);
      onUpdateCardMultiplier(cardId, clamped);
      if (parsed < MIN_MULTIPLIER || parsed > MAX_MULTIPLIER) {
        announceFeedback(`Multiplier clamped to ${clamped}x (allowed range ${MIN_MULTIPLIER}x-${MAX_MULTIPLIER}x).`);
      } else clearFeedback();
    } else if (card) {
      announceFeedback(`Multiplier reverted to ${card.diningMultiplier}x (enter ${MIN_MULTIPLIER}x-${MAX_MULTIPLIER}x).`);
    }
    setEditingCardId(null);
    setEditingMultValue('');
  };

  const cancelAddForm = (restoreFocus = false) => {
    if (restoreFocus) {
      pendingFocusRef.current = { type: 'add-custom-card' };
    }
    setNewName('');
    setNameError(null);
    setNewMultiplier('3');
    setNewPointType('Cash Back');
    setShowAddForm(false);
  };

  const handleAddSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setNameError('Enter a card name before adding a custom card.');
      customCardNameInputRef.current?.focus();
      return;
    }
    const parsed = parseFloat(newMultiplier);
    const mult = clampMultiplier(parsed, 3);
    const newCardId = `custom-${Date.now()}`;
    pendingFocusRef.current = { type: 'new-card-edit', cardId: newCardId };
    onAddCustomCard({ id: newCardId, name: trimmed, diningMultiplier: mult, pointType: newPointType, enabled: true, isCustom: true });
    if (!Number.isFinite(parsed)) {
      announceFeedback(`Custom card multiplier defaulted to ${mult}x (allowed range ${MIN_MULTIPLIER}x-${MAX_MULTIPLIER}x).`);
    } else if (parsed < MIN_MULTIPLIER || parsed > MAX_MULTIPLIER) {
      announceFeedback(`Custom card multiplier clamped to ${mult}x (allowed range ${MIN_MULTIPLIER}x-${MAX_MULTIPLIER}x).`);
    } else clearFeedback();
    cancelAddForm(false);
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
    if (pt === 'Cash Back') {
      clearCppDraft(pt);
      return;
    }
    const raw = cppDrafts[pt];
    if (raw === undefined) return;
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed)) {
      const clamped = clampValuation(parsed, DEFAULT_POINT_VALUATIONS[pt]);
      onUpdateValuations({
        ...valuations,
        [pt]: clamped,
        'Cash Back': 1.0,
      });
      if (parsed < MIN_VALUATION_CPP || parsed > MAX_VALUATION_CPP) {
        announceFeedback(
          `${pt} value clamped to ${formatCpp(clamped)}¢/pt (allowed range ${formatCpp(MIN_VALUATION_CPP)}¢-${formatCpp(MAX_VALUATION_CPP)}¢/pt).`
        );
      } else clearFeedback();
    } else {
      announceFeedback(
        `${pt} value reverted to ${formatCpp(valuations[pt])}¢/pt (enter ${formatCpp(MIN_VALUATION_CPP)}¢-${formatCpp(MAX_VALUATION_CPP)}¢/pt).`
      );
    }
    clearCppDraft(pt);
  };

  const commitInKindDiscountEdit = () => {
    if (inKindDiscountDraft === null) return;
    const parsed = parseFloat(inKindDiscountDraft);
    if (Number.isFinite(parsed)) {
      const clamped = clampInKindDiscount(parsed, DEFAULT_INKIND_CREDIT_DISCOUNT_PCT);
      onUpdateInKindCreditDiscount?.(clamped);
      if (parsed < MIN_INKIND_CREDIT_DISCOUNT_PCT || parsed > MAX_INKIND_CREDIT_DISCOUNT_PCT) {
        announceFeedback(
          `inKind credit discount clamped to ${formatPercent(clamped)}% (allowed range ${MIN_INKIND_CREDIT_DISCOUNT_PCT}%-${MAX_INKIND_CREDIT_DISCOUNT_PCT}%).`
        );
      } else {
        clearFeedback();
      }
    } else {
      announceFeedback(
        `inKind credit discount reverted to ${formatPercent(inKindCreditDiscountPct)}% (enter ${MIN_INKIND_CREDIT_DISCOUNT_PCT}%-${MAX_INKIND_CREDIT_DISCOUNT_PCT}%).`
      );
    }
    setInKindDiscountDraft(null);
  };

  const commitTipEdit = () => {
    if (tipDraft === null) return;
    const parsed = parseFloat(tipDraft);
    if (Number.isFinite(parsed)) {
      const clamped = clampTipPercent(parsed, DEFAULT_TIP_PERCENT);
      onUpdateTipPercent?.(clamped);
      if (parsed < MIN_TIP_PERCENT || parsed > MAX_TIP_PERCENT) {
        announceFeedback(
          `Assumed tip rate clamped to ${formatPercent(clamped)}% (allowed range ${MIN_TIP_PERCENT}%-${MAX_TIP_PERCENT}%).`
        );
      } else {
        clearFeedback();
      }
    } else {
      announceFeedback(
        `Assumed tip rate reverted to ${formatPercent(tipPercent)}% (enter ${MIN_TIP_PERCENT}%-${MAX_TIP_PERCENT}%).`
      );
    }
    setTipDraft(null);
  };

  const handleClearAllCardsClick = () => {
    if (activeCount === 0) return;
    setEditingCardId(null);
    setEditingMultValue('');
    if (onClearAllCards) {
      onClearAllCards();
    } else {
      cards
        .filter((card) => card.enabled !== false)
        .forEach((card) => onToggleCard(card.id));
    }
    announceFeedback('All cards disabled.');
  };

  const handleResetDefaultCardsClick = () => {
    setEditingCardId(null);
    setEditingMultValue('');
    onResetDefaultCards?.();
    announceFeedback('Default cards restored.');
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={handleDismiss}
      titleId="wallet-modal-title"
      title={<><Wallet className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />My Wallet</>}
      titleClassName="font-display text-xl tracking-wide text-slate-50 leading-tight flex items-center gap-2 text-balance"
      subtitle="Customize your cards, dining programs, and point values"
      closeLabel="Close card wallet dialog"
      closeButtonRef={closeButtonRef}
      headerAlign="start"
    >
        <div className="px-4 pt-3 pb-2 bg-[#141923]">
          <div
            role="tablist"
            aria-label="Wallet configuration views"
            className="grid grid-cols-3 p-1 bg-[#10141D] border border-slate-800/90 rounded-xl"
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
                  onClick={() => handleTabChange(tab.id)}
                  onKeyDown={handleTabKeyDown}
                  className={`py-1.5 px-2 text-xs font-medium rounded-lg transition-colors duration-150 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    selected
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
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
            className="px-4 pb-4 pt-1 space-y-2.5 overflow-y-auto flex-1"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap px-1 pt-0.5">
              <span className="text-xs text-slate-400 tabular-nums">
                {activeCount} of {cards.length} active
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleClearAllCardsClick}
                  disabled={activeCount === 0}
                  className="inline-flex items-center min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaultCardsClick}
                  className="inline-flex items-center gap-1 min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 border border-slate-700/80 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Reset defaults
                </button>
              </div>
            </div>

            {activeCount === 0 && (
              <div
                role="status"
                className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200"
              >
                <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>All cards are off. Card earn is 0% (recommended card: None); program-only bonuses still appear until you enable a card.</span>
              </div>
            )}

            <div className="space-y-2">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 pointer-events-none" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  id="wallet-card-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && searchQuery) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.nativeEvent.stopPropagation();
                      setSearchQuery('');
                    }
                  }}
                  placeholder="Search cards by name or issuer..."
                  aria-label="Search cards by name or issuer"
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-blue-500/70 focus:ring-1 focus:ring-blue-500/40 rounded-xl pl-8 pr-8 py-2 text-xs text-white placeholder:text-zinc-400 focus:outline-hidden transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear card search"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div role="radiogroup" aria-label="Filter cards by issuer" className="flex items-center gap-1.5 flex-wrap">
                {ISSUER_FILTERS.map((issuer) => {
                  const isSelected = selectedIssuer === issuer;
                  return (
                    <button
                      key={issuer}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setSelectedIssuer(issuer)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border whitespace-nowrap transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isSelected
                          ? 'bg-blue-600 border-blue-500 text-white shadow-sm'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      {issuer}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredWalletCards.map((card) => {
              const isEnabled = card.enabled !== false;
              const cpp = getPointCpp(card.pointType, valuations);
              const effectivePct = (card.diningMultiplier * cpp).toFixed(1);
              const isEditing = editingCardId === card.id;
              const hasRentDayControl = Boolean(card.rentDayMultiplier && onToggleRentDay);
              const isRentDayActive = Boolean(isRentDay && isEnabled && rentDayLive);

              return (
                <div
                  key={card.id}
                  className={`rounded-xl border transition-[color,background-color,border-color] duration-150 overflow-hidden ${
                    isEnabled
                      ? 'bg-[#10141D] border-emerald-500/60 shadow-sm'
                      : 'bg-[#141923] border-slate-800/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 p-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-semibold text-sm ${isEnabled ? 'text-slate-50' : 'text-slate-300'}`}>
                        {card.name}
                      </span>
                      {card.rentDayMultiplier && card.rentDayMultiplier > card.diningMultiplier && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                          {rentDayLive
                            ? `${card.rentDayMultiplier}x Rent Day through ${rentDayEndLabel}`
                            : `Rent Day 2x ended ${rentDayEndLabel}`}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`text-xs tabular-nums ${isEnabled ? 'text-slate-400' : 'text-text-muted'}`}>
                        {card.diningMultiplier}x {card.pointType} · ~{effectivePct}% at {formatCpp(cpp)}¢
                      </span>
                      {isEditing ? (
                        <>
                        <input
                          type="number"
                          aria-label={`Dining multiplier for ${card.name}`}
                          min={MIN_MULTIPLIER}
                          max={MAX_MULTIPLIER}
                          step={0.5}
                          value={editingMultValue}
                          autoFocus
                          onChange={(e) => setEditingMultValue(e.target.value)}
                          onBlur={() => {
                            if (skipNextMultiplierBlurRef.current) {
                              skipNextMultiplierBlurRef.current = false;
                              return;
                            }
                            commitMultiplierEdit(card.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              skipNextMultiplierBlurRef.current = true;
                              pendingFocusRef.current = { type: 'card-edit', cardId: card.id };
                              commitMultiplierEdit(card.id);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              e.nativeEvent.stopImmediatePropagation();
                              skipNextMultiplierBlurRef.current = true;
                              pendingFocusRef.current = { type: 'card-edit', cardId: card.id };
                              setEditingCardId(null);
                              setEditingMultValue('');
                            }
                          }}
                          className="w-16 px-1.5 py-0.5 rounded-md text-xs font-medium bg-[#0B0E14] text-slate-50 border border-emerald-500 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                        />
                        <span className="text-[11px] text-slate-400 tabular-nums">{MIN_MULTIPLIER}x-{MAX_MULTIPLIER}x</span>
                        </>
                      ) : (
                        <button
                          ref={(el) => {
                            if (el) {
                              cardEditButtonRefs.current.set(card.id, el);
                            } else {
                              cardEditButtonRefs.current.delete(card.id);
                            }
                          }}
                          type="button"
                          aria-label={`${card.diningMultiplier}x, edit ${card.name} dining multiplier`}
                          onClick={() => {
                            skipNextMultiplierBlurRef.current = false;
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
                        onClick={() => {
                          const idx = cards.findIndex((c) => c.id === card.id);
                          const candidateCardIds: string[] = [];
                          if (idx !== -1 && idx + 1 < cards.length) {
                            candidateCardIds.push(cards[idx + 1].id);
                          }
                          if (idx > 0) {
                            candidateCardIds.push(cards[idx - 1].id);
                          }
                          pendingFocusRef.current = { type: 'after-delete', candidateCardIds };
                          onDeleteCustomCard(card.id);
                        }}
                        aria-label={`Delete ${card.name}`}
                        title="Remove custom card"
                        className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <Trash className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      ref={(el) => {
                        if (el) {
                          cardToggleButtonRefs.current.set(card.id, el);
                        } else {
                          cardToggleButtonRefs.current.delete(card.id);
                        }
                      }}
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

                  {hasRentDayControl && (
                    <div className="px-3.5 py-2.5 border-t border-slate-800/90 flex items-center justify-between gap-2 bg-[#0B0E14]/60">
                      <span className="text-[11px] text-slate-400">
                        {rentDayLive
                          ? `Rent Day (1st of month: 2x pts up to 1,000 bonus). Last day ${rentDayEndLabel}`
                          : `Bilt Rent Day 2x ended ${rentDayEndLabel}. Everyday 3x still applies.`}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        onClick={onToggleRentDay}
                        disabled={!isEnabled || !rentDayLive}
                        aria-checked={isRentDayActive}
                        aria-label={
                          !rentDayLive
                            ? `Bilt Rent Day 2x ended ${rentDayEndLabel}`
                            : isRentDayActive
                              ? 'Bilt Rent Day 2x enabled'
                              : 'Enable Bilt Rent Day 2x'
                        }
                        title={
                          rentDayLive
                            ? `Bilt Rent Day (1st of month: 2x points up to 1,000 bonus pts). Last day ${rentDayEndLabel}`
                            : `Bilt Rent Day 2x ended ${rentDayEndLabel}`
                        }
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed ${
                          isRentDayActive
                            ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                            : 'bg-slate-800/80 border-slate-700/80 text-slate-300 hover:text-slate-50 hover:bg-slate-800'
                        }`}
                      >
                        <Sparkles
                          className={`w-3.5 h-3.5 ${isRentDayActive ? 'text-amber-300' : 'text-slate-400'}`}
                          aria-hidden="true"
                        />
                        <span>{isRentDayActive ? 'Rent Day 2x' : 'Rent Day'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {unaddedCatalogCards.length > 0 && (
              <section aria-label="Add from card catalog" className="space-y-2 pt-1">
                <h3 className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Add from card catalog ({unaddedCatalogCards.length})
                </h3>
                {unaddedCatalogCards.map((catalogCard) => {
                  const cpp = getPointCpp(catalogCard.pointType, valuations);
                  const effectivePct = (catalogCard.diningMultiplier * cpp).toFixed(1);
                  return (
                    <div
                      key={catalogCard.id}
                      className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-white truncate">{catalogCard.name}</div>
                        <div className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          {catalogCard.diningMultiplier}x {catalogCard.pointType} · ~{effectivePct}% at {formatCpp(cpp)}¢
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Add ${catalogCard.name} to wallet`}
                        onClick={() => handleAddCatalogCard(catalogCard)}
                        className="shrink-0 px-3 py-1.5 rounded-lg border border-blue-500/70 text-blue-400 hover:bg-blue-600/20 hover:text-blue-300 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <span aria-hidden="true">+ </span>Add
                      </button>
                    </div>
                  );
                })}
              </section>
            )}

            {filteredWalletCards.length === 0 && unaddedCatalogCards.length === 0 && (
              <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 text-center space-y-2">
                <p className="text-xs text-zinc-400">
                  {trimmedSearch ? `No cards matched "${trimmedSearch}".` : 'No cards match this issuer filter.'}
                </p>
                {trimmedSearch && !showAddForm && (
                  <button
                    type="button"
                    onClick={() => openCustomForm(trimmedSearch)}
                    className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/60 text-blue-300 hover:bg-blue-600/30 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    + Add &ldquo;{trimmedSearch}&rdquo; as custom card
                  </button>
                )}
              </div>
            )}

            {showAddForm ? (
              <form
                onSubmit={handleAddSubmit}
                noValidate
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    e.nativeEvent.stopImmediatePropagation();
                    cancelAddForm(true);
                  }
                }}
                className="p-3.5 rounded-xl bg-[#10141D] border border-slate-700/80 space-y-2.5"
              >
                <div>
                  <label htmlFor="custom-card-name" className="block text-[11px] font-medium text-slate-300 mb-1">
                    Card name
                  </label>
                  <input
                    ref={customCardNameInputRef}
                    id="custom-card-name"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={nameError ? 'true' : undefined}
                    aria-describedby={nameError ? 'custom-card-name-error' : undefined}
                    value={newName}
                    onChange={(e) => {
                      const value = e.target.value;
                      setNewName(value);
                      if (nameError && value.trim()) {
                        setNameError(null);
                      }
                    }}
                    placeholder="e.g. Citi Custom Cash"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0E14] control-field text-xs text-slate-50 placeholder:text-zinc-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  />
                  {nameError && (
                    <p
                      id="custom-card-name-error"
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-rose-300"
                    >
                      {nameError}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="custom-card-mult" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Dining multiplier ({MIN_MULTIPLIER}x-{MAX_MULTIPLIER}x)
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
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0E14] control-field text-xs text-slate-50 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                      className="w-full px-2 py-1.5 rounded-lg bg-[#0B0E14] control-field text-xs text-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                    onClick={() => cancelAddForm(true)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 bg-slate-800 hover:bg-slate-700 transition-colors"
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
                ref={addCustomCardButtonRef}
                type="button"
                onClick={() => openCustomForm(trimmedSearch && filteredWalletCards.length === 0 && unaddedCatalogCards.length === 0 ? trimmedSearch : '')}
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
                  aria-pressed={activePreset?.label === preset.label}
                  onClick={() => {
                    setCppDrafts({});
                    clearFeedback();
                    onUpdateValuations({ ...preset.values });
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    activePreset?.label === preset.label
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold shadow-sm'
                      : 'bg-[#10141D] hover:bg-slate-800 text-slate-200 border-slate-700/80'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCppDrafts({});
                  onUpdateValuations({ ...DEFAULT_POINT_VALUATIONS });
                  announceFeedback('Point values reset to defaults.');
                }}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reset point values
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
              <span id="wallet-cpp-range-hint">
                Valid range: {formatCpp(MIN_VALUATION_CPP)}¢-{formatCpp(MAX_VALUATION_CPP)}¢/pt (values outside are clamped)
              </span>
              {!activePreset && (
                <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-800 text-slate-200 border border-slate-700/80 shrink-0">
                  {isDefaultValuations ? 'Default' : 'Custom'}
                </span>
              )}
            </div>

            <div className="space-y-2">
              {POINT_TYPES.map((pt) => {
                const isFixedCashBack = pt === 'Cash Back';
                const inputId = `cpp-${pt.toLowerCase().replace(/\s+/g, '-')}`;
                const defaultHintId = `${inputId}-default`;
                const unitHintId = `${inputId}-unit`;
                return (
                  <div
                    key={pt}
                    data-point-type={pt}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#10141D] border border-slate-800/90"
                  >
                    <div>
                      {isFixedCashBack ? (
                        <p className="text-sm font-medium text-slate-50">{pt}</p>
                      ) : (
                        <label htmlFor={inputId} className="text-sm font-medium text-slate-50">
                          {pt}
                        </label>
                      )}
                      <p
                        id={isFixedCashBack ? undefined : defaultHintId}
                        className="text-[11px] text-text-muted tabular-nums"
                      >
                        {isFixedCashBack
                          ? 'Fixed at face value'
                          : `Default ${formatCpp(DEFAULT_POINT_VALUATIONS[pt])}¢/pt`}
                      </p>
                    </div>
                    {isFixedCashBack ? (
                      <div className="flex items-center gap-1.5">
                        <span className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B0E14]/60 border border-slate-800/90 text-sm text-right text-slate-300 tabular-nums">
                          1.0
                        </span>
                        <span className="text-xs text-slate-400 w-8">¢/pt</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <input
                          id={inputId}
                          type="text"
                          inputMode="decimal"
                          aria-describedby={`${defaultHintId} ${unitHintId} wallet-cpp-range-hint`}
                          value={cppDrafts[pt] ?? String(valuations[pt])}
                          onChange={(e) =>
                            setCppDrafts((prev) => ({ ...prev, [pt]: e.target.value }))
                          }
                          onBlur={() => commitCppEdit(pt)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitCppEdit(pt);
                            }
                            if (e.key === 'Escape' && pt in cppDrafts) {
                              e.preventDefault();
                              e.stopPropagation();
                              e.nativeEvent.stopImmediatePropagation();
                              clearCppDraft(pt);
                            }
                          }}
                          className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B0E14] control-field text-sm text-right text-slate-50 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                        />
                        <span id={unitHintId} className="text-xs text-slate-400 w-8">¢/pt</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {onUpdateInKindCreditDiscount && (
              <div className="pt-2 border-t border-slate-800/90">
                <div className="p-3 rounded-xl bg-[#10141D] border border-slate-800/90 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <label htmlFor="inkind-credit-discount" className="text-sm font-medium text-slate-50">
                        inKind Credit Discount (%)
                      </label>
                      <p id="inkind-credit-discount-hint" className="text-[11px] text-text-muted text-pretty">
                        Optional pre-purchased credit discount ({MIN_INKIND_CREDIT_DISCOUNT_PCT}–{MAX_INKIND_CREDIT_DISCOUNT_PCT}%, default {DEFAULT_INKIND_CREDIT_DISCOUNT_PCT}%)
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        id="inkind-credit-discount"
                        type="text"
                        inputMode="decimal"
                        aria-describedby="inkind-credit-discount-hint inkind-credit-discount-unit"
                        value={inKindDiscountDraft ?? String(inKindCreditDiscountPct)}
                        onChange={(e) => setInKindDiscountDraft(e.target.value)}
                        onBlur={commitInKindDiscountEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitInKindDiscountEdit();
                          }
                          if (e.key === 'Escape' && inKindDiscountDraft !== null) {
                            e.preventDefault();
                            e.stopPropagation();
                            e.nativeEvent.stopImmediatePropagation();
                            setInKindDiscountDraft(null);
                          }
                        }}
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B0E14] control-field text-sm text-right text-slate-50 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      />
                      <span id="inkind-credit-discount-unit" className="text-xs text-slate-400 w-8">%</span>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setInKindDiscountDraft(null);
                        onUpdateInKindCreditDiscount(DEFAULT_INKIND_CREDIT_DISCOUNT_PCT);
                        announceFeedback(`inKind credit discount reset to ${DEFAULT_INKIND_CREDIT_DISCOUNT_PCT}%.`);
                      }}
                      className="inline-flex items-center gap-1 min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      Reset to {DEFAULT_INKIND_CREDIT_DISCOUNT_PCT}%
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="p-3 rounded-xl bg-[#10141D] border border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p id="wallet-tip-percent-label" className="text-sm font-medium text-slate-50">
                    Assumed Tip Rate
                  </p>
                  <p id="tip-percent-hint" className="text-[11px] text-text-muted tabular-nums">
                    Range {MIN_TIP_PERCENT}%–{MAX_TIP_PERCENT}% · Default {DEFAULT_TIP_PERCENT}%
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    id="tip-percent-input"
                    type="text"
                    inputMode="decimal"
                    aria-labelledby="wallet-tip-percent-label"
                    aria-describedby="tip-percent-hint tip-percent-unit"
                    value={tipDraft ?? String(tipPercent)}
                    onChange={(e) => setTipDraft(e.target.value)}
                    onBlur={commitTipEdit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitTipEdit();
                      }
                      if (e.key === 'Escape' && tipDraft !== null) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.nativeEvent.stopPropagation();
                        setTipDraft(null);
                      }
                    }}
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B0E14] control-field text-sm text-right text-slate-50 tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  />
                  <span id="tip-percent-unit" className="text-xs text-slate-400 w-8">%</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Tip percentage presets">
                {TIP_PRESETS.map((preset) => {
                  const isActive = tipPercent === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setTipDraft(null);
                        clearFeedback();
                        onUpdateTipPercent?.(preset);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isActive
                          ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700/80'
                      }`}
                    >
                      {preset}%
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setTipDraft(null);
                    onUpdateTipPercent?.(DEFAULT_TIP_PERCENT);
                    announceFeedback(`Assumed tip rate reset to ${DEFAULT_TIP_PERCENT}%.`);
                  }}
                  className="ml-auto inline-flex items-center gap-1 min-h-7 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Reset to {DEFAULT_TIP_PERCENT}%
                </button>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed text-pretty tabular-nums">
                Normalizes pre-tax F&amp;B programs (inKind, Seated, Resy Rewards) against {NYC_TAX_PERCENT_DISPLAY} NYC sales tax + {formatPercent(tipPercent)}% tip.
              </p>
            </div>
          </div>
        )}

        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={
            feedbackNotice.text
              ? 'mx-4 my-2.5 px-3 py-2 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200'
              : 'sr-only'
          }
        >
          {feedbackNotice.text ? <span key={feedbackNotice.seq}>{feedbackNotice.text}</span> : null}
        </div>

        <div className="px-4 py-3.5 border-t border-slate-800/90 bg-[#10141D] flex items-center justify-between gap-4">
          <span className="text-xs text-text-muted">Changes saved automatically</span>
          <button
            type="button"
            onClick={handleConfirm}
            className={`px-5 py-2 shadow-sm ${PRIMARY_BLUE_BUTTON_CLASSES}`}
          >
            {walletConfirmed ? 'Done' : 'Confirm wallet'}
          </button>
        </div>
    </ModalDialog>
  );
};
