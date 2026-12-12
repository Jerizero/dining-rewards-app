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

export interface ActiveDiningCardSummary {
  card: CardProfile;
  shortName: string;
  multiplier: number;
  percentValue: number;
  isRentDayBoosted: boolean;
}

export function getCardPointValuation(pointType: CardProfile['pointType'] | string): number {
  switch (pointType) {
    case 'Amex MR':
    case 'MR':
    case 'Chase UR':
      return 2.0;
    case 'Bilt Points':
    case 'Bilt':
    case 'CapOne Miles':
      return 1.8;
    case 'Cash Back':
      return 1.0;
    default:
      return 1.0;
  }
}

export function getCardDiningMultiplier(card: CardProfile, isRentDay: boolean): number {
  if (isRentDay && card.rentDayMultiplier) {
    return card.rentDayMultiplier;
  }
  return card.diningMultiplier;
}

export function getCardShortName(card: CardProfile): string {
  switch (card.id) {
    case 'bilt':
      return 'Bilt Card';
    case 'amex-gold':
      return 'Amex Gold';
    case 'csr':
      return 'Chase Sapphire';
    case 'robinhood':
      return 'Robinhood Gold';
    default:
      return card.name;
  }
}

export function getBestActiveDiningCard(
  cards: CardProfile[],
  isRentDay: boolean
): ActiveDiningCardSummary | null {
  const activeCards = cards.filter((c) => c.enabled !== false);
  if (activeCards.length === 0) return null;

  let best: ActiveDiningCardSummary | null = null;
  let bestScore = -1;

  for (const card of activeCards) {
    const multiplier = getCardDiningMultiplier(card, isRentDay);
    const valuation = getCardPointValuation(card.pointType);
    const score = multiplier * valuation;
    if (score > bestScore) {
      bestScore = score;
      best = {
        card,
        shortName: getCardShortName(card),
        multiplier,
        percentValue: Math.round(score),
        isRentDayBoosted: Boolean(
          isRentDay && card.rentDayMultiplier && card.rentDayMultiplier > card.diningMultiplier
        ),
      };
    }
  }

  return best;
}

export function normalizeWalletCards(
  saved: unknown,
  defaultCards: CardProfile[]
): CardProfile[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return defaultCards.map((c) => ({ ...c, enabled: c.enabled !== false }));
  }
  const validCards = saved.filter(
    (c): c is CardProfile =>
      Boolean(c) &&
      typeof c === 'object' &&
      typeof (c as CardProfile).id === 'string' &&
      typeof (c as CardProfile).name === 'string' &&
      typeof (c as CardProfile).diningMultiplier === 'number' &&
      typeof (c as CardProfile).pointType === 'string'
  );
  const activeCount = validCards.filter((c) => c.enabled !== false).length;
  if (validCards.length === 0 || activeCount === 0) {
    return defaultCards.map((c) => ({ ...c, enabled: c.enabled !== false }));
  }
  return validCards;
}

export function toggleWalletCard(
  cards: CardProfile[],
  cardId: string
): { cards: CardProfile[]; blocked: boolean } {
  const target = cards.find((c) => c.id === cardId);
  if (!target) {
    return { cards, blocked: false };
  }
  const isCurrentlyEnabled = target.enabled !== false;
  const activeCount = cards.filter((c) => c.enabled !== false).length;
  if (isCurrentlyEnabled && activeCount <= 1) {
    return { cards, blocked: true };
  }
  return {
    cards: cards.map((c) =>
      c.id === cardId ? { ...c, enabled: !isCurrentlyEnabled } : c
    ),
    blocked: false,
  };
}

