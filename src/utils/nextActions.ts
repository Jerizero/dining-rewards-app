// JER-788 piece 4: one concrete next action per available program on the detail view.
// Every action copy states the mechanic (book, pay, check in) and the number the
// catalog claims; the freshness line beside it carries the terms' age (piece 1), so
// a muted catalog reads as possibly stale here too. Actions only point at flows the
// venue record itself supports - bookingUrl / mapsUrl, never an invented deep link.
// Seated and Bilt actions carry no link: the venue's bookingUrl is a third-party
// booking page (Resy, OpenTable...), and sending the user there skips the program.

import { RewardTermMetadata, Venue } from '../types';
import { CATALOG_AS_OF } from '../data/venues';
import { Freshness, offerFreshnessState } from './freshness';

export interface ProgramAction {
  program: string;
  action: string;
  url?: string;
  /** 'program' actions depend on reward terms; 'venue' actions (directions, booking) do not. */
  kind: 'program' | 'venue';
  /** Programs or venue actions mutually exclusive with this action. */
  conflictsWith?: string[];
  /** Human-readable exclusivity warning when conflictsWith is non-empty. */
  conflictNote?: string;
  /** Grouping hint for the detail view: stackable card-linked vs mutually exclusive in-app vs venue utility. */
  exclusivityGroup?: 'card-linked' | 'in-app-exclusive' | 'venue';
}

export interface NextActionsOptions {
  asOf?: string | Date;
  now?: Date;
}

export function validateHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function venueNextActions(
  venue: Venue,
  mapsUrl: string,
  options?: NextActionsOptions
): ProgramAction[] {
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const out: ProgramAction[] = [];
  const safeBookingUrl = validateHttpUrl(venue.bookingUrl);

  const isOfferVisible = (offer?: RewardTermMetadata & { available?: boolean }) =>
    Boolean(offer?.available) && offerFreshnessState(offer, asOf, now) !== 'hidden';
  const hasInKind = isOfferVisible(venue.inKind);
  const hasSeated = isOfferVisible(venue.seated);
  const hasBilt = isOfferVisible(venue.bilt);
  const hasResy = isOfferVisible(venue.resyRewards);
  const hasBlackbird = isOfferVisible(venue.blackbird);
  const hasBookingLink = Boolean(safeBookingUrl);
  const seatedBookingConflict = hasSeated && Boolean(venue.seated?.bookingRequired) && hasBookingLink;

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
    out.push({
      program: 'inKind',
      kind: 'program',
      action: `Pay with the inKind app to get ${venue.inKind.bonusPercentage}% back in credit.`,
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
      notes.push('Forfeited if you pay in-app with inKind.');
    }
    if (seatedBookingConflict) {
      conflicts.push('Book');
      notes.push('Must book inside Seated — third-party booking links forfeit Seated rewards.');
    }
    out.push({
      program: 'Seated',
      kind: 'program',
      action: `Link a card, activate this restaurant for the month in Seated, and pay normally to earn ${rateText} back on the check (no receipt upload).`,
      exclusivityGroup: 'card-linked',
      ...(conflicts.length > 0
        ? { conflictsWith: conflicts, conflictNote: notes.join(' ') }
        : {}),
    });
  }
  if (hasBilt && venue.bilt) {
    const isProxy = venue.bilt.verified === false;
    const total = venue.bilt.baseMultiplier + 3;
    out.push({
      program: 'Bilt',
      kind: 'program',
      action: isProxy
        ? `Confirm enrollment in the Bilt app (proxy listing), then pay with a Bilt-linked card to earn ~${venue.bilt.baseMultiplier}x Bilt Dining bonus (+3x on Bilt Card = ~${total}x total).`
        : venue.bilt.isNeighborhoodPartner
          ? `Pay with a Bilt-linked card (neighborhood partner) to earn ${venue.bilt.baseMultiplier}x Bilt Dining bonus (+3x on Bilt Card = ${total}x total).`
          : `Pay with a Bilt-linked card to earn ${venue.bilt.baseMultiplier}x Bilt Dining bonus (+3x on Bilt Card = ${total}x total).`,
      exclusivityGroup: 'card-linked',
      ...(hasInKind
        ? {
            conflictsWith: ['inKind'],
            conflictNote: 'Forfeited if you pay in-app with inKind.',
          }
        : {}),
    });
  }
  if (hasResy && venue.resyRewards) {
    out.push({
      program: 'Resy Rewards',
      kind: 'program',
      action: `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for ${venue.resyRewards.bonusMultiplier} extra MR points per dollar (up to 8x total on the Gold Card).`,
      url: safeBookingUrl,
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
      exclusivityGroup: 'card-linked',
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
    out.push({
      program: 'Book',
      action: 'Grab a table on the venue booking page.',
      url: safeBookingUrl,
      kind: 'venue',
      exclusivityGroup: 'venue',
      ...(seatedBookingConflict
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
