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

export type OfferWithAvailability = RewardTermMetadata & { available?: boolean };

export interface VisibleOffers {
  inKind: boolean;
  seated: boolean;
  bilt: boolean;
  blackbird: boolean;
  resyRewards: boolean;
}

/** True when an offer is marked available and not hidden by expiry or staleness. */
export function isOfferVisible(
  offer: OfferWithAvailability | undefined,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): boolean {
  return Boolean(offer?.available) && offerFreshnessState(offer, fallbackAsOf, now) !== 'hidden';
}

/** Visibility flags for all five dining reward programs on a venue. */
export function getVisibleOffers(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): VisibleOffers {
  return {
    inKind: isOfferVisible(venue.inKind, fallbackAsOf, now),
    seated: isOfferVisible(venue.seated, fallbackAsOf, now),
    bilt: isOfferVisible(venue.bilt, fallbackAsOf, now),
    blackbird: isOfferVisible(venue.blackbird, fallbackAsOf, now),
    resyRewards: isOfferVisible(venue.resyRewards, fallbackAsOf, now),
  };
}

const namedActiveOffers = (venue: Venue): Array<{ name: string; offer: RewardTermMetadata }> =>
  ([
    ['inKind', venue.inKind],
    ['Seated', venue.seated],
    ['Bilt', venue.bilt],
    ['Blackbird', venue.blackbird],
    ['Resy Rewards', venue.resyRewards],
  ] as Array<[string, (RewardTermMetadata & { available?: boolean }) | undefined]>)
    .filter((entry): entry is [string, RewardTermMetadata] => Boolean(entry[1]?.available))
    .map(([name, offer]) => ({ name, offer }));

const relevantOffers = (
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Array<{ name: string; offer: RewardTermMetadata }> => {
  const all = namedActiveOffers(venue);
  const visible = all.filter(({ offer }) => offerFreshnessState(offer, fallbackAsOf, now) !== 'hidden');
  return visible.length > 0 ? visible : all;
};

/** Effective freshness across a venue's available offers. */
export function venueFreshnessState(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): Freshness {
  const offers = namedActiveOffers(venue);
  if (offers.length === 0) return freshnessState(fallbackAsOf, now);
  const nonHidden = offers
    .map(({ offer }) => offerFreshnessState(offer, fallbackAsOf, now))
    .filter((s) => s !== 'hidden');
  if (nonHidden.length === 0) return 'hidden';
  return nonHidden.includes('muted') ? 'muted' : 'fresh';
}

/** Earliest verifiedAt (with fallbackAsOf) across visible offers, or all offers if all are hidden. */
export function effectiveVerifiedAt(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): string | Date {
  const offers = relevantOffers(venue, fallbackAsOf, now);
  if (offers.length === 0) return fallbackAsOf;
  return offers
    .map(({ offer }) => offer.verifiedAt ?? fallbackAsOf)
    .reduce((oldest, curr) => (new Date(curr).getTime() < new Date(oldest).getTime() ? curr : oldest));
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

function formatRewardTermsLine(
  asOf: string | Date,
  state: Freshness,
  programs: string[],
  expired = false
): string {
  const src = programs.length ? ` · ${programs.join(' / ')}` : '';
  if (state === 'hidden') {
    const prefix = expired
      ? `Reward terms expired (last verified ${formatAsOf(asOf)})`
      : `Reward terms last verified ${formatAsOf(asOf)}`;
    return `${prefix} - too stale to show. Re-verify before relying.${src}`;
  }
  const stale = state === 'muted' ? ' (may be stale - re-verify)' : '';
  return `Reward terms as of ${formatAsOf(asOf)}${stale}${src}`;
}

/** The one-line source/freshness caption shown with a venue's reward numbers. */
export function rewardTermsLine(asOf: string | Date, programs: string[], now?: Date): string {
  return formatRewardTermsLine(asOf, freshnessState(asOf, now), programs);
}

/** Venue-aware terms line that accounts for per-offer freshness/expiry as well as catalog age. */
export function venueRewardTermsLine(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): string {
  const asOf = effectiveVerifiedAt(venue, fallbackAsOf, now);
  const state = venueFreshnessState(venue, fallbackAsOf, now);
  const programs = relevantOffers(venue, fallbackAsOf, now).map(({ name }) => name);
  const expired = state === 'hidden' && freshnessState(asOf, now) !== 'hidden';
  return formatRewardTermsLine(asOf, state, programs, expired);
}
