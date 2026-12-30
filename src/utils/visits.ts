/**
 * Visit log rules: what a meal should earn, when it should arrive, and what to check if it
 * doesn't. Pure functions only; storage lives in personalStorage.ts.
 *
 * Every window and rule below comes from a program's own terms or a named report. A program
 * that publishes no posting time gets `expectedBy: null`, never a guessed date.
 */
import { nycCalendarDate } from '../data/programRules';
import type { CardProfile, Recommendation, Venue } from '../types';
import {
  NYC_SALES_TAX_RATE,
  formatPercent,
  getCardShortName,
  isBiltPointsCard,
  isRentDayBoosted,
} from './calculator';

export type RewardProgram = 'inKind' | 'Seated' | 'Bilt' | 'Bilt Rent Day' | 'Resy Rewards' | 'Blackbird';
export type RewardStatus = 'waiting' | 'posted' | 'missing' | 'closed';

/** How a reward scales. Dollar and point figures are derived, so a bill added later just works. */
export type RewardBasis =
  | { kind: 'percent'; rate: number }
  | { kind: 'points'; rate: number; of: 'food' | 'bill'; cap?: number }
  | { kind: 'flat'; amount: number };

export interface VisitReward {
  program: RewardProgram;
  basis: RewardBasis;
  /** NYC calendar day, or null when the program publishes no posting time. */
  expectedBy: string | null;
  status: RewardStatus;
  /** inKind credit only: spent, so stop reminding about its expiry. */
  used?: boolean;
}

export interface Visit {
  id: string;
  venueId: string;
  venueName: string;
  /** NYC calendar day of the meal. */
  date: string;
  /** Recommendation platform chosen, or 'none' when paid another way. */
  platform: string;
  cardName: string;
  bill: number | null;
  tipPercent: number;
  rewards: VisitReward[];
}

interface ProgramFacts {
  name: string;
  app: string;
  /** Days after the visit, or null when nothing is published. */
  postsWithinDays: number | null;
  timing: string;
  checks: string[];
}

const NOT_PAID_IN_INKIND = 'You paid the restaurant directly. A bill paid in the inKind app earns inKind credit instead.';

export const PROGRAM_FACTS: Record<RewardProgram, ProgramFacts> = {
  inKind: {
    name: 'inKind credit',
    app: 'inKind',
    postsWithinDays: 1,
    timing: 'inKind credit is reported to land within 24 hours.',
    checks: [
      'You paid in the inKind app, not with a card at the table.',
      'Tip, fees and anything covered by inKind balance earn nothing.',
    ],
  },
  Seated: {
    name: 'Seated reward',
    app: 'Seated',
    postsWithinDays: null,
    timing: "Seated doesn't publish a posting time.",
    checks: [
      "You activated this restaurant's offer in Seated that calendar month, before paying.",
      'You paid with the card linked in Seated.',
      NOT_PAID_IN_INKIND,
    ],
  },
  Bilt: {
    name: 'Bilt Dining points',
    app: 'Bilt',
    postsWithinDays: 7,
    timing: 'Bilt says up to 7 days.',
    checks: [
      'The card was linked in Bilt before you paid.',
      "The card isn't in another dining program, like AAdvantage or Rakuten Dining. A card can only be in one.",
      'You ate in. Delivery orders earn nothing, and sister locations may not count.',
      'Bilt may hold back points on a single bill over $2,500.',
      NOT_PAID_IN_INKIND,
    ],
  },
  'Bilt Rent Day': {
    name: 'Rent Day bonus points',
    app: 'Bilt',
    postsWithinDays: 7,
    timing: 'Bilt says up to 7 days.',
    checks: [
      'You paid with the Bilt card itself.',
      "You hadn't already reached the 1,000 bonus points Bilt allows each month.",
    ],
  },
  'Resy Rewards': {
    name: 'Resy Rewards points',
    app: 'Amex',
    postsWithinDays: 84,
    timing: 'Reported as up to 12 weeks after the reservation.',
    checks: [
      "You booked in the Rewards tab of Resy's iPhone app. Other Resy bookings and walk-ins earn nothing.",
      'You paid with the same enrolled Amex you picked when booking.',
      'You ate at the date and time you booked.',
      NOT_PAID_IN_INKIND,
    ],
  },
  Blackbird: {
    name: 'Blackbird FLY',
    app: 'Blackbird',
    postsWithinDays: null,
    timing: "Blackbird doesn't publish a posting time.",
    checks: ['You tapped the Blackbird puck or checked in during the visit.'],
  },
};

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXPIRY_WARNING_DAYS = 14;
const MAX_BILL = 100_000;

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Until 4 AM in New York, "tonight" still means the evening before. */
export function mealDate(now: Date): string {
  return nycCalendarDate(new Date(now.getTime() - 4 * 3_600_000));
}

/** A moment safely inside that New York calendar day, for rules that take a Date. */
export function middayOf(date: string): Date {
  return new Date(`${date}T17:00:00Z`);
}

