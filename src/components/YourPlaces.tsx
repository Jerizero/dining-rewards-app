import React, { useState } from 'react';
import { Bookmark, ExternalLink } from 'lucide-react';
import type { Recommendation, Venue } from '../types';
import { formatDistance, formatPercent } from '../utils/calculator';
import { bookingFor, formatDay, type VisitAttention } from '../utils/visits';
import { validateHttpUrl } from '../utils/nextActions';

export interface YourPlace {
  venue: Venue;
  stack: Recommendation;
  distance?: number;
  lastVisit?: string;
}

interface YourPlacesProps {
  /** Already ranked, best reward today first. */
  places: YourPlace[];
  /** Saved places that left the catalog: still named, never dropped quietly. */
  missingPlaces: { id: string; name: string }[];
  hiddenCount: number;
  visitCount: number;
  attention: VisitAttention;
  today: string;
  onWent: (venue: Venue) => void;
  onToggleSave: (place: { id: string; name: string }) => void;
  onShowDetails: (venue: Venue) => void;
  onOpenVisits: () => void;
  /** Uses the app's one live region rather than adding another. */
  onAnnounce: (message: string) => void;
}

const COLLAPSED_COUNT = 3;

/** The number, or the word that replaces it, always at the same size. */
const RewardFigure: React.FC<{ stack: Recommendation }> = ({ stack }) => {
  if (stack.freshness === 'hidden') {
    return (
      <div className="shrink-0 max-w-[9rem] text-right">
        <div className="text-xl font-semibold leading-7 text-status-check">Withheld</div>
        <div className="text-xs text-ink-soft">Terms are too old</div>
      </div>
    );
  }
  const stale = stack.freshness === 'muted';
  return (
    <div className="shrink-0 max-w-[9rem] text-right">
      <div
        className={`text-[1.5625rem] font-semibold leading-7 tabular-nums ${stale ? 'text-status-check' : 'text-ink'}`}
      >
        {formatPercent(stack.rawPercentValue)}%
      </div>
      <div className="text-xs text-ink-soft">{stale ? 'est. back, re-verify' : 'est. back'}</div>
    </div>
  );
};

export const YourPlaces: React.FC<YourPlacesProps> = ({
  places,
  missingPlaces,
  hiddenCount,
  visitCount,
  attention,
  today,
  onWent,
  onToggleSave,
  onShowDetails,
  onOpenVisits,
  onAnnounce,
}) => {
  const [showAll, setShowAll] = useState(false);
  const [removed, setRemoved] = useState<{ id: string; name: string } | null>(null);
  const shown = showAll ? places : places.slice(0, COLLAPSED_COUNT);
  const isEmpty = places.length === 0 && missingPlaces.length === 0;

  const remove = (place: { id: string; name: string }) => {
    onToggleSave(place);
    setRemoved({ id: place.id, name: place.name });
    onAnnounce(`Removed ${place.name} from your places`);
  };
  const undoRemove = () => {
    if (removed) onToggleSave(removed);
    setRemoved(null);
  };

  return (
    <section aria-labelledby="your-places-title" className="personal mb-6 rounded-xl border border-rule bg-paper text-ink">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-1">
        <h2 id="your-places-title" className="font-display text-xl leading-6">
          Your places
        </h2>
        {visitCount > 0 && (
          <button type="button" onClick={onOpenVisits} className="btn-personal" data-quiet="">
            Visits
          </button>
        )}
      </div>

      {attention.summary && (
        <button
          type="button"
          onClick={onOpenVisits}
          className="flex min-h-12 w-full items-center justify-between gap-3 border-t border-rule px-4 py-2 text-left text-base font-medium text-status-check"
        >
          <span>{attention.summary}</span>
          <span className="shrink-0 text-sm font-semibold underline underline-offset-4">Look</span>
        </button>
      )}

      {isEmpty && (
        <p className="border-t border-rule px-4 py-3 text-base text-pretty text-ink-soft">
          Save a spot below and it stays up here, ranked by what pays best that day.
        </p>
      )}

      {shown.length > 0 && (
        <ol>
          {shown.map(({ venue, stack, distance, lastVisit }) => {
            const booking = bookingFor(venue, stack, validateHttpUrl(venue.bookingUrl));
            const facts = [
              distance !== undefined ? formatDistance(distance) : null,
              lastVisit ? `Last went ${formatDay(lastVisit, today)}` : null,
            ].filter(Boolean);
            return (
              <li key={venue.id} data-your-place={venue.id} className="border-t border-rule px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-xl leading-6">
                      <button
                        type="button"
                        onClick={() => onShowDetails(venue)}
                        className="-my-2.5 min-h-11 py-2.5 text-left wrap-break-word"
                      >
                        {venue.name}
                      </button>
                    </h3>
                    <p className="mt-1 text-sm text-pretty text-ink">{stack.directive}</p>
                    {facts.length > 0 && (
                      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-soft">
                        {facts.map((fact) => (
                          <span key={fact}>{fact}</span>
                        ))}
                      </p>
                    )}
                  </div>
                  <RewardFigure stack={stack} />
                </div>
                {booking.note && <p className="mt-2 text-sm text-ink-soft">{booking.note}</p>}
                <div className="mt-3 flex items-center gap-2">
                  {booking.url && (
                    <a
                      href={booking.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Book ${venue.name}`}
                      className="btn-personal"
                      data-primary=""
                    >
                      Book
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onWent(venue)}
                    aria-label={`I went to ${venue.name}`}
                    className="btn-personal"
                  >
                    I went
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(venue)}
                    aria-label={`Remove ${venue.name} from your places`}
                    title="Remove from your places"
                    className="btn-personal ml-auto"
                    data-quiet=""
                  >
                    <Bookmark className="h-5 w-5 fill-action text-action" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {places.length > COLLAPSED_COUNT && (
        <div className="border-t border-rule px-2 py-1">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            aria-expanded={showAll}
            className="btn-personal w-full"
            data-quiet=""
          >
            {showAll ? 'Show fewer' : `Show all ${places.length}`}
          </button>
        </div>
      )}

      {missingPlaces.map((place) => (
        <div key={place.id} className="flex items-center justify-between gap-3 border-t border-rule px-4 py-2">
          <p className="text-sm text-ink-soft">{place.name} isn't in the rewards list any more.</p>
          <button
            type="button"
            onClick={() => remove(place)}
            aria-label={`Remove ${place.name}`}
            className="btn-personal"
            data-quiet=""
          >
            Remove
          </button>
        </div>
      ))}

      {hiddenCount > 0 && (
        <p className="border-t border-rule px-4 py-3 text-sm text-ink-soft">
          {hiddenCount === 1 ? '1 saved place is hidden.' : `${hiddenCount} saved places are hidden.`} Restore them from
          the eye button at the top.
        </p>
      )}

      {removed && (
        <div className="flex items-center justify-between gap-3 border-t border-rule px-4 py-1">
          <span className="text-sm">Removed {removed.name}</span>
          <button type="button" onClick={undoRemove} className="btn-personal" data-quiet="">
            Undo
          </button>
        </div>
      )}
    </section>
  );
};
