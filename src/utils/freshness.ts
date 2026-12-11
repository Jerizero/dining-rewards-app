/**
 * JER-788: every reward number carries its data age and source, and stale terms
 * are never shown as a bare number. Thresholds (from the build spec): fresh up to
 * 14 days, muted (flagged, still shown) up to 45, hidden (numbers withheld) after.
 */

import type { RewardTermMetadata, Venue } from '../types';

export type Freshness = 'fresh' | 'muted' | 'hidden';

export const FRESH_DAYS = 14;
export const STALE_DAYS = 45;
const DAY_MS = 86_400_000;

export function catalogAgeDays(asOf: string | Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(asOf).getTime()) / DAY_MS));
}

export function freshnessState(asOf: string | Date, now: Date = new Date()): Freshness {
  const age = catalogAgeDays(asOf, now);
  if (age <= FRESH_DAYS) return 'fresh';
  if (age <= STALE_DAYS) return 'muted';
  return 'hidden';
}

/**
 * Returns true when an offer carries an `expiresAt` date/timestamp strictly in the past.
 * Date-only strings (`YYYY-MM-DD`) remain valid through the end of that UTC day;
 * full ISO timestamps are compared directly against `now`.
 */
export function isOfferExpired(offer?: RewardTermMetadata, now: Date = new Date()): boolean {
  if (!offer?.expiresAt) return false;
  const raw = offer.expiresAt.trim();
  if (!raw) return false;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return todayUtc > parsed.getTime();
  }
  return now.getTime() > parsed.getTime();
}

/**
 * Evaluates a single offer's freshness using both its `expiresAt` and its `verifiedAt`
 * (falling back to the catalog-level `fallbackAsOf` date).
 */
export function offerFreshnessState(
  offer: RewardTermMetadata | undefined,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Freshness {
  if (isOfferExpired(offer, now)) return 'hidden';
  return freshnessState(offer?.verifiedAt ?? fallbackAsOf, now);
}

/**
 * Evaluates effective freshness across all available offers on a venue.
 * - If the venue has no enrolled programs, falls back to `freshnessState(fallbackAsOf, now)`.
 * - If all available offers are expired or older than `STALE_DAYS`, returns `'hidden'`.
 * - Otherwise returns `'muted'` if any active offer is muted, else `'fresh'`.
 */
export function venueFreshnessState(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Freshness {
  const candidates: Array<RewardTermMetadata | undefined> = [
    venue.inKind?.available ? venue.inKind : undefined,
    venue.seated?.available ? venue.seated : undefined,
    venue.bilt?.available ? venue.bilt : undefined,
    venue.blackbird?.available ? venue.blackbird : undefined,
    venue.resyRewards?.available ? venue.resyRewards : undefined,
  ];
  const availableOffers: RewardTermMetadata[] = candidates.filter(
    (o): o is RewardTermMetadata => o !== undefined
  );

  if (availableOffers.length === 0) {
    return freshnessState(fallbackAsOf, now);
  }

  const states = availableOffers.map((offer) => offerFreshnessState(offer, fallbackAsOf, now));
  const nonHidden = states.filter((s) => s !== 'hidden');
  if (nonHidden.length === 0) return 'hidden';
  if (nonHidden.includes('muted')) return 'muted';
  return 'fresh';
}

/** Returns the earliest verifiedAt date among available offers, or `fallbackAsOf`. */
export function effectiveVerifiedAt(venue: Venue, fallbackAsOf: string | Date): string | Date {
  const dates = [
    venue.inKind?.available ? venue.inKind.verifiedAt : undefined,
    venue.seated?.available ? venue.seated.verifiedAt : undefined,
    venue.bilt?.available ? venue.bilt.verifiedAt : undefined,
    venue.blackbird?.available ? venue.blackbird.verifiedAt : undefined,
    venue.resyRewards?.available ? venue.resyRewards.verifiedAt : undefined,
  ].filter((d): d is string => Boolean(d));

  if (dates.length === 0) return fallbackAsOf;
  return dates.reduce((oldest, current) =>
    new Date(current).getTime() < new Date(oldest).getTime() ? current : oldest
  );
}

/** "Oct 25, 2026" */
export function formatAsOf(asOf: string | Date): string {
  return new Date(asOf).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The one-line source/freshness caption shown with a venue's reward numbers. */
export function rewardTermsLine(asOf: string | Date, programs: string[], now?: Date): string {
  const state = freshnessState(asOf, now);
  const src = programs.length ? ` · ${programs.join(' / ')}` : '';
  if (state === 'hidden') {
    return `Reward terms last verified ${formatAsOf(asOf)} - too stale to show. Re-verify before relying.${src}`;
  }
  const stale = state === 'muted' ? ' (may be stale - re-verify)' : '';
  return `Reward terms as of ${formatAsOf(asOf)}${stale}${src}`;
}

/** Venue-aware terms line that accounts for per-offer expiry as well as catalog age. */
export function venueRewardTermsLine(
  venue: Venue,
  fallbackAsOf: string | Date,
  programs: string[],
  now: Date = new Date()
): string {
  const asOf = effectiveVerifiedAt(venue, fallbackAsOf);
  const state = venueFreshnessState(venue, fallbackAsOf, now);
  const src = programs.length ? ` · ${programs.join(' / ')}` : '';
  if (state === 'hidden') {
    const asOfState = freshnessState(asOf, now);
    if (asOfState !== 'hidden') {
      return `Reward terms expired (last verified ${formatAsOf(asOf)}) - too stale to show. Re-verify before relying.${src}`;
    }
    return `Reward terms last verified ${formatAsOf(asOf)} - too stale to show. Re-verify before relying.${src}`;
  }
  const stale = state === 'muted' ? ' (may be stale - re-verify)' : '';
  return `Reward terms as of ${formatAsOf(asOf)}${stale}${src}`;
}
