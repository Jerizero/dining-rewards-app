import React, { useRef } from 'react';
import { X, MapPin, Clock, Star, ExternalLink, AlertTriangle, CreditCard } from 'lucide-react';
import { Venue, CardProfile, Recommendation, PointValuations } from '../types';
import {
  isOpenNow,
  formatHours,
  calculateRankedStacks,
  getPlatformDisplayName,
  formatPercent,
  formatMarginLabel,
  formatDollars,
  formatCheckAmount,
  formatRewardBadge,
  REFERENCE_CHECK_DOLLARS,
  DEFAULT_TIP_PERCENT,
  NYC_SALES_TAX_RATE,
} from '../utils/calculator';
import { getEditorialDescription } from '../utils/description';
import { venueFreshnessState, venueRewardTermsLine } from '../utils/freshness';
import { CATALOG_AS_OF } from '../data/venues';
import { ProgramAction, validateHttpUrl, venueNextActions, visibleActions } from '../utils/nextActions';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface VenueDetailModalProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  includeUnverifiedBilt?: boolean;
  checkDollars?: number;
  valuations?: PointValuations;
  tipPercent?: number;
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
  includeUnverifiedBilt = false,
  checkDollars,
  valuations,
  tipPercent = DEFAULT_TIP_PERCENT,
  rankedStacks: providedRankedStacks,
  activePlatformFilter = 'all',
  onClose,
  asOf = CATALOG_AS_OF,
  now,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const { backdropProps } = useDialogA11y({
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
      : calculateRankedStacks(venue, userCards, isRentDay, {
          asOf,
          now,
          valuations,
          includeUnverifiedBilt,
          checkDollars,
          tipPercent,
        });
  const stack = rankedStacks[0];
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
  const safeBookingUrl = validateHttpUrl(venue.bookingUrl);
  const editorialDesc = getEditorialDescription(venue.description);
  const actions = visibleActions(venueNextActions(venue, mapsUrl, userCards, isRentDay, { asOf, now, valuations }), freshness);
  const programActions = actions.filter((a) => a.kind === 'program');
  const termsLine = venueRewardTermsLine(venue, asOf, now);

  const capWarnings = (stack?.warnings ?? []).filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = (stack?.conflicts ?? []).filter((c) => c.code === 'inkind-vs-card-linked');
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = (stack?.conflicts ?? []).find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const cardLinkedActions = programActions.filter((a) => a.exclusivityGroup === 'card-linked');
  const inAppExclusiveActions = programActions.filter((a) => a.exclusivityGroup === 'in-app-exclusive');
  const showGroupedActions =
    freshness !== 'hidden' &&
    inKindConflictTargets.length > 0 &&
    cardLinkedActions.length > 0 &&
    inAppExclusiveActions.length > 0;

  const renderActionItem = (a: ProgramAction) => {
    const showRowConflictNote = Boolean(a.conflictNote) && !(showGroupedActions && a.program === 'inKind');
    const inner = (
      <>
        <div className="flex items-center gap-2">
          <span className="shrink-0 w-16 font-semibold text-white">{a.program}</span>
          <span className="flex-1 text-zinc-300">{a.action}</span>
          {a.url && <ExternalLink className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />}
        </div>
        {showRowConflictNote && <p className="text-[11px] text-amber-300/90 pl-[72px] text-pretty">{a.conflictNote}</p>}
      </>
    );
    return (
      <li key={a.program}>
        {a.url ? (
          <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex flex-col gap-1 text-xs text-zinc-200 hover:text-white bg-zinc-800/40 hover:bg-zinc-800 border border-zinc-800 rounded-xl px-3.5 py-2.5 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400">
            {inner}
          </a>
        ) : (
          <div className="flex flex-col gap-1 text-xs text-zinc-200 bg-zinc-800/40 border border-zinc-800 rounded-xl px-3.5 py-2.5">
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
      {...backdropProps}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-[680px] bg-zinc-900 border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl focus:outline-none"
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
            <div className="flex items-center gap-2 flex-wrap pt-2">
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Directions to ${venue.name}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/25 text-xs font-medium text-zinc-200 hover:text-white transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>Directions</span>
                <ExternalLink className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />
              </a>
              {safeBookingUrl && (
                <a
                  href={safeBookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Book ${venue.name}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/25 text-xs font-medium text-zinc-200 hover:text-white transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <span>Book</span>
                  <ExternalLink className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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

          {editorialDesc && <p className="text-xs text-zinc-300 leading-relaxed text-pretty">{editorialDesc}</p>}

          {/* Best stack (gated when freshness is hidden) */}
          <section className="bg-zinc-800/60 border border-zinc-700/60 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider">Best way to pay</h3>
                {freshness !== 'hidden' && stack && (
                  <span className="text-[10px] text-zinc-400 tabular-nums">
                    · {formatCheckAmount(stack.checkDollars ?? checkDollars ?? REFERENCE_CHECK_DOLLARS)} check
                  </span>
                )}
              </div>
              {freshness !== 'hidden' && stack && (
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${freshness === 'muted' ? 'bg-amber-500/15 text-amber-300 border-amber-500/25' : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'}`}>
                  {formatRewardBadge(stack)}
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
                            {layer.estimatedDollars !== undefined
                              ? `+${formatDollars(layer.estimatedDollars)} (+${formatPercent(layer.percentValue)}%)`
                              : `+${formatPercent(layer.percentValue)}%`}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-1 border-t border-white/5 flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-zinc-300">Total estimated return</span>
                      <span className="font-mono text-emerald-400 tabular-nums">
                        {stack.estimatedDollars !== undefined
                          ? `~${formatDollars(stack.estimatedDollars)} (~${formatPercent(stack.rawPercentValue)}%)`
                          : `~${formatPercent(stack.rawPercentValue)}%`}
                      </span>
                    </div>
                    {(stack.primaryPlatform === 'inKind' ||
                      stack.primaryPlatform === 'Seated' ||
                      stack.primaryPlatform === 'Resy Rewards' ||
                      stack.primaryPlatform === 'Blackbird' ||
                      (stack.breakdown ?? []).some((layer) => layer.kind !== 'card' && !layer.label.startsWith('Bilt'))) ? (
                      <p className="pt-1 text-[10px] leading-relaxed text-zinc-400 tabular-nums text-pretty">
                        Effective return on total bill ({(NYC_SALES_TAX_RATE * 100).toFixed(3)}% NYC tax + {formatPercent(tipPercent)}% tip).
                        {stack.primaryPlatform === 'inKind'
                          ? ' inKind covers pre-tax F&B only; card earn applies to tax & tip.'
                          : stack.primaryPlatform === 'Seated' || stack.primaryPlatform === 'Resy Rewards'
                            ? ` ${stack.primaryPlatform} earns on pre-tax F&B only; card & Bilt earn on total bill.`
                            : ''}
                      </p>
                    ) : (
                      <p className="pt-1 text-[10px] leading-relaxed text-zinc-400 text-pretty">
                        Earns on total bill including tax and tip.
                      </p>
                    )}
                  </div>
                )}
                <div className="pt-2 flex items-center gap-2 text-xs text-zinc-400 border-t border-white/5">
                  <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Recommended card: <strong className="font-medium text-zinc-200">{stack.recommendedCard}</strong></span>
                </div>
                {(capWarnings.length > 0 || Boolean(seatedBookingConflict)) && (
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
                      {seatedBookingConflict && (
                        <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                          {seatedBookingConflict.label}
                        </span>
                      )}
                    </div>
                    {capWarnings.map((w, idx) => (
                      <p key={`${w.code}-${idx}`} className="text-[11px] text-zinc-300 leading-relaxed text-pretty">
                        <span className="font-semibold text-amber-300">
                          {w.code === 'rent-day-cap'
                            ? 'Cap & Crossover: '
                            : w.code === 'unverified-proxy'
                              ? 'Proxy Listing: '
                              : 'Cap Note: '}
                        </span>
                        {w.detail}
                      </p>
                    ))}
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
              <div className="space-y-0.5">
                <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider">Compare all programs</h3>
                <p className="text-[11px] text-zinc-400 tabular-nums text-pretty">
                  Effective return on total bill ({(NYC_SALES_TAX_RATE * 100).toFixed(3)}% NYC tax + {formatPercent(tipPercent)}% tip). Pre-tax F&amp;B programs (inKind, Seated, Resy Rewards) are normalized to total spend.
                </p>
              </div>
              <div className={`grid grid-cols-1 ${rankedStacks.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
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
                          <div className={`text-sm font-semibold tabular-nums ${valueCls}`}>{formatRewardBadge(item)}</div>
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
                                  {layer.estimatedDollars !== undefined
                                    ? `+${formatDollars(layer.estimatedDollars)} (+${formatPercent(layer.percentValue)}%)`
                                    : `+${formatPercent(layer.percentValue)}%`}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="text-[11px] text-zinc-400">
                          Card: <span className="text-zinc-200 font-medium">{item.recommendedCard}</span>
                        </div>
                        {item.warnings.some((w) => w.code === 'unverified-proxy') && (
                          <div className="flex flex-wrap items-center gap-1">
                            {item.warnings
                              .filter((w) => w.code === 'unverified-proxy')
                              .map((w, warnIdx) => (
                                <span
                                  key={`${w.code}-${warnIdx}`}
                                  className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                                >
                                  {w.label}
                                </span>
                              ))}
                          </div>
                        )}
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
                <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2 text-xs text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="text-pretty">
                    Choose one payment path: paying in-app with inKind forfeits card-linked {inKindConflictTargets.join(' & ')} rewards.
                  </span>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-emerald-400/90 uppercase tracking-wider mb-1.5">
                    Stackable with card
                  </p>
                  <ul className="space-y-1.5">
                    {cardLinkedActions.map(renderActionItem)}
                  </ul>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider mb-1.5">
                    Mutually exclusive — in-app payment
                  </p>
                  <ul className="space-y-1.5">
                    {inAppExclusiveActions.map(renderActionItem)}
                  </ul>
                </div>
              </div>
            ) : programActions.length > 0 ? (
              <ul className="space-y-1.5">
                {programActions.map(renderActionItem)}
              </ul>
            ) : null}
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
