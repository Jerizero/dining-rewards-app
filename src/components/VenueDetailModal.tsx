import React, { useRef } from 'react';
import { X, MapPin, Clock, Star, ExternalLink, ChevronRight } from 'lucide-react';
import { Venue, CardProfile } from '../types';
import { isOpenNow, formatHours, calculateBestStack } from '../utils/calculator';
import { venueFreshnessState, venueRewardTermsLine } from '../utils/freshness';
import { CATALOG_AS_OF } from '../data/venues';
import { ProgramAction, venueNextActions, visibleActions } from '../utils/nextActions';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface VenueDetailModalProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  onClose: () => void;
  asOf?: string | Date;
  now?: Date;
}

export const VenueDetailModal: React.FC<VenueDetailModalProps> = ({
  venue,
  userCards,
  isRentDay,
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
  const stack = calculateBestStack(venue, userCards, isRentDay, { asOf, now });
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
  const actions = visibleActions(venueNextActions(venue, mapsUrl, { now }), freshness);
  const rewardPrograms = [
    venue.inKind?.available && 'inKind',
    venue.seated?.available && 'Seated',
    venue.bilt?.available && 'Bilt',
    venue.blackbird?.available && 'Blackbird',
    venue.resyRewards?.available && 'Resy Rewards',
  ].filter(Boolean) as string[];
  const termsLine = venueRewardTermsLine(venue, asOf, rewardPrograms, now);

  const capWarnings = stack.warnings.filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = stack.conflicts.filter((c) => c.code === 'inkind-vs-card-linked');
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = stack.conflicts.find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const cardLinkedActions = actions.filter((a) => a.exclusivityGroup === 'card-linked');
  const inAppExclusiveActions = actions.filter((a) => a.exclusivityGroup === 'in-app-exclusive');
  const venueUtilityActions = actions.filter((a) => a.exclusivityGroup === 'venue');
  const showGroupedActions =
    freshness !== 'hidden' &&
    cardLinkedActions.length > 0 &&
    inAppExclusiveActions.length > 0;

  const renderActionItem = (a: ProgramAction) => (
    <li key={a.program}>
      {a.url ? (
        <a
          href={a.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col gap-1 text-xs text-zinc-200 hover:text-white bg-zinc-800/40 hover:bg-zinc-800 border border-zinc-800 rounded-lg px-3 py-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <div className="flex items-center gap-2">
            <span className="shrink-0 w-16 font-bold text-zinc-400">{a.program}</span>
            <span className="flex-1">{a.action}</span>
            <ExternalLink className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
          </div>
          {a.conflictNote && (
            <p className="text-[11px] text-amber-300/90 pl-[72px] text-pretty">
              {a.conflictNote}
            </p>
          )}
        </a>
      ) : (
        <div className="flex flex-col gap-1 text-xs text-zinc-200 bg-zinc-800/40 border border-zinc-800 rounded-lg px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 w-16 font-bold text-zinc-400">{a.program}</span>
            <span className="flex-1">{a.action}</span>
            <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" aria-hidden="true" />
          </div>
          {a.conflictNote && (
            <p className="text-[11px] text-amber-300/90 pl-[72px] text-pretty">
              {a.conflictNote}
            </p>
          )}
        </div>
      )}
    </li>
  );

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
        className="w-full sm:max-w-md bg-zinc-900 border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl focus:outline-none"
      >
        {/* Header */}
        <div className="p-4 border-b border-zinc-800 flex items-start justify-between gap-3">
          <div>
            <h2 id="venue-detail-title" className="font-bold text-white text-base text-balance">{venue.name}</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {venue.cuisine} · {venue.priceRange} · {venue.neighborhood}
            </p>
            <p className="text-xs text-zinc-500 mt-1 flex items-center gap-1">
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
            <span className={`inline-flex items-center gap-1 font-semibold ${open ? 'text-emerald-400' : 'text-zinc-500'}`}>
              <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {open ? 'Open now' : 'Closed'}
            </span>
            <span className="text-zinc-500">{formatHours(venue.hours)}</span>
            {venue.rating !== undefined && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-semibold ml-auto tabular-nums">
                <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> {venue.rating}
                {venue.reviewCount !== undefined && <span className="text-zinc-500 font-normal">({venue.reviewCount})</span>}
              </span>
            )}
          </div>

          {venue.description && <p className="text-xs text-zinc-300 leading-relaxed text-pretty">{venue.description}</p>}

          {/* Best stack (gated when freshness is hidden) */}
          <div className="bg-zinc-800/60 border border-zinc-700/60 rounded-xl p-3">
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1">Best way to pay</p>
            {freshness === 'hidden' ? (
              <p className="text-xs text-zinc-400 italic text-pretty">{termsLine}</p>
            ) : (
              <>
                <p className="text-sm font-bold text-white">{stack.headline}</p>
                <p className="text-xs text-emerald-400 font-semibold mt-0.5 tabular-nums">{stack.effectiveValue}</p>
                {(capWarnings.length > 0 || stack.conflicts.length > 0) && (
                  <div className="mt-2 pt-2 border-t border-zinc-700/60 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {capWarnings.map((w) => (
                        <span
                          key={w.label}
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
                    {capWarnings.map((w) => (
                      <p key={w.detail} className="text-[11px] text-zinc-300 leading-relaxed text-pretty">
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
          </div>

          {/* One next action per program (grouped when mutually exclusive programs overlap) */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-2">Next actions</p>
            {freshness === 'hidden' && (
              <p className="text-[11px] text-zinc-500 italic mb-2 text-pretty">{termsLine}</p>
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
                    <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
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
              <p className={`text-[10px] mt-2 text-pretty ${freshness === 'muted' ? 'text-amber-500/80' : 'text-zinc-600'}`}>
                {termsLine}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
