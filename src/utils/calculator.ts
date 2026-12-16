import { Venue, OperatingHours, CardProfile, Recommendation } from '../types';

const NYC_TIME_ZONE = 'America/New_York';

const NYC_WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const nycDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: NYC_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function getNycDateParts(date: Date): {
  dayOfWeek: number;
  dayOfMonth: number;
  hour: number;
  minute: number;
} {
  let weekday = '';
  let dayOfMonth = 0;
  let hour = 0;
  let minute = 0;

  for (const part of nycDateTimeFormatter.formatToParts(date)) {
    if (part.type === 'weekday') {
      weekday = part.value;
    } else if (part.type === 'day') {
      dayOfMonth = Number(part.value);
    } else if (part.type === 'hour') {
      const parsedHour = Number(part.value);
      hour = parsedHour === 24 ? 0 : parsedHour;
    } else if (part.type === 'minute') {
      minute = Number(part.value);
    }
  }

  return {
    dayOfWeek: NYC_WEEKDAY_TO_INDEX[weekday] ?? 0,
    dayOfMonth,
    hour,
    minute,
  };
}

export function isNycRentDay(date: Date = new Date()): boolean {
  return getNycDateParts(date).dayOfMonth === 1;
}

export function isOpenNow(hours: OperatingHours[], date: Date = new Date()): boolean {
  if (!hours || hours.length === 0) return true;

  const { dayOfWeek, hour, minute } = getNycDateParts(date);
  const currentHourDecimal = hour + minute / 60;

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

export function getPlatformDisplayName(platform: string): string {
  if (platform === 'Bilt') return 'Bilt Dining';
  return platform;
}

/**
 * Documented cents-per-point (CPP) valuations for each supported CardProfile.pointType.
 * Used to convert credit card dining multipliers into comparable percentage returns.
 */
export const POINT_TYPE_CENTS_PER_POINT: Record<CardProfile['pointType'], number> = {
  'Amex MR': 2.0,
  'Chase UR': 2.0,
  'Bilt Points': 1.8,
  'CapOne Miles': 1.8,
  'Cash Back': 1.0,
};

/**
 * Legacy shorthand aliases retained for backwards compatibility with older callers/tests.
 */
const LEGACY_POINT_TYPE_ALIASES: Record<string, number> = {
  MR: POINT_TYPE_CENTS_PER_POINT['Amex MR'],
  UR: POINT_TYPE_CENTS_PER_POINT['Chase UR'],
  Bilt: POINT_TYPE_CENTS_PER_POINT['Bilt Points'],
  CapOne: POINT_TYPE_CENTS_PER_POINT['CapOne Miles'],
};

/**
 * Valuation of Blackbird $FLY in cents per token (100 $FLY = $1.00 = 1.0 cent/token).
 */
export const FLY_CENTS_PER_TOKEN = 1.0;

/**
 * Reference dining check size in USD used to convert flat $FLY check-in rewards into a percentage.
 */
export const REFERENCE_CHECK_DOLLARS = 100;

export interface ActiveDiningCardSummary {
  card: CardProfile;
  shortName: string;
  multiplier: number;
  percentValue: number;
  isRentDayBoosted: boolean;
}

export function getCardPointValuation(pointType: CardProfile['pointType'] | string): number {
  if (pointType in POINT_TYPE_CENTS_PER_POINT) {
    return POINT_TYPE_CENTS_PER_POINT[pointType as CardProfile['pointType']];
  }
  if (pointType in LEGACY_POINT_TYPE_ALIASES) {
    return LEGACY_POINT_TYPE_ALIASES[pointType];
  }
  return 1.0;
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatPercent(value: number): string {
  const rounded = roundPercent(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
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
  let bestPct = -1;

  for (const card of activeCards) {
    const multiplier = getCardDiningMultiplier(card, isRentDay);
    const pct = roundPercent(multiplier * getCardPointValuation(card.pointType));
    if (!best || pct > bestPct) {
      bestPct = pct;
      best = {
        card,
        shortName: getCardShortName(card),
        multiplier,
        percentValue: pct,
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

export function calculateRankedStacks(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean
): Recommendation[] {
  const activeCards = cards.filter((c) => c.enabled !== false);
  const pool = activeCards.length > 0 ? activeCards : cards;
  const bestActive = getBestActiveDiningCard(
    activeCards.length > 0 ? activeCards : cards.map((c) => ({ ...c, enabled: true })),
    isRentDay
  );
  const bestAmex = pool.find((c) => c.id === 'amex-gold');

  const bestCard = bestActive?.card;
  const useBiltCard = bestCard?.id === 'bilt';
  const isRentDayBoosted = Boolean(bestActive?.isRentDayBoosted);
  const bestDiningCard = bestCard?.name || 'No active card';
  const bestDiningCardShort = bestActive ? bestActive.shortName : 'your card';
  const bestDiningCardMult = bestActive ? bestActive.multiplier : 0;
  const bestDiningCardPct = bestActive ? bestActive.percentValue : 0;
  const defaultCardPoints = !bestCard
    ? '0% back'
    : bestCard.pointType === 'Cash Back'
      ? `${bestDiningCardMult}% Cash Back`
      : isRentDayBoosted
        ? `${bestDiningCardMult}x ${bestCard.pointType} (Rent Day 2x, 1k pt cap)`
        : `${bestDiningCardMult}x ${bestCard.pointType}`;

  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * POINT_TYPE_CENTS_PER_POINT['Bilt Points']);

  const candidates: Recommendation[] = [];

  // 1. inKind
  if (venue.inKind?.available) {
    const bonus = venue.inKind.bonusPercentage;
    const rawVal = roundPercent(bonus + bestDiningCardPct);
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${bonus}% upfront with inKind`,
      directive: `Pay in-app with inKind credit (${bonus}% bonus + card earn on credit purchase)`,
      effectiveValue: `~${formatPercent(rawVal)}% back`,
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
    const rawVal = roundPercent(reward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0));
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
      effectiveValue: `~${formatPercent(rawVal)}% back`,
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
      effectiveValue: `${totalMr}x MR (~${formatPercent(rawVal)}%)`,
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
    const isBiltPointsCard =
      bestCard?.pointType === 'Bilt Points' ||
      (bestCard?.pointType as string | undefined) === 'Bilt';
    const totalPts = isBiltPointsCard ? basePts + bestDiningCardMult : basePts;
    const rawVal = roundPercent(biltDiningBonusPct + bestDiningCardPct);
    const directive = !bestCard
      ? `Pay with a card linked in Bilt Wallet (${basePts}x Bilt)`
      : useBiltCard
        ? `Pay with Bilt Card (${isRentDayBoosted ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
        : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${defaultCardPoints} + ${basePts}x Bilt)`;
    const headline = isBiltPointsCard
      ? isRentDayBoosted && useBiltCard
        ? `Rent Day Peak: ${totalPts}x Bilt Points`
        : `${totalPts}x Bilt Points (${bestDiningCardShort} + Bilt Dining)`
      : bestCard
        ? `${basePts}x Bilt + ${defaultCardPoints}`
        : `${basePts}x Bilt Dining`;
    const effectiveValue = isBiltPointsCard
      ? `${totalPts}x (~${formatPercent(rawVal)}%)`
      : `~${formatPercent(rawVal)}% back`;
    const cardEarnDetail = !bestCard
      ? 'Enable a dining card in your wallet to calculate combined card earn'
      : useBiltCard
        ? `Earns ${bestDiningCardMult}x from Bilt Card (${isRentDayBoosted ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestDiningCardMult}x standard dining`})`
        : `Earns ${defaultCardPoints} from linked ${bestDiningCard}`;
    candidates.push({
      primaryPlatform: 'Bilt',
      headline,
      directive,
      effectiveValue,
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
    const flyPct = roundPercent((fly * FLY_CENTS_PER_TOKEN) / REFERENCE_CHECK_DOLLARS);
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = roundPercent(bestDiningCardPct + flyPct + (stackBilt ? biltDiningBonusPct : 0));
    const cardClause = stackBilt
      ? `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const details = [
      `Check in via Blackbird at table/counter to earn ${fly} $FLY (~${formatPercent(flyPct)}% on $${REFERENCE_CHECK_DOLLARS} check)`,
      `${defaultCardPoints} from ${bestDiningCardShort}`,
      venue.blackbird.perkTitle ? `Perk: ${venue.blackbird.perkTitle}` : 'Counts toward Blackbird status perks',
    ];
    if (stackBilt) {
      details.push(`+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${bestDiningCardShort} is linked in Bilt Wallet`);
    }
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: `Tap Blackbird puck at host/table, pay with ${cardClause}`,
      effectiveValue: `${fly} $FLY (~${formatPercent(rawVal)}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details,
    });
  }

  // If no platform, direct card
  if (candidates.length === 0) {
    return [
      {
        primaryPlatform: 'Direct Card',
        headline: 'Pay directly with highest multiplier card',
        directive: `Pay directly with ${bestDiningCardShort} (${defaultCardPoints})`,
        effectiveValue: `~${formatPercent(bestDiningCardPct)}% back`,
        rawPercentValue: bestDiningCardPct,
        recommendedCard: bestDiningCard,
        details: [
          'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
          `Use ${bestDiningCardShort} for ${defaultCardPoints}`,
        ],
      },
    ];
  }

  // Sort candidates by highest rawPercentValue descending
  candidates.sort((a, b) => b.rawPercentValue - a.rawPercentValue);
  return candidates;
}

export function selectScopedStack(
  rankedStacks: Recommendation[],
  platformFilter: string
): { stack: Recommendation; higherOverallStack?: Recommendation } {
  const overallBest = rankedStacks[0];
  if (platformFilter === 'all') return { stack: overallBest };
  const stack = rankedStacks.find((s) => s.primaryPlatform === platformFilter) ?? overallBest;
  const higherOverallStack =
    overallBest && overallBest.primaryPlatform !== stack.primaryPlatform && overallBest.rawPercentValue > stack.rawPercentValue
      ? overallBest
      : undefined;
  return { stack, higherOverallStack };
}

export function calculateBestStack(venue: Venue, cards: CardProfile[], isRentDay: boolean): Recommendation {
  const ranked = calculateRankedStacks(venue, cards, isRentDay);
  const winner: Recommendation = { ...ranked[0], details: [...ranked[0].details] };
  if (ranked.length > 1) {
    const runnersUp = ranked.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }
  return winner;
}
