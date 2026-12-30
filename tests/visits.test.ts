import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { USER_CARDS, VENUES } from '../src/data/venues';
import { calculateRankedStacks } from '../src/utils/calculator';
import {
  addDays,
  bookingFor,
  buildRewards,
  canMarkMissing,
  carryStatus,
  describeEstimate,
  lastDayToUseInKindCredit,
  mealDate,
  middayOf,
  parseBill,
  rewardState,
  summarizeAttention,
  supportNote,
  type Visit,
  type VisitReward,
} from '../src/utils/visits';
import {
  PLACES_KEY,
  VISITS_KEY,
  createBackup,
  loadPlaces,
  loadVisits,
  mergeById,
  parseBackup,
  updatePlaces,
  updateVisits,
} from '../src/utils/personalStorage';
import { clearAppStorage } from '../src/utils/storage';
import type { CardProfile, Venue } from '../src/types';
import { createVenue } from './testFixtures';

const NO_OFFERS = { seated: undefined, bilt: undefined };
const verifiedBilt = { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true };

function rewardsFor(venue: Venue, platform: string, date: string, { cards = USER_CARDS, rentDay = false } = {}) {
  const stacks = calculateRankedStacks(venue, cards, rentDay, { asOf: date, now: middayOf(date) });
  const stack = stacks.find((s) => s.primaryPlatform === platform);
  assert.ok(stack, `${platform} stack exists`);
  return buildRewards(venue, stack, cards.find((c) => c.id === stack.recommendedCardId), date, rentDay);
}

function visit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: 'v1', venueId: 'sample', venueName: 'Sample Trattoria', date: '2026-12-10', platform: 'Bilt',
    cardName: 'Amex Gold', bill: null, tipPercent: 20, rewards: [], ...overrides,
  };
}
function reward(overrides: Partial<VisitReward> = {}): VisitReward {
  return { program: 'Bilt', basis: { kind: 'points', rate: 5, of: 'bill' }, expectedBy: '2026-12-17', status: 'waiting', ...overrides };
}

describe('visit rewards', () => {
  it('dates each reward from its published window and never invents one', () => {
    const venue = createVenue({
      ...NO_OFFERS, bilt: verifiedBilt, blackbird: { available: true, flyEarn: 200 },
    });
    const rewards = rewardsFor(venue, 'Bilt', '2026-12-10');
    assert.deepEqual(rewards.map((r) => [r.program, r.expectedBy]), [['Bilt', '2026-12-17'], ['Blackbird', null]]);

    const inKind = createVenue({ ...NO_OFFERS, inKind: { available: true, bonusPercentage: 20 } });
    assert.deepEqual(rewardsFor(inKind, 'inKind', '2026-12-31').map((r) => r.expectedBy), ['2027-01-01']);

    const resy = createVenue({ ...NO_OFFERS, resyRewards: { available: true, bonusMultiplier: 4 } });
    assert.deepEqual(rewardsFor(resy, 'Resy Rewards', '2026-12-10').map((r) => r.expectedBy), [addDays('2026-12-10', 84)]);

    const seated = createVenue({ bilt: undefined });
    assert.deepEqual(rewardsFor(seated, 'Seated', '2026-12-10').map((r) => [r.program, r.expectedBy]), [['Seated', null]]);
  });

  it('tracks only programs in the chosen stack, so an unverified Bilt listing is never promised', () => {
    const proxy = createVenue({ bilt: { ...verifiedBilt, verified: false } });
    assert.deepEqual(rewardsFor(proxy, 'Seated', '2026-12-10').map((r) => r.program), ['Seated']);
  });

  it('adds the capped Rent Day bonus only for a Bilt card paid directly on a live Rent Day', () => {
    const venue = createVenue({ ...NO_OFFERS, bilt: verifiedBilt, inKind: { available: true, bonusPercentage: 20 } });
    const biltOnly: CardProfile[] = USER_CARDS.filter((c) => c.id === 'bilt');
    const jan1 = rewardsFor(venue, 'Bilt', '2027-01-01', { cards: biltOnly, rentDay: true });
    const bonus = jan1.find((r) => r.program === 'Bilt Rent Day');
    assert.ok(bonus);
    assert.equal(describeEstimate(bonus, { bill: 900, tipPercent: 20 }), 'Up to 1,000 extra Bilt points');
    const programs = (platform: string, date: string, rentDay: boolean) =>
      rewardsFor(venue, platform, date, { cards: biltOnly, rentDay }).map((r) => r.program);
    assert.deepEqual(programs('inKind', '2027-01-01', true), ['inKind']);
    assert.deepEqual(programs('Bilt', '2027-02-01', true), ['Bilt'], 'offer ended Jan 1, 2027');
  });

  it('estimates food-only programs before tax and tip, and Bilt on the whole bill', () => {
    const bill = { bill: 128.88, tipPercent: 20 };
    assert.equal(describeEstimate(reward({ program: 'inKind', basis: { kind: 'percent', rate: 20 } }), bill), 'About $20.00 in inKind credit');
    assert.equal(
      describeEstimate(reward({ program: 'Resy Rewards', basis: { kind: 'points', rate: 4, of: 'food' } }), bill),
      'About 400 extra Amex points'
    );
    assert.equal(describeEstimate(reward(), bill), 'Up to 644 Bilt points');
    assert.equal(describeEstimate(reward(), { bill: null, tipPercent: 20 }), 'Up to 5x Bilt points');
  });

  it('builds rewards for every way to pay at every catalog restaurant without a gap', () => {
    const at = middayOf('2026-12-29');
    for (const venue of VENUES) {
      for (const stack of calculateRankedStacks(venue, USER_CARDS, false, { now: at })) {
        const rewards = buildRewards(venue, stack, USER_CARDS.find((c) => c.id === stack.recommendedCardId), '2026-12-29', false);
        const layers = stack.breakdown.filter((l) => l.kind !== 'card' && l.percentValue > 0).length;
        assert.equal(rewards.length, layers, `${venue.id} via ${stack.primaryPlatform}`);
        for (const r of rewards) assert.doesNotMatch(describeEstimate(r, { bill: 100, tipPercent: 20 }), /NaN|undefined/);
      }
    }
  });
});

