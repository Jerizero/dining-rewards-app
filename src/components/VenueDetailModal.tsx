import React, { useRef } from 'react';
import { X, MapPin, Clock, Star, ExternalLink, ChevronRight, CreditCard } from 'lucide-react';
import { Venue, CardProfile } from '../types';
import { isOpenNow, formatHours, calculateRankedStacks, getPlatformDisplayName } from '../utils/calculator';
import { freshnessState, rewardTermsLine } from '../utils/freshness';
import { CATALOG_AS_OF } from '../data/venues';
import { venueNextActions, visibleActions } from '../utils/nextActions';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface VenueDetailModalProps {
  venue: Venue | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  activePlatformFilter?: string;
  onClose: () => void;
}

export const VenueDetailModal: React.FC<VenueDetailModalProps> = ({
  venue,
  userCards,
  isRentDay,
  activePlatformFilter = 'all',
  onClose,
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
  const rankedStacks = calculateRankedStacks(venue, userCards, isRentDay);
  const stack = rankedStacks[0];
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
  const freshness = freshnessState(CATALOG_AS_OF);
  const actions = visibleActions(venueNextActions(venue, mapsUrl), freshness);
  const termsLine = rewardTermsLine(
    CATALOG_AS_OF,
    [
      venue.inKind?.available && 'inKind',
      venue.seated?.available && 'Seated',
      venue.bilt?.available && 'Bilt',
      venue.blackbird?.available && 'Blackbird',
      venue.resyRewards?.available && 'Resy Rewards',
    ].filter(Boolean) as string[]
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
        className="w-full sm:max-w-[560px] bg-[#161618] border border-white/10 rounded-t-3xl sm:rounded-2xl max-h-[85dvh] flex flex-col shadow-2xl shadow-black/80 focus:outline-none"
      >
        {/* Header */}
        <div className="p-5 pb-4 border-b border-white/[0.08] flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 id="venue-detail-title" className="font-semibold tracking-tight text-white text-lg text-balance">
              {venue.name}
            </h2>
            <p className="text-xs text-zinc-400">
              {venue.cuisine} · {venue.priceRange} · {venue.neighborhood}
            </p>
            <p className="text-xs text-zinc-400 flex items-center gap-1.5 pt-0.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
              <span>{venue.address}</span>
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* Status + hours + rating */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 font-medium ${open ? 'text-emerald-400' : 'text-zinc-500'}`}>
                <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {open ? 'Open now' : 'Closed'}
              </span>
              <span className="text-zinc-400">{formatHours(venue.hours)}</span>
            </div>
            {venue.rating !== undefined && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-medium shrink-0 tabular-nums">
                <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> {venue.rating}
                {venue.reviewCount !== undefined && <span className="text-zinc-500 font-normal">({venue.reviewCount})</span>}
              </span>
            )}
          </div>

          {venue.description && (
            <p className="text-[13px] text-zinc-300 leading-relaxed text-pretty">{venue.description}</p>
          )}

          {/* Best way to pay */}
          <section className="rounded-xl border border-white/10 bg-[#1c1c1f] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Best way to pay
              </h3>
              {freshness !== 'hidden' && (
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border tabular-nums ${
                    freshness === 'muted'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                      : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                  }`}
                >
                  {stack.effectiveValue}
                </span>
              )}
            </div>

            {freshness === 'hidden' ? (
              <p className="text-xs text-zinc-400 italic text-pretty">{termsLine}</p>
            ) : (
              <>
                <p className="text-base font-semibold text-white tracking-tight">{stack.headline}</p>
                <p className="text-xs leading-relaxed text-zinc-200 text-pretty">{stack.directive}</p>
                <div className="pt-2 flex items-center gap-2 text-xs text-zinc-400 border-t border-white/5">
                  <CreditCard className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                  <span>
                    Recommended card:{' '}
                    <strong className="font-medium text-zinc-200">{stack.recommendedCard}</strong>
                  </span>
                </div>
              </>
            )}
          </section>

          {/* Compare all programs (multi-program venues only) */}
          {rankedStacks.length >= 2 && freshness !== 'hidden' && (
            <section className="space-y-2.5" aria-label="Compare all programs">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Compare all programs
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {rankedStacks.map((item, idx) => {
                  const isBest = idx === 0;
                  const isActiveFilter =
                    activePlatformFilter !== 'all' && item.primaryPlatform === activePlatformFilter;

                  const cardBorderClass = isBest
                    ? isActiveFilter
                      ? 'border-white/10 border-t-2 border-t-emerald-500 ring-1 ring-emerald-500/30'
                      : 'border-white/10 border-t-2 border-t-emerald-500'
                    : isActiveFilter
                      ? 'border-teal-500/30 ring-1 ring-teal-500/30'
                      : 'border-white/10';

                  const badgeClass = isBest
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                    : isActiveFilter
                      ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                      : 'bg-zinc-800/80 text-zinc-300 border-white/10';

                  const badgeLabel = isBest
                    ? isActiveFilter
                      ? '#1 Best · Active filter'
                      : '#1 Best'
                    : isActiveFilter
                      ? `#${idx + 1} · Active filter`
                      : `#${idx + 1}`;

                  const valueColorClass =
                    freshness === 'muted'
                      ? 'text-amber-300/90'
                      : isBest
                        ? 'text-emerald-400'
                        : isActiveFilter
                          ? 'text-teal-300'
                          : 'text-zinc-200';

                  return (
                    <article
                      key={item.primaryPlatform}
                      className={`rounded-xl bg-[#1a1a1d] border p-3.5 flex flex-col justify-between space-y-2.5 ${cardBorderClass}`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            {getPlatformDisplayName(item.primaryPlatform)}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${badgeClass}`}
                          >
                            {badgeLabel}
                          </span>
                        </div>
                        <div className={`text-sm font-semibold tabular-nums ${valueColorClass}`}>
                          {item.effectiveValue}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Card: <span className="text-zinc-200 font-medium">{item.recommendedCard}</span>
                        </div>
                      </div>
                      <p className="text-[11px] leading-relaxed text-zinc-300 pt-1.5 border-t border-white/5 text-pretty">
                        {item.directive}
                      </p>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* One next action per program */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Next actions
            </h3>
            {freshness === 'hidden' && (
              <p className="text-[11px] text-zinc-500 italic text-pretty">{termsLine}</p>
            )}
            <ul className="space-y-2">
              {actions.map((a) => (
                <li key={a.program}>
                  {a.url ? (
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-center justify-between gap-3 text-xs text-zinc-200 hover:text-white bg-[#1a1a1d] hover:bg-white/[0.04] border border-white/10 hover:border-white/15 rounded-xl px-3.5 py-2.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="shrink-0 w-16 font-medium text-zinc-200">{a.program}</span>
                        <span className="text-zinc-300 leading-snug">{a.action}</span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-300 shrink-0 transition-colors" aria-hidden="true" />
                    </a>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs text-zinc-200 bg-[#1a1a1d] border border-white/10 rounded-xl px-3.5 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="shrink-0 w-16 font-medium text-zinc-200">{a.program}</span>
                        <span className="text-zinc-300 leading-snug">{a.action}</span>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {freshness !== 'hidden' && (
              <p className={`pt-1 text-[11px] text-pretty ${freshness === 'muted' ? 'text-amber-500/80' : 'text-zinc-500'}`}>
                {termsLine}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
