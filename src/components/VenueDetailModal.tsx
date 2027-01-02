import React from 'react';
import { MapPin, Clock, Star, ExternalLink, TriangleAlert, CreditCard, Link2, SlidersHorizontal, Bookmark, Flag } from 'lucide-react';
import { Venue, CardProfile, DiningProgram, Recommendation, PointValuations } from '../types';
import { DEFAULT_INKIND_CREDIT_DISCOUNT_PCT, isOpenNow, hasEstimatedHours, formatSchedule, calculateRankedStacks, getPlatformDisplayName, formatPercent, formatMarginLabel, DEFAULT_TIP_PERCENT, NYC_SALES_TAX_RATE } from '../utils/calculator';
import { sanitizeVenueDescription } from '../utils/description';
import { evaluateVenueFreshness } from '../utils/freshness';
import { CATALOG_AS_OF, CATALOG_CHANGED_AT } from '../data/venues';
import { getBookingProviderName, ProgramAction, sanitizeBookingUrl, venueNextActions, visibleActions } from '../utils/nextActions';
import { buildVenueMapsUrl, normalizeNeighborhood } from '../utils/neighborhoods';
import { ModalDialog } from './ModalDialog';
import { extractRewardAlerts } from '../utils/rewardAlerts';
import { RewardAlertDetails, RewardAlertPills } from './RewardAlerts';

interface VenueDetailModalProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  includeUnverifiedBilt?: boolean;
  valuations?: PointValuations;
  inKindCreditDiscountPct?: number;
  tipPercent?: number;
  rankedStacks?: Recommendation[];
  activePlatformFilter?: string;
  enabledPrograms?: ReadonlySet<DiningProgram>;
  onTestLiveRates?: (venue: Venue) => void;
  isSaved?: boolean;
  onToggleSave?: (id: string) => void;
  onClose: () => void;
  onCopyVenueLink?: (venue: Venue) => void;
  onFlagVenue?: (venue: Venue) => void;
  asOf?: string | Date;
  now?: Date;
}

