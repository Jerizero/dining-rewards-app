// JER-788 piece 4: one concrete next action per available program on the detail view.
// Every action copy states the mechanic (book, pay, check in) and the number the
// catalog claims; the freshness line beside it carries the terms' age (piece 1), so
// a muted catalog reads as possibly stale here too. Actions only point at flows the
// venue record itself supports - bookingUrl / mapsUrl, never an invented deep link.
// Seated and Bilt actions carry no link: the venue's bookingUrl is a third-party
// booking page (Resy, OpenTable...), and sending the user there skips the program.

import { CardProfile, Venue } from '../types';
import { Freshness } from './freshness';

export interface ProgramAction {
  program: string;
  action: string;
  url?: string;
  /** 'program' actions depend on reward terms; 'venue' actions (directions, booking) do not. */
  kind: 'program' | 'venue';
}

export function venueNextActions(
  venue: Venue,
  mapsUrl: string,
  userCards?: CardProfile[],
  isRentDay: boolean = false
): ProgramAction[] {
  const out: ProgramAction[] = [];
  const hasWallet = userCards !== undefined;
  const activeCards = hasWallet ? userCards.filter((c) => c.enabled !== false) : [];
  const activeBilt = hasWallet ? activeCards.find((c) => c.id === 'bilt') : undefined;
  const activeAmexGold = hasWallet ? activeCards.find((c) => c.id === 'amex-gold') : undefined;
  const bestFallbackCard = hasWallet
    ? [...activeCards].sort((a, b) => b.diningMultiplier - a.diningMultiplier)[0]
    : undefined;

  if (venue.inKind?.available) {
    out.push({
      program: 'inKind',
      kind: 'program',
      action: `Pay with the inKind app to get ${venue.inKind.bonusPercentage}% back in credit.`,
    });
  }
  if (venue.seated?.available) {
    out.push({
      program: 'Seated',
      kind: 'program',
      action: venue.seated.bookingRequired
        ? `Book through Seated to earn ${venue.seated.rewardPercentage}% back on the check.`
        : `Pay with Seated linked to earn ${venue.seated.rewardPercentage}% back on the check.`,
    });
  }
  if (venue.bilt?.available) {
    const partnerLabel = venue.bilt.isNeighborhoodPartner ? ' (neighborhood partner)' : '';
    let biltAction: string;
    if (!hasWallet || activeBilt) {
      const biltCardMult = activeBilt
        ? (isRentDay ? (activeBilt.rentDayMultiplier || 6) : activeBilt.diningMultiplier)
        : (isRentDay ? 6 : 3);
      const total = venue.bilt.baseMultiplier + biltCardMult;
      const rentDayLabel = isRentDay ? ' Rent Day' : '';
      biltAction = `Pay with a Bilt-linked card${partnerLabel} to earn ${venue.bilt.baseMultiplier}x Bilt Dining bonus (+${biltCardMult}x on Bilt Card${rentDayLabel} = ${total}x total).`;
    } else if (bestFallbackCard) {
      biltAction = `Pay with ${bestFallbackCard.name} linked in Bilt${partnerLabel} to earn +${venue.bilt.baseMultiplier}x Bilt Dining bonus on top of ${bestFallbackCard.diningMultiplier}x ${bestFallbackCard.pointType}.`;
    } else {
      biltAction = `Pay with a Bilt-linked card${partnerLabel} to earn +${venue.bilt.baseMultiplier}x Bilt Dining bonus.`;
    }
    out.push({
      program: 'Bilt',
      kind: 'program',
      action: biltAction,
    });
  }
  if (venue.resyRewards?.available) {
    const resyBonus = venue.resyRewards.bonusMultiplier;
    const resyAction = !hasWallet || activeAmexGold
      ? `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for ${resyBonus} extra MR points per dollar (up to ${(activeAmexGold?.diningMultiplier ?? 4) + resyBonus}x total on the Gold Card).`
      : `Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for +${resyBonus}x bonus Membership Rewards on food & beverage.`;
    out.push({
      program: 'Resy Rewards',
      kind: 'program',
      action: resyAction,
      url: venue.bookingUrl,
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
  if (venue.bookingUrl) {
    out.push({ program: 'Book', action: 'Grab a table on the venue booking page.', url: venue.bookingUrl, kind: 'venue' });
  }
  return out;
}

/** When the catalog is too stale to show reward terms, only the program actions are withheld. */
export function visibleActions(actions: ProgramAction[], freshness: Freshness): ProgramAction[] {
  return freshness === 'hidden' ? actions.filter((a) => a.kind === 'venue') : actions;
}
