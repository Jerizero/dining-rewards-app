import { Venue, OperatingHours, CardProfile, Recommendation } from '../types';

export function isOpenNow(hours: OperatingHours[], date: Date = new Date()): boolean {
  if (!hours || hours.length === 0) return true;

  const dayOfWeek = date.getDay();
  const currentHourDecimal = date.getHours() + date.getMinutes() / 60;

  for (const schedule of hours) {
    if (schedule.days.includes(dayOfWeek)) {
      if (currentHourDecimal >= schedule.openHour && currentHourDecimal <= schedule.closeHour) {
        return true;
      }
    }
    const yesterday = (dayOfWeek + 6) % 7;
    if (schedule.days.includes(yesterday) && schedule.closeHour > 24.0) {
      const carriedOverClose = schedule.closeHour - 24.0;
      if (currentHourDecimal <= carriedOverClose) {
        return true;
      }
    }
  }

  return false;
}

export function formatHours(hours: OperatingHours[]): string {
  if (!hours || hours.length === 0) return 'Hours variable';
  const first = hours[0];
  const fmt = (h: number) => {
    const norm = h >= 24 ? h - 24 : h;
    const hour = Math.floor(norm);
    const min = Math.round((norm - hour) * 60);
    const period = h >= 12 && h < 24 ? 'PM' : 'AM';
    const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${displayHour}:${min < 10 ? '0' : ''}${min} ${period}`;
  };
  return `${fmt(first.openHour)} to ${fmt(first.closeHour)}`;
}

export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 3958.8; // miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(miles: number): string {
  if (miles < 0.1) return 'Steps away';
  if (miles < 1.0) {
    const mins = Math.round(miles * 20);
    return `${miles.toFixed(1)} mi (${mins} min walk)`;
  }
  return `${miles.toFixed(1)} mi`;
}

const POINT_VALUATION: Record<string, number> = {
  'Amex MR': 2.0,
  MR: 2.0,
  'Chase UR': 2.0,
  'Bilt Points': 1.8,
  Bilt: 1.8,
  'CapOne Miles': 1.8,
  'Cash Back': 1.0,
};

const CARD_SHORT_NAME: Record<string, string> = {
  bilt: 'Bilt Card',
  'amex-gold': 'Amex Gold',
  csr: 'Chase Sapphire',
  robinhood: 'Robinhood Gold',
};

function formatCardEarn(card: CardProfile, mult: number, isRentDay: boolean): string {
  if (card.pointType === 'Cash Back') return `${mult}% Cash Back`;
  const suffix = card.id === 'bilt' && isRentDay && card.rentDayMultiplier ? ' (Rent Day 2x, 1k pt cap)' : '';
  return `${mult}x ${card.pointType}${suffix}`;
}

export function calculateBestStack(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean
): Recommendation {
  const activeCards = cards.filter((c) => c.enabled !== false);
  const bestBiltCard = activeCards.find((c) => c.id === 'bilt');
  const bestAmex = activeCards.find((c) => c.id === 'amex-gold');

  let bestCard: CardProfile | null = null;
  let bestCardMultiplier = 0;
  let bestDiningCardPct = 0;
  for (const card of activeCards) {
    const mult = isRentDay && card.rentDayMultiplier ? card.rentDayMultiplier : card.diningMultiplier;
    const pct = Math.round(mult * (POINT_VALUATION[card.pointType] ?? 1.0));
    if (!bestCard || pct > bestDiningCardPct) {
      bestCard = card;
      bestCardMultiplier = mult;
      bestDiningCardPct = pct;
    }
  }

  const useBiltCard = bestCard?.id === 'bilt';
  const bestDiningCard = bestCard ? bestCard.name : 'None';
  const bestDiningCardShort = bestCard ? (CARD_SHORT_NAME[bestCard.id] ?? bestCard.name) : '';
  const defaultCardPoints = bestCard ? formatCardEarn(bestCard, bestCardMultiplier, isRentDay) : '';

  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * 1.8);

  const candidates: Recommendation[] = [];

  // 1. inKind
  if (venue.inKind?.available) {
    const bonus = venue.inKind.bonusPercentage;
    const rawVal = bestCard ? bonus + bestDiningCardPct : bonus;
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${bonus}% upfront with inKind`,
      directive: `Pay in-app with inKind credit (${bonus}% bonus${bestCard ? ' + card earn on credit purchase' : ''})`,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Pay check in the inKind app for ${bonus}% bonus credit`,
        `Buy discounted inKind credit (e.g. Costco / promos)${bestCard ? ` with ${bestDiningCardShort}` : ''} to stack upfront savings`,
      ],
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining when linked!)
  if (venue.seated?.available) {
    const reward = venue.seated.rewardPercentage;
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = reward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0);
    const cardClause = stackBilt ? `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)` : bestDiningCardShort;
    const biltSuffix = stackBilt ? ` (+${biltDiningBonusPts}x Bilt if linked)` : '';
    const directive = bestCard
      ? venue.seated.bookingRequired
        ? `Book via Seated, pay with ${cardClause}, upload receipt`
        : `Pay with ${cardClause}, then upload receipt to Seated`
      : venue.seated.bookingRequired
        ? `Book via Seated and upload receipt${biltSuffix}`
        : `Upload receipt to Seated${biltSuffix}`;
    const details = [`${reward}% back via Seated in brand gift cards (Amazon, Lyft, Uber)`];
    if (bestCard) details.push(`${defaultCardPoints} from ${bestDiningCardShort}`);
    if (stackBilt) {
      details.push(`+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks ${bestCard ? `when ${bestDiningCardShort} is linked` : 'with a linked card'} in Bilt Wallet`);
    }
    candidates.push({
      primaryPlatform: 'Seated',
      headline: `Get ${reward}% back via Seated`,
      directive,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details,
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex Gold = 8x total, stackable with Bilt Neighborhood Dining)
  if (venue.resyRewards?.available && bestAmex) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const amexMult = bestAmex.diningMultiplier;
    const totalMr = amexMult + resyBonus;
    const rawVal = Math.round(totalMr * (POINT_VALUATION[bestAmex.pointType] ?? 2.0)) + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    const biltClause = biltDiningBonusPts > 0 ? ` (+${biltDiningBonusPts}x Bilt if linked)` : '';
    candidates.push({
      primaryPlatform: 'Resy Rewards',
      headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
      directive: `Book in Resy iOS Rewards tab, pay with enrolled Amex Gold${biltClause}`,
      effectiveValue: `${totalMr}x MR (~${rawVal}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestAmex.name,
      details: [
        `Enroll Amex Gold in Resy Rewards and book via the Resy Rewards tab for +${resyBonus}x bonus MR on food & beverage`,
        `Stacks with standard ${amexMult}x Amex Gold dining = ${totalMr}x Membership Rewards`,
      ],
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked card)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const rawVal = biltDiningBonusPct + bestDiningCardPct;
    const isBiltRentDay = Boolean(useBiltCard && isRentDay && bestBiltCard);
    const isCashBack = bestCard?.pointType === 'Cash Back';
    const totalPts = basePts + bestCardMultiplier;
    const cardEarn = bestCard ? (isCashBack ? `${bestCardMultiplier}% Cash Back` : `${bestCardMultiplier}x ${bestCard.pointType}`) : '';
    const headline = !bestCard
      ? `${basePts}x Bilt Neighborhood Dining`
      : isBiltRentDay
        ? `Rent Day Peak: ${totalPts}x Bilt Points`
        : isCashBack
          ? `${basePts}x Bilt + ${bestCardMultiplier}% Cash Back (${bestDiningCardShort})`
          : `${totalPts}x combined (${bestDiningCardShort} + Bilt Dining)`;
    const directive = !bestCard
      ? `Link a card in Bilt Wallet for +${basePts}x Bilt Neighborhood Dining`
      : useBiltCard
        ? `Pay with Bilt Card (${isBiltRentDay ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
        : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${cardEarn} + ${basePts}x Bilt)`;
    const details = [`+${basePts}x Bilt Neighborhood Dining bonus automatically via ${bestCard ? 'linked card' : 'a linked card in Bilt Wallet'}`];
    if (useBiltCard) {
      details.push(`Earns ${bestCardMultiplier}x from Bilt Card (${isBiltRentDay ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestCardMultiplier}x standard dining`})`);
    } else if (bestCard) {
      details.push(`Earns ${cardEarn} from linked ${bestDiningCardShort}${bestBiltCard ? ` (beats ${bestBiltCard.diningMultiplier}x Bilt Card on non-Rent Days)` : ''}`);
    }
    candidates.push({
      primaryPlatform: 'Bilt',
      headline,
      directive,
      effectiveValue: !bestCard ? `${basePts}x (~${rawVal}%)` : isCashBack ? `${basePts}x + ${bestCardMultiplier}% (~${rawVal}%)` : `${totalPts}x (~${rawVal}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details,
    });
  }

  // 5. Blackbird
  if (venue.blackbird?.available) {
    const fly = venue.blackbird.flyEarn;
    const rawVal = 12 + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: bestCard ? `Tap Blackbird puck at host/table, pay with ${bestDiningCardShort}` : 'Tap Blackbird puck at host/table to earn $FLY',
      effectiveValue: `${fly} $FLY (~${rawVal}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Check in via Blackbird at table/counter to earn ${fly} $FLY`,
        venue.blackbird.perkTitle ? `Perk: ${venue.blackbird.perkTitle}` : 'Counts toward Blackbird status perks',
      ],
    });
  }

  // If no platform, direct card
  if (candidates.length === 0) {
    return {
      primaryPlatform: 'Direct Card',
      headline: bestCard ? 'Pay directly with highest multiplier card' : 'Enable a card in your wallet to earn dining rewards',
      directive: bestCard ? `Pay directly with ${bestDiningCardShort} (${defaultCardPoints})` : 'No active cards in wallet — enable a card to calculate dining earn',
      effectiveValue: bestCard ? `~${bestDiningCardPct}% back` : '0% back',
      rawPercentValue: bestDiningCardPct,
      recommendedCard: bestDiningCard,
      details: [
        'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
        bestCard ? `Use ${bestDiningCardShort} for ${defaultCardPoints}` : 'Open My Card Wallet to enable at least one credit card',
      ],
    };
  }

  // Sort candidates by highest rawPercentValue
  candidates.sort((a, b) => b.rawPercentValue - a.rawPercentValue);
  const winner = candidates[0];

  // If there are other available platforms, append arbitrage comparison note!
  if (candidates.length > 1) {
    const runnersUp = candidates.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }

  return winner;
}