export function formatDay(date: string, today?: string): string {
  const sameYear = !today || today.slice(0, 4) === date.slice(0, 4);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Accepts "84", "84.50", "$1,284.50". Empty or unusable input is "no bill", never zero. */
export function parseBill(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 && value <= MAX_BILL ? value : null;
}

/** inKind credit expires on the 1st, two full calendar months after the month it was earned. */
export function lastDayToUseInKindCredit(visitDate: string): string {
  const [year, month] = visitDate.split('-').map(Number);
  return new Date(Date.UTC(year, month + 2, 0)).toISOString().slice(0, 10);
}

/** Rewards a logged meal should earn, read from the same stack the card shows. */
export function buildRewards(
  venue: Venue,
  stack: Recommendation,
  card: CardProfile | undefined,
  date: string,
  isRentDay: boolean
): VisitReward[] {
  const inStack = new Set(stack.breakdown.filter((l) => l.kind !== 'card').map((l) => l.label));
  const rewards: VisitReward[] = [];
  const add = (program: RewardProgram, basis: RewardBasis) => {
    const days = PROGRAM_FACTS[program].postsWithinDays;
    rewards.push({ program, basis, expectedBy: days === null ? null : addDays(date, days), status: 'waiting' });
  };

  if (inStack.has('inKind') && venue.inKind) add('inKind', { kind: 'percent', rate: venue.inKind.bonusPercentage });
  if (inStack.has('Seated') && venue.seated) {
    add('Seated', { kind: 'percent', rate: venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage });
  }
  if (inStack.has('Resy Rewards') && venue.resyRewards) {
    add('Resy Rewards', { kind: 'points', rate: venue.resyRewards.bonusMultiplier || 4, of: 'food' });
  }
  if ((inStack.has('Bilt') || inStack.has('Bilt Dining')) && venue.bilt) {
    add('Bilt', { kind: 'points', rate: venue.bilt.baseMultiplier, of: 'bill' });
  }
  if (inStack.has('Blackbird') && venue.blackbird) add('Blackbird', { kind: 'flat', amount: venue.blackbird.flyEarn });
  // Paying in the inKind app only puts tax and tip on the card, so no Rent Day line there.
  if (stack.primaryPlatform !== 'inKind' && card && isRentDayBoosted(card, isRentDay, middayOf(date))) {
    add('Bilt Rent Day', {
      kind: 'points',
      rate: (card.rentDayMultiplier ?? card.diningMultiplier) - card.diningMultiplier,
      of: 'bill',
      cap: 1000,
    });
  }
  return rewards;
}

/** Keeps what was already settled when an edit re-derives the rewards. */
export function carryStatus(next: VisitReward[], previous: VisitReward[], sameDate: boolean): VisitReward[] {
  return next.map((reward) => {
    const before = previous.find((r) => r.program === reward.program);
    if (!before) return reward;
    // "Missing" was judged against the old date, so a corrected date starts the wait again.
    if (before.status === 'missing' && !sameDate) return reward;
    return { ...reward, status: before.status, ...(before.used ? { used: true } : {}) };
  });
}

function foodShare(tipPercent: number): number {
  return 1 / (1 + NYC_SALES_TAX_RATE + tipPercent / 100);
}

const money = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: value < 100 ? 2 : 0 });

const CURRENCY: Record<RewardProgram, string> = {
  inKind: 'inKind credit',
  Seated: 'Seated gift card value',
  Bilt: 'Bilt points',
  'Bilt Rent Day': 'extra Bilt points',
  'Resy Rewards': 'extra Amex points',
  Blackbird: 'FLY',
};

/** Always an estimate: "about", or "up to" where the program sets the rate at payment. */
export function describeEstimate(reward: VisitReward, visit: Pick<Visit, 'bill' | 'tipPercent'>): string {
  const { basis, program } = reward;
  const unit = CURRENCY[program];
  if (basis.kind === 'flat') return `About ${basis.amount} ${unit}`;
  const hedge = program === 'Bilt' || program === 'Bilt Rent Day' ? 'Up to' : 'About';
  if (visit.bill === null) {
    return basis.kind === 'percent'
      ? `${hedge} ${formatPercent(basis.rate)}% of food and drink in ${unit}`
      : `${hedge} ${formatPercent(basis.rate)}x ${unit}${basis.of === 'food' ? ' on food and drink' : ''}`;
  }
  const food = visit.bill * foodShare(visit.tipPercent);
  if (basis.kind === 'percent') return `${hedge} ${money((food * basis.rate) / 100)} in ${unit}`;
  const points = Math.round((basis.of === 'food' ? food : visit.bill) * basis.rate);
  return `${hedge} ${Math.min(points, basis.cap ?? Infinity).toLocaleString('en-US')} ${unit}`;
}

export type RewardTone = 'waiting' | 'check' | 'late' | 'missing' | 'posted' | 'closed';

