import type { Venue } from '../types';
import { isVerifiedBilt } from './calculator';

export const MAX_PERCENTAGE_OFFER = 100;
export const MAX_MULTIPLIER_OFFER = 25;
export const MAX_BLACKBIRD_FLY = 10000;

export interface QuickStackTarget {
  venue?: Venue;
  query?: string;
}

export interface LiveOfferDraft {
  restaurantName: string;
  biltEnabled: boolean;
  biltMultiplier: string;
  seatedEnabled: boolean;
  seatedPercentage: string;
  seatedBookingRequired: boolean;
  inKindEnabled: boolean;
  inKindPercentage: string;
  blackbirdEnabled: boolean;
  blackbirdFlyEarn: string;
  resyEnabled: boolean;
  resyBonusMultiplier: string;
}

/**
 * Clamps a numeric offer input string so the displayed value stays within [0, max].
 * Preserves intermediate valid typing states like "" or "5." while clamping out-of-range
 * numbers (e.g., "150" for a 100%-max offer becomes "100", "-5" becomes "0").
 */
export function clampOfferInputValue(raw: string, max: number): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return '';
  if (parsed < 0) return '0';
  if (parsed > max) return String(max);
  return raw;
}

/**
 * Parses a user-entered numeric string into a positive finite number clamped to (0, max].
 * Returns null for blank, non-numeric, NaN, infinite, zero, or negative inputs.
 */
export function parseOfferNumber(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(max, parsed);
}

/**
 * Builds an initial LiveOfferDraft from an optional catalog Venue or search query.
 * Unverified Bilt proxy listings are never auto-confirmed (left unchecked until the diner confirms).
 */
export function createInitialLiveOfferDraft(options?: {
  venue?: Venue | null;
  query?: string;
}): LiveOfferDraft {
  const venue = options?.venue ?? null;
  const query = options?.query?.trim() ?? '';

  if (!venue) {
    return {
      restaurantName: query,
      biltEnabled: false,
      biltMultiplier: '',
      seatedEnabled: false,
      seatedPercentage: '',
      seatedBookingRequired: false,
      inKindEnabled: false,
      inKindPercentage: '',
      blackbirdEnabled: false,
      blackbirdFlyEarn: '',
      resyEnabled: false,
      resyBonusMultiplier: '',
    };
  }

  const verifiedBilt = isVerifiedBilt(venue.bilt);
  const biltMult =
    verifiedBilt && venue.bilt && venue.bilt.baseMultiplier > 0
      ? String(Math.min(MAX_MULTIPLIER_OFFER, venue.bilt.baseMultiplier))
      : '';

  const seatedAvailable = Boolean(venue.seated?.available);
  const seatedRate = venue.seated?.baseRewardPercentage ?? venue.seated?.rewardPercentage ?? 0;
  const seatedPct =
    seatedAvailable && seatedRate > 0
      ? String(Math.min(MAX_PERCENTAGE_OFFER, seatedRate))
      : '';

  const inKindAvailable = Boolean(venue.inKind?.available);
  const inKindPct =
    inKindAvailable && venue.inKind && venue.inKind.bonusPercentage > 0
      ? String(Math.min(MAX_PERCENTAGE_OFFER, venue.inKind.bonusPercentage))
      : '';

  const blackbirdAvailable = Boolean(venue.blackbird?.available && venue.blackbird.flyEarn > 0);
  const blackbirdFly =
    blackbirdAvailable && venue.blackbird
      ? String(Math.min(MAX_BLACKBIRD_FLY, venue.blackbird.flyEarn))
      : '';

  const resyAvailable = Boolean(venue.resyRewards?.available && venue.resyRewards.bonusMultiplier > 0);
  const resyMult =
    resyAvailable && venue.resyRewards
      ? String(Math.min(MAX_MULTIPLIER_OFFER, venue.resyRewards.bonusMultiplier))
      : '';

  return {
    restaurantName: venue.name,
    biltEnabled: verifiedBilt && biltMult !== '',
    biltMultiplier: biltMult,
    seatedEnabled: seatedAvailable && seatedPct !== '',
    seatedPercentage: seatedPct,
    seatedBookingRequired: Boolean(venue.seated?.bookingRequired),
    inKindEnabled: inKindAvailable && inKindPct !== '',
    inKindPercentage: inKindPct,
    blackbirdEnabled: blackbirdAvailable && blackbirdFly !== '',
    blackbirdFlyEarn: blackbirdFly,
    resyEnabled: resyAvailable && resyMult !== '',
    resyBonusMultiplier: resyMult,
  };
}

/**
 * Constructs a fresh, immutable Venue object from a LiveOfferDraft for calculateRankedStacks.
 * Marks Bilt as verified: true and source: 'curated' only when explicitly enabled with a positive multiplier.
 */
export function buildQuickStackVenue(draft: LiveOfferDraft, baseVenue?: Venue | null): Venue {
  const biltMultiplier = draft.biltEnabled
    ? parseOfferNumber(draft.biltMultiplier, MAX_MULTIPLIER_OFFER)
    : null;
  const seatedPercentage = draft.seatedEnabled
    ? parseOfferNumber(draft.seatedPercentage, MAX_PERCENTAGE_OFFER)
    : null;
  const inKindPercentage = draft.inKindEnabled
    ? parseOfferNumber(draft.inKindPercentage, MAX_PERCENTAGE_OFFER)
    : null;
  const blackbirdFlyEarn = draft.blackbirdEnabled
    ? parseOfferNumber(draft.blackbirdFlyEarn, MAX_BLACKBIRD_FLY)
    : null;
  const resyBonusMultiplier = draft.resyEnabled
    ? parseOfferNumber(draft.resyBonusMultiplier, MAX_MULTIPLIER_OFFER)
    : null;

  const trimmedName = draft.restaurantName.trim();
  const name = trimmedName || baseVenue?.name || 'Custom restaurant';

  const venue: Venue = {
    id: baseVenue ? `quick-stack:${baseVenue.id}` : 'quick-stack:custom',
    name,
    neighborhood: baseVenue?.neighborhood ?? 'Area unknown',
    address: baseVenue?.address ?? '',
    lat: baseVenue?.lat ?? 40.7128,
    lng: baseVenue?.lng ?? -74.006,
    cuisine: baseVenue?.cuisine ?? 'American',
    priceRange: baseVenue?.priceRange ?? '$$',
    description: baseVenue?.description ?? '',
    hours: baseVenue?.hours ? [...baseVenue.hours] : [],
  };

  if (biltMultiplier !== null) {
    venue.bilt = {
      available: true,
      baseMultiplier: biltMultiplier,
      isNeighborhoodPartner: true,
      source: 'curated',
      verified: true,
    };
  }

  if (seatedPercentage !== null) {
    venue.seated = {
      available: true,
      rewardPercentage: seatedPercentage,
      bookingRequired: draft.seatedBookingRequired,
    };
  }

  if (inKindPercentage !== null) {
    venue.inKind = {
      available: true,
      bonusPercentage: inKindPercentage,
    };
  }

  if (blackbirdFlyEarn !== null) {
    venue.blackbird = {
      available: true,
      flyEarn: blackbirdFlyEarn,
      perkTitle: baseVenue?.blackbird?.perkTitle,
    };
  }

  if (resyBonusMultiplier !== null) {
    venue.resyRewards = {
      available: true,
      bonusMultiplier: resyBonusMultiplier,
      source: baseVenue?.resyRewards?.source,
    };
  }

  return venue;
}
