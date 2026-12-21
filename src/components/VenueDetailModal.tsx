import React, { useRef } from 'react';
import { X, MapPin, Clock, Star, ExternalLink, ChevronRight, CreditCard } from 'lucide-react';
import { Venue, CardProfile, Recommendation, PointValuations } from '../types';
import { isOpenNow, formatHours, calculateRankedStacks, getPlatformDisplayName, formatPercent, formatMarginLabel } from '../utils/calculator';
import { venueFreshnessState, venueRewardTermsLine } from '../utils/freshness';
import { CATALOG_AS_OF } from '../data/venues';
import { ProgramAction, venueNextActions, visibleActions } from '../utils/nextActions';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface VenueDetailModalProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  valuations?: PointValuations;
  rankedStacks?: Recommendation[];
  activePlatformFilter?: string;
  onClose: () => void;
  asOf?: string | Date;
  now?: Date;
}

export const VenueDetailModal: React.FC<VenueDetailModalProps> = ({
  venue,
  userCards,
  isRentDay,
  valuations,
  rankedStacks: providedRankedStacks,
  activePlatformFilter = 'all',
  onClose,
  asOf = CATALOG_AS_OF,
  now,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useDialogA11y({
    isOpen: venue !== null,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
  });

  if (!venue) return null;

  const open = isOpenNow(venue.hours);
  const freshness = venueFreshnessState(venue, asOf, now);
  const rankedStacks =
    providedRankedStacks && providedRankedStacks.length > 0
      ? providedRankedStacks
      : calculateRankedStacks(venue, userCards, isRentDay, { asOf, now, valuations });
  const stack = rankedStacks[0];
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
  const actions = visibleActions(venueNextActions(venue, mapsUrl, userCards, isRentDay, { asOf, now }), freshness);
  const termsLine = venueRewardTermsLine(venue, asOf, now);

  const capWarnings = (stack?.warnings ?? []).filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = (stack?.conflicts ?? []).filter((c) => c.code === 'inkind-vs-card-linked');
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = (stack?.conflicts ?? []).find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const cardLinkedActions = actions.filter((a) => a.exclusivityGroup === 'card-linked');
  const inAppExclusiveActions = actions.filter((a) => a.exclusivityGroup === 'in-app-exclusive');
  const venueUtilityActions = actions.filter((a) => a.exclusivityGroup === 'venue');
  const showGroupedActions =
    freshness !== 'hidden' &&
    inKindConflictTargets.length > 0 &&
    cardLinkedActions.length > 0 &&
    inAppExclusiveActions.length > 0;

  const renderActionItem = (a: ProgramAction) => {
    const inner = (
      <>
        <div className="flex items-center gap-2">
          <span className="shrink-0 w-16 font-bold text-zinc-400">{a.program}</span>
          <span className="flex-1">{a.action}</span>
          {a.url ? (
            <ExternalLink className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" aria-hidden="true" />
          )}
        </div>
        {a.conflictNote && <p className="text-[11px] text-amber-300/90 pl-[72px] text-pretty">{a.conflictNote}</p>}
      </>
    );
    return (
      <li key={a.program}>
        {a.url ? (
          <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex flex-col gap-1 text-xs text-zinc-200 hover:text-white bg-zinc-800/40 hover:bg-zinc-800 border border-zinc-800 rounded-lg px-3 py-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
            {inner}
          </a>
        ) : (
          <div className="flex flex-col gap-1 text-xs text-zinc-200 bg-zinc-800/40 border border-zinc-800 rounded-lg px-3 py-2">
            {inner}
          </div>
        )}
      </li>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="venue-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-[560px] bg-zinc-900 border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl focus:outline-none"
      >
        {/* Header */}
        <div className="p-4 border-b border-zinc-800 flex items-start justify-between gap-3">
          <div>
            <h2 id="venue-detail-title" className="font-bold text-white text-base text-balance">{venue.name}</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {venue.cuisine} · {venue.priceRange} · {venue.neighborhood}
            </p>
            <p className="text-xs text-text-muted-neutral mt-1 flex items-center gap-1">
              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" /> {venue.address}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-4">
          {/* Status + hours */}
          <div className="flex items-center gap-2 text-xs">
            <span className={`inline-flex items-center gap-1 font-semibold ${open ? 'text-emerald-400' : 'text-text-muted-neutral'}`}>
              <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {open ? 'Open now' : 'Closed'}
            </span>
            <span className="text-text-muted-neutral">{formatHours(venue.hours)}</span>
            {venue.rating !== undefined && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-semibold ml-auto tabular-nums">
                <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> {venue.rating}
                {venue.reviewCount !== undefined && <span className="text-text-muted-neutral font-normal">({venue.reviewCount})</span>}
              </span>
            )}
          </div>

          {venue.description && <p className="text-xs text-zinc-300 leading-relaxed text-pretty">{venue.description}</p>}

          {/* Best stack (gated when freshness is hidden) */}
          <section className="bg-zinc-800/60 border border-zinc-700/60 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider">Best way to pay</h3>
              {freshness !== 'hidden' && stack && (
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${freshness === 'muted' ? 'bg-amber-500/15 text-amber-300 border-amber-500/25' : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'}`}>
                  {stack.effectiveValue}
                </span>
              )}
            </div>
            {freshness === 'hidden' ? (
              <p className="text-xs text-text-muted-neutral italic text-pretty">{termsLine}</p>
            ) : !stack ? (
              <p className="text-xs text-text-muted-neutral italic text-pretty">No reward stack available for the current wallet settings.</p>
            ) : (
              <>
                <p className="text-sm font-bold text-white">{stack.headline}</p>
                <p className="text-xs leading-relaxed text-zinc-200 text-pretty">{stack.directive}</p>
                {(stack.breakdown ?? []).length > 0 && (
                  <div className="rounded-lg bg-zinc-900/60 border border-zinc-700/50 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      <span>Stack math</span>
                      {stack.runnerUpPlatform && stack.marginVsNextPct !== undefined && stack.marginVsNextPct >= 0 && (
                        <span className={`normal-case font-medium tabular-nums ${stack.isExactTie ? 'text-sky-300' : stack.marginVsNextPct <= 2 ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {formatMarginLabel(stack, true)}
                        </span>
                      )}
                    </div>
                    <ul className="space-y-1">
                      {(stack.breakdown ?? []).map((layer, idx) => (
                        <li key={`${layer.kind}-${layer.label}-${idx}`} className="flex items-baseline justify-between gap-2 text-[11px]">
                          <span className="text-zinc-300 min-w-0 break-words">
                            <span className="font-medium text-zinc-100">{layer.label}</span>
                            <span className="text-zinc-400"> · {layer.formula}</span>
                          </span>
                          <span className="font-mono text-emerald-400 shrink-0 tabular-nums">
                            +{formatPercent(layer.percentValue)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-1 border-t border-white/5 flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-zinc-300">Total estimated return</span>
                      <span className="font-mono text-emerald-400 tabular-nums">~{formatPercent(stack.rawPercentValue)}%</span>
                    </div>
                  </div>
                )}
                <div className="pt-2 flex items-center gap-2 text-xs text-zinc-400 border-t border-white/5">
                  <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Recommended card: <strong className="font-medium text-zinc-200">{stack.recommendedCard}</strong></span>
                </div>
                {(capWarnings.length > 0 || stack.conflicts.length > 0) && (
                  <div className="mt-2 pt-2 border-t border-zinc-700/60 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {capWarnings.map((w, idx) => (
                        <span
                          key={`${w.code}-${idx}`}
                          className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300"
                        >
                          {w.label}
                        </span>
                      ))}
                      {inKindConflictTargets.length > 0 && (
                        <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                          Conflict: inKind forfeits {inKindConflictTargets.join(' & ')}
                        </span>
                      )}
                      {seatedBookingConflict && (
                        <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                          {seatedBookingConflict.label}
                        </span>
                      )}
                    </div>
                    {capWarnings.map((w, idx) => (
                      <p key={`${w.code}-${idx}`} className="text-[11px] text-zinc-300 leading-relaxed text-pretty">
                        <span className="font-semibold text-amber-300">
                          {w.code === 'rent-day-cap' ? 'Cap & Crossover: ' : 'Cap Note: '}
                        </span>
                        {w.detail}
                      </p>
                    ))}
                    {inKindConflictTargets.length > 0 && (
                      <p className="text-[11px] text-amber-200/90 leading-relaxed text-pretty">
                        <span className="font-semibold text-amber-400">Conflict Warning: </span>
                        Paying in-app with inKind forfeits card-linked {inKindConflictTargets.join(' & ')} rewards. Pay in-app with inKind OR swipe a linked card.
                      </p>
                    )}
                    {seatedBookingConflict && (
                      <p className="text-[11px] text-amber-200/90 leading-relaxed text-pretty">
                        <span className="font-semibold text-amber-400">Booking Warning: </span>
                        {seatedBookingConflict.detail}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Compare all programs (multi-program venues only) */}
          {rankedStacks.length >= 2 && freshness !== 'hidden' && (
            <section className="space-y-2" aria-label="Compare all programs">
              <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider">Compare all programs</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {rankedStacks.map((item, idx) => {
                  const isBest = idx === 0;
                  const isActive = activePlatformFilter !== 'all' && item.primaryPlatform === activePlatformFilter;
                  const borderCls = isBest
                    ? `border-zinc-700/80 border-t-2 border-t-emerald-500${isActive ? ' ring-1 ring-emerald-500/30' : ''}`
                    : isActive
                      ? 'border-teal-500/35 ring-1 ring-teal-500/30'
                      : 'border-zinc-800';
                  const badgeCls = isBest
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                    : isActive
                      ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                      : 'bg-zinc-800 text-zinc-300 border-zinc-700';
                  const valueCls = freshness === 'muted' ? 'text-amber-300/90' : isBest ? 'text-emerald-400' : isActive ? 'text-teal-300' : 'text-zinc-200';
                  return (
                    <article key={item.primaryPlatform} className={`rounded-xl bg-zinc-800/40 border p-3 flex flex-col justify-between space-y-2 ${borderCls}`}>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">{getPlatformDisplayName(item.primaryPlatform)}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${badgeCls}`}>
                            {isBest ? '#1 Best' : `#${idx + 1}`}{isActive ? ' · Active filter' : ''}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                          <div className={`text-sm font-semibold tabular-nums ${valueCls}`}>{item.effectiveValue}</div>
                          {item.marginVsNextPct !== undefined && (
                            <span
                              className={`text-[10px] font-mono tabular-nums ${
                                item.isExactTie ? 'text-sky-300' : isBest ? (item.marginVsNextPct <= 2 ? 'text-amber-300' : 'text-emerald-400') : 'text-zinc-400'
                              }`}
                            >
                              {formatMarginLabel(item, isBest)}
                            </span>
                          )}
                        </div>
                        {(item.breakdown ?? []).length > 0 && (
                          <ul className="space-y-0.5 pt-1 border-t border-white/5">
                            {(item.breakdown ?? []).map((layer, layerIdx) => (
                              <li key={`${layer.kind}-${layer.label}-${layerIdx}`} className="flex items-baseline justify-between gap-2 text-[11px]">
                                <span className="text-zinc-400 min-w-0 break-words">
                                  <span className="text-zinc-200 font-medium">{layer.label}</span> · {layer.formula}
                                </span>
                                <span className="font-mono text-zinc-200 shrink-0 tabular-nums">
                                  +{formatPercent(layer.percentValue)}%
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="text-[11px] text-zinc-400">
                          Card: <span className="text-zinc-200 font-medium">{item.recommendedCard}</span>
                        </div>
                      </div>
                      <p className="text-[11px] leading-relaxed text-zinc-300 pt-1.5 border-t border-white/5 text-pretty">{item.directive}</p>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* One next action per program (grouped when mutually exclusive programs overlap) */}
          <div>
            <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider mb-2">Next actions</h3>
            {freshness === 'hidden' && (
              <p className="text-[11px] text-text-muted-neutral italic mb-2 text-pretty">{termsLine}</p>
            )}
            {showGroupedActions ? (
              <div className="space-y-3">
                <div>
                  <p className="text-[10px] font-semibold text-emerald-400/90 uppercase tracking-wider mb-1.5">
                    Stackable with card
                  </p>
                  <ul className="space-y-1.5">
                    {cardLinkedActions.map(renderActionItem)}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-2.5 space-y-1.5">
                  <p className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider">
                    Mutually exclusive — in-app payment
                  </p>
                  <p className="text-[11px] text-amber-200/90 leading-snug text-pretty">
                    Paying in-app with inKind settles via app credit and forfeits card-linked {inKindConflictTargets.join(' & ')} rewards.
                  </p>
                  <ul className="space-y-1.5">
                    {inAppExclusiveActions.map(renderActionItem)}
                  </ul>
                </div>

                {venueUtilityActions.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-text-muted-neutral uppercase tracking-wider mb-1.5">
                      Venue
                    </p>
                    <ul className="space-y-1.5">
                      {venueUtilityActions.map(renderActionItem)}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <ul className="space-y-1.5">
                {actions.map(renderActionItem)}
              </ul>
            )}
            {freshness !== 'hidden' && (
              <p className={`text-[10px] mt-2 text-pretty ${freshness === 'muted' ? 'text-amber-400' : 'text-text-muted-neutral'}`}>
                {termsLine}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
