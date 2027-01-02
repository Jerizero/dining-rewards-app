import React from 'react';
import { EyeOff } from 'lucide-react';
import type { Recommendation, Venue } from '../types';
import { formatDistance, formatMarginLabel, getPlatformDisplayName, hasEstimatedHours } from '../utils/calculator';

interface CompareTableItem {
  venue: Venue;
  distance?: number;
  stack: Recommendation;
  higherOverallStack?: Recommendation;
  isOpen: boolean;
}

interface VenueCompareTableProps {
  items: CompareTableItem[];
  onShowDetails: (venue: Venue) => void;
  onHideVenue: (id: string) => void;
}

function getMechanicLabel(stack: Recommendation, venue: Venue): string {
  switch (stack.primaryPlatform) {
    case 'inKind':
      return 'Pay In-App at Table';
    case 'Seated':
      return venue.seated?.bookingRequired === true
        ? 'Book in Seated + Linked Card'
        : 'Activate Monthly + Linked Card';
    case 'Bilt':
      return venue.bilt?.verified !== true
        ? 'Confirm in Bilt App + Linked Card'
        : 'Swipe Any Linked Card';
    case 'Blackbird':
      return 'NFC Puck Tap / In-App Pay';
    case 'Resy Rewards':
      return 'Book in Resy Rewards Tab';
    default:
      return 'Pay Directly with Card';
  }
}

