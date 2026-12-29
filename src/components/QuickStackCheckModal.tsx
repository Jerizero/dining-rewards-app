import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CreditCard, RotateCcw, X } from 'lucide-react';
import type { CardProfile, PointValuations, Venue } from '../types';
import {
  calculateRankedStacks,
  DEFAULT_TIP_PERCENT,
  formatMarginLabel,
  formatPercent,
  getPlatformDisplayName,
  isVerifiedBilt,
  NYC_SALES_TAX_RATE,
} from '../utils/calculator';
import {
  buildQuickStackVenue,
  clampOfferInputValue,
  createInitialLiveOfferDraft,
  MAX_BLACKBIRD_FLY,
  MAX_MULTIPLIER_OFFER,
  MAX_PERCENTAGE_OFFER,
  type LiveOfferDraft,
} from '../utils/quickStackVenue';
import { useDialogA11y } from '../hooks/useDialogA11y';

export interface QuickStackCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  userCards: CardProfile[];
  isRentDay: boolean;
  valuations?: PointValuations;
  tipPercent?: number;
  initialVenue?: Venue | null;
  initialQuery?: string;
  asOf?: string | Date;
  now?: Date;
}

export const QuickStackCheckModal: React.FC<QuickStackCheckModalProps> = ({
  isOpen,
  onClose,
  userCards,
  isRentDay,
  valuations,
  tipPercent = DEFAULT_TIP_PERCENT,
  initialVenue = null,
  initialQuery = '',
  asOf,
  now,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const restaurantInputRef = useRef<HTMLInputElement>(null);

  const [draft, setDraft] = useState<LiveOfferDraft>(() =>
    createInitialLiveOfferDraft({ venue: initialVenue, query: initialQuery })
  );

  // Sync draft only when opening (false -> true) or when target changes while open.
  // Avoids any state update on initial closed mount so App stays single-commit.
  const wasOpenRef = useRef(isOpen);
  const prevTargetKeyRef = useRef(`${initialVenue?.id ?? ''}::${initialQuery}`);

  useEffect(() => {
    const targetKey = `${initialVenue?.id ?? ''}::${initialQuery}`;
    const justOpened = isOpen && !wasOpenRef.current;
    const targetChangedWhileOpen = isOpen && targetKey !== prevTargetKeyRef.current;

    wasOpenRef.current = isOpen;
    prevTargetKeyRef.current = targetKey;

    if (justOpened || targetChangedWhileOpen) {
      setDraft(createInitialLiveOfferDraft({ venue: initialVenue, query: initialQuery }));
    }
  }, [isOpen, initialVenue, initialQuery]);

  const { backdropProps } = useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: restaurantInputRef,
  });

  const activeCards = useMemo(
    () => userCards.filter((card) => card.enabled !== false),
    [userCards]
  );
  const activeCardCount = activeCards.length;
  const hasBiltCard = useMemo(
    () => activeCards.some((card) => card.pointType === 'Bilt Points'),
    [activeCards]
  );
  const hasAmexMrCard = useMemo(
    () => activeCards.some((card) => card.pointType === 'Amex MR'),
    [activeCards]
  );

  const simulatedVenue = useMemo(
    () => buildQuickStackVenue(draft, initialVenue),
    [draft, initialVenue]
  );

  const rankedStacks = useMemo(() => {
    const effectiveNow = now ?? new Date();
    return calculateRankedStacks(simulatedVenue, userCards, isRentDay, {
      asOf: asOf ?? effectiveNow,
      now: effectiveNow,
      valuations,
      tipPercent,
    });
  }, [simulatedVenue, userCards, isRentDay, valuations, tipPercent, asOf, now]);

  if (!isOpen) return null;

  const topStack = rankedStacks[0];
  const hasUnverifiedCatalogBilt = Boolean(
    initialVenue?.bilt?.available && !isVerifiedBilt(initialVenue.bilt)
  );
  const capWarnings = (topStack?.warnings ?? []).filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = (topStack?.conflicts ?? []).filter(
    (c) => c.code === 'inkind-vs-card-linked'
  );
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = (topStack?.conflicts ?? []).find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const handleReset = () => {
    setDraft(createInitialLiveOfferDraft({ venue: initialVenue, query: initialQuery }));
  };

  const handleOfferChange = (
    field:
      | 'biltMultiplier'
      | 'seatedPercentage'
      | 'inKindPercentage'
      | 'blackbirdFlyEarn'
      | 'resyBonusMultiplier',
    raw: string,
    max: number
  ) => {
    const clamped = clampOfferInputValue(raw, max);
    setDraft((prev) => ({ ...prev, [field]: clamped }));
  };

  const handleOfferBlur = (
    field:
      | 'biltMultiplier'
      | 'seatedPercentage'
      | 'inKindPercentage'
      | 'blackbirdFlyEarn'
      | 'resyBonusMultiplier',
    max: number
  ) => {
    setDraft((prev) => {
      const clamped = clampOfferInputValue(prev[field], max);
      if (!clamped) return prev[field] === '' ? prev : { ...prev, [field]: '' };
      const normalized = String(Number(clamped.trim()));
      return prev[field] === normalized ? prev : { ...prev, [field]: normalized };
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-stack-title"
      {...backdropProps}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-[960px] bg-[#14161a] border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden focus:outline-none"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 border-b border-zinc-800 shrink-0">
          <div className="min-w-0">
            <h2
              id="quick-stack-title"
              className="text-lg sm:text-xl font-semibold text-white tracking-tight"
            >
              Quick Stack Check
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 text-pretty">
              Test unlisted restaurants or live in-app offers with your active wallet
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick stack check"
            className="min-w-8 min-h-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors duration-150 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Two-Column Body */}
        <div className="overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
          {/* Left Column: Offer Inputs */}
          <div className="md:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              {/* Restaurant Name */}
              <div>
                <label
                  htmlFor="quick-stack-restaurant-name"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Restaurant name
                </label>
                <input
                  ref={restaurantInputRef}
                  id="quick-stack-restaurant-name"
                  type="text"
                  value={draft.restaurantName}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, restaurantName: e.target.value }))
                  }
                  placeholder="Optional (e.g. Atomix, Carbone, Ella Funt)"
                  className="w-full h-9 px-3 rounded-lg bg-zinc-950 control-field text-sm text-white placeholder:text-zinc-500"
                />
              </div>

              {/* Live In-App Offers */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Live in-app offers
                </div>

                {/* 1. Bilt Neighborhood Dining */}
                <div
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border transition-colors ${
                    draft.biltEnabled
                      ? 'bg-zinc-900 border-zinc-700'
                      : 'bg-zinc-900/50 border-zinc-800/80'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      id="quick-stack-bilt-toggle"
                      type="checkbox"
                      checked={draft.biltEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, biltEnabled: e.target.checked }))
                      }
                      className="mt-0.5 w-4 h-4 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    />
                    <div className="min-w-0">
                      <label
                        htmlFor="quick-stack-bilt-toggle"
                        className={`block text-xs font-medium cursor-pointer ${
                          draft.biltEnabled ? 'text-white' : 'text-zinc-300'
                        }`}
                      >
                        Bilt Neighborhood Dining
                      </label>
                      <span className="block text-[11px] text-zinc-400 text-pretty">
                        {draft.biltEnabled
                          ? 'Confirmed in Bilt app'
                          : hasUnverifiedCatalogBilt
                            ? 'Unverified catalog proxy — check & enter multiplier to confirm'
                            : 'Check & enter multiplier if listed in Bilt app'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 h-8 shrink-0 focus-within:border-emerald-400">
                    <input
                      id="quick-stack-bilt-value"
                      aria-label="Bilt Neighborhood Dining multiplier"
                      type="number"
                      min="0"
                      max={MAX_MULTIPLIER_OFFER}
                      step="0.5"
                      disabled={!draft.biltEnabled}
                      placeholder="—"
                      value={draft.biltMultiplier}
                      onChange={(e) =>
                        handleOfferChange('biltMultiplier', e.target.value, MAX_MULTIPLIER_OFFER)
                      }
                      onBlur={() => handleOfferBlur('biltMultiplier', MAX_MULTIPLIER_OFFER)}
                      className="w-11 bg-transparent border-0 p-0 text-right font-mono text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none disabled:text-zinc-500 disabled:cursor-not-allowed"
                    />
                    <span className="ml-1.5 font-mono text-[11px] text-zinc-400">x pts</span>
                  </div>
                </div>

                {/* 2. Seated */}
                <div
                  className={`p-2.5 rounded-lg border space-y-2 transition-colors ${
                    draft.seatedEnabled
                      ? 'bg-zinc-900 border-zinc-700'
                      : 'bg-zinc-900/50 border-zinc-800/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        id="quick-stack-seated-toggle"
                        type="checkbox"
                        checked={draft.seatedEnabled}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, seatedEnabled: e.target.checked }))
                        }
                        className="w-4 h-4 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      />
                      <label
                        htmlFor="quick-stack-seated-toggle"
                        className={`text-xs font-medium cursor-pointer ${
                          draft.seatedEnabled ? 'text-white' : 'text-zinc-300'
                        }`}
                      >
                        Seated
                      </label>
                    </div>
                    <div className="flex items-center bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 h-8 shrink-0 focus-within:border-emerald-400">
                      <input
                        id="quick-stack-seated-value"
                        aria-label="Seated reward percentage"
                        type="number"
                        min="0"
                        max={MAX_PERCENTAGE_OFFER}
                        step="1"
                        disabled={!draft.seatedEnabled}
                        placeholder="—"
                        value={draft.seatedPercentage}
                        onChange={(e) =>
                          handleOfferChange(
                            'seatedPercentage',
                            e.target.value,
                            MAX_PERCENTAGE_OFFER
                          )
                        }
                        onBlur={() => handleOfferBlur('seatedPercentage', MAX_PERCENTAGE_OFFER)}
                        className="w-11 bg-transparent border-0 p-0 text-right font-mono text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none disabled:text-zinc-500 disabled:cursor-not-allowed"
                      />
                      <span className="ml-1.5 font-mono text-[11px] text-zinc-400">% back</span>
                    </div>
                  </div>
                  <div className="pl-6 flex items-center gap-2">
                    <input
                      id="quick-stack-seated-booking"
                      type="checkbox"
                      disabled={!draft.seatedEnabled}
                      checked={draft.seatedBookingRequired}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          seatedBookingRequired: e.target.checked,
                        }))
                      }
                      className="w-3.5 h-3.5 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    />
                    <label
                      htmlFor="quick-stack-seated-booking"
                      className={`text-[11px] cursor-pointer ${
                        draft.seatedEnabled ? 'text-zinc-300' : 'text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      In-app booking required
                    </label>
                  </div>
                </div>

                {/* 3. inKind */}
                <div
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border transition-colors ${
                    draft.inKindEnabled
                      ? 'bg-zinc-900 border-zinc-700'
                      : 'bg-zinc-900/50 border-zinc-800/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      id="quick-stack-inkind-toggle"
                      type="checkbox"
                      checked={draft.inKindEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, inKindEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    />
                    <label
                      htmlFor="quick-stack-inkind-toggle"
                      className={`text-xs font-medium cursor-pointer ${
                        draft.inKindEnabled ? 'text-white' : 'text-zinc-300'
                      }`}
                    >
                      inKind
                    </label>
                  </div>
                  <div className="flex items-center bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 h-8 shrink-0 focus-within:border-emerald-400">
                    <input
                      id="quick-stack-inkind-value"
                      aria-label="inKind bonus percentage"
                      type="number"
                      min="0"
                      max={MAX_PERCENTAGE_OFFER}
                      step="1"
                      disabled={!draft.inKindEnabled}
                      placeholder="—"
                      value={draft.inKindPercentage}
                      onChange={(e) =>
                        handleOfferChange('inKindPercentage', e.target.value, MAX_PERCENTAGE_OFFER)
                      }
                      onBlur={() => handleOfferBlur('inKindPercentage', MAX_PERCENTAGE_OFFER)}
                      className="w-11 bg-transparent border-0 p-0 text-right font-mono text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none disabled:text-zinc-500 disabled:cursor-not-allowed"
                    />
                    <span className="ml-1.5 font-mono text-[11px] text-zinc-400">% back</span>
                  </div>
                </div>

                {/* 4. Blackbird */}
                <div
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border transition-colors ${
                    draft.blackbirdEnabled
                      ? 'bg-zinc-900 border-zinc-700'
                      : 'bg-zinc-900/50 border-zinc-800/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      id="quick-stack-blackbird-toggle"
                      type="checkbox"
                      checked={draft.blackbirdEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, blackbirdEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    />
                    <label
                      htmlFor="quick-stack-blackbird-toggle"
                      className={`text-xs font-medium cursor-pointer ${
                        draft.blackbirdEnabled ? 'text-white' : 'text-zinc-300'
                      }`}
                    >
                      Blackbird
                    </label>
                  </div>
                  <div className="flex items-center bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 h-8 shrink-0 focus-within:border-emerald-400">
                    <input
                      id="quick-stack-blackbird-value"
                      aria-label="Blackbird $FLY earn"
                      type="number"
                      min="0"
                      max={MAX_BLACKBIRD_FLY}
                      step="50"
                      disabled={!draft.blackbirdEnabled}
                      placeholder="—"
                      value={draft.blackbirdFlyEarn}
                      onChange={(e) =>
                        handleOfferChange('blackbirdFlyEarn', e.target.value, MAX_BLACKBIRD_FLY)
                      }
                      onBlur={() => handleOfferBlur('blackbirdFlyEarn', MAX_BLACKBIRD_FLY)}
                      className="w-14 bg-transparent border-0 p-0 text-right font-mono text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none disabled:text-zinc-500 disabled:cursor-not-allowed"
                    />
                    <span className="ml-1.5 font-mono text-[11px] text-zinc-400">$FLY</span>
                  </div>
                </div>

                {/* 5. Resy Rewards */}
                <div
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border transition-colors ${
                    draft.resyEnabled
                      ? 'bg-zinc-900 border-zinc-700'
                      : 'bg-zinc-900/50 border-zinc-800/80'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      id="quick-stack-resy-toggle"
                      type="checkbox"
                      checked={draft.resyEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, resyEnabled: e.target.checked }))
                      }
                      className="mt-0.5 w-4 h-4 rounded bg-zinc-950 control-checkbox text-emerald-500 accent-emerald-500 cursor-pointer shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    />
                    <div className="min-w-0">
                      <label
                        htmlFor="quick-stack-resy-toggle"
                        className={`block text-xs font-medium cursor-pointer ${
                          draft.resyEnabled ? 'text-white' : 'text-zinc-300'
                        }`}
                      >
                        Resy Rewards
                      </label>
                      {draft.resyEnabled && !hasAmexMrCard && (
                        <span className="block text-[11px] text-amber-300">
                          Requires an active Amex MR card in Wallet
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 h-8 shrink-0 focus-within:border-emerald-400">
                    <input
                      id="quick-stack-resy-value"
                      aria-label="Resy Rewards bonus multiplier"
                      type="number"
                      min="0"
                      max={MAX_MULTIPLIER_OFFER}
                      step="0.5"
                      disabled={!draft.resyEnabled}
                      placeholder="—"
                      value={draft.resyBonusMultiplier}
                      onChange={(e) =>
                        handleOfferChange(
                          'resyBonusMultiplier',
                          e.target.value,
                          MAX_MULTIPLIER_OFFER
                        )
                      }
                      onBlur={() => handleOfferBlur('resyBonusMultiplier', MAX_MULTIPLIER_OFFER)}
                      className="w-11 bg-transparent border-0 p-0 text-right font-mono text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none disabled:text-zinc-500 disabled:cursor-not-allowed"
                    />
                    <span className="ml-1.5 font-mono text-[11px] text-zinc-400">x MR</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Left Footer Row */}
            <div className="pt-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-200 hover:text-white hover:bg-zinc-800 transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset inputs
              </button>
              <span className="text-xs text-zinc-400 tabular-nums">
                Uses your {activeCardCount} active {activeCardCount === 1 ? 'card' : 'cards'}
                {isRentDay && hasBiltCard ? ' · Rent Day 2x' : ''}
              </span>
            </div>
          </div>

          {/* Right Column: Live Ranked Verdict */}
          <div className="md:col-span-6 p-5 sm:p-6 bg-zinc-900/35 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              {/* Winning Card */}
              <div
                className="p-4 rounded-xl bg-emerald-500/[0.06] border border-emerald-500/35 space-y-3"
                aria-live="polite"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    Best way to pay
                  </span>
                  {topStack && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-xs font-semibold tabular-nums">
                      {topStack.effectiveValue}
                    </span>
                  )}
                </div>

                {topStack ? (
                  <>
                    <div>
                      <h3 className="text-base font-semibold text-white text-balance">
                        {topStack.headline}
                      </h3>
                      <p className="text-xs text-zinc-300 mt-1 leading-relaxed text-pretty">
                        {topStack.directive}
                      </p>
                    </div>

                    {/* Stack Math Box */}
                    <div className="rounded-lg bg-zinc-950/90 border border-zinc-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        <span>Stack math</span>
                        {topStack.runnerUpPlatform &&
                          topStack.marginVsNextPct !== undefined &&
                          topStack.marginVsNextPct >= 0 && (
                            <span
                              className={`normal-case font-mono font-medium tabular-nums ${
                                topStack.isExactTie
                                  ? 'text-sky-300'
                                  : topStack.marginVsNextPct <= 2
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                              }`}
                            >
                              {formatMarginLabel(topStack, true)}
                            </span>
                          )}
                      </div>

                      {topStack.breakdown.length > 0 ? (
                        <ul className="space-y-1.5">
                          {topStack.breakdown.map((layer, idx) => (
                            <li
                              key={`${layer.kind}-${layer.label}-${idx}`}
                              className="flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="text-zinc-300 min-w-0 break-words">
                                <span className="font-medium text-zinc-100">{layer.label}</span>
                                <span className="text-zinc-400"> · {layer.formula}</span>
                              </span>
                              <span className="font-mono text-emerald-300 shrink-0 tabular-nums">
                                +{formatPercent(layer.percentValue)}%
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-zinc-400">
                          Enable a card in Wallet or add an offer on the left to calculate return.
                        </p>
                      )}

                      <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs">
                        <span className="text-zinc-200 font-medium">Total estimated return</span>
                        <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                          ~{formatPercent(topStack.rawPercentValue)}%
                        </span>
                      </div>

                      <p className="text-[10px] leading-relaxed text-zinc-400 tabular-nums text-pretty">
                        Effective return on total bill ({(NYC_SALES_TAX_RATE * 100).toFixed(3)}% NYC tax + {formatPercent(tipPercent)}% tip).
                      </p>

                      <div className="pt-1 flex items-center justify-between gap-2 text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Recommended card:
                        </span>
                        <span className="text-zinc-100 font-medium text-right">
                          {topStack.recommendedCard}
                        </span>
                      </div>
                    </div>

                    {/* Cap Warnings */}
                    {capWarnings.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {capWarnings.map((warning, idx) => (
                            <span
                              key={`${warning.code}-${idx}`}
                              className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300"
                            >
                              {warning.label}
                            </span>
                          ))}
                        </div>
                        {capWarnings.map((warning, idx) => (
                          <p
                            key={`${warning.code}-detail-${idx}`}
                            className="text-[11px] text-zinc-300 leading-relaxed text-pretty"
                          >
                            {warning.detail}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-zinc-400">
                    No reward stack available for the current wallet settings.
                  </p>
                )}
              </div>

              {/* Exclusivity Conflicts */}
              {inKindConflictTargets.length > 0 && (
                <div
                  role="note"
                  className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200"
                >
                  <AlertTriangle
                    className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-pretty">
                    Conflict: inKind forfeits {inKindConflictTargets.join(' and ')}
                  </span>
                </div>
              )}

              {seatedBookingConflict && (
                <div
                  role="note"
                  className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200"
                >
                  <AlertTriangle
                    className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span className="text-xs text-pretty">
                    <strong className="font-semibold text-amber-300">
                      {seatedBookingConflict.label}:
                    </strong>{' '}
                    {seatedBookingConflict.detail}
                  </span>
                </div>
              )}
            </div>

            {/* Compare All Programs */}
            {rankedStacks.length >= 2 && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Compare all programs
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {rankedStacks.map((item, idx) => {
                    const isBest = idx === 0;
                    return (
                      <div
                        key={item.primaryPlatform}
                        className={`p-3 rounded-lg bg-zinc-900 border space-y-1 ${
                          isBest
                            ? 'border-zinc-700 border-t-2 border-t-emerald-400'
                            : 'border-zinc-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              isBest ? 'text-white' : 'text-zinc-300'
                            }`}
                          >
                            {isBest ? '#1 Best' : `#${idx + 1}`}{' '}
                            {getPlatformDisplayName(item.primaryPlatform)}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              isBest ? 'text-emerald-400' : 'text-zinc-300'
                            }`}
                          >
                            {item.effectiveValue}
                          </span>
                          {item.marginVsNextPct !== undefined && !isBest && (
                            <span
                              className={`font-mono text-[11px] tabular-nums ${
                                item.isExactTie ? 'text-sky-300' : 'text-zinc-400'
                              }`}
                            >
                              {formatMarginLabel(item, false)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          Card: <span className="text-zinc-200">{item.recommendedCard}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
