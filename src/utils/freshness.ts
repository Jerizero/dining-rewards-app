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

/** True when an offer carries an expiresAt date/timestamp strictly in the past. */
export function isOfferExpired(offer?: RewardTermMetadata, now: Date = new Date()): boolean {
  const raw = offer?.expiresAt?.trim();
  if (!raw) return false;
  const expiryMs = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? Date.parse(`${raw}T23:59:59.999Z`)
    : Date.parse(raw);
  return !Number.isNaN(expiryMs) && now.getTime() > expiryMs;
}

/** Evaluates a single offer's freshness using expiresAt and verifiedAt (fallback: catalog asOf). */
export function offerFreshnessState(
  offer: RewardTermMetadata | undefined,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Freshness {
  if (isOfferExpired(offer, now)) return 'hidden';
  return freshnessState(offer?.verifiedAt ?? fallbackAsOf, now);
}

const activeOffers = (venue: Venue): RewardTermMetadata[] =>
  ([venue.inKind, venue.seated, venue.bilt, venue.blackbird, venue.resyRewards] as Array<
    (RewardTermMetadata & { available?: boolean }) | undefined
  >).filter((o): o is RewardTermMetadata => Boolean(o?.available));

/** Effective freshness across a venue's available offers. */
export function venueFreshnessState(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Freshness {
  const offers = activeOffers(venue);
  if (offers.length === 0) return freshnessState(fallbackAsOf, now);
  const nonHidden = offers.map((o) => offerFreshnessState(o, fallbackAsOf, now)).filter((s) => s !== 'hidden');
  if (nonHidden.length === 0) return 'hidden';
  return nonHidden.includes('muted') ? 'muted' : 'fresh';
}

/** Earliest verifiedAt date among available offers, or fallbackAsOf. */
export function effectiveVerifiedAt(venue: Venue, fallbackAsOf: string | Date): string | Date {
  const dates = activeOffers(venue).map((o) => o.verifiedAt).filter((d): d is string => Boolean(d));
  if (dates.length === 0) return fallbackAsOf;
  return dates.reduce((oldest, curr) => (new Date(curr).getTime() < new Date(oldest).getTime() ? curr : oldest));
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
