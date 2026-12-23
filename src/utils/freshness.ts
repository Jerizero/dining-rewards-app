/**
 * JER-788: every reward number carries its data age and source, and stale terms
 * are never shown as a bare number. Thresholds (from the build spec): fresh up to
 * 14 days, muted (flagged, still shown) up to 45, hidden (numbers withheld) after.
 */

import type { RewardTermMetadata, Venue } from '../types';

export type Freshness = 'fresh' | 'muted' | 'hidden';

const FRESH_DAYS = 14;
const STALE_DAYS = 45;
const DAY_MS = 86_400_000;
const AS_OF_CACHE_MAX = 64;
const AS_OF_MS_CACHE_MAX = 512;

const asOfDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const formattedAsOfCache = new Map<string, string>();
const parsedAsOfMsCache = new Map<string, number>();

function parseAsOfMs(asOf: string | Date): number {
  if (asOf instanceof Date) {
    return asOf.getTime();
  }
  if (parsedAsOfMsCache.has(asOf)) {
    return parsedAsOfMsCache.get(asOf)!;
  }
  const ms = Date.parse(asOf);
  if (parsedAsOfMsCache.size < AS_OF_MS_CACHE_MAX) {
    parsedAsOfMsCache.set(asOf, ms);
  }
  return ms;
}

function freshnessStateFromMs(asOfMs: number, nowMs: number): Freshness {
  const age = Math.max(0, Math.floor((nowMs - asOfMs) / DAY_MS));
  if (age <= FRESH_DAYS) return 'fresh';
  if (age <= STALE_DAYS) return 'muted';
  return 'hidden';
}

export function catalogAgeDays(asOf: string | Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - parseAsOfMs(asOf)) / DAY_MS));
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

export interface VenueFreshnessEvaluation {
  freshness: Freshness;
  effectiveVerifiedAt: string | Date;
  termsLine: string;
  visibleOffers: VisibleOffers;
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
    .reduce((oldest, curr) => (parseAsOfMs(curr) < parseAsOfMs(oldest) ? curr : oldest));
}

/** "Oct 25, 2026" */
export function formatAsOf(asOf: string | Date): string {
  if (typeof asOf === 'string') {
    const cached = formattedAsOfCache.get(asOf);
    if (cached !== undefined) return cached;
  }

  const date = asOf instanceof Date ? asOf : new Date(asOf);
  if (Number.isNaN(date.getTime())) {
    return 'Invalid Date';
  }

  const formatted = asOfDateFormatter.format(date);
  if (typeof asOf === 'string' && formattedAsOfCache.size < AS_OF_CACHE_MAX) {
    formattedAsOfCache.set(asOf, formatted);
  }
  return formatted;
}

/** Single-pass evaluation of a venue's freshness, per-platform visibility, verified date, and terms line. */
export function evaluateVenueFreshness(
  venue: Venue,
  fallbackAsOf: string | Date,
  now: Date = new Date()
): VenueFreshnessEvaluation {
  const nowMs = now.getTime();
  const fallbackMs = parseAsOfMs(fallbackAsOf);

  const visibleOffers = {
    inKind: false,
    seated: false,
    bilt: false,
    blackbird: false,
    resyRewards: false,
  };

  let allCount = 0;
  let visibleCount = 0;
  let hasMutedVisible = false;
  const allPrograms: string[] = [];
  const visiblePrograms: string[] = [];

  let oldestAllAsOf: string | Date = fallbackAsOf;
  let oldestAllMs = 0;
  let hasOldestAll = false;

  let oldestVisibleAsOf: string | Date = fallbackAsOf;
  let oldestVisibleMs = 0;
  let hasOldestVisible = false;

  const inspectOffer = (
    key: keyof VenueFreshnessEvaluation['visibleOffers'],
    name: string,
    offer: (RewardTermMetadata & { available?: boolean }) | undefined
  ) => {
    if (!offer?.available) return;

    allCount += 1;
    allPrograms.push(name);

    const offerAsOf = offer.verifiedAt ?? fallbackAsOf;
    const offerAsOfMs =
      offer.verifiedAt != null ? parseAsOfMs(offer.verifiedAt) : fallbackMs;

    if (!hasOldestAll || offerAsOfMs < oldestAllMs) {
      oldestAllAsOf = offerAsOf;
      oldestAllMs = offerAsOfMs;
      hasOldestAll = true;
    }

    const state = isOfferExpired(offer, now)
      ? 'hidden'
      : freshnessStateFromMs(offerAsOfMs, nowMs);

    if (state !== 'hidden') {
      visibleCount += 1;
      visiblePrograms.push(name);
      visibleOffers[key] = true;
      if (state === 'muted') {
        hasMutedVisible = true;
      }
      if (!hasOldestVisible || offerAsOfMs < oldestVisibleMs) {
        oldestVisibleAsOf = offerAsOf;
        oldestVisibleMs = offerAsOfMs;
        hasOldestVisible = true;
      }
    }
  };

  inspectOffer('inKind', 'inKind', venue.inKind);
  inspectOffer('seated', 'Seated', venue.seated);
  inspectOffer('bilt', 'Bilt', venue.bilt);
  inspectOffer('blackbird', 'Blackbird', venue.blackbird);
  inspectOffer('resyRewards', 'Resy Rewards', venue.resyRewards);

  let freshness: Freshness;
  let resolvedAsOf: string | Date;
  let resolvedAsOfMs: number;
  let programs: string[];

  if (allCount === 0) {
    freshness = freshnessStateFromMs(fallbackMs, nowMs);
    resolvedAsOf = fallbackAsOf;
    resolvedAsOfMs = fallbackMs;
    programs = allPrograms;
  } else if (visibleCount > 0) {
    freshness = hasMutedVisible ? 'muted' : 'fresh';
    resolvedAsOf = oldestVisibleAsOf;
    resolvedAsOfMs = oldestVisibleMs;
    programs = visiblePrograms;
  } else {
    freshness = 'hidden';
    resolvedAsOf = oldestAllAsOf;
    resolvedAsOfMs = oldestAllMs;
    programs = allPrograms;
  }

  const expired =
    freshness === 'hidden' && freshnessStateFromMs(resolvedAsOfMs, nowMs) !== 'hidden';
  const termsLine = formatRewardTermsLine(resolvedAsOf, freshness, programs, expired);

  return {
    freshness,
    effectiveVerifiedAt: resolvedAsOf,
    termsLine,
    visibleOffers,
  };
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
  return evaluateVenueFreshness(venue, fallbackAsOf, now).termsLine;
}
