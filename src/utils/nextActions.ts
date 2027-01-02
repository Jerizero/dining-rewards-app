// JER-788 piece 4: one concrete next action per available program on the detail view.
// Every action copy states the mechanic (book, pay, check in) and the number the
// catalog claims; the freshness line beside it carries the terms' age (piece 1), so
// a muted catalog reads as possibly stale here too. Program actions point at official
// partner portals (or Resy's bookingUrl when valid), never sending inKind, Seated,
// Bilt, or Blackbird users to a third-party venue bookingUrl.

import { CardProfile, DiningCreditPreferences, DiningCreditProvider, PointValuations, RewardTermMetadata, Venue } from '../types';
import { CATALOG_AS_OF } from '../data/venues';
import {
  clampInKindDiscount,
  DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  formatPercent,
  isBiltEligible,
  isBiltPointsCard,
  isRentDayBoosted,
  isVerifiedBilt,
  pickBestAmexMrCard,
  pickBestDiningCard,
} from './calculator';
import { Freshness, offerFreshnessState } from './freshness';
import { getBookingProviderName, sanitizeBookingUrl, validateHttpUrl } from './sharedHelpers.cjs';

export { getBookingProviderName, sanitizeBookingUrl, validateHttpUrl };

export const PARTNER_ACTION_URLS = {
  inKind: 'https://inkind.com/',
  Seated: 'https://seatedapp.io/',
  Bilt: 'https://www.bilt.com/neighborhood',
  Blackbird: 'https://www.blackbird.xyz/',
  'Resy Rewards': 'https://resy.com/',
} as const;

export interface ProgramAction {
  program: string;
  action: string;
  url?: string;
  /** 'program' actions depend on reward terms; 'venue' actions (directions, booking) do not. */
  kind: 'program' | 'venue';
  /** Programs or venue actions mutually exclusive with this action. */
  conflictsWith?: string[];
  /** Human-readable exclusivity or booking warning for this action. */
  conflictNote?: string;
  /** Additional program caveat note shown under the action row (e.g., Rewards Network unlinking warning). */
  note?: string;
  /** Grouping hint for the detail view: stackable card-linked vs payment-independent check-in vs mutually exclusive in-app vs venue utility. */
  exclusivityGroup?: 'card-linked' | 'check-in' | 'in-app-exclusive' | 'venue';
}

interface NextActionsOptions {
  asOf?: string | Date;
  now?: Date;
  userCards?: CardProfile[];
  isRentDay?: boolean;
  valuations?: PointValuations;
  includeUnverifiedBilt?: boolean;
  inKindCreditDiscountPct?: number;
}

export const BILT_REWARDS_NETWORK_UNLINK_NOTE =
  'Linking a card to Bilt Dining unlinks it from other Rewards Network portals (AAdvantage Dining, Delta SkyMiles Dining, Rakuten Dining).';

export function getBookingCreditProvider(bookingUrl?: unknown): DiningCreditProvider | null {
  const safeUrl = validateHttpUrl(bookingUrl);
  if (!safeUrl) return null;
  const host = new URL(safeUrl).hostname.toLowerCase();
  if (host === 'resy.com' || host.endsWith('.resy.com')) return 'resy';
  if (host === 'opentable.com' || host.endsWith('.opentable.com')) return 'opentable';
  return null;
}

export function getVenueCreditBadgeLabel(
  bookingUrl?: unknown,
  credits?: DiningCreditPreferences
): string | null {
  if (!credits) return null;
  const provider = getBookingCreditProvider(bookingUrl);
  if (!provider) return null;
  const pref = credits[provider];
  if (!pref?.enabled) return null;
  const trimmed = pref.label.trim();
  return trimmed || (provider === 'resy' ? 'Resy credit' : 'OpenTable credit');
}

