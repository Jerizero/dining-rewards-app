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

function getPointValueCents(pointType: string): number {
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

function getCardShortName(card: CardProfile): string {
  if (card.id === 'bilt') return 'Bilt Card';
  if (card.id === 'amex-gold') return 'Amex Gold';
  if (card.id === 'csr') return 'Chase Sapphire';
  if (card.id === 'robinhood') return 'Robinhood Gold';
  return card.name;
}

export function calculateBestStack(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean
): Recommendation {
  const activeCards = cards.filter((c) => c.enabled !== false);
  const pool = activeCards.length > 0 ? activeCards : cards;

  const bestAmex = pool.find((c) => c.id === 'amex-gold');
  const amexMult = bestAmex?.diningMultiplier || 4;

  // Evaluate each card in the active pool using Rent Day multiplier when applicable
  let bestCard: CardProfile | undefined;
  let bestCardMultiplier = 0;
  let bestDiningCardPct = 0;

  for (const card of pool) {
    const multiplier = isRentDay && card.rentDayMultiplier ? card.rentDayMultiplier : card.diningMultiplier;
    const pct = roundPercent(multiplier * getPointValueCents(card.pointType));
    if (!bestCard || pct > bestDiningCardPct) {
      bestCard = card;
      bestCardMultiplier = multiplier;
      bestDiningCardPct = pct;
    }
  }

  const useBiltCard = bestCard?.id === 'bilt';
  const isRentDayBoosted = Boolean(
    isRentDay &&
      bestCard?.rentDayMultiplier &&
      bestCard.rentDayMultiplier > bestCard.diningMultiplier
  );
  const bestDiningCard = bestCard?.name || 'Credit Card';
  const bestDiningCardShort = bestCard ? getCardShortName(bestCard) : 'Credit Card';
  const defaultCardPoints = !bestCard
    ? '0% back'
    : bestCard.pointType === 'Cash Back'
      ? `${bestCardMultiplier}% Cash Back`
      : useBiltCard && isRentDayBoosted
        ? `${bestCardMultiplier}x ${bestCard.pointType} (Rent Day 2x, 1k pt cap)`
        : `${bestCardMultiplier}x ${bestCard.pointType}`;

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
    const baseReward = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const maxReward = venue.seated.maxRewardPercentage;
    const hasRange = maxReward !== undefined && maxReward > baseReward;
    const rateDisplay = hasRange ? `${baseReward}% to ${maxReward}%` : `${baseReward}%`;
    const stackBilt = biltDiningBonusPts > 0;
    const biltIsProxy = venue.bilt?.verified === false;
    const rawVal = roundPercent(baseReward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0));
    const cardClause = stackBilt
      ? biltIsProxy
        ? `${bestDiningCardShort} (confirm Bilt in app)`
        : `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const bookingRequired = Boolean(venue.seated.bookingRequired);
    const directive = bookingRequired
      ? `Book through Seated, pay with ${cardClause}`
      : `Activate in Seated monthly, pay with ${cardClause}`;
    const details = [
      `${rateDisplay} back via Seated in brand gift cards — ${bookingRequired ? 'book through Seated' : 'activate restaurant monthly in Seated'} with a linked card (no receipt upload)`,
      `${defaultCardPoints} from ${bestDiningCardShort}`,
    ];
    if (stackBilt) {
      details.push(
        biltIsProxy
          ? `~+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
          : `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${bestDiningCardShort} is linked in Bilt Wallet`
      );
    }
    candidates.push({
      primaryPlatform: 'Seated',
      headline: `Get ${rateDisplay} back via Seated`,
      directive,
      effectiveValue: `~${formatPercent(rawVal)}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details,
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex Gold = 8x total, stackable with Bilt Neighborhood Dining)
  if (venue.resyRewards?.available) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const totalMr = (bestAmex ? amexMult : 4) + resyBonus;
    const rawVal = Math.round(totalMr * POINT_TYPE_CENTS_PER_POINT['Amex MR']) + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    const biltClause = biltDiningBonusPts > 0 ? ` (+${biltDiningBonusPts}x Bilt if linked)` : '';
    candidates.push({
      primaryPlatform: 'Resy Rewards',
      headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
      directive: `Book in Resy iOS Rewards tab, pay with enrolled Amex Gold${biltClause}`,
      effectiveValue: `${totalMr}x MR (~${formatPercent(rawVal)}%)`,
      rawPercentValue: rawVal,
      recommendedCard: 'American Express Gold',
      details: [
        `Enroll Amex Gold in Resy Rewards and book via the Resy Rewards tab for +${resyBonus}x bonus MR on food & beverage`,
        `Stacks with standard 4x Amex Gold dining = ${totalMr}x Membership Rewards`,
      ],
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked card — Amex Gold 4x + Bilt bonus beats Bilt Card 3x on non-Rent Days!)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const isProxy = venue.bilt.verified === false;
    const isBiltPointsCard =
      bestCard?.pointType === 'Bilt Points' ||
      (bestCard?.pointType as string | undefined) === 'Bilt';
    const totalPts = isBiltPointsCard ? basePts + bestCardMultiplier : basePts;
    const rawVal = roundPercent(biltDiningBonusPct + bestDiningCardPct);
    const proxyPrefix = isProxy ? '~' : '';
    const proxySuffix = isProxy ? ' (confirm Bilt in app)' : '';
    const unverifiedTag = isProxy ? ' (unverified)' : '';
    const directive = useBiltCard
      ? `Pay with Bilt Card (${isRentDay ? 'Rent Day 2x, 1k bonus pt cap' : `${proxyPrefix}${totalPts}x total Bilt pts`})${proxySuffix}`
      : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${defaultCardPoints} + ${proxyPrefix}${basePts}x Bilt)${proxySuffix}`;
    const headline = isBiltPointsCard
      ? isRentDay && useBiltCard
        ? `Rent Day Peak: ${proxyPrefix}${totalPts}x Bilt Points${unverifiedTag}`
        : `${proxyPrefix}${totalPts}x Bilt Points (${bestDiningCardShort} + Bilt Dining${isProxy ? ', unverified' : ''})`
      : bestCard
        ? `${proxyPrefix}${basePts}x Bilt + ${defaultCardPoints}${unverifiedTag}`
        : `${proxyPrefix}${basePts}x Bilt Dining${unverifiedTag}`;
    const effectiveValue = isBiltPointsCard
      ? `${proxyPrefix}${totalPts}x (~${formatPercent(rawVal)}%)`
      : `~${formatPercent(rawVal)}% back`;
    candidates.push({
      primaryPlatform: 'Bilt',
      headline,
      directive,
      effectiveValue,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        isProxy
          ? `~+${basePts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
          : `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
        useBiltCard
          ? `Earns ${bestCardMultiplier}x from Bilt Card (${isRentDay ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : '3x standard dining'})`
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
    return {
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
