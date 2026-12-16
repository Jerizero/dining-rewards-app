import { Venue, OperatingHours, CardProfile, Recommendation, PointType, PointValuations } from '../types';

/**
 * Documented cents-per-point (CPP) valuations for each supported CardProfile.pointType.
 * Used to convert credit card dining multipliers into comparable percentage returns.
 */
export const POINT_TYPE_CENTS_PER_POINT: PointValuations = {
  'Amex MR': 2.0,
  'Bilt Points': 1.8,
  'Chase UR': 2.0,
  'CapOne Miles': 1.8,
  'Cash Back': 1.0,
};

export const DEFAULT_POINT_VALUATIONS: PointValuations = POINT_TYPE_CENTS_PER_POINT;

/**
 * Valuation of Blackbird $FLY in cents per token (100 $FLY = $1.00 = 1.0 cent/token).
 */
export const FLY_CENTS_PER_TOKEN = 1.0;

/**
 * Reference dining check size in USD used to convert flat $FLY check-in rewards into a percentage.
 */
export const REFERENCE_CHECK_DOLLARS = 100;

export const MIN_MULTIPLIER = 0.5;
export const MAX_MULTIPLIER = 20;
export const MIN_VALUATION_CPP = 0.5;
export const MAX_VALUATION_CPP = 5.0;

export function clampMultiplier(value: number, fallback = 3): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_MULTIPLIER, Math.max(MIN_MULTIPLIER, Math.round(value * 10) / 10));
}

export function clampValuation(value: number, fallback = 1.0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_VALUATION_CPP, Math.max(MIN_VALUATION_CPP, Math.round(value * 100) / 100));
}

export function getPointCpp(
  pointType: string,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS
): number {
  if (pointType in valuations) {
    return clampValuation(valuations[pointType as PointType], DEFAULT_POINT_VALUATIONS[pointType as PointType] ?? 1.0);
  }
  if (pointType === 'MR') return clampValuation(valuations['Amex MR'], DEFAULT_POINT_VALUATIONS['Amex MR']);
  if (pointType === 'Bilt') return clampValuation(valuations['Bilt Points'], DEFAULT_POINT_VALUATIONS['Bilt Points']);
  if (pointType === 'UR') return clampValuation(valuations['Chase UR'], DEFAULT_POINT_VALUATIONS['Chase UR']);
  if (pointType === 'CapOne') return clampValuation(valuations['CapOne Miles'], DEFAULT_POINT_VALUATIONS['CapOne Miles']);
  return 1.0;
}

export function getEffectiveCardMultiplier(card: CardProfile, isRentDay: boolean): number {
  const raw =
    isRentDay && card.rentDayMultiplier
      ? Math.max(card.diningMultiplier, card.rentDayMultiplier)
      : card.diningMultiplier;
  return clampMultiplier(raw);
}

export function getCardEffectivePercent(
  card: CardProfile,
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS
): number {
  return getEffectiveCardMultiplier(card, isRentDay) * getPointCpp(card.pointType, valuations);
}

function isAmexMrCard(card: CardProfile): boolean {
  const pt = card.pointType as string;
  return pt === 'Amex MR' || pt === 'MR';
}

