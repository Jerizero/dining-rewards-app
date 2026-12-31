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
  bestDiningCardDollars: number;
  defaultCardPoints: string;
  bestCardComponent: StackComponent | null;
  bestCardIsBilt: boolean;
  bestAmex: CardProfile | undefined;
  bestAmexMult: number;
  bestAmexShort: string;
  biltCpp: number;
  amexCpp: number;
  checkDollars: number;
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
 * Reference dining check size in USD used when no check size is provided.
 */
export const REFERENCE_CHECK_DOLLARS = 100;
export const MIN_CHECK_DOLLARS = 1;
export const MAX_CHECK_DOLLARS = 10_000;
export const BILT_RENT_DAY_BONUS_CAP_POINTS = 1000;
export const CHECK_SIZE_PRESETS = [25, 50, 100, 200, 500] as const;

export function normalizeCheckDollars(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return REFERENCE_CHECK_DOLLARS;
  }
  const rounded = Math.round(value * 100) / 100;
  return Math.min(MAX_CHECK_DOLLARS, Math.max(MIN_CHECK_DOLLARS, rounded));
}

function roundDollars(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeRewardCapDollars(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

export function parseCapNoteDollars(capNote?: string): number | undefined {
  if (typeof capNote !== 'string') return undefined;
  const trimmed = capNote.trim();
  if (!trimmed) return undefined;

  const amountAfter =
    /\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d.,])\s*(?:max(?:imum)?\b|cap\b|reward\s+cap\b)(?!\s*(?:spend|check|order|bill)\b)/i;
  const amountBefore =
    /(?:up\s+to|capped\s+at|cap\s+of|max(?:imum)?(?:\s+reward)?(?:\s+of)?)\s*\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d.,])(?!\s*(?:spend|check|order|bill|min(?:imum)?)\b)/i;

  const match = trimmed.match(amountAfter) ?? trimmed.match(amountBefore);
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ''));
  return normalizeRewardCapDollars(parsed);
}

function resolveRewardCapDollars(offer?: {
  maxRewardDollars?: number;
  capNote?: string;
}): number | undefined {
  const structuredCap = normalizeRewardCapDollars(offer?.maxRewardDollars);
  if (structuredCap !== undefined) return structuredCap;
  return parseCapNoteDollars(offer?.capNote);
}

function clampRewardDollars(
  rawDollars: number,
  maxRewardDollars?: number
): { dollars: number; wasCapped: boolean; capDollars?: number } {
  const capDollars = normalizeRewardCapDollars(maxRewardDollars);
  if (capDollars === undefined || rawDollars <= capDollars + 1e-9) {
    return { dollars: rawDollars, wasCapped: false, capDollars };
  }
  return { dollars: capDollars, wasCapped: true, capDollars };
}