export function calculateBestStack(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean
): Recommendation {
  const activeCards = cards.filter((c) => c.enabled !== false);
  const bestActive = getBestActiveDiningCard(activeCards, isRentDay);
  const bestAmex = activeCards.find((c) => c.id === 'amex-gold');

  const useBiltCard = Boolean(bestActive && bestActive.card.id === 'bilt');
  const isRentDayBoosted = Boolean(bestActive?.isRentDayBoosted);
  const bestDiningCard = bestActive ? bestActive.card.name : 'No active card';
  const bestDiningCardShort = bestActive ? bestActive.shortName : 'your card';
  const bestDiningCardMult = bestActive ? bestActive.multiplier : 0;
  const bestDiningCardPct = bestActive ? bestActive.percentValue : 0;
  const bestDiningPointType = bestActive ? bestActive.card.pointType : 'Points';
  const defaultCardPoints = bestActive
    ? `${bestDiningCardMult}x ${bestDiningPointType}${isRentDayBoosted ? ' (Rent Day 2x, 1k pt cap)' : ''}`
    : '0x Points';

  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * 1.8);

  const candidates: Recommendation[] = [];

  // 1. inKind
  if (venue.inKind?.available) {
    const bonus = venue.inKind.bonusPercentage;
    const rawVal = bonus + 6;
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${bonus}% upfront with inKind`,
      directive: `Pay in-app with inKind credit (${bonus}% bonus + card earn on credit purchase)`,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Pay check in the inKind app for ${bonus}% bonus credit`,
        `Buy discounted inKind credit (e.g. Costco / promos) with ${bestDiningCardShort} to stack upfront savings`,
      ],
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining when linked!)
  if (venue.seated?.available) {
    const reward = venue.seated.rewardPercentage;
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = reward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0);
    const cardClause = stackBilt
      ? `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const directive = venue.seated.bookingRequired
      ? `Book via Seated, pay with ${cardClause}, upload receipt`
      : `Pay with ${cardClause}, then upload receipt to Seated`;
    const details = [
      `${reward}% back via Seated in brand gift cards (Amazon, Lyft, Uber)`,
      `${defaultCardPoints} from ${bestDiningCardShort}`,
    ];
    if (stackBilt) {
      details.push(`+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${bestDiningCardShort} is linked in Bilt Wallet`);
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
    const totalMr = bestAmex.diningMultiplier + resyBonus;
    const rawVal =
      Math.round(totalMr * getCardPointValuation(bestAmex.pointType)) +
      (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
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
        `Stacks with standard ${bestAmex.diningMultiplier}x Amex Gold dining = ${totalMr}x Membership Rewards`,
      ],
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked active card)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const totalPts = basePts + bestDiningCardMult;
    const rawVal = Math.round(basePts * 1.8) + bestDiningCardPct;
    const directive = !bestActive
      ? `Pay with a card linked in Bilt Wallet (${basePts}x Bilt)`
      : useBiltCard
        ? `Pay with Bilt Card (${isRentDayBoosted ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
        : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${bestDiningCardMult}x ${bestDiningPointType} + ${basePts}x Bilt)`;
    const cardEarnDetail = !bestActive
      ? 'Enable a dining card in your wallet to calculate combined card earn'
      : useBiltCard
        ? `Earns ${bestDiningCardMult}x from Bilt Card (${isRentDayBoosted ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestDiningCardMult}x standard dining`})`
        : `Earns ${bestDiningCardMult}x ${bestDiningPointType} from linked ${bestDiningCard}`;
    candidates.push({
      primaryPlatform: 'Bilt',
      headline: isRentDayBoosted
        ? `Rent Day Peak: ${totalPts}x Bilt Points`
        : `${totalPts}x combined (${bestDiningCardShort} + Bilt Dining)`,
      directive,
      effectiveValue: `${totalPts}x (~${rawVal}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
        cardEarnDetail,
      ],
    });
  }

  // 5. Blackbird
  if (venue.blackbird?.available) {
    const fly = venue.blackbird.flyEarn;
    const rawVal = 12 + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: `Tap Blackbird puck at host/table, pay with ${bestDiningCardShort}`,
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
      headline: 'Pay directly with highest multiplier card',
      directive: `Pay directly with ${bestDiningCardShort} (${defaultCardPoints})`,
      effectiveValue: `~${bestDiningCardPct}% back`,
      rawPercentValue: bestDiningCardPct,
      recommendedCard: bestDiningCard,
      details: [
        'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
        `Use ${bestDiningCardShort} for ${defaultCardPoints}`,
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
