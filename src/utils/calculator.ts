import { Venue, OperatingHours, CardProfile, Recommendation, RecommendationWarning, ProgramConflict, PointType, PointValuations, StackComponent, StackBreakdownLayer, BiltReward } from '../types';
import { CATALOG_AS_OF } from '../data/venues';
import { isBiltRentDayDoubleActive, ruleClock } from '../data/programRules';
import { freshnessState, offerFreshnessState, venueRewardTermsLine, type Freshness } from './freshness';

export interface WalletContext {
  activeCards: CardProfile[];
  effectiveRentDay: boolean;
  bestCard: CardProfile | undefined;
  bestCardMult: number;
  isRentDayWinner: boolean;
  bestDiningCard: string;
  bestDiningCardShort: string;
  bestDiningCardPct: number;
  bestDiningCardExactPct: number;
  defaultCardPoints: string;
  bestCardComponent: StackComponent | null;
  bestCardIsBilt: boolean;
  bestAmex: CardProfile | undefined;
  bestAmexMult: number;
  bestAmexShort: string;
  biltCpp: number;
  amexCpp: number;
  checkDollars: number;
  cardSpendDollars: number;
  rentDayCapWarning: RecommendationWarning | null;
}

export interface CalculateOptions {
  asOf?: string | Date;
  now?: Date;
  checkDollars?: number;
  valuations?: PointValuations;
  inKindCreditDiscountPct?: number;
  walletContext?: WalletContext;
  includeUnverifiedBilt?: boolean;
  taxRate?: number;
  tipPercent?: number;
}

export function isVerifiedBilt(bilt?: BiltReward): boolean {
  return bilt?.available === true && bilt.verified === true;
}

const UNVERIFIED_BILT_PROXY_WARNING: RecommendationWarning = {
  code: 'unverified-proxy',
  label: 'Unverified Bilt proxy',
  detail:
    'Bilt points are estimated from Rewards Network proxy data. Confirm enrollment in the Bilt app before dining.',
};
/** Deterministic exclusivity map for overlapping dining reward programs. */
const PROGRAM_EXCLUSIVITY: ReadonlyArray<ProgramConflict> = [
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
    detail: 'Paying in-app with inKind settles via app credit and forfeits Seated card-linked rewards.',
  },
  {
    code: 'inkind-vs-card-linked',
    programs: ['inKind', 'Resy Rewards'],
    label: 'Conflict: inKind forfeits Resy Rewards',
    detail: 'Paying in-app with inKind settles via app credit and forfeits card-linked Resy Rewards.',
  },
  {
    code: 'seated-booking-vs-third-party',
    programs: ['Seated', 'Book'],
    label: 'Conflict: Seated requires in-app booking',
    detail: 'Seated requires booking through the Seated app; booking via a third-party link forfeits Seated rewards.',
  },
];

function buildVenueConflicts(
  venue: Venue,
  hasInKind: boolean,
  hasBilt: boolean,
  hasSeated: boolean,
  hasResy: boolean
): ProgramConflict[] {
  if (!hasInKind && !hasSeated) return [];
  const hasSeatedBookingConflict = hasSeated && venue.seated?.bookingRequired === true;

  return PROGRAM_EXCLUSIVITY.filter(({ programs: [a, b] }) =>
    (a === 'inKind' && b === 'Bilt' && hasInKind && hasBilt) ||
    (a === 'inKind' && b === 'Seated' && hasInKind && hasSeated) ||
    (a === 'inKind' && b === 'Resy Rewards' && hasInKind && hasResy) ||
    (a === 'Seated' && b === 'Book' && hasSeatedBookingConflict)
  ).map((rule) => ({ ...rule, programs: [...rule.programs] as [string, string] }));
}

/**
 * Returns true only when a venue's Bilt Neighborhood Dining offer is explicitly verified.
 * Fails closed for missing (`undefined`) or `false` flags so unverified/proxy listings
 * always render consistent app-confirmation cues across stack copy, badges, and actions.
 */
export function isBiltOfferVerified(bilt?: Pick<BiltReward, 'verified'> | null): boolean {
  return bilt?.verified === true;
}

export function detectVenueConflicts(venue: Venue, options?: CalculateOptions): ProgramConflict[] {
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const active = (offer?: { available?: boolean; verifiedAt?: string; expiresAt?: string }) =>
    Boolean(offer?.available) && offerFreshnessState(offer, asOf, now) !== 'hidden';
  return buildVenueConflicts(
    venue,
    active(venue.inKind),
    active(venue.bilt),
    active(venue.seated),
    active(venue.resyRewards)
  );
}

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

/**
 * Combined NYC sales and use tax rate (4% NYS + 0.375% MCTD + 4.5% NYC local; NYS TSB-M-10(1)S).
 */
export const NYC_SALES_TAX_RATE = 0.08875;

/**
 * Default pre-tax tip assumption (20%) used to normalize F&B-only rewards onto total out-of-pocket spend.
 */
export const DEFAULT_TIP_PERCENT = 20;
export const MIN_TIP_PERCENT = 0;
export const MAX_TIP_PERCENT = 50;

export const MIN_MULTIPLIER = 0.5;
export const MAX_MULTIPLIER = 20;
export const MIN_VALUATION_CPP = 0.5;
export const MAX_VALUATION_CPP = 5.0;
export const DEFAULT_INKIND_CREDIT_DISCOUNT_PCT = 0;
export const MIN_INKIND_CREDIT_DISCOUNT_PCT = 0;
export const MAX_INKIND_CREDIT_DISCOUNT_PCT = 35;

export function clampTipPercent(value: number, fallback = DEFAULT_TIP_PERCENT): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_TIP_PERCENT, Math.max(MIN_TIP_PERCENT, Math.round(value * 10) / 10));
}

export function clampMultiplier(value: number, fallback = 3): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_MULTIPLIER, Math.max(MIN_MULTIPLIER, Math.round(value * 10) / 10));
}

export function clampValuation(value: number, fallback = 1.0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_VALUATION_CPP, Math.max(MIN_VALUATION_CPP, Math.round(value * 100) / 100));
}

export function clampInKindDiscount(
  value: number,
  fallback = DEFAULT_INKIND_CREDIT_DISCOUNT_PCT
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(
    MAX_INKIND_CREDIT_DISCOUNT_PCT,
    Math.max(MIN_INKIND_CREDIT_DISCOUNT_PCT, Math.round(value * 10) / 10)
  );
}

export function getPointCpp(
  pointType: string,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS
): number {
  if (pointType === 'Cash Back') return 1.0;
  if (pointType in valuations) {
    return clampValuation(valuations[pointType as PointType], DEFAULT_POINT_VALUATIONS[pointType as PointType] ?? 1.0);
  }
  return 1.0;
}

export function getEffectiveCardMultiplier(card: CardProfile, isRentDay: boolean, at?: Date): number {
  const raw =
    isRentDay && card.rentDayMultiplier && isBiltRentDayDoubleActive(at)
      ? Math.max(card.diningMultiplier, card.rentDayMultiplier)
      : card.diningMultiplier;
  return clampMultiplier(raw);
}

function isPointValuations(value: PointValuations | CalculateOptions | undefined): value is PointValuations {
  return Boolean(value && typeof value === 'object' && 'Amex MR' in value);
}

function resolveCalculateArgs(
  valuationsOrOptions?: PointValuations | CalculateOptions,
  maybeOptions?: CalculateOptions
): { valuations: PointValuations; options?: CalculateOptions } {
  if (isPointValuations(valuationsOrOptions)) {
    return { valuations: valuationsOrOptions, options: maybeOptions };
  }
  const options = valuationsOrOptions ?? maybeOptions;
  return {
    valuations: options?.valuations ?? DEFAULT_POINT_VALUATIONS,
    options,
  };
}