export function formatDollars(value: number): string {
  const rounded = roundDollars(value);
  return `$${rounded.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCheckAmount(value: number): string {
  const rounded = roundDollars(value);
  return Number.isInteger(rounded)
    ? `$${rounded.toLocaleString('en-US')}`
    : formatDollars(rounded);
}

export function formatRewardBadge(stack: Recommendation): string {
  if (stack.estimatedDollars === undefined) return stack.effectiveValue;
  if (stack.estimatedDollars === 0) return `$0.00 (${stack.effectiveValue})`;
  const dollars = `~${formatDollars(stack.estimatedDollars)}`;
  return stack.effectiveValue.endsWith(' back')
    ? `${dollars} (${stack.effectiveValue})`
    : `${dollars} · ${stack.effectiveValue}`;
}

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
  estimatedDollars: number,
  isRentDayBoostedFlag: boolean,
  valuations: PointValuations
): StackBreakdownLayer {
  const formula =
    card.pointType === 'Cash Back'
      ? `${mult}% Cash Back`
      : `${mult}x ${card.pointType} @ ${formatCpp(getPointCpp(card.pointType, valuations))}¢${isRentDayBoostedFlag ? ' (Rent Day)' : ''}`;
  return {
    label: getCardShortName(card),
    formula,
    percentValue: pct,
    estimatedDollars: roundDollars(estimatedDollars),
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

export function buildRentDayCapWarning(
  biltCard: CardProfile,
  activeCards: CardProfile[],
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  at?: Date
): RecommendationWarning {
  const baseMult = getEffectiveCardMultiplier(biltCard, false, at);
  const rentDayMult = getEffectiveCardMultiplier(biltCard, true, at);
  const bonusMult = Math.max(0.1, rentDayMult - baseMult);
  const biltCpp = getPointCpp(biltCard.pointType, valuations);
  const capSpend = BILT_RENT_DAY_BONUS_CAP_POINTS / bonusMult;
  const capSpendLabel = `$${Math.floor(capSpend).toLocaleString('en-US')}`;
  const capSpendExact = formatDollars(capSpend);
  const maxBonusDollars = (BILT_RENT_DAY_BONUS_CAP_POINTS * biltCpp) / 100;
  const biltBaseRate = (baseMult * biltCpp) / 100;

  let bestCompetitor: CardProfile | null = null;
  let bestCompetitorRate = -1;
  let bestCompetitorMult = -1;
  for (const card of activeCards) {
    if (card.enabled === false || card.id === biltCard.id || isRentDayBoosted(card, true, at)) {
      continue;
    }
    const mult = getEffectiveCardMultiplier(card, false, at);
    const rate = (mult * getPointCpp(card.pointType, valuations)) / 100;
    if (
      rate > bestCompetitorRate + 1e-9 ||
      (Math.abs(rate - bestCompetitorRate) <= 1e-9 && mult > bestCompetitorMult)
    ) {
      bestCompetitor = card;
      bestCompetitorRate = rate;
      bestCompetitorMult = mult;
    }
  }

  let detail = `Bilt Rent Day 2x caps at 1,000 bonus pts (${capSpendExact} spend). Bonus earn drops after ${capSpendExact}`;
  if (bestCompetitor && bestCompetitorRate > biltBaseRate + 1e-9) {
    const crossoverDollars = maxBonusDollars / (bestCompetitorRate - biltBaseRate);
    const compName = getCardShortName(bestCompetitor);
    detail += ` and ${compName} wins above ${formatDollars(crossoverDollars)}.`;
  } else {
    detail += '.';
  }

  return {
    code: 'rent-day-cap',
    label: `1,000 pt cap (${capSpendLabel} max)`,
    detail,
  };
}

export interface EvaluatedCard {
  card: CardProfile;
  multiplier: number;
  pct: number;
  exactPct: number;
  exactDollars: number;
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

function resolveCheckAndAt(
  checkDollarsOrAt?: number | Date,
  maybeAt?: Date
): { checkDollars: number; at?: Date } {
  if (checkDollarsOrAt instanceof Date) {
    return { checkDollars: normalizeCheckDollars(undefined), at: checkDollarsOrAt };
  }
  return { checkDollars: normalizeCheckDollars(checkDollarsOrAt), at: maybeAt };
}

export function pickBestDiningCard(
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  checkDollarsOrAt?: number | Date,
  maybeAt?: Date
): EvaluatedCard | null {
  const { checkDollars: normalizedCheck, at } = resolveCheckAndAt(checkDollarsOrAt, maybeAt);
  const activeCards = cards.filter((c) => c.enabled !== false);
  const evaluatedCards = activeCards.map((card) => {
    const baseMult = clampMultiplier(card.diningMultiplier);
    const rentDayMult = card.rentDayMultiplier ? clampMultiplier(card.rentDayMultiplier) : undefined;
    const isRentDayCapped = Boolean(
      isRentDayBoosted(card, isRentDay, at) && rentDayMult && rentDayMult > baseMult
    );
    const bonusPoints = isRentDayCapped
      ? Math.min((rentDayMult! - baseMult) * normalizedCheck, BILT_RENT_DAY_BONUS_CAP_POINTS)
      : 0;
    const totalPoints = baseMult * normalizedCheck + bonusPoints;
    const effectiveMultiplier = totalPoints / normalizedCheck;
    const cpp = getPointCpp(card.pointType, valuations);
    const exactDollars = (totalPoints * cpp) / 100;
    const exactPct = (exactDollars / normalizedCheck) * 100;
    const multiplier = roundPercent(effectiveMultiplier);
    const pct = roundPercent(exactPct);
    const isBiltRentDay = isBiltPointsCard(card) && isRentDayCapped;
    return { card, multiplier, pct, exactPct, exactDollars, isBiltRentDay, isRentDayCapped };
  });
  evaluatedCards.sort((a, b) => {
    const dollarDiff = b.exactDollars - a.exactDollars;
    if (Math.abs(dollarDiff) > FLOAT_TIE_EPSILON) {
      return dollarDiff;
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
    exactDollars: best.exactDollars,
    isBiltRentDay: best.isBiltRentDay,
  };
}

export function prepareWalletContext(
  cards: CardProfile[],
  isRentDay: boolean,
  valuations: PointValuations = DEFAULT_POINT_VALUATIONS,
  checkDollarsOrAt?: number | Date,
  maybeAt?: Date
): WalletContext {
  const { checkDollars: normalizedCheck, at } = resolveCheckAndAt(checkDollarsOrAt, maybeAt);
  const activeCards = cards.filter((c) => c.enabled !== false);
  const hasRentDayCard = activeCards.some((c) => Boolean(c.rentDayMultiplier));
  const effectiveRentDay = isRentDay && hasRentDayCard && isBiltRentDayDoubleActive(at);

  const bestCardEntry = pickBestDiningCard(activeCards, effectiveRentDay, valuations, normalizedCheck, at);
  const bestCard = bestCardEntry?.card;

  const bestAmexEntry = pickBestAmexMrCard(activeCards);
  const bestAmex = bestAmexEntry?.card;
  const bestAmexMult = bestAmexEntry?.multiplier ?? -1;

  const bestCardMult = bestCardEntry ? bestCardEntry.multiplier : 0;
  const isRentDayWinner = isRentDayBoosted(bestCard, effectiveRentDay, at);
  const bestDiningCard = bestCard ? bestCard.name : 'None';
  const bestDiningCardShort = bestCard ? getCardShortName(bestCard) : '';
  const bestDiningCardPct = bestCardEntry ? bestCardEntry.pct : 0;
  const bestDiningCardExactPct = bestCardEntry ? bestCardEntry.exactPct : 0;
  const bestDiningCardDollars = bestCardEntry ? bestCardEntry.exactDollars : 0;
  const defaultCardPoints = !bestCard
    ? ''
    : bestCard.pointType === 'Cash Back'
      ? `${bestCardMult}% Cash Back`
      : isRentDayWinner
        ? `${bestCardMult}x ${bestCard.pointType} (Rent Day 2x, 1k pt cap)`
        : `${bestCardMult}x ${bestCard.pointType}`;
  const rentDayCapWarning =
    isRentDayWinner && bestCard
      ? buildRentDayCapWarning(bestCard, activeCards, valuations, at)
      : null;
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
    bestDiningCardDollars,
    defaultCardPoints,
    bestCardComponent,
    bestCardIsBilt: Boolean(bestCard && isBiltPointsCard(bestCard)),
    bestAmex,
    bestAmexMult,
    bestAmexShort: bestAmex ? getCardShortName(bestAmex) : '',
    biltCpp: getPointCpp('Bilt Points', valuations),
    amexCpp: getPointCpp('Amex MR', valuations),
    checkDollars: normalizedCheck,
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
  const walletNow = options?.now ?? ruleClock();
  const checkDollars = normalizeCheckDollars(
    options?.checkDollars ?? options?.walletContext?.checkDollars
  );
  const wallet =
    options?.walletContext &&
    (options.checkDollars === undefined || options.walletContext.checkDollars === checkDollars)
      ? options.walletContext
      : prepareWalletContext(cards, isRentDay, valuations, checkDollars, walletNow);
  const {
    bestCard,
    bestCardMult,
    isRentDayWinner,
    bestDiningCard,
    bestDiningCardShort,
    bestDiningCardPct,
    bestDiningCardDollars,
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

  const taxRate =
    options?.taxRate !== undefined && Number.isFinite(options.taxRate) && options.taxRate >= 0
      ? options.taxRate
      : NYC_SALES_TAX_RATE;
  const tipPercent = clampTipPercent(options?.tipPercent ?? DEFAULT_TIP_PERCENT);
  const totalBillMultiplier = 1 + taxRate + tipPercent / 100;
  const fbShare = 1 / totalBillMultiplier;
  const taxAndTipShare = (taxRate + tipPercent / 100) / totalBillMultiplier;
  const fbDollars = checkDollars * fbShare;

  const biltDiningBonusPts = biltEligibleForScoring && venue.bilt ? venue.bilt.baseMultiplier : 0;
  const rawBiltDiningBonusDollars = ((biltDiningBonusPts * biltCpp) / 100) * checkDollars;
  const {
    dollars: biltDiningBonusDollars,
    wasCapped: biltDiningCapped,
    capDollars: biltCapDollars,
  } = clampRewardDollars(rawBiltDiningBonusDollars, resolveRewardCapDollars(venue.bilt));
  const biltDiningBonusPct = roundPercent((biltDiningBonusDollars / checkDollars) * 100);
  const blackbirdFly =
    blackbirdActive && venue.blackbird && venue.blackbird.flyEarn > 0
      ? venue.blackbird.flyEarn
      : 0;
  const rawFlyDollars = (blackbirdFly * FLY_CENTS_PER_TOKEN) / 100;
  const {
    dollars: flyDollars,
    wasCapped: blackbirdCapped,
    capDollars: blackbirdCapDollars,
  } = clampRewardDollars(rawFlyDollars, resolveRewardCapDollars(venue.blackbird));
  const blackbirdFlyExactPct = blackbirdFly > 0 ? (flyDollars / checkDollars) * 100 : 0;
  const blackbirdFlyPct = blackbirdFly > 0 ? roundPercent(blackbirdFlyExactPct) : 0;
  const inKindDiscountPct = clampInKindDiscount(
    options?.inKindCreditDiscountPct ?? DEFAULT_INKIND_CREDIT_DISCOUNT_PCT
  );

  const offerCapWarningsByProgram = new Map<string, RecommendationWarning>();
  const activeOfferCaps: Array<{ program: string; capNote?: string; maxRewardDollars?: number }> = [
    {
      program: 'inKind',
      capNote: inKindActive ? venue.inKind?.capNote : undefined,
      maxRewardDollars: inKindActive ? venue.inKind?.maxRewardDollars : undefined,
    },
    {
      program: 'Seated',
      capNote: seatedActive ? venue.seated?.capNote : undefined,
      maxRewardDollars: seatedActive ? venue.seated?.maxRewardDollars : undefined,
    },
    {
      program: 'Bilt',
      capNote: biltEligibleForScoring ? venue.bilt?.capNote : undefined,
      maxRewardDollars: biltEligibleForScoring ? venue.bilt?.maxRewardDollars : undefined,
    },
    {
      program: 'Resy Rewards',
      capNote: resyActive ? venue.resyRewards?.capNote : undefined,
      maxRewardDollars: resyActive ? venue.resyRewards?.maxRewardDollars : undefined,
    },
    {
      program: 'Blackbird',
      capNote: blackbirdActive ? venue.blackbird?.capNote : undefined,
      maxRewardDollars: blackbirdActive ? venue.blackbird?.maxRewardDollars : undefined,
    },
  ];
  for (const { program, capNote, maxRewardDollars } of activeOfferCaps) {
    const normalizedCap = normalizeRewardCapDollars(maxRewardDollars);
    const label =
      capNote?.trim() ||
      (normalizedCap !== undefined ? `${formatCheckAmount(normalizedCap)} max reward` : '');
    if (label) {
      offerCapWarningsByProgram.set(program, {
        code: 'offer-cap',
        label,
        detail: `${program}: ${label}`,
      });
    }
  }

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

  const buildStackWarnings = ({
    usesRentDayBilt,
    programs,
    usesBiltPoints = false,
  }: {
    usesRentDayBilt: boolean;
    programs: readonly string[];
    usesBiltPoints?: boolean;
  }): RecommendationWarning[] => {
    const stackWarnings: RecommendationWarning[] = [];
    if (usesRentDayBilt && rentDayCapWarning) {
      stackWarnings.push({ ...rentDayCapWarning });
    }
    for (const program of programs) {
      const capWarning = offerCapWarningsByProgram.get(program);
      if (capWarning) stackWarnings.push({ ...capWarning });
    }
    if (usesBiltPoints && includeUnverifiedBilt && biltIsProxy) {
      stackWarnings.push({ ...UNVERIFIED_BILT_PROXY_WARNING });
    }
    return stackWarnings;
  };

  const conflicts = buildVenueConflicts(venue, inKindActive, biltActive, seatedActive, resyActive);
  const scoredCandidates: Array<{ rec: Recommendation; exactDollars: number }> = [];
  const bestCardLayer = bestCard
    ? buildCardLayer(
        bestCard,
        bestCardMult,
        bestDiningCardPct,
        bestDiningCardDollars,
        isRentDayWinner,
        valuations
      )
    : null;
  const buildBiltBonusLayer = (kind: 'program' | 'bonus'): StackBreakdownLayer => ({
    label: kind === 'program' ? 'Bilt Dining' : 'Bilt',
    formula: `${biltIsProxy ? '~' : ''}+${biltDiningBonusPts}x Bilt @ ${formatCpp(biltCpp)}¢${
      biltDiningCapped && biltCapDollars !== undefined ? ` (capped at ${formatCheckAmount(biltCapDollars)})` : ''
    }`,
    percentValue: biltDiningBonusPct,
    estimatedDollars: roundDollars(biltDiningBonusDollars),
    kind,
  });
  const buildBlackbirdBonusLayer = (): StackBreakdownLayer => ({
    label: 'Blackbird',
    formula: `+${blackbirdFly} $FLY on ${formatCheckAmount(checkDollars)} check${
      blackbirdCapped && blackbirdCapDollars !== undefined ? ` (capped at ${formatCheckAmount(blackbirdCapDollars)})` : ''
    }`,
    percentValue: blackbirdFlyPct,
    estimatedDollars: roundDollars(flyDollars),
    kind: 'bonus',
  });

  // 1. inKind
  if (inKindActive && venue.inKind) {
    const bonus = venue.inKind.bonusPercentage;
    const rawInKindDollars = (bonus / 100) * fbDollars;
    const {
      dollars: inKindDollars,
      wasCapped: inKindCapped,
      capDollars: inKindCapDollars,
    } = clampRewardDollars(rawInKindDollars, resolveRewardCapDollars(venue.inKind));
    const inKindDiscountDollars = (inKindDiscountPct / 100) * fbDollars;
    const inKindProgramPct = roundPercent((inKindDollars / checkDollars) * 100);
    const inKindDiscountLayerPct =
      inKindDiscountPct > 0
        ? roundPercent(
            roundPercent(((inKindDollars + inKindDiscountDollars) / checkDollars) * 100) -
              inKindProgramPct
          )
        : 0;
    const hasCardTaxAndTipEarn = Boolean(bestCard) && taxAndTipShare > 0;
    const inKindCardDollars = hasCardTaxAndTipEarn ? bestDiningCardDollars * taxAndTipShare : 0;
    const stackBlackbird = blackbirdFly > 0;
    const exactDollars =
      inKindDollars +
      inKindDiscountDollars +
      inKindCardDollars +
      (stackBlackbird ? flyDollars : 0);
    const rawVal = roundPercent((exactDollars / checkDollars) * 100);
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
      bestCard && showCardLayer
        ? {
            label: bestDiningCardShort,
            formula: `${
              bestCard.pointType === 'Cash Back'
                ? `${bestCardMult}% Cash Back`
                : `${bestCardMult}x ${bestCard.pointType} @ ${formatCpp(getPointCpp(bestCard.pointType, valuations))}¢${isRentDayWinner ? ' (Rent Day)' : ''}`
            } on ${cardLegLabel}`,
            percentValue: inKindCardPct,
            estimatedDollars: roundDollars(inKindCardDollars),
            kind: 'card',
          }
        : null;
    const breakdown: StackBreakdownLayer[] = [
      {
        label: 'inKind',
        formula: `${bonus}% pre-tax F&B bonus${
          inKindCapped && inKindCapDollars !== undefined ? ` (capped at ${formatCheckAmount(inKindCapDollars)})` : ''
        }`,
        percentValue: inKindProgramPct,
        estimatedDollars: roundDollars(inKindDollars),
        kind: 'program',
      },
      ...(inKindDiscountLayerPct > 0
        ? [
            {
              label: 'Credit discount',
              formula: `+${discountDisplay}% user-configured discount (pre-tax F&B)`,
              percentValue: inKindDiscountLayerPct,
              estimatedDollars: roundDollars(inKindDiscountDollars),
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
      bestCard && showCardLayer
        ? `Pay ${cardLegLabel} with ${bestDiningCardShort} (${defaultCardPoints}) for +${formatPercent(inKindCardPct)}% effective on total bill`
        : bestCard
          ? `0% tax & tip assumed — $0 card earn (${bestDiningCardShort})`
          : taxAndTipShare > 0
            ? `Enable a card in My Card Wallet to include card earn on ${cardLegLabel} (inKind bonus covers pre-tax food & beverage only)`
            : 'Enable a card in My Card Wallet to include card earn when paying tax or tip (inKind bonus covers pre-tax food & beverage only)',
    ];
    if (stackBlackbird) {
      details.push(
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} check)`
      );
    }
    const upfrontSavingsPct = roundPercent(bonus + inKindDiscountPct);
    const stackComponents: StackComponent[] = [{ kind: 'platform', label: `inKind ${bonus}%` }];
    if (inKindDiscountPct > 0) {
      stackComponents.push({ kind: 'bonus', label: `+${discountDisplay}% discount` });
    }
    if (stackBlackbird) {
      stackComponents.push({ kind: 'bonus', label: `Blackbird ${blackbirdFly} $FLY` });
    }
    if (bestCardComponent && showCardLayer) stackComponents.push(bestCardComponent);
    scoredCandidates.push({
      exactDollars,
      rec: {
        primaryPlatform: 'inKind',
        headline: `Save ${formatPercent(upfrontSavingsPct)}% upfront with inKind`,
        directive: `Pay in-app with inKind credit (${bonus}% F&B bonus${discountClause}${bestCard && showCardLayer ? ` + ${bestDiningCardShort} on ${cardLegLabel}` : ''})${blackbirdSuffix}`,
        effectiveValue: `~${formatPercent(rawVal)}% back`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        recommendedCardId: bestCard?.id,
        details,
        breakdown,
        warnings: buildStackWarnings({
          usesRentDayBilt: isRentDayWinner && showCardLayer,
          programs: ['inKind'],
        }).map((w) =>
          w.code === 'rent-day-cap' && taxAndTipShare > 0
            ? formatCardOnlyRentDayCapWarning(w, cardLegLabel)
            : w
        ),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(exactDollars),
        checkDollars,
        stackComponents,
      },
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining + Blackbird check-in!)
  if (seatedActive && venue.seated) {
    const baseReward = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const maxReward = venue.seated.maxRewardPercentage;
    const hasRange = maxReward !== undefined && maxReward > baseReward;
    const rateDisplay = hasRange ? `${baseReward}% to ${maxReward}%` : `${baseReward}%`;
    const stackBilt = biltDiningBonusPts > 0;
    const stackBlackbird = blackbirdFly > 0;
    const rawSeatedDollars = (baseReward / 100) * fbDollars;
    const {
      dollars: seatedDollars,
      wasCapped: seatedCapped,
      capDollars: seatedCapDollars,
    } = clampRewardDollars(rawSeatedDollars, resolveRewardCapDollars(venue.seated));
    const exactDollars =
      seatedDollars +
      bestDiningCardDollars +
      (stackBilt ? biltDiningBonusDollars : 0) +
      (stackBlackbird ? flyDollars : 0);
    const rawVal = roundPercent((exactDollars / checkDollars) * 100);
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
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} check)`
      );
    }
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
      {
        label: 'Seated',
        formula: `${hasRange ? `${baseReward}% base pre-tax F&B (up to ${maxReward}%)` : `${baseReward}% pre-tax F&B`}${
          seatedCapped && seatedCapDollars !== undefined ? ` (capped at ${formatCheckAmount(seatedCapDollars)})` : ''
        }`,
        percentValue: seatedFbPct,
        estimatedDollars: roundDollars(seatedDollars),
        kind: 'program',
      },
      ...(bestCardLayer ? [bestCardLayer] : []),
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    scoredCandidates.push({
      exactDollars,
      rec: {
        primaryPlatform: 'Seated',
        headline: `Get ${rateDisplay} back via Seated`,
        directive,
        effectiveValue: `~${formatPercent(rawVal)}% back`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        recommendedCardId: bestCard?.id,
        details,
        breakdown,
        warnings: buildStackWarnings({
          usesRentDayBilt: isRentDayWinner,
          programs: [
            'Seated',
            ...(stackBilt ? ['Bilt'] : []),
            ...(stackBlackbird ? ['Blackbird'] : []),
          ],
          usesBiltPoints: stackBilt,
        }),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(exactDollars),
        checkDollars,
        stackComponents,
      },
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex MR card, stackable with Bilt Neighborhood Dining + Blackbird check-in)
  // Only score Resy Rewards as a winning play when the offer is fresh and the user has an eligible Amex MR card enabled;
  // otherwise skip it so achievable Bilt/Blackbird/Direct Card plays win instead.
  if (resyActive && venue.resyRewards && bestAmex) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const totalMr = bestAmexMult + resyBonus;
    const amexCardPct = roundPercent(bestAmexMult * amexCpp);
    const rawResyBonusDollars = ((resyBonus * amexCpp) / 100) * fbDollars;
    const {
      dollars: resyBonusDollars,
      wasCapped: resyCapped,
      capDollars: resyCapDollars,
    } = clampRewardDollars(rawResyBonusDollars, resolveRewardCapDollars(venue.resyRewards));
    const amexCardDollars = ((bestAmexMult * amexCpp) / 100) * checkDollars;
    const stackBilt = biltDiningBonusPts > 0;
    const stackBlackbird = blackbirdFly > 0;
    const exactDollars =
      resyBonusDollars +
      amexCardDollars +
      (stackBilt ? biltDiningBonusDollars : 0) +
      (stackBlackbird ? flyDollars : 0);
    const rawVal = roundPercent((exactDollars / checkDollars) * 100);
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
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} check)`
      );
    }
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
      {
        label: 'Resy Rewards',
        formula: `+${resyBonus}x Amex MR @ ${formatCpp(amexCpp)}¢ (pre-tax F&B)${
          resyCapped && resyCapDollars !== undefined ? ` (capped at ${formatCheckAmount(resyCapDollars)})` : ''
        }`,
        percentValue: resyBonusPct,
        estimatedDollars: roundDollars(resyBonusDollars),
        kind: 'program',
      },
      {
        label: amexShort,
        formula: `${bestAmexMult}x Amex MR @ ${formatCpp(amexCpp)}¢`,
        percentValue: amexCardPct,
        estimatedDollars: roundDollars(amexCardDollars),
        kind: 'card',
      },
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
      ...(stackBlackbird ? [buildBlackbirdBonusLayer()] : []),
    ];
    scoredCandidates.push({
      exactDollars,
      rec: {
        primaryPlatform: 'Resy Rewards',
        headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
        directive: `Book in Resy iOS Rewards tab, pay with enrolled ${amexShort}${biltClause}${blackbirdSuffix}`,
        effectiveValue: `${totalMr}x MR (~${formatPercent(rawVal)}%)`,
        rawPercentValue: rawVal,
        recommendedCard: bestAmex.name,
        recommendedCardId: bestAmex.id,
        details,
        breakdown,
        warnings: buildStackWarnings({
          usesRentDayBilt: false,
          programs: [
            'Resy Rewards',
            ...(stackBilt ? ['Bilt'] : []),
            ...(stackBlackbird ? ['Blackbird'] : []),
          ],
          usesBiltPoints: stackBilt,
        }),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(exactDollars),
        checkDollars,
        stackComponents,
      },
    });
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked active card + Blackbird check-in)
  if (biltEligibleForScoring && venue.bilt) {
    const basePts = venue.bilt.baseMultiplier;
    const isProxy = biltIsProxy;
    const usingBilt = bestCardIsBilt;
    const totalPts = usingBilt ? roundPercent(basePts + bestCardMult) : basePts;
    const stackBlackbird = blackbirdFly > 0;
    const exactDollars =
      biltDiningBonusDollars + bestDiningCardDollars + (stackBlackbird ? flyDollars : 0);
    const rawVal = roundPercent((exactDollars / checkDollars) * 100);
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
        `Tap the Blackbird puck at arrival to earn +${blackbirdFly} $FLY (~+${formatPercent(blackbirdFlyPct)}% on ${formatCheckAmount(checkDollars)} check)`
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
    scoredCandidates.push({
      exactDollars,
      rec: {
        primaryPlatform: 'Bilt',
        headline,
        directive,
        effectiveValue,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        recommendedCardId: bestCard?.id,
        details,
        breakdown,
        warnings: buildStackWarnings({
          usesRentDayBilt: isRentDayWinner,
          programs: ['Bilt', ...(stackBlackbird ? ['Blackbird'] : [])],
          usesBiltPoints: true,
        }),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(exactDollars),
        checkDollars,
        stackComponents,
      },
    });
  }

  // 5. Blackbird
  if (blackbirdActive && venue.blackbird) {
    const fly = blackbirdFly;
    const flyPct = blackbirdFlyPct;
    const stackBilt = biltDiningBonusPts > 0;
    const exactDollars = flyDollars + bestDiningCardDollars + (stackBilt ? biltDiningBonusDollars : 0);
    const rawVal = roundPercent((exactDollars / checkDollars) * 100);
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
      `Check in via Blackbird at table/counter to earn ${fly} $FLY (~${formatPercent(flyPct)}% on ${formatCheckAmount(checkDollars)} check)`,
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
      {
        label: 'Blackbird',
        formula: `${fly} $FLY on ${formatCheckAmount(checkDollars)} check${
          blackbirdCapped && blackbirdCapDollars !== undefined ? ` (capped at ${formatCheckAmount(blackbirdCapDollars)})` : ''
        }`,
        percentValue: flyPct,
        estimatedDollars: roundDollars(flyDollars),
        kind: 'program',
      },
      ...(bestCardLayer ? [bestCardLayer] : []),
      ...(stackBilt ? [buildBiltBonusLayer('bonus')] : []),
    ];
    scoredCandidates.push({
      exactDollars,
      rec: {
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
        warnings: buildStackWarnings({
          usesRentDayBilt: isRentDayWinner,
          programs: ['Blackbird', ...(stackBilt ? ['Bilt'] : [])],
          usesBiltPoints: stackBilt,
        }),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(exactDollars),
        checkDollars,
        stackComponents,
      },
    });
  }

  // If no platform, direct card
  if (scoredCandidates.length === 0) {
    const hasExcludedUnverifiedBilt = biltActive && !biltEligibleForScoring;
    const directDollars = bestCard ? bestDiningCardDollars : 0;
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
        warnings: buildStackWarnings({
          usesRentDayBilt: isRentDayWinner,
          programs: ['inKind', 'Seated', 'Bilt', 'Resy Rewards', 'Blackbird'],
        }),
        conflicts,
        freshness,
        estimatedDollars: roundDollars(directDollars),
        checkDollars,
        stackComponents: bestCardComponent ? [bestCardComponent] : [],
      },
    ];
  }

  // Sort candidates by exact USD payout descending, preferring card-linked platforms over inKind on exact ties
  scoredCandidates.sort((a, b) => {
    const dollarDiff = b.exactDollars - a.exactDollars;
    if (Math.abs(dollarDiff) > FLOAT_TIE_EPSILON) {
      return dollarDiff;
    }
    return (
      PLATFORM_TIE_BREAK_ORDER[a.rec.primaryPlatform] -
      PLATFORM_TIE_BREAK_ORDER[b.rec.primaryPlatform]
    );
  });
  const candidates = scoredCandidates.map((entry) => entry.rec);

  if (candidates.length > 1) {
    const top = candidates[0];
    const runnerUp = candidates[1];
    const topMargin = roundPercent(top.rawPercentValue - runnerUp.rawPercentValue);
    top.marginVsNextPct = topMargin;
    top.runnerUpPlatform = runnerUp.primaryPlatform;
    top.isExactTie = Math.abs(scoredCandidates[0].exactDollars - scoredCandidates[1].exactDollars) <= 1e-9;
    for (let i = 1; i < candidates.length; i++) {
      const gap = roundPercent(candidates[i].rawPercentValue - top.rawPercentValue);
      candidates[i].marginVsNextPct = gap;
      candidates[i].isExactTie =
        Math.abs(scoredCandidates[i].exactDollars - scoredCandidates[0].exactDollars) <= 1e-9;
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
  const overallValue = overallBest?.estimatedDollars ?? overallBest?.rawPercentValue ?? 0;
  const stackValue = stack?.estimatedDollars ?? stack?.rawPercentValue ?? 0;
  const higherOverallStack =
    overallBest &&
    overallBest.primaryPlatform !== stack.primaryPlatform &&
    overallValue > stackValue + 1e-9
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