describe('reward state over time', () => {
  it('waits through the expected day, turns late the day after, and only then offers Missing', () => {
    const r = reward();
    assert.equal(rewardState(r, '2026-12-10', '2026-12-17').text, 'Expected by Dec 17');
    assert.equal(canMarkMissing(r, '2026-12-10', '2026-12-17'), false);
    const late = rewardState(r, '2026-12-10', '2026-12-18');
    assert.deepEqual([late.text, late.needsLook], ['Not posted yet, expected by Dec 17', true]);
    assert.equal(canMarkMissing(r, '2026-12-10', '2026-12-18'), true);
  });

  it('asks about undated programs from the next day without calling them late', () => {
    const r = reward({ program: 'Seated', expectedBy: null });
    assert.equal(rewardState(r, '2026-12-10', '2026-12-10').needsLook, false);
    const next = rewardState(r, '2026-12-10', '2026-12-11');
    assert.deepEqual([next.tone, next.text], ['check', 'Is it in your Seated app?']);
  });

  it('warns two weeks before posted inKind credit expires, until it is used', () => {
    assert.equal(lastDayToUseInKindCredit('2026-10-15'), '2026-12-31');
    assert.equal(lastDayToUseInKindCredit('2026-12-31'), '2027-02-28');
    const r = reward({ program: 'inKind', status: 'posted' });
    assert.equal(rewardState(r, '2026-10-15', '2026-12-16').needsLook, false);
    assert.equal(rewardState(r, '2026-10-15', '2026-12-17').needsLook, true);
    assert.equal(rewardState({ ...r, used: true }, '2026-10-15', '2026-12-17').needsLook, false);
    assert.equal(rewardState(r, '2026-10-15', '2027-01-01').text, 'Expired after Dec 31, 2026');
  });

  it('summarizes one reward by name and several by count', () => {
    const one = [visit({ rewards: [reward()] })];
    assert.equal(summarizeAttention(one, '2026-12-17').summary, null);
    assert.equal(summarizeAttention(one, '2026-12-18').summary, 'Bilt Dining points from Sample Trattoria are late');
    const two = [visit({ rewards: [reward(), reward({ program: 'Seated', expectedBy: null })] })];
    assert.equal(summarizeAttention(two, '2026-12-18').summary, '2 rewards need a look');
  });

  it('keeps settled rewards through an edit but re-opens Missing when the date was wrong', () => {
    const before = [reward({ status: 'posted' }), reward({ program: 'Blackbird', status: 'missing' })];
    const next = [reward(), reward({ program: 'Blackbird' })];
    assert.deepEqual(carryStatus(next, before, true).map((r) => r.status), ['posted', 'missing']);
    assert.deepEqual(carryStatus(next, before, false).map((r) => r.status), ['posted', 'waiting']);
  });
});

