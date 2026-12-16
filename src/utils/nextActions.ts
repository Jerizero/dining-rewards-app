// JER-788 piece 4: one concrete next action per available program on the detail view.
// Every action copy states the mechanic (book, pay, check in) and the number the
// catalog claims; the freshness line beside it carries the terms' age (piece 1), so
// a muted catalog reads as possibly stale here too. Actions only point at flows the
// venue record itself supports - bookingUrl / mapsUrl, never an invented deep link.
// Seated and Bilt actions carry no link: the venue's bookingUrl is a third-party
// booking page (Resy, OpenTable...), and sending the user there skips the program.

import { CardProfile, Venue } from '../types';
import { pickBestDiningCard } from './calculator';
import { Freshness } from './freshness';

export interface ProgramAction {
  program: string;
  action: string;
  url?: string;
  /** 'program' actions depend on reward terms; 'venue' actions (directions, booking) do not. */
  kind: 'program' | 'venue';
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
  userCards?: CardProfile[],
  isRentDay: boolean = false
): ProgramAction[] {
  const out: ProgramAction[] = [];
  const safeBookingUrl = validateHttpUrl(venue.bookingUrl);
  const hasWallet = userCards !== undefined;
  const activeCards = hasWallet ? userCards.filter((c) => c.enabled !== false) : [];
  const activeAmexGold = hasWallet ? activeCards.find((c) => c.id === 'amex-gold') : undefined;
  const bestCardEntry = hasWallet ? pickBestDiningCard(userCards, isRentDay) : null;

  if (venue.inKind?.available) {
    out.push({
      program: 'inKind',
      kind: 'program',
      action: `Pay with the inKind app to get ${venue.inKind.bonusPercentage}% back in credit.`,
    });
  }
  if (venue.seated?.available) {
    const base = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const max = venue.seated.maxRewardPercentage;
    const rateText = max !== undefined && max > base ? `${base}% to ${max}%` : `${base}%`;
    out.push({
      program: 'Seated',
      kind: 'program',
      action: `Link a card, activate this restaurant for the month in Seated, and pay normally to earn ${rateText} back on the check (no receipt upload).`,
    });
  }
  if (venue.bilt?.available) {
    const isProxy = venue.bilt.verified === false;
    const tilde = isProxy ? '~' : '';
    const partnerLabel = !isProxy && venue.bilt.isNeighborhoodPartner ? ' (neighborhood partner)' : '';
    const leadIn = isProxy ? 'Confirm enrollment in the Bilt app (proxy listing), then pay' : 'Pay';
    let biltAction: string;
    if (!hasWallet || bestCardEntry?.card.id === 'bilt') {
      const biltCardMult = bestCardEntry
        ? bestCardEntry.multiplier
        : (isRentDay ? 6 : 3);
      const total = venue.bilt.baseMultiplier + biltCardMult;
      const rentDayLabel = isRentDay ? ' Rent Day' : '';
      biltAction = `${leadIn} with a Bilt-linked card${partnerLabel} to earn ${tilde}${venue.bilt.baseMultiplier}x Bilt Dining bonus (+${biltCardMult}x on Bilt Card${rentDayLabel} = ${tilde}${total}x total).`;
    } else if (bestCardEntry) {
      biltAction = `${leadIn} with ${bestCardEntry.card.name} linked in Bilt${partnerLabel} to earn ${tilde}+${venue.bilt.baseMultiplier}x Bilt Dining bonus on top of ${bestCardEntry.multiplier}x ${bestCardEntry.card.pointType}.`;
    } else {
      biltAction = `${leadIn} with a Bilt-linked card${partnerLabel} to earn ${tilde}+${venue.bilt.baseMultiplier}x Bilt Dining bonus.`;
    }
    out.push({
      program: 'Bilt',
      kind: 'program',
      action: biltAction,
    });
  }
  if (venue.resyRewards?.available) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const resyAction = !hasWallet || activeAmexGold
      ? `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for ${resyBonus} extra MR points per dollar (up to ${(activeAmexGold?.diningMultiplier ?? 4) + resyBonus}x total on the Gold Card).`
      : `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for +${resyBonus}x bonus Membership Rewards on food & beverage.`;
    out.push({
      program: 'Resy Rewards',
      kind: 'program',
      action: resyAction,
      url: safeBookingUrl,
    });
  }
  if (venue.blackbird?.available) {
    out.push({
      program: 'Blackbird',
      kind: 'program',
      action: `Check in on Blackbird when you arrive to earn ${venue.blackbird.flyEarn} $FLY.`,
    });
  }
  // The venue itself: directions always work, reservation only when the record carries a link.
  out.push({ program: 'Go', action: 'Get directions.', url: mapsUrl, kind: 'venue' });
  if (safeBookingUrl) {
    out.push({ program: 'Book', action: 'Grab a table on the venue booking page.', url: safeBookingUrl, kind: 'venue' });
  }
  return out;
}

/** When the catalog is too stale to show reward terms, only the program actions are withheld. */
export function visibleActions(actions: ProgramAction[], freshness: Freshness): ProgramAction[] {
  return freshness === 'hidden' ? actions.filter((a) => a.kind === 'venue') : actions;
}