export function isAmexMrCard(card: CardProfile): boolean {
  return card.pointType === 'Amex MR';
}

export function isBiltPointsCard(card: CardProfile): boolean {
  return card.pointType === 'Bilt Points';
}

export function isRentDayBoosted(card: CardProfile | undefined, isRentDay: boolean, at?: Date): boolean {
  return Boolean(
    isRentDay &&
      isBiltRentDayDoubleActive(at) &&
      card?.rentDayMultiplier &&
      card.rentDayMultiplier > card.diningMultiplier
  );
}

export function pickBestAmexMrCard(
  cards: CardProfile[]
): { card: CardProfile; multiplier: number } | null {
  let best: { card: CardProfile; multiplier: number } | null = null;
  for (const card of cards) {
    if (card.enabled === false || !isAmexMrCard(card)) continue;
    const multiplier = getEffectiveCardMultiplier(card, false);
    if (!best || multiplier > best.multiplier) {
      best = { card, multiplier };
    }
  }
  return best;
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatPercent(value: number): string {
  const rounded = roundPercent(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatCpp(cpp: number): string {
  return Number.isInteger(Math.round(cpp * 100) / 10) ? cpp.toFixed(1) : cpp.toFixed(2);
}

function buildCardLayer(
  card: CardProfile,
  mult: number,
  pct: number,
  isRentDayBoosted: boolean,
  valuations: PointValuations
): StackBreakdownLayer {
  const formula =
    card.pointType === 'Cash Back'
      ? `${mult}% Cash Back`
      : `${mult}x ${card.pointType} @ ${formatCpp(getPointCpp(card.pointType, valuations))}¢${isRentDayBoosted ? ' (Rent Day)' : ''}`;
  return {
    label: getCardShortName(card),
    formula,
    percentValue: pct,
    kind: 'card',
  };
}

export function formatStackEquation(stack: Recommendation): string {
  const layers = stack.breakdown ?? [];
  if (layers.length === 0) return '';
  return `${layers.map((l) => `${formatPercent(l.percentValue)}% ${l.label}`).join(' + ')} = ~${formatPercent(stack.rawPercentValue)}%`;
}

export function formatMarginLabel(stack: Recommendation, isLeader = true): string | null {
  if (stack.marginVsNextPct === undefined) return null;
  if (isLeader && stack.runnerUpPlatform && stack.marginVsNextPct >= 0) {
    const opp = getPlatformDisplayName(stack.runnerUpPlatform);
    return stack.isExactTie ? `Tied with ${opp} (0pp)` : `+${formatPercent(stack.marginVsNextPct)}pp vs ${opp}`;
  }
  return stack.isExactTie ? 'Tied with #1 (0pp)' : `${formatPercent(stack.marginVsNextPct)}pp vs #1`;
}

export function getCardShortName(card: CardProfile): string {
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

interface NycDateParts {
  readonly dayOfWeek: number;
  readonly dayOfMonth: number;
  readonly hour: number;
  readonly minute: number;
}

let cachedNycDateTimestamp = Number.NaN;
let cachedNycDateParts: NycDateParts | null = null;

function getNycDateParts(date: Date): NycDateParts {
  const ms = date.getTime();
  if (Number.isFinite(ms) && cachedNycDateParts !== null && ms === cachedNycDateTimestamp) {
    return cachedNycDateParts;
  }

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

  const parts: NycDateParts = Object.freeze({
    dayOfWeek: NYC_WEEKDAY_TO_INDEX[weekday] ?? 0,
    dayOfMonth,
    hour,
    minute,
  });

  if (Number.isFinite(ms)) {
    cachedNycDateTimestamp = ms;
    cachedNycDateParts = parts;
  }

  return parts;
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

const PLACEHOLDER_OPEN_HOURS = new Set([11, 11.5, 12]);
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_NAMES: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};
const TEMPLATE_ECHO_RE = /\boffering signature .+ fare\.\s*Rated\s+\d/i;

export function hasEstimatedHours(venue: Pick<Venue, 'hours' | 'hoursEstimated'>): boolean {
  if (typeof venue.hoursEstimated === 'boolean') return venue.hoursEstimated;
  if (!venue.hours || venue.hours.length !== 1) return false;
  const schedule = venue.hours[0];
  return (
    Array.isArray(schedule.days) &&
    new Set(schedule.days).size === 7 &&
    PLACEHOLDER_OPEN_HOURS.has(schedule.openHour) &&
    schedule.closeHour === 23
  );
}

function formatDayRanges(days: number[]): string {
  const present = new Set(days);
  const ordered = DAY_ORDER.filter((d) => present.has(d));
  if (ordered.length === 0) return '';
  if (ordered.length === 7) return 'Daily';

  const ranges: string[] = [];
  let start = 0;
  while (start < ordered.length) {
    let end = start;
    while (
      end + 1 < ordered.length &&
      DAY_ORDER.indexOf(ordered[end + 1]) === DAY_ORDER.indexOf(ordered[end]) + 1
    ) {
      end += 1;
    }
    ranges.push(
      start === end
        ? DAY_NAMES[ordered[start]]
        : `${DAY_NAMES[ordered[start]]}–${DAY_NAMES[ordered[end]]}`
    );
    start = end + 1;
  }
  return ranges.join(', ');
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

export function formatSchedule(hours: OperatingHours[]): string {
  if (!hours || hours.length === 0) return 'Hours variable';
  return hours
    .map((schedule) => {
      const timeRange = formatHours([schedule]);
      const dayLabel = formatDayRanges(schedule.days || []);
      return !dayLabel || (dayLabel === 'Daily' && hours.length === 1) ? timeRange : `${dayLabel} ${timeRange}`;
    })
    .join(' · ');
}

export function isTemplateEcho(description?: string): boolean {
  return TEMPLATE_ECHO_RE.test(description || '');
}

export function sanitizeVenueDescription(description?: string): string {
  let text = (description || '').trim();
  if (!text || isTemplateEcho(text)) return '';

  // Strip unmatched leading double or curly opening quotes
  if (text.startsWith('"') && (text.match(/"/g)?.length ?? 0) % 2 === 1) {
    text = text.slice(1).trimStart();
  }
  if (text.startsWith('“') && (text.match(/“/g)?.length ?? 0) > (text.match(/”/g)?.length ?? 0)) {
    text = text.slice(1).trimStart();
  }

  // Collapse four or more trailing dots (e.g. "Kitchen....") to a single period
  if (/\.{4,}$/.test(text)) {
    text = text.replace(/\.{4,}$/, '.');
  } else if (text.endsWith('...')) {
    const body = text.slice(0, -3);
    const trimmedBody = body.trimEnd();
    if (/[.!?]["”']?$/.test(trimmedBody)) {
      text = trimmedBody;
    } else if (body.length >= 145) {
      // Hard 150-char slice: drop trailing partial word if slice did not end on whitespace
      let clean = /\S$/.test(body) && /\s/.test(body) ? body.replace(/\s+\S+$/, '') : body;
      clean = clean.replace(/[\s,;:–—\-("“']+$/, '');
      text = /[.!?]["”']?$/.test(clean) ? clean : `${clean}...`;
    } else {
      text = `${trimmedBody}...`;
    }
  }

  // Strip any remaining unmatched leading quote exposed after truncation cleanup
  if (text.startsWith('"') && (text.match(/"/g)?.length ?? 0) % 2 === 1) {
    text = text.slice(1).trimStart();
  }
  if (text.startsWith('“') && (text.match(/“/g)?.length ?? 0) > (text.match(/”/g)?.length ?? 0)) {
    text = text.slice(1).trimStart();
  }
  return text;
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

export const BILT_RENT_DAY_BONUS_CAP_POINTS = 1000;

export function normalizeCheckDollars(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(value, 100000)
    : REFERENCE_CHECK_DOLLARS;
}

const roundDollars = (value: number) => Math.round(value * 100) / 100;
export const formatDollars = (value: number) => `$${roundDollars(value).toFixed(2)}`;
export const formatCheckAmount = (value: number) => {
  const rounded = roundDollars(value);
  return `$${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)}`;
};
export function formatRewardBadge(stack: Recommendation): string {
  if (stack.estimatedDollars === undefined) return stack.effectiveValue;
  if (stack.estimatedDollars === 0) return `$0.00 (${stack.effectiveValue})`;
  const dollars = `~${formatDollars(stack.estimatedDollars)}`;
  return stack.effectiveValue.endsWith(' back')
    ? `${dollars} (${stack.effectiveValue})`
    : `${dollars} · ${stack.effectiveValue}`;
}
export interface RentDayCrossoverInfo {
  winnerShortName: string;
  totalBillDollars: number;
  checkDollars: number;
}

export function getRentDayCrossoverInfo(
  winningCard: CardProfile | undefined,
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  taxRate: number = NYC_SALES_TAX_RATE,
  tipPercent: number = DEFAULT_TIP_PERCENT,
  at?: Date
): RentDayCrossoverInfo | null {
  if (!winningCard || isBiltPointsCard(winningCard) || !isRentDay) return null;
  const activeCards = cards.filter((c) => c.enabled !== false);
  const boostedBiltCards = activeCards.filter(
    (c) =>
      isBiltPointsCard(c) &&
      isRentDayBoosted(c, isRentDay, at) &&
      c.rentDayMultiplier !== undefined &&
      clampMultiplier(c.rentDayMultiplier) > clampMultiplier(c.diningMultiplier)
  );
  if (boostedBiltCards.length === 0) return null;

  const winnerPct =
    clampMultiplier(winningCard.diningMultiplier) *
    getPointCpp(winningCard.pointType, valuations);
  const resolvedTaxRate =
    Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : NYC_SALES_TAX_RATE;
  const resolvedTipPercent = clampTipPercent(tipPercent);
  const billMultiplier = 1 + resolvedTaxRate + resolvedTipPercent / 100;

  let highestCrossoverTotalBill = 0;
  for (const biltCard of boostedBiltCards) {
    const biltCpp = getPointCpp(biltCard.pointType, valuations);
    const biltBoostedPct = clampMultiplier(biltCard.rentDayMultiplier!) * biltCpp;
    if (winnerPct >= biltBoostedPct - FLOAT_TIE_EPSILON) {
      continue;
    }
    const biltBasePct = clampMultiplier(biltCard.diningMultiplier) * biltCpp;
    if (winnerPct <= biltBasePct + FLOAT_TIE_EPSILON) {
      return null;
    }
    const crossoverTotalBill =
      (BILT_RENT_DAY_BONUS_CAP_POINTS * biltCpp) / (winnerPct - biltBasePct);
    if (crossoverTotalBill > highestCrossoverTotalBill) {
      highestCrossoverTotalBill = crossoverTotalBill;
    }
  }
  if (highestCrossoverTotalBill <= 0) return null;

  return {
    winnerShortName: getCardShortName(winningCard),
    totalBillDollars: highestCrossoverTotalBill,
    checkDollars: Math.floor(highestCrossoverTotalBill / billMultiplier),
  };
}

function formatDollarAmount(amount: number): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function buildRentDayCapWarning(
  biltCard: CardProfile,
  pool: CardProfile[],
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  at?: Date
): RecommendationWarning {
  const biltCpp = getPointCpp(biltCard.pointType, valuations);
  const biltBaseMult = getEffectiveCardMultiplier(biltCard, false, at);
  const biltRentDayMult = getEffectiveCardMultiplier(biltCard, true, at);
  const biltBaseRate = biltBaseMult * biltCpp;
  const bonusMultiplierDiff = biltRentDayMult - biltBaseMult;
  const capSpend = bonusMultiplierDiff > 0 ? BILT_RENT_DAY_BONUS_CAP_POINTS / bonusMultiplierDiff : 0;
  const capSpendText = `$${formatDollarAmount(capSpend)}`;
  const maxLabelDollars = Math.floor(capSpend).toLocaleString('en-US');

  let runnerUp: CardProfile | undefined;
  let runnerUpRate = biltBaseRate;
  for (const card of pool) {
    if (card.id === biltCard.id) continue;
    const rate = getEffectiveCardMultiplier(card, false, at) * getPointCpp(card.pointType, valuations);
    if (rate > runnerUpRate + 1e-9) {
      runnerUp = card;
      runnerUpRate = rate;
    }
  }

  const crossoverClause = runnerUp
    ? ` and ${getCardShortName(runnerUp)} wins above $${formatDollarAmount((BILT_RENT_DAY_BONUS_CAP_POINTS * biltCpp) / (runnerUpRate - biltBaseRate))}`
    : '';

  return {
    code: 'rent-day-cap',
    label: `1,000 pt cap ($${maxLabelDollars} max)`,
    detail: `Bilt Rent Day 2x caps at 1,000 bonus pts (${capSpendText} spend). Bonus earn drops after ${capSpendText}${crossoverClause}.`,
  };
}

function makeOfferCapWarning(program: string, capNote?: string): RecommendationWarning | null {
  const trimmed = capNote?.trim();
  if (!trimmed) return null;
  return {
    code: 'offer-cap',
    label: trimmed,
    detail: `${program}: ${trimmed}`,
  };
}
export interface EvaluatedCard {
  card: CardProfile;
  multiplier: number;
  pct: number;
  exactPct: number;
  isBiltRentDay: boolean;
}

const FLOAT_TIE_EPSILON = 1e-9;

const PLATFORM_TIE_BREAK_ORDER: Record<Recommendation['primaryPlatform'], number> = {
  Seated: 0,
  'Resy Rewards': 1,
  Bilt: 2,
  Blackbird: 3,
  'Direct Card': 4,
  inKind: 5,
};

export function pickBestDiningCard(
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  checkDollarsOrAt?: number | Date,
  at?: Date
): EvaluatedCard | null {
  const resolvedAt = checkDollarsOrAt instanceof Date ? checkDollarsOrAt : at;
  const normalizedCheck = normalizeCheckDollars(
    checkDollarsOrAt instanceof Date ? undefined : checkDollarsOrAt
  );
  const activeCards = cards.filter((c) => c.enabled !== false);
  const evaluatedCards = activeCards.map((card) => {
    const baseMult = clampMultiplier(card.diningMultiplier);
    const rentDayMult = card.rentDayMultiplier ? clampMultiplier(card.rentDayMultiplier) : undefined;
    const isRentDayCapped = Boolean(
      isRentDayBoosted(card, isRentDay, resolvedAt) && rentDayMult && rentDayMult > baseMult
    );
    const effectiveMultiplier = isRentDayCapped
      ? baseMult +
        Math.min((rentDayMult! - baseMult) * normalizedCheck, BILT_RENT_DAY_BONUS_CAP_POINTS) /
          normalizedCheck
      : baseMult;
    const isBiltRentDay = isBiltPointsCard(card) && isRentDayCapped;
    const exactPct = effectiveMultiplier * getPointCpp(card.pointType, valuations);
    const multiplier = roundPercent(effectiveMultiplier);
    const pct = roundPercent(exactPct);
    return { card, multiplier, pct, exactPct, isBiltRentDay, isRentDayCapped };
  });
  evaluatedCards.sort((a, b) => {
    if (Math.abs(b.exactPct - a.exactPct) > FLOAT_TIE_EPSILON) {
      return b.exactPct - a.exactPct;
    }
    if (a.isRentDayCapped !== b.isRentDayCapped) {
      return a.isRentDayCapped ? 1 : -1;
    }
    return b.multiplier - a.multiplier;
  });
  const best = evaluatedCards[0];
  if (!best) return null;
  return {
    card: best.card,
    multiplier: best.multiplier,
    pct: best.pct,
    exactPct: best.exactPct,
    isBiltRentDay: best.isBiltRentDay,
  };
}
export function prepareWalletContext(
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  checkDollarsOrAt?: number | Date,
  taxRate: number = NYC_SALES_TAX_RATE,
  tipPercent: number = DEFAULT_TIP_PERCENT,
  at?: Date
): WalletContext {
  const resolvedAt = checkDollarsOrAt instanceof Date ? checkDollarsOrAt : at;
  const normalizedCheck = normalizeCheckDollars(
    checkDollarsOrAt instanceof Date ? undefined : checkDollarsOrAt
  );
  const resolvedTaxRate =
    Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : NYC_SALES_TAX_RATE;
  const resolvedTipPercent = clampTipPercent(tipPercent);
  const cardSpendDollars = normalizedCheck * (1 + resolvedTaxRate + resolvedTipPercent / 100);
  const activeCards = cards.filter((c) => c.enabled !== false);
  const hasRentDayCard = activeCards.some((c) => Boolean(c.rentDayMultiplier));
  const effectiveRentDay = isRentDay && hasRentDayCard && isBiltRentDayDoubleActive(resolvedAt);

  const bestCardEntry = pickBestDiningCard(activeCards, effectiveRentDay, valuations, cardSpendDollars, resolvedAt);
  const bestCard = bestCardEntry?.card;

  const bestAmexEntry = pickBestAmexMrCard(activeCards);
  const bestAmex = bestAmexEntry?.card;
  const bestAmexMult = bestAmexEntry?.multiplier ?? -1;

  const bestCardMult = bestCardEntry ? bestCardEntry.multiplier : 0;
  const isRentDayWinner = isRentDayBoosted(bestCard, effectiveRentDay, resolvedAt);
  const bestDiningCard = bestCard ? bestCard.name : 'None';
  const bestDiningCardShort = bestCard ? getCardShortName(bestCard) : '';
  const bestDiningCardPct = bestCardEntry ? bestCardEntry.pct : 0;
  const bestDiningCardExactPct = bestCardEntry ? bestCardEntry.exactPct : 0;
  const defaultCardPoints = !bestCard
    ? ''
    : bestCard.pointType === 'Cash Back'
      ? `${bestCardMult}% Cash Back`
      : isRentDayWinner
        ? `${bestCardMult}x ${bestCard.pointType} (Rent Day 2x, 1k pt cap)`
        : `${bestCardMult}x ${bestCard.pointType}`;
  const bestCardComponent: StackComponent | null = !bestCard
    ? null
    : {
        kind: 'card',
        label:
          bestCard.pointType === 'Cash Back'
            ? `${bestDiningCardShort} ${bestCardMult}%`
            : isRentDayWinner
              ? `${bestDiningCardShort} ${bestCardMult}x Rent Day`
              : `${bestDiningCardShort} ${bestCardMult}x`,
        ...(isRentDayWinner ? { rentDay: true } : {}),
      };

  const rentDayCapWarning =
    isRentDayWinner && bestCard
      ? buildRentDayCapWarning(bestCard, activeCards, valuations, resolvedAt)
      : null;

  return {
    activeCards,
    effectiveRentDay,
    bestCard,
    bestCardMult,
    isRentDayWinner,
    bestDiningCard,
    bestDiningCardShort,
    bestDiningCardPct,
    bestDiningCardExactPct,
    defaultCardPoints,
    bestCardComponent,
    bestCardIsBilt: Boolean(bestCard && isBiltPointsCard(bestCard)),
    bestAmex,
    bestAmexMult,
    bestAmexShort: bestAmex ? getCardShortName(bestAmex) : '',
    biltCpp: getPointCpp('Bilt Points', valuations),
    amexCpp: getPointCpp('Amex MR', valuations),
    checkDollars: normalizedCheck,
    cardSpendDollars,
    rentDayCapWarning,
  };
}

export function calculateRankedStacks(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean,
  valuationsOrOptions?: PointValuations | CalculateOptions,
  maybeOptions?: CalculateOptions
): Recommendation[] {
  const { valuations, options } = resolveCalculateArgs(valuationsOrOptions, maybeOptions);
  const asOf = options?.asOf ?? CATALOG_AS_OF;
  const now = options?.now ?? new Date();
  const checkDollars = normalizeCheckDollars(options?.checkDollars ?? options?.walletContext?.checkDollars);
  const taxRate =
    options?.taxRate !== undefined && Number.isFinite(options.taxRate) && options.taxRate >= 0
      ? options.taxRate
      : NYC_SALES_TAX_RATE;
  const tipPercent = clampTipPercent(options?.tipPercent ?? DEFAULT_TIP_PERCENT);
  const totalBillMultiplier = 1 + taxRate + tipPercent / 100;
  const totalBillDollars = checkDollars * totalBillMultiplier;
  const fbShare = 1 / totalBillMultiplier;
  const taxAndTipShare = (taxRate + tipPercent / 100) / totalBillMultiplier;
  const walletNow = options?.now ?? ruleClock();
  const wallet =
    options?.walletContext &&
    options.walletContext.checkDollars === checkDollars &&
    Math.abs(options.walletContext.cardSpendDollars - totalBillDollars) <= FLOAT_TIE_EPSILON
      ? options.walletContext
      : prepareWalletContext(cards, isRentDay, valuations, checkDollars, taxRate, tipPercent, walletNow);
  const {
    bestCard,
    bestCardMult,
    isRentDayWinner,
    bestDiningCard,
    bestDiningCardShort,
    bestDiningCardPct,
    bestDiningCardExactPct,
    defaultCardPoints,
    bestCardComponent,
    bestCardIsBilt,
    bestAmex,
    bestAmexMult,
    bestAmexShort,
    biltCpp,
    amexCpp,
    rentDayCapWarning,
  } = wallet;

  const inKindState = venue.inKind?.available
    ? offerFreshnessState(venue.inKind, asOf, now)
    : undefined;
  const seatedState = venue.seated?.available
    ? offerFreshnessState(venue.seated, asOf, now)
    : undefined;
  const biltState = venue.bilt?.available
    ? offerFreshnessState(venue.bilt, asOf, now)
    : undefined;
  const resyState = venue.resyRewards?.available
    ? offerFreshnessState(venue.resyRewards, asOf, now)
    : undefined;
  const blackbirdState = venue.blackbird?.available
    ? offerFreshnessState(venue.blackbird, asOf, now)
    : undefined;

  let availableCount = 0;
  let visibleCount = 0;
  let hasMuted = false;
  const tally = (state: Freshness | undefined) => {
    if (state === undefined) return;
    availableCount += 1;
    if (state !== 'hidden') {
      visibleCount += 1;
      if (state === 'muted') hasMuted = true;
    }
  };
  tally(inKindState);
  tally(seatedState);
  tally(biltState);
  tally(resyState);
  tally(blackbirdState);

  const freshness: Freshness =
    availableCount === 0
      ? freshnessState(asOf, now)
      : visibleCount === 0
        ? 'hidden'
        : hasMuted
          ? 'muted'
          : 'fresh';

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
        recommendedCardId: bestCard?.id,
        details: [termsLine],
        breakdown: [],
        warnings: [
          {
            code: 'stale-terms',
            label: 'Terms stale — re-verify',
            detail: termsLine,
          },
        ],
        conflicts: [],
        freshness: 'hidden',
        stackComponents: [],
      },
    ];
  }

  const inKindActive = inKindState !== undefined && inKindState !== 'hidden';
  const seatedActive = seatedState !== undefined && seatedState !== 'hidden';
  const biltActive = biltState !== undefined && biltState !== 'hidden';
  const resyActive = resyState !== undefined && resyState !== 'hidden';
  const blackbirdActive = blackbirdState !== undefined && blackbirdState !== 'hidden';

  const includeUnverifiedBilt = options?.includeUnverifiedBilt === true;
  const biltIsProxy = !isVerifiedBilt(venue.bilt);
  const biltEligibleForScoring =
    biltActive && Boolean(venue.bilt) && (!biltIsProxy || includeUnverifiedBilt);

  const biltDiningBonusPts = biltEligibleForScoring && venue.bilt ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = roundPercent(biltDiningBonusPts * biltCpp);
  const blackbirdFly =
    blackbirdActive && venue.blackbird && venue.blackbird.flyEarn > 0
      ? venue.blackbird.flyEarn
      : 0;
  const blackbirdFlyPct =
    blackbirdFly > 0
      ? roundPercent((blackbirdFly * FLY_CENTS_PER_TOKEN) / totalBillDollars)
      : 0;
  const blackbirdFlyDollars = (blackbirdFly * FLY_CENTS_PER_TOKEN) / 100;
  const inKindDiscountPct = clampInKindDiscount(
    options?.inKindCreditDiscountPct ?? DEFAULT_INKIND_CREDIT_DISCOUNT_PCT
  );

  const inKindCap = inKindActive ? makeOfferCapWarning('inKind', venue.inKind?.capNote) : null;
  const seatedCap = seatedActive ? makeOfferCapWarning('Seated', venue.seated?.capNote) : null;
  const biltCap = biltEligibleForScoring ? makeOfferCapWarning('Bilt', venue.bilt?.capNote) : null;
  const resyCap = resyActive ? makeOfferCapWarning('Resy Rewards', venue.resyRewards?.capNote) : null;
  const blackbirdCap = blackbirdActive ? makeOfferCapWarning('Blackbird', venue.blackbird?.capNote) : null;

  const formatCardOnlyRentDayCapWarning = (
    warning: RecommendationWarning,
    legLabel: string
  ): RecommendationWarning => {
    if (taxAndTipShare <= 0) return { ...warning };
    return {
      ...warning,
      detail: warning.detail
        .replace(/ spend\)\./, ` card spend on ${legLabel}, not total bill).`)
        .replace(/Bonus earn drops after (\$[\d,]+\.\d{2})/, 'Bonus earn drops after $1 in card spend'),
    };
  };

  const buildStackWarnings = (
    usesBestCard: boolean,
    usesBiltPoints: boolean,
    ...offerCaps: Array<RecommendationWarning | null>
  ): RecommendationWarning[] => {
    const stackWarnings: RecommendationWarning[] = [];
    if (usesBestCard && rentDayCapWarning) {
      stackWarnings.push({ ...rentDayCapWarning });
    }
    for (const cap of offerCaps) {
      if (cap) stackWarnings.push({ ...cap });
    }
    if (usesBiltPoints && includeUnverifiedBilt && biltIsProxy) {
      stackWarnings.push({ ...UNVERIFIED_BILT_PROXY_WARNING });
    }
    return stackWarnings;
  };

  const conflicts = buildVenueConflicts(venue, inKindActive, biltActive, seatedActive, resyActive);
  const candidates: Recommendation[] = [];
  const bestCardLayer = bestCard
    ? buildCardLayer(bestCard, bestCardMult, bestDiningCardPct, isRentDayWinner, valuations)
    : null;
  const buildBiltBonusLayer = (kind: 'program' | 'bonus'): StackBreakdownLayer => ({
    label: kind === 'program' ? 'Bilt Dining' : 'Bilt',
    formula: `${biltIsProxy ? '~' : ''}+${biltDiningBonusPts}x Bilt @ ${formatCpp(biltCpp)}¢`,
    percentValue: biltDiningBonusPct,
    kind,
  });
  const buildBlackbirdBonusLayer = (): StackBreakdownLayer => ({
    label: 'Blackbird',
    formula: `+${blackbirdFly} $FLY on ${formatCheckAmount(checkDollars)} F&B check`,
    percentValue: blackbirdFlyPct,
    kind: 'bonus',
  });

  // 1. inKind
  if (inKindActive && venue.inKind) {
    const bonus = venue.inKind.bonusPercentage;
    const taxAndTipDollars = Math.max(0, totalBillDollars - checkDollars);
    const inKindCardEntry =
      isRentDay && isBiltRentDayDoubleActive(walletNow) && taxAndTipDollars > 0
        ? pickBestDiningCard(cards, true, valuations, taxAndTipDollars, walletNow)
        : null;
    const ikCard = inKindCardEntry ? inKindCardEntry.card : bestCard;
    const ikCardMult = inKindCardEntry ? inKindCardEntry.multiplier : bestCardMult;
    const ikCardPct = inKindCardEntry ? inKindCardEntry.pct : bestDiningCardPct;
    const ikCardExactPct = inKindCardEntry ? inKindCardEntry.exactPct : bestDiningCardExactPct;
    const ikCardName = ikCard ? ikCard.name : 'None';
    const ikCardShort = ikCard ? getCardShortName(ikCard) : '';
    const ikCardIsRentDay = inKindCardEntry ? inKindCardEntry.isBiltRentDay : isRentDayWinner;
    const ikCardPoints = !ikCard
      ? ''
      : ikCard.pointType === 'Cash Back'
        ? `${ikCardMult}% Cash Back`
        : `${ikCardMult}x ${ikCard.pointType}${ikCardIsRentDay ? ' (Rent Day)' : ''}`;

    const stackBlackbird = blackbirdFlyPct > 0;
    const rawVal = roundPercent(
      (bonus + inKindDiscountPct) * fbShare +
        ikCardPct * taxAndTipShare +
        (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const estimatedDollars = roundDollars(
      (((bonus + inKindDiscountPct) * fbShare + (ikCard ? ikCardExactPct * taxAndTipShare : 0)) /
        100) *
        totalBillDollars +
        (stackBlackbird ? blackbirdFlyDollars : 0)
    );
    const inKindProgramPct = roundPercent(bonus * fbShare);
    const inKindDiscountLayerPct =
      inKindDiscountPct > 0
        ? roundPercent(roundPercent((bonus + inKindDiscountPct) * fbShare) - inKindProgramPct)
        : 0;
    const hasCardTaxAndTipEarn = Boolean(ikCard) && taxAndTipShare > 0;
    const inKindCardPct = hasCardTaxAndTipEarn
      ? roundPercent(
          rawVal - inKindProgramPct - inKindDiscountLayerPct - (stackBlackbird ? blackbirdFlyPct : 0)
        )
      : 0;
    const showCardLayer = hasCardTaxAndTipEarn && inKindCardPct > 0;
    const discountDisplay = formatPercent(inKindDiscountPct);
    const discountClause =
      inKindDiscountPct > 0 ? ` + ${discountDisplay}% user credit discount` : '';
    const cardLegLabel =
      taxRate > 0 && tipPercent > 0
        ? `tax + ${formatPercent(tipPercent)}% tip`
        : taxRate > 0
          ? 'tax'
          : `${formatPercent(tipPercent)}% tip`;
    const blackbirdSuffix = stackBlackbird ? '; tap Blackbird puck at arrival' : '';
    const inKindCardLayer: StackBreakdownLayer | null =
      ikCard && showCardLayer
        ? {
            label: ikCardShort,
            formula: `${
              ikCard.pointType === 'Cash Back'
                ? `${ikCardMult}% Cash Back`
                : `${ikCardMult}x ${ikCard.pointType} @ ${formatCpp(getPointCpp(ikCard.pointType, valuations))}¢${ikCardIsRentDay ? ' (Rent Day)' : ''}`
            } on ${cardLegLabel}`,
            percentValue: inKindCardPct,
            kind: 'card',
          }
        : null;
    const breakdown: StackBreakdownLayer[] = [
      { label: 'inKind', formula: `${bonus}% pre-tax F&B bonus`, percentValue: inKindProgramPct, kind: 'program' },
      ...(inKindDiscountLayerPct > 0
        ? [
            {
              label: 'Credit discount',
              formula: `+${discountDisplay}% user-configured discount (pre-tax F&B)`,
              percentValue: inKindDiscountLayerPct,
              kind: 'bonus' as const,
            },
          ]
        : []),
      ...(inKindCardLayer ? [inKindCardLayer] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    const details = [
      `Pay pre-tax food & beverage in the inKind app for ${bonus}% bonus credit (~${formatPercent(inKindProgramPct)}% effective on total bill)`,
      ...(inKindDiscountPct > 0
        ? [
            `Includes +${discountDisplay}% user-configured inKind credit discount on pre-tax F&B (~+${formatPercent(inKindDiscountLayerPct)}% effective on total bill)`,
          ]
        : []),
      ikCard && showCardLayer
        ? `Pay ${cardLegLabel} with ${ikCardShort} (${ikCardPoints}) for +${formatPercent(inKindCardPct)}% effective on total bill`
        : ikCard
          ? `0% tax & tip assumed — $0 card earn (${ikCardShort})`
          : taxAndTipShare > 0
            ? `Enable a card in My Card Wallet to include card earn on ${cardLegLabel} (inKind bonus covers pre-tax food & beverage only)`
            : 'Enable a card in My Card Wallet to include card earn when paying tax or tip (inKind bonus covers pre-tax food & beverage only)',
    ];
    if (stackBlackbird) {
      details.push(
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} F&B check)`
      );
    }
    const ikCardComponent: StackComponent | null = !ikCard
      ? null
      : {
          kind: 'card',
          label:
            ikCard.pointType === 'Cash Back'
              ? `${ikCardShort} ${ikCardMult}%`
              : ikCardIsRentDay
                ? `${ikCardShort} ${ikCardMult}x Rent Day`
                : `${ikCardShort} ${ikCardMult}x`,
          ...(ikCardIsRentDay ? { rentDay: true } : {}),
        };
    const upfrontSavingsPct = roundPercent(bonus + inKindDiscountPct);
    const stackComponents: StackComponent[] = [{ kind: 'platform', label: `inKind ${bonus}%` }];
    if (inKindDiscountPct > 0) {
      stackComponents.push({ kind: 'bonus', label: `+${discountDisplay}% discount` });
    }
    if (stackBlackbird) {
      stackComponents.push({ kind: 'bonus', label: `Blackbird ${blackbirdFly} $FLY` });
    }
    if (ikCardComponent && showCardLayer) stackComponents.push(ikCardComponent);
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${formatPercent(upfrontSavingsPct)}% upfront with inKind`,
      directive: `Pay in-app with inKind credit (${bonus}% F&B bonus${discountClause}${ikCard && showCardLayer ? ` + ${ikCardShort} on ${cardLegLabel}` : ''})${blackbirdSuffix}`,
      effectiveValue: `~${formatPercent(rawVal)}% back`,
      rawPercentValue: rawVal,
      recommendedCard: ikCardName,
      recommendedCardId: ikCard?.id,
      details,
      breakdown,
      warnings: buildStackWarnings(showCardLayer, false, inKindCap).map((w) =>
        w.code === 'rent-day-cap' && taxAndTipShare > 0
          ? formatCardOnlyRentDayCapWarning(w, cardLegLabel)
          : w
      ),
      conflicts,
      freshness,
      estimatedDollars,
      checkDollarsUsed: checkDollars,
      stackComponents,
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining + Blackbird check-in!)
  if (seatedActive && venue.seated) {
    const baseReward = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const maxReward = venue.seated.maxRewardPercentage;
    const hasRange = maxReward !== undefined && maxReward > baseReward;
    const rateDisplay = hasRange ? `${baseReward}% to ${maxReward}%` : `${baseReward}%`;
    const stackBilt = biltDiningBonusPts > 0;
    const stackBlackbird = blackbirdFlyPct > 0;
    const rawVal = roundPercent(
      baseReward * fbShare +
        bestDiningCardPct +
        (stackBilt ? biltDiningBonusPct : 0) +
        (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const seatedFbPct = roundPercent(
      rawVal -
        bestDiningCardPct -
        (stackBilt ? biltDiningBonusPct : 0) -
        (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const cardClause = stackBilt
      ? biltIsProxy
        ? `${bestDiningCardShort} (confirm Bilt in app)`
        : `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const biltSuffix = stackBilt
      ? biltIsProxy
        ? ' (confirm Bilt in app)'
        : ` (+${biltDiningBonusPts}x Bilt if linked)`
      : '';
    const blackbirdSuffix = stackBlackbird ? '; tap Blackbird puck at arrival' : '';
    const directive = bestCard
      ? `Activate in Seated monthly, pay with ${cardClause}${blackbirdSuffix}`
      : `Activate in Seated monthly and pay with a linked card${biltSuffix}${blackbirdSuffix}`;
    const details = [
      `${rateDisplay} back on pre-tax food & beverage via Seated (~${formatPercent(seatedFbPct)}% effective on total bill) — activate restaurant monthly in Seated with a linked card (no receipt upload)`,
    ];
    if (bestCard) details.push(`${defaultCardPoints} from ${bestDiningCardShort}`);
    if (stackBilt) {
      details.push(
        biltIsProxy
          ? `~+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
          : `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks ${bestCard ? `when ${bestDiningCardShort} is linked` : 'with a linked card'} in Bilt Wallet`
      );
    }
    if (stackBlackbird) {
      details.push(
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} F&B check)`
      );
    }
    const estimatedDollars = roundDollars(
      ((baseReward * fbShare + bestDiningCardExactPct + (stackBilt ? biltDiningBonusPct : 0)) / 100) *
        totalBillDollars +
        (stackBlackbird ? blackbirdFlyDollars : 0)
    );
    const stackComponents: StackComponent[] = [{ kind: 'platform', label: `Seated ${rateDisplay}` }];
    if (stackBilt) {
      stackComponents.push({
        kind: 'bonus',
        label: biltIsProxy ? `~Bilt ${biltDiningBonusPts}x` : `Bilt ${biltDiningBonusPts}x`,
        ...(biltIsProxy ? { unverified: true } : {}),
      });
    }
    if (stackBlackbird) {
      stackComponents.push({ kind: 'bonus', label: `Blackbird ${blackbirdFly} $FLY` });
    }
    if (bestCardComponent) stackComponents.push(bestCardComponent);
    const breakdown: StackBreakdownLayer[] = [
      { label: 'Seated', formula: hasRange ? `${baseReward}% base pre-tax F&B (up to ${maxReward}%)` : `${baseReward}% pre-tax F&B`, percentValue: seatedFbPct, kind: 'program' },
      ...(bestCardLayer ? [bestCardLayer] : []),
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    candidates.push({
      primaryPlatform: 'Seated',
      headline: `Get ${rateDisplay} back via Seated`,
      directive,
      effectiveValue: `~${formatPercent(rawVal)}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      recommendedCardId: bestCard?.id,
      details,
      breakdown,
      warnings: buildStackWarnings(
        true,
        stackBilt,
        seatedCap,
        stackBilt ? biltCap : null,
        stackBlackbird ? blackbirdCap : null
      ),
      conflicts,
      freshness,
      estimatedDollars,
      checkDollarsUsed: checkDollars,
      stackComponents,
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex MR card, stackable with Bilt Neighborhood Dining + Blackbird check-in)
  // Only score Resy Rewards as a winning play when the offer is fresh and the user has an eligible Amex MR card enabled;
  // otherwise skip it so achievable Bilt/Blackbird/Direct Card plays win instead.
  if (resyActive && venue.resyRewards && bestAmex) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const totalMr = bestAmexMult + resyBonus;
    const amexCardPct = roundPercent(bestAmexMult * amexCpp);
    const stackBilt = biltDiningBonusPts > 0;
    const stackBlackbird = blackbirdFlyPct > 0;
    const rawVal = roundPercent(
      resyBonus * amexCpp * fbShare +
        bestAmexMult * amexCpp +
        (stackBilt ? biltDiningBonusPct : 0) +
        (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const resyBonusPct = roundPercent(
      rawVal -
        amexCardPct -
        (stackBilt ? biltDiningBonusPct : 0) -
        (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const biltClause = stackBilt
      ? biltIsProxy
        ? ' (confirm Bilt in app)'
        : ` (+${biltDiningBonusPts}x Bilt if linked)`
      : '';
    const blackbirdSuffix = stackBlackbird ? '; tap Blackbird puck at arrival' : '';
    const amexShort = bestAmexShort;
    const details = [
      `Enroll ${amexShort} in Resy Rewards and book via the Resy Rewards tab for +${resyBonus}x bonus MR on pre-tax food & beverage (~+${formatPercent(resyBonusPct)}% effective on total bill)`,
      `Stacks with standard ${bestAmexMult}x ${amexShort} dining on total bill = up to ${totalMr}x Membership Rewards`,
    ];
    if (stackBilt) {
      details.push(
        biltIsProxy
          ? `~+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
          : `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${amexShort} is linked in Bilt Wallet`
      );
    }
    if (stackBlackbird) {
      details.push(
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} F&B check)`
      );
    }
    const resyExactPct =
      resyBonus * amexCpp * fbShare +
      bestAmexMult * amexCpp +
      (stackBilt ? biltDiningBonusPct : 0);
    const estimatedDollars = roundDollars(
      (resyExactPct / 100) * totalBillDollars + (stackBlackbird ? blackbirdFlyDollars : 0)
    );
    const stackComponents: StackComponent[] = [{ kind: 'platform', label: `Resy +${resyBonus}x MR` }];
    if (stackBilt) {
      stackComponents.push({
        kind: 'bonus',
        label: biltIsProxy ? `~Bilt ${biltDiningBonusPts}x` : `Bilt ${biltDiningBonusPts}x`,
        ...(biltIsProxy ? { unverified: true } : {}),
      });
    }
    if (stackBlackbird) {
      stackComponents.push({ kind: 'bonus', label: `Blackbird ${blackbirdFly} $FLY` });
    }
    stackComponents.push({ kind: 'card', label: `${amexShort} ${bestAmexMult}x` });
    const breakdown: StackBreakdownLayer[] = [
      { label: 'Resy Rewards', formula: `+${resyBonus}x Amex MR @ ${formatCpp(amexCpp)}¢ (pre-tax F&B)`, percentValue: resyBonusPct, kind: 'program' },
      { label: amexShort, formula: `${bestAmexMult}x Amex MR @ ${formatCpp(amexCpp)}¢`, percentValue: amexCardPct, kind: 'card' },
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    candidates.push({
      primaryPlatform: 'Resy Rewards',
      headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
      directive: `Book in Resy iOS Rewards tab, pay with enrolled ${amexShort}${biltClause}${blackbirdSuffix}`,
      effectiveValue: `${totalMr}x MR (~${formatPercent(rawVal)}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestAmex.name,
      recommendedCardId: bestAmex.id,
      details,
      breakdown,
      warnings: buildStackWarnings(
        false,
        stackBilt,
        resyCap,
        stackBilt ? biltCap : null,
        stackBlackbird ? blackbirdCap : null
      ),
      conflicts,
      freshness,
      estimatedDollars,
      checkDollarsUsed: checkDollars,
      stackComponents,
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked active card + Blackbird check-in)
  if (biltEligibleForScoring && venue.bilt) {
    const basePts = venue.bilt.baseMultiplier;
    const isProxy = biltIsProxy;
    const usingBilt = bestCardIsBilt;
    const totalPts = usingBilt ? roundPercent(basePts + bestCardMult) : basePts;
    const stackBlackbird = blackbirdFlyPct > 0;
    const rawVal = roundPercent(
      biltDiningBonusPct + bestDiningCardPct + (stackBlackbird ? blackbirdFlyPct : 0)
    );
    const estimatedDollars = roundDollars(
      ((biltDiningBonusPct + bestDiningCardExactPct) / 100) * totalBillDollars +
        (stackBlackbird ? blackbirdFlyDollars : 0)
    );
    const proxyPrefix = isProxy ? '~' : '';
    const proxySuffix = isProxy ? ' (confirm Bilt in app)' : '';
    const unverifiedTag = isProxy ? ' (unverified)' : '';
    const blackbirdSuffix = stackBlackbird ? '; tap Blackbird puck at arrival' : '';
    const directive = !bestCard
      ? `Link a card in Bilt Wallet for ${proxyPrefix}+${basePts}x Bilt Neighborhood Dining${proxySuffix}${blackbirdSuffix}`
      : usingBilt
        ? `Pay with ${bestDiningCardShort} (${isRentDayWinner ? 'Rent Day 2x, 1k bonus pt cap' : `${proxyPrefix}${totalPts}x total Bilt pts`})${proxySuffix}${blackbirdSuffix}`
        : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${defaultCardPoints} + ${proxyPrefix}${basePts}x Bilt)${proxySuffix}${blackbirdSuffix}`;
    const headline = usingBilt
      ? isRentDayWinner
        ? `Rent Day Peak: ${proxyPrefix}${totalPts}x Bilt Points${unverifiedTag}`
        : `${proxyPrefix}${totalPts}x Bilt Points (${bestDiningCardShort} + Bilt Dining${isProxy ? ', unverified' : ''})`
      : bestCard
        ? `${proxyPrefix}${basePts}x Bilt + ${defaultCardPoints}${unverifiedTag}`
        : `${proxyPrefix}+${basePts}x Bilt Neighborhood Dining${unverifiedTag}`;
    const effectiveValue = usingBilt
      ? `${proxyPrefix}${totalPts}x (~${formatPercent(rawVal)}%)`
      : !bestCard
        ? `${proxyPrefix}+${basePts}x Bilt (~${formatPercent(rawVal)}%)`
        : `~${formatPercent(rawVal)}% back`;
    const details = [
      isProxy
        ? `~+${basePts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
        : `+${basePts}x Bilt Neighborhood Dining bonus automatically via ${bestCard ? 'linked card' : 'a linked card in Bilt Wallet'}`,
    ];
    if (usingBilt) {
      details.push(
        `Earns ${bestCardMult}x from ${bestDiningCardShort} (${isRentDayWinner ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${bestCardMult}x standard dining`})`
      );
    } else if (bestCard) {
      details.push(`Earns ${defaultCardPoints} from linked ${bestDiningCardShort}`);
    }
    if (stackBlackbird) {
      details.push(
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} F&B check)`
      );
    }
    const stackComponents: StackComponent[] = [
      {
        kind: 'platform',
        label: isProxy ? `~Bilt ${basePts}x` : `Bilt ${basePts}x`,
        ...(isProxy ? { unverified: true } : {}),
      },
    ];
    if (stackBlackbird) {
      stackComponents.push({ kind: 'bonus', label: `Blackbird ${blackbirdFly} $FLY` });
    }
    if (bestCardComponent) stackComponents.push(bestCardComponent);
    const breakdown: StackBreakdownLayer[] = [
      buildBiltBonusLayer('program'),
      ...(bestCardLayer ? [bestCardLayer] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    candidates.push({
      primaryPlatform: 'Bilt',
      headline,
      directive,
      effectiveValue,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      recommendedCardId: bestCard?.id,
      details,
      breakdown,
      warnings: buildStackWarnings(
        true,
        true,
        biltCap,
        stackBlackbird ? blackbirdCap : null
      ),
      conflicts,
      freshness,
      estimatedDollars,
      checkDollarsUsed: checkDollars,
      stackComponents,
    });
  }

  // 5. Blackbird
  if (blackbirdActive && venue.blackbird) {
    const fly = blackbirdFly;
    const flyPct = blackbirdFlyPct;
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = roundPercent(bestDiningCardPct + flyPct + (stackBilt ? biltDiningBonusPct : 0));
    const estimatedDollars = roundDollars(
      ((bestDiningCardExactPct + (stackBilt ? biltDiningBonusPct : 0)) / 100) * totalBillDollars +
        blackbirdFlyDollars
    );
    const cardClause = stackBilt
      ? biltIsProxy
        ? `${bestDiningCardShort} (confirm Bilt in app)`
        : `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const biltSuffix = stackBilt
      ? biltIsProxy
        ? ' (confirm Bilt in app)'
        : ` (+${biltDiningBonusPts}x Bilt if linked)`
      : '';
    const details = [
      `Check in via Blackbird at table/counter to earn ${fly} $FLY (~${formatPercent(flyPct)}% on ${formatCheckAmount(checkDollars)} F&B check)`,
    ];
    if (bestCard) details.push(`${defaultCardPoints} from ${bestDiningCardShort}`);
    details.push(venue.blackbird.perkTitle ? `Perk: ${venue.blackbird.perkTitle}` : 'Counts toward Blackbird status perks');
    if (stackBilt) {
      details.push(
        biltIsProxy
          ? `~+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus (unverified proxy listing — confirm enrollment in the Bilt app)`
          : `+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks ${bestCard ? `when ${bestDiningCardShort} is linked` : 'with a linked card'} in Bilt Wallet`
      );
    }
    const stackComponents: StackComponent[] = [{ kind: 'platform', label: `Blackbird ${fly} $FLY` }];
    if (stackBilt) {
      stackComponents.push({
        kind: 'bonus',
        label: biltIsProxy ? `~Bilt ${biltDiningBonusPts}x` : `Bilt ${biltDiningBonusPts}x`,
        ...(biltIsProxy ? { unverified: true } : {}),
      });
    }
    if (bestCardComponent) stackComponents.push(bestCardComponent);
    const breakdown: StackBreakdownLayer[] = [
      { label: 'Blackbird', formula: `${fly} $FLY on ${formatCheckAmount(checkDollars)} F&B check`, percentValue: flyPct, kind: 'program' },
      ...(bestCardLayer ? [bestCardLayer] : []),
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
    ];
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: bestCard
        ? `Tap Blackbird puck at host/table, pay with ${cardClause}`
        : `Tap Blackbird puck at host/table to earn $FLY${biltSuffix}`,
      effectiveValue: `${fly} $FLY (~${formatPercent(rawVal)}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      recommendedCardId: bestCard?.id,
      details,
      breakdown,
      warnings: buildStackWarnings(true, stackBilt, blackbirdCap, stackBilt ? biltCap : null),
      conflicts,
      freshness,
      estimatedDollars,
      checkDollarsUsed: checkDollars,
      stackComponents,
    });
  }

  // If no platform, direct card
  if (candidates.length === 0) {
    const hasExcludedUnverifiedBilt = biltActive && !biltEligibleForScoring;
    return [
      {
        primaryPlatform: 'Direct Card',
        headline: bestCard ? 'Pay directly with highest multiplier card' : 'Enable a card in your wallet to earn dining rewards',
        directive: bestCard ? `Pay directly with ${bestDiningCardShort} (${defaultCardPoints})` : 'No active cards in wallet — enable a card to calculate dining earn',
        effectiveValue: bestCard ? `~${formatPercent(bestDiningCardPct)}% back` : '0% back',
        rawPercentValue: bestDiningCardPct,
        recommendedCard: bestDiningCard,
        recommendedCardId: bestCard?.id,
        details: [
          hasExcludedUnverifiedBilt
            ? 'Unverified Bilt proxy listing excluded from default ranking — confirm enrollment in the Bilt app or enable "Include unverified Bilt"'
            : 'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
          bestCard ? `Use ${bestDiningCardShort} for ${defaultCardPoints}` : 'Open My Card Wallet to enable at least one credit card',
        ],
        breakdown: bestCardLayer ? [bestCardLayer] : [],
        warnings: buildStackWarnings(
          true,
          false,
          inKindCap,
          seatedCap,
          biltCap,
          resyCap,
          blackbirdCap
        ),
        conflicts,
        freshness,
        estimatedDollars: bestCard ? roundDollars((bestDiningCardExactPct / 100) * totalBillDollars) : 0,
        checkDollarsUsed: checkDollars,
        stackComponents: bestCardComponent ? [bestCardComponent] : [],
      },
    ];
  }

  // Sort candidates by highest rawPercentValue descending, preferring card-linked platforms over inKind on exact ties
  candidates.sort((a, b) => {
    if (Math.abs(b.rawPercentValue - a.rawPercentValue) > FLOAT_TIE_EPSILON) {
      return b.rawPercentValue - a.rawPercentValue;
    }
    return PLATFORM_TIE_BREAK_ORDER[a.primaryPlatform] - PLATFORM_TIE_BREAK_ORDER[b.primaryPlatform];
  });

  if (candidates.length > 1) {
    const top = candidates[0];
    const runnerUp = candidates[1];
    const topMargin = roundPercent(top.rawPercentValue - runnerUp.rawPercentValue);
    top.marginVsNextPct = topMargin;
    top.runnerUpPlatform = runnerUp.primaryPlatform;
    top.isExactTie = topMargin === 0;
    for (let i = 1; i < candidates.length; i++) {
      const gap = roundPercent(candidates[i].rawPercentValue - top.rawPercentValue);
      candidates[i].marginVsNextPct = gap;
      candidates[i].isExactTie = gap === 0;
    }
  }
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
  valuationsOrOptions?: PointValuations | CalculateOptions,
  maybeOptions?: CalculateOptions
): Recommendation {
  const ranked = calculateRankedStacks(venue, cards, isRentDay, valuationsOrOptions, maybeOptions);
  const winner: Recommendation = { ...ranked[0], details: [...ranked[0].details] };
  if (ranked.length > 1) {
    const runnersUp = ranked.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }
  return winner;
}
