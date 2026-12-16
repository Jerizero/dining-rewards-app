import { Venue, OperatingHours, CardProfile, Recommendation, RecommendationWarning, ProgramConflict } from '../types';
import { CATALOG_AS_OF } from '../data/venues';
import { offerFreshnessState, venueFreshnessState, venueRewardTermsLine } from './freshness';
import { validateHttpUrl } from './nextActions';

export interface CalculateOptions {
  asOf?: string | Date;
  now?: Date;
}

export const RENT_DAY_CAP_WARNING: RecommendationWarning = {
  code: 'rent-day-cap',
  label: '1,000 pt cap ($333 max)',
  detail:
    'Bilt Rent Day 2x caps at 1,000 bonus pts ($333.33 spend). Bonus earn drops after $333.33 and Amex Gold wins above $692.31.',
};

/** Deterministic exclusivity map for overlapping dining reward programs. */
export const PROGRAM_EXCLUSIVITY: ReadonlyArray<ProgramConflict> = [
  {
    code: 'inkind-vs-card-linked',
    programs: ['inKind', 'Bilt'],
    label: 'Conflict: inKind forfeits Bilt',
    detail: 'Paying in-app with inKind settles via app credit and forfeits card-linked Bilt rewards.',
  },
  {
    code: 'inkind-vs-card-linked',
    programs: ['inKind', 'Seated'],
    label: 'Conflict: inKind forfeits Seated',
    detail: 'Paying in-app with inKind settles via app credit and forfeits Seated card/receipt rewards.',
  },
  {
    code: 'seated-booking-vs-third-party',
    programs: ['Seated', 'Book'],
    label: 'Conflict: Seated requires in-app booking',
    detail: 'Seated requires booking through the Seated app; booking via a third-party link forfeits Seated rewards.',
  },
];

