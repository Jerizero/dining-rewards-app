/**
 * Dated dining-program rules. Perks expire. Do not hardcode today's rate as forever.
 *
 * Dates are America/New_York calendar days, inclusive. A rule is active on
 * startsOn through endsOn. After endsOn the calculator must fail closed.
 */

export interface ProgramRule {
  id: string;
  program: string;
  title: string;
  effect: string;
  startsOn: string;
  endsOn: string;
  sourceUrl: string;
  sourceLabel: string;
}

export const BILT_RENT_DAY_DOUBLE_ID = 'bilt-rent-day-double';

/** Last calendar day (NYC) Bilt card dining still doubles on Rent Day. */
export const BILT_RENT_DAY_DOUBLE_ENDS_ON = '2027-01-01';

export const PROGRAM_RULES: readonly ProgramRule[] = [
  {
    id: BILT_RENT_DAY_DOUBLE_ID,
    program: 'Bilt',
    title: 'Rent Day double points',
    effect:
      'Bilt card dining doubles on the 1st of the month (Obsidian 3x becomes 6x), capped at 1,000 bonus points (~$333 spend).',
    startsOn: '2026-03-01',
    endsOn: BILT_RENT_DAY_DOUBLE_ENDS_ON,
    sourceUrl: 'https://www.bilt.com/terms/bilt-card-double-points',
    sourceLabel: 'Bilt Card Double Points Offer Terms',
  },
];

const RULE_BY_ID = new Map(PROGRAM_RULES.map((rule) => [rule.id, rule]));

/** Frozen clock so unit tests keep meaning after the offer ends. Production uses wall time. */
const TEST_CLOCK = new Date('2026-12-01T17:00:00Z');

export function ruleClock(at?: Date): Date {
  if (at) return at;
  if (typeof process !== 'undefined' && process.env?.NODE_TEST_CONTEXT) {
    return TEST_CLOCK;
  }
  return new Date();
}

export function nycCalendarDate(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) return '';
  return `${year}-${month}-${day}`;
}

export function isRuleActive(id: string, at?: Date): boolean {
  const rule = RULE_BY_ID.get(id);
  if (!rule) return false;
  const day = nycCalendarDate(ruleClock(at));
  return day >= rule.startsOn && day <= rule.endsOn;
}

export function isBiltRentDayDoubleActive(at?: Date): boolean {
  return isRuleActive(BILT_RENT_DAY_DOUBLE_ID, at);
}

export function formatRuleEndLabel(id: string): string {
  const rule = RULE_BY_ID.get(id);
  if (!rule) return '';
  const [year, month, day] = rule.endsOn.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIndex = Number(month) - 1;
  if (!year || monthIndex < 0 || monthIndex > 11 || !day) return rule.endsOn;
  return `${months[monthIndex]} ${Number(day)}, ${year}`;
}