export function venueNextActions(
  venue: Venue,
  mapsUrl: string,
  options?: NextActionsOptions
): ProgramAction[];
export function venueNextActions(
  venue: Venue,
  mapsUrl: string,
  userCards: CardProfile[],
  isRentDay?: boolean,
  options?: NextActionsOptions
): ProgramAction[];
export function venueNextActions(
  venue: Venue,
  mapsUrl: string,
  userCardsOrOptions?: CardProfile[] | NextActionsOptions,
  isRentDayArg: boolean = false,
  optionsArg?: NextActionsOptions
): ProgramAction[] {
  const options = Array.isArray(userCardsOrOptions) ? optionsArg : userCardsOrOptions;
  const userCards = Array.isArray(userCardsOrOptions)
    ? userCardsOrOptions
    : userCardsOrOptions?.userCards;
  const isRentDay = Array.isArray(userCardsOrOptions)
    ? isRentDayArg
    : (userCardsOrOptions?.isRentDay ?? isRentDayArg);
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const out: ProgramAction[] = [];
  const safeBookingUrl = sanitizeBookingUrl(venue.bookingUrl);
  const hasWallet = userCards !== undefined;
  const bestAmexEntry = hasWallet ? pickBestAmexMrCard(userCards) : null;
  const bestCardEntry = hasWallet ? pickBestDiningCard(userCards, isRentDay, options?.valuations) : null;

  const includeUnverifiedBilt = options?.includeUnverifiedBilt === true;
  const isOfferVisible = (offer?: RewardTermMetadata & { available?: boolean }) =>
    Boolean(offer?.available) && offerFreshnessState(offer, asOf, now) !== 'hidden';
  const hasInKind = isOfferVisible(venue.inKind);
  const hasSeated = isOfferVisible(venue.seated);
  const hasBilt = isOfferVisible(venue.bilt) && isBiltEligible(venue.bilt, includeUnverifiedBilt);
  const hasResy = isOfferVisible(venue.resyRewards);
  const hasBlackbird = isOfferVisible(venue.blackbird);
  const hasBookingLink = Boolean(safeBookingUrl);
  const seatedRequiresBooking = hasSeated && venue.seated?.bookingRequired === true;
  const seatedBookingLinkConflict = seatedRequiresBooking && hasBookingLink;

  const cardLinkedConflictsForInKind = [
    hasBilt ? 'Bilt' : null,
    hasSeated ? 'Seated' : null,
    hasResy ? 'Resy Rewards' : null,
  ].filter((p): p is string => Boolean(p));

  if (hasInKind && venue.inKind) {
    const conflictsWith =
      cardLinkedConflictsForInKind.length > 0 ? cardLinkedConflictsForInKind : undefined;
    const conflictNote =
      cardLinkedConflictsForInKind.length > 0
        ? `Mutually exclusive with ${cardLinkedConflictsForInKind.join(' & ')} — paying in-app with inKind forfeits card-linked rewards.`
        : undefined;
    const inKindDiscountPct = clampInKindDiscount(
      options?.inKindCreditDiscountPct ?? DEFAULT_INKIND_CREDIT_DISCOUNT_PCT
    );
    const discountClause =
      inKindDiscountPct > 0 ? ` + ${formatPercent(inKindDiscountPct)}% user credit discount` : '';
    out.push({
      program: 'inKind',
      kind: 'program',
      action: `Pay with the inKind app to get ${venue.inKind.bonusPercentage}% back in bonus credit${discountClause} on food and beverage only (excludes tax and tip).`,
      url: validateHttpUrl(PARTNER_ACTION_URLS.inKind),
      exclusivityGroup: 'in-app-exclusive',
      ...(conflictsWith ? { conflictsWith, conflictNote } : {}),
    });
  }
  if (hasSeated && venue.seated) {
    const base = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const max = venue.seated.maxRewardPercentage;
    const rateText = max !== undefined && max > base ? `${base}% to ${max}%` : `${base}%`;
    const conflicts: string[] = [];
    const notes: string[] = [];
    if (hasInKind) {
      conflicts.push('inKind');
    }
    if (seatedBookingLinkConflict) {
      conflicts.push('Book');
    }
    if (seatedRequiresBooking) {
      notes.push('Must book inside Seated — third-party booking links forfeit Seated rewards.');
    }
    out.push({
      program: 'Seated',
      kind: 'program',
      action: `Link a card, activate this restaurant for the month in Seated, and pay normally to earn ${rateText} back on the check (no receipt upload).`,
      url: validateHttpUrl(PARTNER_ACTION_URLS.Seated),
      exclusivityGroup: 'card-linked',
      ...(conflicts.length > 0 ? { conflictsWith: conflicts } : {}),
      ...(notes.length > 0 ? { conflictNote: notes.join(' ') } : {}),
    });
  }
  if (hasBilt && venue.bilt) {
    const isProxy = !isVerifiedBilt(venue.bilt);
    const tilde = isProxy ? '~' : '';
    const partnerLabel = !isProxy && venue.bilt.isNeighborhoodPartner ? ' (neighborhood partner)' : '';
    const leadIn = isProxy ? 'Confirm enrollment in the Bilt app (proxy listing), then pay' : 'Pay';
    let biltAction: string;
    if (!hasWallet || (bestCardEntry && isBiltPointsCard(bestCardEntry.card))) {
      const biltCardMult = bestCardEntry
        ? bestCardEntry.multiplier
        : (isRentDay ? 6 : 3);
      const total = venue.bilt.baseMultiplier + biltCardMult;
      const rentDayLabel = (bestCardEntry ? isRentDayBoosted(bestCardEntry.card, isRentDay) : isRentDay)
        ? ' Rent Day'
        : '';
      const biltCardName = !bestCardEntry || bestCardEntry.card.id === 'bilt' ? 'Bilt Card' : bestCardEntry.card.name;
      biltAction = `${leadIn} with a Bilt-linked card${partnerLabel} to earn ${tilde}${venue.bilt.baseMultiplier}x Bilt Dining bonus (+${biltCardMult}x on ${biltCardName}${rentDayLabel} = ${tilde}${total}x total).`;
    } else if (bestCardEntry) {
      biltAction = `${leadIn} with ${bestCardEntry.card.name} linked in Bilt${partnerLabel} to earn ${tilde}+${venue.bilt.baseMultiplier}x Bilt Dining bonus on top of ${bestCardEntry.multiplier}x ${bestCardEntry.card.pointType}.`;
    } else {
      biltAction = `${leadIn} with a Bilt-linked card${partnerLabel} to earn ${tilde}+${venue.bilt.baseMultiplier}x Bilt Dining bonus.`;
    }
    out.push({
      program: 'Bilt',
      kind: 'program',
      action: biltAction,
      url: validateHttpUrl(PARTNER_ACTION_URLS.Bilt),
      exclusivityGroup: 'card-linked',
      ...(hasInKind
        ? {
            conflictsWith: ['inKind'],
          }
        : {}),
      note: BILT_REWARDS_NETWORK_UNLINK_NOTE,
    });
  }
  if (hasResy && venue.resyRewards) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const amexLabel = !bestAmexEntry || bestAmexEntry.card.id === 'amex-gold' ? 'the Gold Card' : bestAmexEntry.card.name;
    const resyAction = !hasWallet || bestAmexEntry
      ? `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for ${resyBonus} extra MR points per dollar (up to ${(bestAmexEntry?.multiplier ?? 4) + resyBonus}x total on ${amexLabel}).`
      : `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for +${resyBonus}x bonus Membership Rewards on food & beverage.`;
    const resyUrl =
      venue.bookingUrl == null
        ? validateHttpUrl(PARTNER_ACTION_URLS['Resy Rewards'])
        : safeBookingUrl;
    out.push({
      program: 'Resy Rewards',
      kind: 'program',
      action: resyAction,
      url: resyUrl,
      exclusivityGroup: 'card-linked',
      ...(hasInKind
        ? {
            conflictsWith: ['inKind'],
            conflictNote: 'Forfeited if you pay in-app with inKind.',
          }
        : {}),
    });
  }
  if (hasBlackbird && venue.blackbird) {
    out.push({
      program: 'Blackbird',
      kind: 'program',
      action: `Check in on Blackbird when you arrive to earn ${venue.blackbird.flyEarn} $FLY.`,
      url: validateHttpUrl(PARTNER_ACTION_URLS.Blackbird),
      exclusivityGroup: 'check-in',
    });
  }
  // The venue itself: directions always work, reservation only when the record carries a link.
  out.push({
    program: 'Go',
    action: 'Get directions.',
    url: mapsUrl,
    kind: 'venue',
    exclusivityGroup: 'venue',
  });
  if (safeBookingUrl) {
    const bookingProvider = getBookingProviderName(safeBookingUrl);
    out.push({
      program: 'Book',
      action: bookingProvider
        ? `Grab a table on ${bookingProvider}.`
        : 'Grab a table on the venue booking page.',
      url: safeBookingUrl,
      kind: 'venue',
      exclusivityGroup: 'venue',
      ...(seatedBookingLinkConflict
        ? {
            conflictsWith: ['Seated'],
            conflictNote:
              'Booking via this third-party link skips Seated (booking required in the Seated app).',
          }
        : {}),
    });
  }
  return out;
}

/** When the catalog is too stale to show reward terms, only the program actions are withheld. */
export function visibleActions(actions: ProgramAction[], freshness: Freshness): ProgramAction[] {
  return freshness === 'hidden' ? actions.filter((a) => a.kind === 'venue') : actions;
}