describe('visit helpers', () => {
  it('counts a meal logged after midnight as the evening before', () => {
    assert.equal(mealDate(new Date('2026-12-11T05:30:00Z')), '2026-12-10'); // 12:30 AM ET
    assert.equal(mealDate(new Date('2026-12-11T09:30:00Z')), '2026-12-11'); // 4:30 AM ET
  });

  it('reads bills typed with symbols and rejects anything else', () => {
    assert.equal(parseBill('$1,284.50'), 1284.5);
    for (const bad of ['', '0', '-5', 'abc', '12.345', '1e3', '999999999']) assert.equal(parseBill(bad), null, bad);
  });

  it('hides booking links that would forfeit the recommended reward', () => {
    const url = 'https://example.com/book';
    const resy = createVenue({ ...NO_OFFERS, resyRewards: { available: true, bonusMultiplier: 4 } });
    const now = middayOf('2026-12-10');
    const best = (v: Venue) => calculateRankedStacks(v, USER_CARDS, false, { asOf: '2026-12-10', now })[0];
    assert.deepEqual(bookingFor(resy, best(resy), url), {});
    assert.match(best(resy).directive, /Rewards tab/);
    const inSeated = createVenue({ bilt: undefined, seated: { available: true, rewardPercentage: 30, bookingRequired: true } });
    assert.equal(bookingFor(inSeated, best(inSeated), url).url, undefined);
    const plain = createVenue({ bilt: undefined });
    assert.deepEqual(bookingFor(plain, best(plain), url), { url });
  });

  it('writes a support note with only what the visit knows', () => {
    const note = supportNote(visit({ bill: 120 }), reward());
    assert.match(note, /Sample Trattoria on Dec 10, 2026/);
    assert.match(note, /\$120/);
    assert.doesNotMatch(supportNote(visit({ cardName: '' }), reward()), /paid with|total bill/);
  });
});

describe('personal storage', () => {
  let store: Map<string, string>;
  let full = false;
  beforeEach(() => {
    store = new Map();
    full = false;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, writable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { if (full) throw new Error('quota'); store.set(k, v); },
        removeItem: (k: string) => store.delete(k),
      },
    });
  });

  it('round-trips visits and drops only the damaged entries', () => {
    const good = visit({ bill: 80, rewards: [reward(), reward({ program: 'Blackbird', basis: { kind: 'flat', amount: 200 }, expectedBy: null })] });
    updateVisits(() => [good]);
    assert.deepEqual(loadVisits(), [good]);
    store.set(VISITS_KEY, JSON.stringify([good, null, { id: 'x' }, { ...good, id: 'v2', date: '2026-02-31' }, { ...good, id: 'v3', rewards: [{ program: 'constructor' }] }]));
    assert.deepEqual(loadVisits().map((v) => [v.id, v.rewards.length]), [['v1', 2], ['v3', 0]]);
  });

  it('sets unreadable data aside instead of overwriting it', () => {
    store.set(VISITS_KEY, '{broken');
    updateVisits((current) => [...current, visit()]);
    assert.equal(store.get(`${VISITS_KEY}_unreadable`), '{broken');
    assert.equal(loadVisits().length, 1);
  });

  it('merges with what another tab saved, and keeps unsaved changes when storage is full', () => {
    updatePlaces(() => [{ id: 'a', name: 'A' }]);
    store.set(PLACES_KEY, JSON.stringify([{ id: 'a', name: 'A' }, { id: 'other-tab', name: 'B' }]));
    assert.deepEqual(updatePlaces((c) => [...c, { id: 'c', name: 'C' }]).items.map((p) => p.id), ['a', 'other-tab', 'c']);
    full = true;
    assert.equal(updatePlaces((c) => [...c, { id: 'd', name: 'D' }]).saved, false);
    full = false;
    const { items, saved } = updatePlaces((c) => [...c, { id: 'e', name: 'E' }]);
    assert.deepEqual([items.map((p) => p.id), saved], [['a', 'other-tab', 'c', 'd', 'e'], true]);
  });

  it("survives the error screen's reset", () => {
    updatePlaces(() => [{ id: 'a', name: 'A' }]);
    updateVisits(() => [visit()]);
    clearAppStorage();
    assert.deepEqual([loadPlaces().length, loadVisits().length], [1, 1]);
  });

  it('restores a backup without overwriting newer entries, and refuses other files', () => {
    const backup = parseBackup(createBackup([{ id: 'a', name: 'A' }], [visit(), visit({ id: 'v2' })]));
    assert.ok(backup);
    const merged = mergeById([visit({ bill: 50 })], backup.visits);
    assert.deepEqual(merged.map((v) => [v.id, v.bill]), [['v1', 50], ['v2', null]]);
    for (const other of ['', '[]', '{"visits":[]}', 'null']) assert.equal(parseBackup(other), null);
  });
});