export function detectVenueConflicts(venue: Venue, options?: CalculateOptions): ProgramConflict[] {
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const active = (offer?: { available?: boolean; verifiedAt?: string; expiresAt?: string }) =>
    Boolean(offer?.available) && offerFreshnessState(offer, asOf, now) !== 'hidden';
  const hasInKind = active(venue.inKind);
  const hasBilt = active(venue.bilt);
  const hasSeated = active(venue.seated);
  const hasSeatedBookingConflict =
    hasSeated && Boolean(venue.seated?.bookingRequired) && Boolean(validateHttpUrl(venue.bookingUrl));

  return PROGRAM_EXCLUSIVITY.filter(({ programs: [a, b] }) =>
    (a === 'inKind' && b === 'Bilt' && hasInKind && hasBilt) ||
    (a === 'inKind' && b === 'Seated' && hasInKind && hasSeated) ||
    (a === 'Seated' && b === 'Book' && hasSeatedBookingConflict)
  ).map((rule) => ({ ...rule, programs: [...rule.programs] as [string, string] }));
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

export function calculateRankedStacks(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean,
  options?: CalculateOptions
): Recommendation[] {
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const freshness = venueFreshnessState(venue, asOf, now);
  const activeCards = cards.filter((c) => c.enabled !== false);
  const pool = activeCards.length > 0 ? activeCards : cards;

  const bestAmex = pool.find((c) => c.id === 'amex-gold');
  const bestBiltCard = pool.find((c) => c.id === 'bilt');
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

  if (freshness === 'hidden') {
    const termsLine = venueRewardTermsLine(venue, asOf, now);
    return [
      {
        primaryPlatform: 'Direct Card',
        headline: 'Reward terms too stale to show',
        directive: termsLine,
        effectiveValue: 'Re-verify',
        rawPercentValue: 0,
        recommendedCard: bestDiningCard,
        details: [termsLine],
        warnings: [
          {
            code: 'stale-terms',
            label: 'Terms stale — re-verify',
            detail: termsLine,
          },
        ],
        conflicts: [],
        freshness: 'hidden',
      },
    ];
  }

  const inKindActive =
    Boolean(venue.inKind?.available) &&
    offerFreshnessState(venue.inKind, asOf, now) !== 'hidden';
  const seatedActive =
    Boolean(venue.seated?.available) &&
    offerFreshnessState(venue.seated, asOf, now) !== 'hidden';
  const biltActive =
    Boolean(venue.bilt?.available) &&
    offerFreshnessState(venue.bilt, asOf, now) !== 'hidden';
  const resyActive =
    Boolean(venue.resyRewards?.available) &&
    offerFreshnessState(venue.resyRewards, asOf, now) !== 'hidden';
  const blackbirdActive =
    Boolean(venue.blackbird?.available) &&
    offerFreshnessState(venue.blackbird, asOf, now) !== 'hidden';

  const biltDiningBonusPts = biltActive && venue.bilt ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * POINT_TYPE_CENTS_PER_POINT['Bilt Points']);

  const warnings: RecommendationWarning[] = [];
  if (isRentDay && bestBiltCard) {
    warnings.push(RENT_DAY_CAP_WARNING);
  }
  const activeOfferCaps: Array<{ program: string; capNote?: string }> = [
    { program: 'inKind', capNote: inKindActive ? venue.inKind?.capNote : undefined },
    { program: 'Seated', capNote: seatedActive ? venue.seated?.capNote : undefined },
    { program: 'Bilt', capNote: biltActive ? venue.bilt?.capNote : undefined },
    { program: 'Resy Rewards', capNote: resyActive ? venue.resyRewards?.capNote : undefined },
    { program: 'Blackbird', capNote: blackbirdActive ? venue.blackbird?.capNote : undefined },
  ];
  for (const { program, capNote } of activeOfferCaps) {
    if (capNote?.trim()) {
      warnings.push({
        code: 'offer-cap',
        label: capNote.trim(),
        detail: `${program}: ${capNote.trim()}`,
      });
    }
  }

  const conflicts = detectVenueConflicts(venue, { asOf, now });
  const candidates: Recommendation[] = [];

  // 1. inKind
  if (inKindActive && venue.inKind) {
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
      warnings,
      conflicts,
      freshness,
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining when linked!)
  if (seatedActive && venue.seated) {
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
      warnings,
      conflicts,
      freshness,
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex Gold = 8x total, stackable with Bilt Neighborhood Dining)
  if (resyActive && venue.resyRewards) {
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
      warnings,
      conflicts,
      freshness,
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked card — Amex Gold 4x + Bilt bonus beats Bilt Card 3x on non-Rent Days!)
  if (biltActive && venue.bilt) {
    const basePts = venue.bilt.baseMultiplier;
    const isBiltPointsCard =
      bestCard?.pointType === 'Bilt Points' ||
      (bestCard?.pointType as string | undefined) === 'Bilt';
    const totalPts = isBiltPointsCard ? basePts + bestCardMultiplier : basePts;
    const rawVal = roundPercent(biltDiningBonusPct + bestDiningCardPct);
    const directive = useBiltCard
      ? `Pay with Bilt Card (${isRentDay ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
      : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${defaultCardPoints} + ${basePts}x Bilt)`;
    const headline = isBiltPointsCard
      ? isRentDay && useBiltCard
        ? `Rent Day Peak: ${totalPts}x Bilt Points`
        : `${totalPts}x Bilt Points (${bestDiningCardShort} + Bilt Dining)`
      : bestCard
        ? `${basePts}x Bilt + ${defaultCardPoints}`
        : `${basePts}x Bilt Dining`;
    const effectiveValue = isBiltPointsCard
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
        useBiltCard
          ? `Earns ${bestCardMultiplier}x from Bilt Card (${isRentDay ? 'Double Points on Rent Day, capped at 1,000 bonus pts / $333.33 spend; Amex Gold wins above $692.31' : '3x standard dining'})`
          : `Earns ${defaultCardPoints} from linked ${bestDiningCardShort}`,
      ],
      warnings,
      conflicts,
      freshness,
    });
  }

  // 5. Blackbird
  if (blackbirdActive && venue.blackbird) {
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
      warnings,
      conflicts,
      freshness,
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
        warnings,
        conflicts,
        freshness,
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
  options?: CalculateOptions
): Recommendation {
  const ranked = calculateRankedStacks(venue, cards, isRentDay, options);
  const winner: Recommendation = { ...ranked[0], details: [...ranked[0].details] };
  if (ranked.length > 1) {
    const runnersUp = ranked.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }
  return winner;
}