function isBiltPointsCard(card: CardProfile): boolean {
  const pt = card.pointType as string;
  return pt === 'Bilt Points' || pt === 'Bilt';
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatPercent(value: number): string {
  const rounded = roundPercent(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function getCardShortName(card: CardProfile): string {
  if (card.id === 'bilt') return 'Bilt Card';
  if (card.id === 'amex-gold') return 'Amex Gold';
  if (card.id === 'csr') return 'Chase Sapphire';
  if (card.id === 'csp') return 'Sapphire Preferred';
  if (card.id === 'robinhood') return 'Robinhood Gold';
  return card.name;
}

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

export function calculateRankedStacks(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS
): Recommendation[] {
  const activeCards = cards.filter((c) => c.enabled !== false);
  const pool = activeCards.length > 0 ? activeCards : cards;

  const hasRentDayCard = pool.some((c) => Boolean(c.rentDayMultiplier));
  const effectiveRentDay = isRentDay && hasRentDayCard;

  let bestCard: CardProfile | undefined;
  let bestCardRawPct = -1;
  for (const card of pool) {
    const pct = getCardEffectivePercent(card, effectiveRentDay, valuations);
    if (pct > bestCardRawPct) {
      bestCardRawPct = pct;
      bestCard = card;
    }
  }

  let bestAmex: CardProfile | undefined;
  let bestAmexMult = -1;
  for (const card of pool) {
    if (isAmexMrCard(card)) {
      const mult = getEffectiveCardMultiplier(card, false);
      if (mult > bestAmexMult) {
        bestAmexMult = mult;
        bestAmex = card;
      }
    }
  }

  const bestCardMult = bestCard ? getEffectiveCardMultiplier(bestCard, effectiveRentDay) : 0;
  const isRentDayWinner = Boolean(
    effectiveRentDay &&
      bestCard?.rentDayMultiplier &&
      bestCard.rentDayMultiplier > bestCard.diningMultiplier
  );
  const bestDiningCard = bestCard?.name || 'Credit Card';
  const bestDiningCardShort = bestCard ? getCardShortName(bestCard) : 'Credit Card';
  const bestDiningCardPct = bestCard ? roundPercent(bestCardRawPct) : 0;
  const defaultCardPoints = !bestCard
    ? '0% back'
    : bestCard.pointType === 'Cash Back'
      ? `${bestCardMult}% Cash Back`
      : isRentDayWinner
        ? `${bestCardMult}x ${bestCard.pointType} (Rent Day 2x, 1k pt cap)`
        : `${bestCardMult}x ${bestCard.pointType}`;

  const biltCpp = getPointCpp('Bilt Points', valuations);
  const amexCpp = getPointCpp('Amex MR', valuations);
  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = roundPercent(biltDiningBonusPts * biltCpp);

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

  // 3. Resy Rewards (+4x MR with enrolled Amex MR card, stackable with Bilt Neighborhood Dining)
  if (venue.resyRewards?.available && bestAmex) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const totalMr = bestAmexMult + resyBonus;
    const rawVal = roundPercent(
      roundPercent(totalMr * amexCpp) + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0)
    );
    const biltClause = biltDiningBonusPts > 0 ? ` (+${biltDiningBonusPts}x Bilt if linked)` : '';
    const amexShort = getCardShortName(bestAmex);
    candidates.push({
      primaryPlatform: 'Resy Rewards',
      headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
      directive: `Book in Resy iOS Rewards tab, pay with enrolled ${amexShort}${biltClause}`,
      effectiveValue: `${totalMr}x MR (~${formatPercent(rawVal)}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestAmex.name,
      details: [
        `Enroll ${amexShort} in Resy Rewards and book via the Resy Rewards tab for +${resyBonus}x bonus MR on food & beverage`,
        `Stacks with standard ${bestAmexMult}x ${amexShort} dining = ${totalMr}x Membership Rewards`,
      ],
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked card!)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const usingBilt = Boolean(bestCard && isBiltPointsCard(bestCard));
    const totalPts = usingBilt ? basePts + bestCardMult : basePts;
    const rawVal = roundPercent(biltDiningBonusPct + bestDiningCardPct);
    const directive = usingBilt
      ? `Pay with ${bestDiningCardShort} (${isRentDayWinner ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
      : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${defaultCardPoints} + ${basePts}x Bilt)`;
    const headline = usingBilt
      ? isRentDayWinner
        ? `Rent Day Peak: ${totalPts}x Bilt Points`
        : `${totalPts}x Bilt Points (${bestDiningCardShort} + Bilt Dining)`
      : bestCard
        ? `${basePts}x Bilt + ${defaultCardPoints}`
        : `${basePts}x Bilt Dining`;
    const effectiveValue = usingBilt
      ? `${totalPts}x (~${formatPercent(rawVal)}%)`
      : `~${formatPercent(rawVal)}% back`;
    candidates.push({
      primaryPlatform: 'Bilt',
      headline,
      directive,
      effectiveValue,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
        usingBilt
          ? `Earns ${bestCardMult}x from ${bestDiningCardShort} (${isRentDayWinner ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestCardMult}x standard dining`})`
          : `Earns ${defaultCardPoints} from linked ${bestDiningCardShort}`,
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

export function calculateBestStack(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS
): Recommendation {
  const ranked = calculateRankedStacks(venue, cards, isRentDay, valuations);
  const winner: Recommendation = { ...ranked[0], details: [...ranked[0].details] };
  if (ranked.length > 1) {
    const runnersUp = ranked.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }
  return winner;
}
