import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BILT_RENT_DAY_DOUBLE_ENDS_ON,
  formatRuleEndLabel,
  isBiltRentDayDoubleActive,
  isRuleActive,
  nycCalendarDate,
  PROGRAM_RULES,
} from '../src/data/programRules';
import { getEffectiveCardMultiplier, isRentDayBoosted } from '../src/utils/calculator';
import type { CardProfile } from '../src/types';

const bilt: CardProfile = {
  id: 'bilt',
  name: 'Bilt Mastercard',
  diningMultiplier: 3,
  rentDayMultiplier: 6,
  pointType: 'Bilt Points',
  enabled: true,
};

test('Bilt Rent Day double is a dated rule sourced to official terms', () => {
  const rule = PROGRAM_RULES.find((r) => r.id === 'bilt-rent-day-double');
  assert.ok(rule);
  assert.equal(rule?.startsOn, '2026-03-01');
  assert.equal(rule?.endsOn, '2027-01-01');
  assert.equal(rule?.endsOn, BILT_RENT_DAY_DOUBLE_ENDS_ON);
  assert.equal(rule?.sourceUrl, 'https://www.bilt.com/terms/bilt-card-double-points');
});

test('nycCalendarDate uses America/New_York, not UTC', () => {
  // 2027-01-02 04:30 UTC is still Jan 1 evening in New York
  assert.equal(nycCalendarDate(new Date('2027-01-02T04:30:00Z')), '2027-01-01');
  assert.equal(nycCalendarDate(new Date('2027-01-02T05:30:00Z')), '2027-01-02');
});

test('Bilt Rent Day 2x is on for Dec 1 2026 and Jan 1 2027, off the next day', () => {
  assert.equal(isBiltRentDayDoubleActive(new Date('2026-12-01T17:00:00Z')), true);
  assert.equal(isBiltRentDayDoubleActive(new Date('2027-01-01T17:00:00Z')), true);
  assert.equal(isBiltRentDayDoubleActive(new Date('2027-01-02T17:00:00Z')), false);
  assert.equal(isBiltRentDayDoubleActive(new Date('2026-02-01T17:00:00Z')), false);
  assert.equal(isRuleActive('missing-rule', new Date('2026-12-01T17:00:00Z')), false);
});

test('formatRuleEndLabel is a readable last day', () => {
  assert.equal(formatRuleEndLabel('bilt-rent-day-double'), 'Jan 1, 2027');
});

test('calculator uses 6x on last Rent Day and 3x the day after', () => {
  const lastDay = new Date('2027-01-01T17:00:00Z');
  const nextDay = new Date('2027-01-02T17:00:00Z');
  assert.equal(getEffectiveCardMultiplier(bilt, true, lastDay), 6);
  assert.equal(isRentDayBoosted(bilt, true, lastDay), true);
  assert.equal(getEffectiveCardMultiplier(bilt, true, nextDay), 3);
  assert.equal(isRentDayBoosted(bilt, true, nextDay), false);
  assert.equal(getEffectiveCardMultiplier(bilt, false, lastDay), 3);
});