export const VenueCompareTable: React.FC<VenueCompareTableProps> = ({
  items,
  onShowDetails,
  onHideVenue,
}) => {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Restaurant rewards comparison table"
      className="overflow-x-auto rounded-xl border border-slate-700/60 bg-[#141923] shadow-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
    >
      <table className="w-full border-collapse text-left text-xs">
        <caption className="sr-only">Restaurant rewards comparison</caption>
        <thead>
          <tr className="border-b border-slate-800 bg-[#0d131d] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <th scope="col" className="px-3.5 py-2.5">Spot</th>
            <th scope="col" className="px-3 py-2.5">Area &amp; Cuisine</th>
            <th scope="col" className="px-3 py-2.5">Status</th>
            <th scope="col" className="px-3 py-2.5">Return</th>
            <th scope="col" className="px-3 py-2.5">Stack Breakdown</th>
            <th scope="col" className="px-3 py-2.5">How to Pay</th>
            <th scope="col" className="px-3.5 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/80">
          {items.map(({ venue, distance, stack, higherOverallStack, isOpen }) => {
            const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${venue.name} ${venue.address}`
            )}`;
            const isHiddenTerms = stack.freshness === 'hidden';
            const visibleHigherOverallStack =
              higherOverallStack && higherOverallStack.freshness !== 'hidden'
                ? higherOverallStack
                : undefined;
            const isMutedHigherOffer = Boolean(
              visibleHigherOverallStack &&
                (stack.freshness === 'muted' || visibleHigherOverallStack.freshness === 'muted')
            );
            const expandedMarginSummary =
              stack.runnerUpPlatform && stack.marginVsNextPct !== undefined && stack.marginVsNextPct >= 0
                ? formatMarginLabel(stack, true)
                : null;
            const marginCueLabel =
              !higherOverallStack &&
              stack.marginVsNextPct !== undefined &&
              stack.marginVsNextPct >= 0 &&
              stack.marginVsNextPct <= 2
                ? stack.isExactTie
                  ? (expandedMarginSummary ?? 'Tied for best (0pp)')
                  : expandedMarginSummary
                    ? `Close call · ${expandedMarginSummary}`
                    : null
                : null;
            const stackComponents = stack.stackComponents ?? [];
            const capWarnings = stack.warnings.filter((w) => w.code !== 'stale-terms');
            const conflictTargets = stack.conflicts
              .filter((c) => c.code === 'inkind-vs-card-linked')
              .map((c) => c.programs[1]);
            const bookingConflict = stack.conflicts.find(
              (c) => c.code === 'seated-booking-vs-third-party'
            );
            const badges: string[] = [
              ...capWarnings.map((w) => w.label),
              ...(conflictTargets.length > 0
                ? [`Conflict: inKind forfeits ${conflictTargets.join(' & ')}`]
                : []),
              ...(bookingConflict ? [bookingConflict.label] : []),
            ];

            return (
              <tr
                key={venue.id}
                tabIndex={-1}
                data-venue-item={venue.id}
                className="hover:bg-white/[0.025] transition-colors focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-emerald-400"
              >
                <th scope="row" className="px-3.5 py-2.5 align-top font-normal text-left">
                  <div className="flex items-baseline gap-2">
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-venue-primary-link={venue.id}
                      className="font-semibold text-sm text-slate-50 hover:text-emerald-300 underline decoration-slate-600 underline-offset-4 hover:decoration-emerald-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 rounded"
                      title={`Open ${venue.name} in Google Maps`}
                    >
                      {venue.name}
                    </a>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {venue.priceRange}
                    </span>
                  </div>
                </th>

                <td className="px-3 py-2.5 align-top text-slate-300 whitespace-nowrap">
                  <div>{venue.neighborhood || 'NYC'}</div>
                  <div className="text-[11px] text-slate-400">
                    {venue.cuisine}
                    {distance !== undefined ? ` · ${formatDistance(distance)}` : ''}
                  </div>
                </td>

                <td className="px-3 py-2.5 align-top whitespace-nowrap">
                  {hasEstimatedHours(venue) ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-400">
                      Hours unverified
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        isOpen ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isOpen ? 'bg-emerald-400' : 'bg-zinc-600'
                        }`}
                        aria-hidden="true"
                      />
                      {isOpen ? 'Open' : 'Closed'}
                    </span>
                  )}
                </td>

                <td className="px-3 py-2.5 align-top">
                  {isHiddenTerms ? (
                    <span className="text-[11px] italic text-slate-400 whitespace-nowrap">Re-verify</span>
                  ) : (
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={`inline-block font-mono font-bold px-2 py-0.5 rounded border tabular-nums whitespace-nowrap ${
                          stack.freshness === 'muted'
                            ? 'text-amber-300/90 bg-amber-500/10 border-amber-500/30'
                            : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35'
                        }`}
                      >
                        {stack.effectiveValue}
                      </span>
                      {visibleHigherOverallStack ? (
                        <span
                          className={`text-[10px] leading-snug tabular-nums ${
                            isMutedHigherOffer ? 'text-amber-300/80' : 'text-zinc-400'
                          }`}
                        >
                          Higher offer:{' '}
                          <strong
                            className={
                              isMutedHigherOffer
                                ? 'text-amber-200 font-semibold'
                                : 'text-emerald-300 font-semibold'
                            }
                          >
                            {getPlatformDisplayName(visibleHigherOverallStack.primaryPlatform)} ({visibleHigherOverallStack.effectiveValue})
                          </strong>
                        </span>
                      ) : (
                        marginCueLabel && (
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-snug tabular-nums ${
                              stack.isExactTie
                                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                            }`}
                          >
                            {marginCueLabel}
                          </span>
                        )
                      )}
                    </div>
                  )}
                </td>

                <td className="px-3 py-2.5 align-top">
                  {isHiddenTerms ? (
                    <span className="text-[11px] italic text-slate-400">
                      Terms withheld — re-verify
                    </span>
                  ) : stackComponents.length > 0 ? (
                    <div data-stack-pills="true" className="flex flex-wrap items-center gap-1">
                      {stackComponents.map((comp, idx) => (
                        <React.Fragment key={`${comp.kind}-${comp.label}-${idx}`}>
                          {idx > 0 && (
                            <span className="text-[10px] font-mono text-slate-500" aria-hidden="true">
                              +
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-mono font-medium leading-none ${
                              comp.rentDay
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                : comp.unverified
                                  ? 'bg-amber-950/40 border-amber-700/50 text-amber-300'
                                  : comp.kind === 'platform'
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                                    : comp.kind === 'bonus'
                                      ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                                      : 'bg-slate-800/90 border-slate-700/80 text-slate-200'
                            }`}
                          >
                            {comp.label}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">No active card</span>
                  )}
                </td>

                <td className="px-3 py-2.5 align-top">
                  <div className="text-slate-200 font-medium">
                    {isHiddenTerms ? 'Re-verify terms' : getMechanicLabel(stack, venue)}
                  </div>
                  {!isHiddenTerms && badges.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {badges.map((label, idx) => (
                        <span
                          key={`${label}-${idx}`}
                          className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  )}
                </td>

                <td className="px-3.5 py-2.5 align-top text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onShowDetails(venue)}
                      aria-label={`All programs for ${venue.name}`}
                      className="inline-flex items-center justify-center min-h-6 px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      All programs
                    </button>
                    <button
                      type="button"
                      onClick={() => onHideVenue(venue.id)}
                      aria-label={`Hide ${venue.name}`}
                      title="Hide this place"
                      className="inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded text-slate-400 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
