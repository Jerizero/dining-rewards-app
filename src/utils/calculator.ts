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

function pointValuationPct(pointType: string): number {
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

function getCardActiveMultiplier(card: CardProfile, isRentDay: boolean): number {
  return isRentDay && card.rentDayMultiplier ? card.rentDayMultiplier : card.diningMultiplier;
}

function getCardShortName(card: CardProfile): string {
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

function formatCardEarn(card: CardProfile, multiplier: number, isRentDay: boolean): string {
  if (card.pointType === 'Cash Back') {
    return `${multiplier}% Cash Back`;
  }
  const rentDaySuffix =
    card.id === 'bilt' && isRentDay && card.rentDayMultiplier
      ? ' (Rent Day 2x, 1k pt cap)'
      : '';
  return `${multiplier}x ${card.pointType}${rentDaySuffix}`;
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
    const mult = getCardActiveMultiplier(card, isRentDay);
    const pct = Math.round(mult * pointValuationPct(card.pointType));
    if (!bestCard || pct > bestDiningCardPct) {
      bestCard = card;
      bestCardMultiplier = mult;
      bestDiningCardPct = pct;
    }
  }

  const useBiltCard = Boolean(bestCard && bestCard.id === 'bilt');
  const bestDiningCard = bestCard ? bestCard.name : 'None';
  const bestDiningCardShort = bestCard ? getCardShortName(bestCard) : '';
  const defaultCardPoints = bestCard
    ? formatCardEarn(bestCard, bestCardMultiplier, isRentDay)
    : '';

  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * 1.8);

  const candidates: Recommendation[] = [];

  // 1. inKind
  if (venue.inKind?.available) {
    const bonus = venue.inKind.bonusPercentage;
    const rawVal = bestCard ? bonus + 6 : bonus;
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${bonus}% upfront with inKind`,
      directive: bestCard
        ? `Pay in-app with inKind credit (${bonus}% bonus + card earn on credit purchase)`
        : `Pay in-app with inKind credit (${bonus}% bonus)`,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Pay check in the inKind app for ${bonus}% bonus credit`,
        bestCard
          ? `Buy discounted inKind credit (e.g. Costco / promos) with ${bestDiningCardShort} to stack upfront savings`
          : 'Buy discounted inKind credit (e.g. Costco / promos) to stack upfront savings',
      ],
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining when linked!)
  if (venue.seated?.available) {
    const reward = venue.seated.rewardPercentage;
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = reward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0);
    const directive = bestCard
      ? (() => {
          const cardClause = stackBilt
            ? `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
            : bestDiningCardShort;
          return venue.seated.bookingRequired
            ? `Book via Seated, pay with ${cardClause}, upload receipt`
            : `Pay with ${cardClause}, then upload receipt to Seated`;
        })()
      : venue.seated.bookingRequired
        ? `Book via Seated and upload receipt${stackBilt ? ` (+${biltDiningBonusPts}x Bilt if linked)` : ''}`
        : `Upload receipt to Seated${stackBilt ? ` (+${biltDiningBonusPts}x Bilt if linked)` : ''}`;
    const details = [
      `${reward}% back via Seated in brand gift cards (Amazon, Lyft, Uber)`,
    ];
    if (bestCard) {
      details.push(`${defaultCardPoints} from ${bestDiningCardShort}`);
    }
    if (stackBilt) {
      details.push(
        bestCard
          ? `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${bestDiningCardShort} is linked in Bilt Wallet`
          : `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks with a linked card in Bilt Wallet`
      );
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
    const rawVal =
      Math.round(totalMr * pointValuationPct(bestAmex.pointType)) +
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
        `Stacks with standard ${amexMult}x Amex Gold dining = ${totalMr}x Membership Rewards`,
      ],
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked card)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const rawVal = biltDiningBonusPct + bestDiningCardPct;

    if (!bestCard) {
      candidates.push({
        primaryPlatform: 'Bilt',
        headline: `${basePts}x Bilt Neighborhood Dining`,
        directive: `Link a card in Bilt Wallet for +${basePts}x Bilt Neighborhood Dining`,
        effectiveValue: `${basePts}x (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        details: [
          `+${basePts}x Bilt Neighborhood Dining bonus automatically via a linked card in Bilt Wallet`,
        ],
      });
    } else if (useBiltCard) {
      const totalPts = basePts + bestCardMultiplier;
      const isBiltRentDay = Boolean(isRentDay && bestBiltCard);
      candidates.push({
        primaryPlatform: 'Bilt',
        headline: isBiltRentDay
          ? `Rent Day Peak: ${totalPts}x Bilt Points`
          : `${totalPts}x combined (${bestDiningCardShort} + Bilt Dining)`,
        directive: `Pay with Bilt Card (${isBiltRentDay ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`,
        effectiveValue: `${totalPts}x (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        details: [
          `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
          `Earns ${bestCardMultiplier}x from Bilt Card (${isBiltRentDay ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestCardMultiplier}x standard dining`})`,
        ],
      });
    } else {
      const isCashBack = bestCard.pointType === 'Cash Back';
      const cardEarn = isCashBack
        ? `${bestCardMultiplier}% Cash Back`
        : `${bestCardMultiplier}x ${bestCard.pointType}`;
      const totalPts = basePts + bestCardMultiplier;
      const biltComparison = bestBiltCard
        ? ` (beats ${bestBiltCard.diningMultiplier}x Bilt Card on non-Rent Days)`
        : '';
      candidates.push({
        primaryPlatform: 'Bilt',
        headline: isCashBack
          ? `${basePts}x Bilt + ${bestCardMultiplier}% Cash Back (${bestDiningCardShort})`
          : `${totalPts}x combined (${bestDiningCardShort} + Bilt Dining)`,
        directive: `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${cardEarn} + ${basePts}x Bilt)`,
        effectiveValue: isCashBack
          ? `${basePts}x + ${bestCardMultiplier}% (~${rawVal}%)`
          : `${totalPts}x (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        details: [
          `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
          `Earns ${cardEarn} from linked ${bestDiningCardShort}${biltComparison}`,
        ],
      });
    }
  }

  // 5. Blackbird
  if (venue.blackbird?.available) {
    const fly = venue.blackbird.flyEarn;
    const rawVal = 12 + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: bestCard
        ? `Tap Blackbird puck at host/table, pay with ${bestDiningCardShort}`
        : 'Tap Blackbird puck at host/table to earn $FLY',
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
    if (!bestCard) {
      return {
        primaryPlatform: 'Direct Card',
        headline: 'Enable a card in your wallet to earn dining rewards',
        directive: 'No active cards in wallet — enable a card to calculate dining earn',
        effectiveValue: '0% back',
        rawPercentValue: 0,
        recommendedCard: bestDiningCard,
        details: [
          'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
          'Open My Card Wallet to enable at least one credit card',
        ],
      };
    }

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