/** One place decides both the words and whether a reward needs a look, so they can't disagree. */
export function rewardState(
  reward: VisitReward,
  visitDate: string,
  today: string
): { tone: RewardTone; text: string; needsLook: boolean } {
  const { status, expectedBy, program } = reward;
  if (status === 'closed') return { tone: 'closed', text: 'Closed without it', needsLook: false };
  if (status === 'missing') return { tone: 'missing', text: 'Missing', needsLook: true };
  if (status === 'posted') {
    if (program !== 'inKind' || reward.used) {
      return { tone: 'posted', text: reward.used ? 'Posted and used' : 'Posted', needsLook: false };
    }
    const lastDay = lastDayToUseInKindCredit(visitDate);
    if (today > lastDay) return { tone: 'closed', text: `Expired after ${formatDay(lastDay, today)}`, needsLook: false };
    return {
      tone: 'posted',
      text: `Posted. Use it by ${formatDay(lastDay, today)}`,
      needsLook: today >= addDays(lastDay, -EXPIRY_WARNING_DAYS),
    };
  }
  if (expectedBy === null) {
    const ready = today > visitDate;
    return {
      tone: ready ? 'check' : 'waiting',
      text: ready ? `Is it in your ${PROGRAM_FACTS[program].app} app?` : `Check your ${PROGRAM_FACTS[program].app} app tomorrow`,
      needsLook: ready,
    };
  }
  return today > expectedBy
    ? { tone: 'late', text: `Not posted yet, expected by ${formatDay(expectedBy, today)}`, needsLook: true }
    : { tone: 'waiting', text: `Expected by ${formatDay(expectedBy, today)}`, needsLook: false };
}

/** "Missing" is only offered once a reward could reasonably have arrived. */
export function canMarkMissing(reward: VisitReward, visitDate: string, today: string): boolean {
  const { tone } = rewardState(reward, visitDate, today);
  return tone === 'late' || tone === 'check';
}

export interface VisitAttention {
  count: number;
  /** One line for the home screen, or null when nothing needs a look. */
  summary: string | null;
}

export function visitNeedsLook(visit: Visit, today: string): boolean {
  return visit.rewards.some((r) => rewardState(r, visit.date, today).needsLook);
}

export function summarizeAttention(visits: Visit[], today: string): VisitAttention {
  const open = visits.flatMap((visit) =>
    visit.rewards
      .map((reward) => ({ visit, reward, state: rewardState(reward, visit.date, today) }))
      .filter(({ state }) => state.needsLook)
  );
  if (open.length === 0) return { count: 0, summary: null };
  if (open.length > 1) return { count: open.length, summary: `${open.length} rewards need a look` };
  const { visit, reward, state } = open[0];
  const { name } = PROGRAM_FACTS[reward.program];
  const summary =
    state.tone === 'late'
      ? `${name} from ${visit.venueName} ${/points$|FLY$/.test(name) ? 'are' : 'is'} late`
      : state.tone === 'posted'
        ? `Use your ${visit.venueName} ${name} by ${formatDay(lastDayToUseInKindCredit(visit.date), today)}`
        : state.tone === 'missing'
          ? `Still missing from ${visit.venueName}: ${name}`
          : `Did your ${visit.venueName} ${name} arrive?`;
  return { count: 1, summary };
}

export function supportNote(visit: Visit, reward: VisitReward): string {
  const { name } = PROGRAM_FACTS[reward.program];
  const bill = visit.bill === null ? '' : ` The total bill was ${money(visit.bill)}.`;
  const card = visit.cardName ? ` I paid with my ${visit.cardName}.` : '';
  return `Hi, I ate at ${visit.venueName} on ${formatDay(visit.date, '0000')}, and I don't see my ${name}.${bill}${card} Could you check whether the visit qualified, and tell me what's missing if it didn't?`;
}

/** One line per way to pay, in the order the app ranks them. */
export function describeWayToPay(stack: Recommendation, cards: CardProfile[]): string {
  const card = cards.find((c) => c.id === stack.recommendedCardId);
  const cardName = card ? getCardShortName(card) : '';
  switch (stack.primaryPlatform) {
    case 'inKind':
      return 'In the inKind app';
    case 'Direct Card':
      return cardName ? `With ${cardName}` : 'With a card';
    case 'Resy Rewards':
      return `Booked in Resy's Rewards tab${cardName ? `, paid with ${cardName}` : ''}`;
    case 'Blackbird':
      return `Blackbird check-in${cardName ? ` and ${cardName}` : ''}`;
    case 'Bilt':
      return card && isBiltPointsCard(card) ? `With ${cardName}` : `${cardName || 'A card'} linked in Bilt`;
    default:
      return `${stack.primaryPlatform}${cardName ? ` and ${cardName}` : ''}`;
  }
}

/**
 * Where to book without losing the reward the app just recommended. A third-party link
 * forfeits Resy Rewards everywhere, and Seated where the venue must be booked in its app.
 */
export function bookingFor(
  venue: Venue,
  stack: Recommendation,
  safeUrl: string | undefined
): { url?: string; note?: string } {
  if (stack.primaryPlatform === 'Resy Rewards') return {}; // The directive already says where to book.
  if (stack.primaryPlatform === 'Seated' && venue.seated?.bookingRequired) return { note: 'Book inside the Seated app' };
  return safeUrl ? { url: safeUrl } : {};
}