export const VenueDetailModal: React.FC<VenueDetailModalProps> = ({
  venue,
  userCards,
  isRentDay,
  includeUnverifiedBilt = false,
  valuations,
  inKindCreditDiscountPct = DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  tipPercent = DEFAULT_TIP_PERCENT,
  rankedStacks: providedRankedStacks,
  activePlatformFilter = 'all',
  enabledPrograms,
  onTestLiveRates,
  isSaved = false,
  onToggleSave,
  onClose,
  onCopyVenueLink,
  onFlagVenue,
  asOf = CATALOG_AS_OF,
  now,
}) => {
  if (!venue) return null;

  const estimatedHours = hasEstimatedHours(venue);
  const open = estimatedHours ? false : isOpenNow(venue.hours, now);
  const editorialDesc = sanitizeVenueDescription(venue.description);
  const { freshness, termsLine } = evaluateVenueFreshness(
    venue,
    asOf,
    now,
    asOf === CATALOG_AS_OF ? CATALOG_CHANGED_AT : undefined
  );
  const rankedStacks =
    providedRankedStacks && providedRankedStacks.length > 0
      ? providedRankedStacks
      : calculateRankedStacks(venue, userCards, isRentDay, {
          asOf,
          now,
          valuations,
          inKindCreditDiscountPct,
          includeUnverifiedBilt,
          tipPercent,
          enabledPrograms,
        });
  const stack = rankedStacks[0];
  const mapsUrl = buildVenueMapsUrl(venue);
  const neighborhood = normalizeNeighborhood(venue.neighborhood);
  const safeBookingUrl = sanitizeBookingUrl(venue.bookingUrl);
  const bookingProvider = safeBookingUrl ? getBookingProviderName(safeBookingUrl) : undefined;
  const bookLabel = bookingProvider ? `Book on ${bookingProvider}` : 'Book';
  const actions = visibleActions(
    venueNextActions(venue, mapsUrl, userCards, isRentDay, {
      asOf,
      now,
      valuations,
      includeUnverifiedBilt,
      inKindCreditDiscountPct,
    }),
    freshness
  );
  const programActions = actions.filter((a) => a.kind === 'program');

  const baseAlerts = extractRewardAlerts(stack);
  const { inKindConflictTargets } = baseAlerts;

  const cardLinkedActions = programActions.filter((a) => a.exclusivityGroup === 'card-linked');
  const checkInActions = programActions.filter((a) => a.exclusivityGroup === 'check-in');
  const inAppExclusiveActions = programActions.filter((a) => a.exclusivityGroup === 'in-app-exclusive');
  const showGroupedActions =
    freshness !== 'hidden' &&
    inKindConflictTargets.length > 0 &&
    cardLinkedActions.length > 0 &&
    inAppExclusiveActions.length > 0;
  const bestStackAlerts = showGroupedActions
    ? extractRewardAlerts(stack, { includeInKindConflict: false })
    : baseAlerts;

  const renderActionItem = (a: ProgramAction) => {
    const showRowConflictNote = Boolean(a.conflictNote) && !(showGroupedActions && a.program === 'inKind');
    const inner = (
      <>
        <div className="flex items-center gap-2">
          <span className="shrink-0 w-16 font-semibold text-slate-50">{a.program}</span>
          <span className="flex-1 text-slate-300">{a.action}</span>
          {a.url && <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />}
        </div>
        {showRowConflictNote && <p className="text-[11px] text-amber-300/90 pl-[72px] text-pretty">{a.conflictNote}</p>}
      </>
    );
    return (
      <li key={a.program}>
        {a.url ? (
          <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex flex-col gap-1 text-xs text-slate-200 hover:text-white bg-[#10141D] hover:bg-slate-800/80 border border-slate-800/90 rounded-xl px-3.5 py-2.5 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400">
            {inner}
          </a>
        ) : (
          <div className="flex flex-col gap-1 text-xs text-slate-200 bg-[#10141D] border border-slate-800/90 rounded-xl px-3.5 py-2.5">
            {inner}
          </div>
        )}
      </li>
    );
  };

  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      titleId="venue-detail-title"
      title={venue.name}
      titleClassName="font-display text-2xl tracking-wide text-slate-50 leading-tight text-balance"
      subtitle={
        <>
          <p className="text-xs text-slate-400 mt-0.5">
            {venue.cuisine} · {venue.priceRange}{neighborhood ? ` · ${neighborhood}` : ''}
          </p>
          <p className="text-xs text-text-muted mt-1 flex items-center gap-1 flex-wrap">
            <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{venue.address}</span>
            {venue.approximateLocation && (
              <span className="font-mono text-[11px] text-slate-400">· Area only</span>
            )}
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
                aria-label={`${bookLabel} for ${venue.name}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/25 text-xs font-medium text-zinc-200 hover:text-white transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>{bookLabel}</span>
                <ExternalLink className="w-3 h-3 text-zinc-400 shrink-0" aria-hidden="true" />
              </a>
            )}
            {onTestLiveRates && (
              <button
                type="button"
                onClick={() => onTestLiveRates(venue)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 hover:border-emerald-400/60 text-xs font-medium text-emerald-200 hover:text-emerald-100 transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <SlidersHorizontal className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                <span>Test live rates</span>
              </button>
            )}
          </div>
        </>
      }
      headerActions={
        onCopyVenueLink || onToggleSave ? (
          <>
            {onToggleSave && (
              <button
                type="button"
                aria-pressed={isSaved}
                onClick={() => onToggleSave(venue.id)}
                aria-label={isSaved ? `Remove ${venue.name} from saved` : `Save ${venue.name}`}
                title={isSaved ? 'Saved' : 'Save this place'}
                className={`p-1.5 rounded-lg hover:bg-slate-800 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  isSaved ? 'text-emerald-400 hover:text-emerald-300' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
              </button>
            )}
            {onCopyVenueLink && (
              <button
                type="button"
                onClick={() => onCopyVenueLink(venue)}
                aria-label={`Copy link for ${venue.name}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 rounded-lg whitespace-nowrap transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy link</span>
              </button>
            )}
          </>
        ) : undefined
      }
      closeLabel="Close details"
      maxWidthClassName="sm:max-w-[680px]"
      headerAlign="start"
    >

        <div
          tabIndex={0}
          role="region"
          aria-label={`${venue.name} reward details`}
          className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
        >
          {/* Status + hours */}
          <div className="flex items-center gap-2 text-xs flex-wrap">
            {estimatedHours ? (
              <span className="inline-flex items-center gap-1 font-medium text-slate-400">
                <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                Hours unverified
              </span>
            ) : (
              <>
                <span className={`inline-flex items-center gap-1 font-semibold ${open ? 'text-emerald-400' : 'text-text-muted'}`}>
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {open ? 'Open now' : 'Closed'}
                </span>
                <span className="text-text-muted">{formatSchedule(venue.hours)}</span>
              </>
            )}
            {venue.rating !== undefined && venue.rating > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-semibold ml-auto tabular-nums">
                <Star className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" /> {venue.rating.toFixed(1)}
                {venue.reviewCount !== undefined && <span className="text-text-muted font-normal">({venue.reviewCount})</span>}
              </span>
            )}
          </div>

          {editorialDesc && <p className="text-xs text-slate-300 leading-relaxed text-pretty">{editorialDesc}</p>}

          {/* Best stack (gated when freshness is hidden) */}
          <section className="bg-[#10141D] border border-slate-800/90 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10px] font-bold text-text-muted-neutral uppercase tracking-wider">Best way to pay</h3>
              {freshness !== 'hidden' && stack && (
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${freshness === 'muted' ? 'bg-amber-500/15 text-amber-300 border-amber-500/25' : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'}`}>
                  {stack.effectiveValue}
                </span>
              )}
            </div>
            {freshness === 'hidden' ? (
              <p className="text-xs text-text-muted italic text-pretty">{termsLine}</p>
            ) : !stack ? (
              <p className="text-xs text-text-muted italic text-pretty">No reward stack available for the current wallet settings.</p>
            ) : (
              <>
                <p className="text-sm font-bold text-slate-50">{stack.headline}</p>
                <p className="text-xs leading-relaxed text-slate-200 text-pretty">{stack.directive}</p>
                {(stack.breakdown ?? []).length > 0 && (
                  <div className="rounded-lg bg-[#0B0E14]/60 border border-slate-800/90 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold uppercase tracking-wider text-slate-400">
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
                          <span className="text-slate-300 min-w-0 wrap-break-word">
                            <span className="font-medium text-slate-100">{layer.label}</span>
                            <span className="text-slate-400"> · {layer.formula}</span>
                          </span>
                          <span className="font-mono text-emerald-400 shrink-0 tabular-nums">
                            +{formatPercent(layer.percentValue)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-300">Total estimated return</span>
                      <span className="font-mono text-emerald-400 tabular-nums">~{formatPercent(stack.rawPercentValue)}%</span>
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
                <div className="pt-2 flex items-center gap-2 text-xs text-slate-400 border-t border-slate-800/80">
                  <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Recommended card: <strong className="font-medium text-slate-200">{stack.recommendedCard}</strong></span>
                </div>
                {bestStackAlerts.hasAlerts && (
                  <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5">
                    <RewardAlertPills pills={bestStackAlerts.pills} />
                    <RewardAlertDetails details={bestStackAlerts.details} variant="compact" />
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
                    ? `border-slate-700/80 border-t-2 border-t-emerald-500${isActive ? ' ring-1 ring-emerald-500/30' : ''}`
                    : isActive
                      ? 'border-teal-500/35 ring-1 ring-teal-500/30'
                      : 'border-slate-800/90';
                  const badgeCls = isBest
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                    : isActive
                      ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                      : 'bg-slate-800 text-slate-300 border-slate-700';
                  const valueCls = freshness === 'muted' ? 'text-amber-300/90' : isBest ? 'text-emerald-400' : isActive ? 'text-teal-300' : 'text-slate-200';
                  const cardWarnings = item.warnings.filter((w) => w.code !== 'stale-terms');
                  return (
                    <article key={item.primaryPlatform} className={`rounded-xl bg-[#10141D] border p-3 flex flex-col justify-between space-y-2 ${borderCls}`}>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-50">{getPlatformDisplayName(item.primaryPlatform)}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${badgeCls}`}>
                            {isBest ? '#1 Best' : `#${idx + 1}`}{isActive ? ' · Active filter' : ''}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                          <div className={`text-sm font-semibold tabular-nums ${valueCls}`}>{item.effectiveValue}</div>
                          {item.marginVsNextPct !== undefined && (
                            <span
                              className={`text-[10px] font-mono tabular-nums ${
                                item.isExactTie ? 'text-sky-300' : isBest ? (item.marginVsNextPct <= 2 ? 'text-amber-300' : 'text-emerald-400') : 'text-slate-400'
                              }`}
                            >
                              {formatMarginLabel(item, isBest)}
                            </span>
                          )}
                        </div>
                        {(item.breakdown ?? []).length > 0 && (
                          <ul className="space-y-0.5 pt-1 border-t border-slate-800/80">
                            {(item.breakdown ?? []).map((layer, layerIdx) => (
                              <li key={`${layer.kind}-${layer.label}-${layerIdx}`} className="flex items-baseline justify-between gap-2 text-[11px]">
                                <span className="text-slate-400 min-w-0 wrap-break-word">
                                  <span className="text-slate-200 font-medium">{layer.label}</span> · {layer.formula}
                                </span>
                                <span className="font-mono text-slate-200 shrink-0 tabular-nums">
                                  +{formatPercent(layer.percentValue)}%
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="text-[11px] text-slate-400">
                          Card: <span className="text-slate-200 font-medium">{item.recommendedCard}</span>
                        </div>
                        {cardWarnings.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {cardWarnings.map((w, warnIdx) => (
                              <span
                                key={`${w.code}-${warnIdx}`}
                                title={w.detail}
                                className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                              >
                                {w.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-300 pt-1.5 border-t border-slate-800/80 text-pretty">{item.directive}</p>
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
              <p className="text-[11px] text-text-muted italic mb-2 text-pretty">{termsLine}</p>
            )}
            {showGroupedActions ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2 text-xs text-amber-300">
                  <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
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
                {checkInActions.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-emerald-400/90 uppercase tracking-wider mb-1.5">
                      Check-in (stacks with any payment)
                    </p>
                    <ul className="space-y-1.5">
                      {checkInActions.map(renderActionItem)}
                    </ul>
                  </div>
                )}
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
        {/* Pinned issue-reporting footer */}
        {onFlagVenue && (
          <div className="shrink-0 px-4 py-3 bg-[#10141D] border-t border-slate-800/90 flex items-center justify-between gap-3">
            <p className="text-xs text-text-muted text-pretty">
              Spot a stale rate or broken link?
            </p>
            <button
              type="button"
              onClick={() => onFlagVenue(venue)}
              aria-label={`Flag ${venue.name}`}
              className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 min-h-8 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-amber-500/35 hover:border-amber-500/55 text-xs font-medium text-slate-200 hover:text-white transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Flag issue</span>
            </button>
          </div>
        )}
    </ModalDialog>
  );
};
