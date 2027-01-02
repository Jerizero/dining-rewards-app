import React from 'react';
import {
  MapPin,
  Clock,
  Star,
  CreditCard,
  ExternalLink,
  ChevronRight,
  TriangleAlert,
  Utensils,
  RotateCcw,
} from 'lucide-react';
import type { CardProfile, PointValuations, Recommendation, Venue } from '../types';
import {
  DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  calculateRankedStacks,
  formatDistance,
  formatHours,
  getPlatformDisplayName,
  isOpenNow,
} from '../utils/calculator';
import { CATALOG_AS_OF } from '../data/venues';
import { venueFreshnessState, venueRewardTermsLine } from '../utils/freshness';
import { ProgramAction, venueNextActions, visibleActions } from '../utils/nextActions';
import { groupPrepaymentChecklist } from '../utils/prepaymentChecklist';

export interface DesktopStackWorkbenchProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  includeUnverifiedBilt?: boolean;
  valuations?: PointValuations;
  inKindCreditDiscountPct?: number;
  tipPercent?: number;
  rankedStacks?: Recommendation[];
  activePlatformFilter?: string;
  isOpen?: boolean;
  distance?: number;
  asOf?: string | Date;
  now?: Date;
  onResetFilters?: () => void;
}

export const DesktopStackWorkbench: React.FC<DesktopStackWorkbenchProps> = ({
  venue,
  userCards,
  isRentDay,
  includeUnverifiedBilt = false,
  valuations,
  inKindCreditDiscountPct = DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  tipPercent,
  rankedStacks: providedRankedStacks,
  activePlatformFilter = 'all',
  isOpen: providedIsOpen,
  distance,
  asOf = CATALOG_AS_OF,
  now,
  onResetFilters,
}) => {
  const stickyContainerClass =
    'sticky top-[calc(var(--sticky-chrome-offset,10rem)+1rem)] max-h-[calc(100dvh-var(--sticky-chrome-offset,10rem)-2rem)] overflow-y-auto bg-[#141923] border border-slate-700/70 rounded-2xl shadow-lg';

  if (!venue) {
    return (
      <aside
        aria-label="Pre-payment stack inspector"
        className={`${stickyContainerClass} p-8 text-center flex flex-col items-center justify-center min-h-[280px]`}
      >
        <Utensils className="w-8 h-8 text-slate-600 mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-100">No spot selected</h2>
        <p className="text-xs text-slate-400 mt-1.5 max-w-xs text-pretty">
          Adjust your search or filters to compare pre-payment stacks side by side.
        </p>
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Filters</span>
          </button>
        )}
      </aside>
    );
  }

  const open = providedIsOpen ?? isOpenNow(venue.hours, now);
  const freshness = venueFreshnessState(venue, asOf, now);
  const termsLine = venueRewardTermsLine(venue, asOf, now);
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
        });

  const winner = rankedStacks[0];
  const runnerUp = rankedStacks.length >= 2 ? rankedStacks[1] : undefined;
  const remainingStacks = rankedStacks.slice(2);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;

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
  const checklistStages = groupPrepaymentChecklist(actions);

  const capWarnings = (winner?.warnings ?? []).filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = (winner?.conflicts ?? []).filter((c) => c.code === 'inkind-vs-card-linked');
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = (winner?.conflicts ?? []).find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const marginPp =
    winner && runnerUp ? winner.rawPercentValue - runnerUp.rawPercentValue : undefined;
  const isExactTie = marginPp !== undefined && Math.abs(marginPp) < 0.05;

  const renderStackCard = (item: Recommendation, rankIndex: number) => {
    const isBest = rankIndex === 0;
    const isRunnerUp = rankIndex === 1;
    const isActiveFilter =
      activePlatformFilter !== 'all' && item.primaryPlatform === activePlatformFilter;
    const borderCls = isBest
      ? `border-emerald-500/45 bg-emerald-950/15${isActiveFilter ? ' ring-1 ring-emerald-400/40' : ''}`
      : isActiveFilter
        ? 'border-teal-500/40 bg-slate-900/70 ring-1 ring-teal-500/30'
        : 'border-slate-700/70 bg-[#0d131d]';
    const badgeCls = isBest
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : isRunnerUp
        ? 'bg-slate-800 text-slate-200 border-slate-600/80'
        : 'bg-slate-800/80 text-slate-300 border-slate-700';
    const valueCls =
      freshness === 'muted'
        ? 'text-amber-300'
        : isBest
          ? 'text-emerald-300'
          : isActiveFilter
            ? 'text-teal-300'
            : 'text-slate-100';

    return (
      <div
        key={item.primaryPlatform}
        data-stack-rank={rankIndex + 1}
        className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${borderCls}`}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-50">
              {getPlatformDisplayName(item.primaryPlatform)}
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${badgeCls}`}>
              {isBest ? '#1 Best' : isRunnerUp ? '#2 Runner-up' : `#${rankIndex + 1}`}
              {isActiveFilter ? ' · Active filter' : ''}
            </span>
          </div>
          <div className={`text-lg font-mono font-bold tabular-nums ${valueCls}`}>
            {item.effectiveValue}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-300">
            <CreditCard className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Card: <strong className="font-semibold text-slate-100">{item.recommendedCard}</strong>
            </span>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-300 pt-2 border-t border-white/[0.06] text-pretty">
          {item.directive}
        </p>
      </div>
    );
  };

  const renderActionItem = (a: ProgramAction) => {
    const isExclusive =
      a.exclusivityGroup === 'in-app-exclusive' && Boolean(a.conflictsWith?.length);
    const content = (
      <>
        <div className="flex items-start gap-2.5">
          <span className="shrink-0 w-24 font-semibold text-slate-300">{a.program}</span>
          <span className="flex-1 text-slate-200 leading-relaxed text-pretty">{a.action}</span>
          {a.url ? (
            <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5" aria-hidden="true" />
          )}
        </div>
        {isExclusive && (
          <span className="inline-flex self-start ml-[106px] px-1.5 py-0.5 rounded text-[10px] font-semibold border border-amber-500/35 bg-amber-500/10 text-amber-300">
            Mutually exclusive — in-app payment
          </span>
        )}
        {a.conflictNote && (
          <p className="text-[11px] text-amber-300/90 pl-[106px] leading-snug text-pretty">
            {a.conflictNote}
          </p>
        )}
      </>
    );

    const baseCls =
      'flex flex-col gap-1 text-xs rounded-lg px-3 py-2 border transition-colors duration-150';
    const toneCls = isExclusive
      ? 'bg-amber-950/20 border-amber-500/30 hover:border-amber-400/50'
      : 'bg-[#0d131d] border-slate-800 hover:border-slate-600';

    return (
      <li key={`${a.program}-${a.kind}`}>
        {a.url ? (
          <a
            href={a.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`${baseCls} ${toneCls} focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400`}
          >
            {content}
          </a>
        ) : (
          <div className={`${baseCls} ${toneCls}`}>{content}</div>
        )}
      </li>
    );
  };

  return (
    <aside aria-label="Pre-payment stack inspector" className={stickyContainerClass}>
      {/* Venue Header */}
      <div className="p-4 border-b border-slate-800/90 bg-[#0d131d]/70">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h2 className="font-display text-2xl tracking-wide text-slate-50 leading-tight text-balance">
                {venue.name}
              </h2>
              <span className="text-xs font-mono text-slate-400">{venue.priceRange}</span>
              <span className="text-[11px] font-medium uppercase tracking-wide px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700/80">
                {venue.cuisine}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
              <MapPin className="w-3.5 h-3.5 text-amber-400/80 shrink-0" aria-hidden="true" />
              <span>{venue.neighborhood}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-400">{venue.address}</span>
            </p>
          </div>
          {venue.rating !== undefined && (
            <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-300 shrink-0 tabular-nums">
              <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              {venue.rating.toFixed(1)}
              {venue.reviewCount !== undefined && (
                <span className="text-slate-400">({venue.reviewCount})</span>
              )}
            </span>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center gap-1 font-semibold ${open ? 'text-emerald-400' : 'text-slate-400'}`}>
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {open ? 'Open now' : 'Closed'}
            </span>
            <span className="text-slate-400">{formatHours(venue.hours)}</span>
            {distance !== undefined && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="font-mono text-slate-300 tabular-nums">{formatDistance(distance)}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Stack Comparison (gated when freshness === 'hidden') */}
        {freshness === 'hidden' ? (
          <section
            aria-label="Reward terms status"
            className="rounded-xl border border-slate-700/70 bg-[#0d131d] p-4 space-y-1.5"
          >
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Reward terms withheld
            </h3>
            <p className="text-xs text-slate-300 italic text-pretty">{termsLine}</p>
          </section>
        ) : winner ? (
          <section aria-label="Stack comparison" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {runnerUp ? 'Winning stack vs runner-up' : 'Best way to pay'}
              </h3>
              {runnerUp && (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-full border tabular-nums ${
                    isExactTie
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {isExactTie
                    ? 'Exact tie'
                    : `+${marginPp!.toFixed(1)}pp over #2`}
                </span>
              )}
            </div>

            <div className={runnerUp ? 'grid grid-cols-1 xl:grid-cols-2 gap-3' : 'grid grid-cols-1'}>
              {renderStackCard(winner, 0)}
              {runnerUp && renderStackCard(runnerUp, 1)}
            </div>

            {remainingStacks.length > 0 && (
              <div className="space-y-2 pt-1">
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Other ranked programs
                </h4>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                  {remainingStacks.map((item, idx) => renderStackCard(item, idx + 2))}
                </div>
              </div>
            )}

            {(capWarnings.length > 0 || inKindConflictTargets.length > 0 || seatedBookingConflict) && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Conflicts & caps</span>
                </div>
                {capWarnings.map((w, idx) => (
                  <p key={`${w.code}-${idx}`} className="text-xs text-slate-200 leading-relaxed text-pretty">
                    <span className="font-semibold text-amber-300">
                      {w.code === 'rent-day-cap' ? 'Cap & Crossover: ' : 'Cap Note: '}
                    </span>
                    {w.detail}
                  </p>
                ))}
                {inKindConflictTargets.length > 0 && (
                  <p className="text-xs text-amber-200/90 leading-relaxed text-pretty">
                    <span className="font-semibold text-amber-300">Conflict Warning: </span>
                    Paying in-app with inKind forfeits card-linked {inKindConflictTargets.join(' & ')} rewards. Pay in-app with inKind OR swipe a linked card.
                  </p>
                )}
                {seatedBookingConflict && (
                  <p className="text-xs text-amber-200/90 leading-relaxed text-pretty">
                    <span className="font-semibold text-amber-300">Booking Warning: </span>
                    {seatedBookingConflict.detail}
                  </p>
                )}
              </div>
            )}
          </section>
        ) : null}

        {/* Chronological Pre-Payment Checklist */}
        <section aria-label="Pre-payment checklist" className="space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {freshness === 'hidden' ? 'Venue links' : 'Pre-payment checklist'}
          </h3>

          <div className="space-y-3">
            {checklistStages.map((stage, stageIdx) => (
              <div key={stage.id} data-checklist-stage={stage.id} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-mono font-bold text-slate-300">
                    {stageIdx + 1}
                  </span>
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                    {stage.label}
                  </h4>
                </div>
                <ul className="space-y-1.5">{stage.actions.map(renderActionItem)}</ul>
              </div>
            ))}
          </div>

          {freshness !== 'hidden' && (
            <p
              className={`text-[11px] pt-1 text-pretty ${
                freshness === 'muted' ? 'text-amber-400' : 'text-slate-400'
              }`}
            >
              {termsLine}
            </p>
          )}
        </section>
      </div>
    </aside>
  );
};
