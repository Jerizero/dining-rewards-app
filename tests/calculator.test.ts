import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isOpenNow,
  formatHours,
  calculateDistance,
  formatDistance,
  calculateBestStack,
} from '../src/utils/calculator';
import {
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  resetHiddenVenues,
} from '../src/utils/storage';
import type { CardProfile, Venue } from '../src/types';

const baseVenue: Venue = {
  id: 'v-1',
  name: 'Test Bistro',
  neighborhood: 'West Village',
  cuisine: 'Bistro',
  priceRange: '$$',
  address: '123 Bleecker St',
  lat: 40.7306,
  lng: -74.0021,
  tags: [],
};

const cards: CardProfile[] = [
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt', enabled: true },
];

test('isOpenNow respects standard and overnight carry-over windows', () => {
  const fridayHours = [{ days: [5], openHour: 17, closeHour: 26 }]; // Friday 5 PM -> Sat 2 AM
  const fri8pm = new Date(2026, 10, 13, 20, 0); // Friday Nov 13 2026
  const sat1am = new Date(2026, 10, 14, 1, 0);  // Saturday Nov 14 2026
  const sat11am = new Date(2026, 10, 14, 11, 0);
  assert.equal(isOpenNow(fridayHours, fri8pm), true);
  assert.equal(isOpenNow(fridayHours, sat1am), true);
  assert.equal(isOpenNow(fridayHours, sat11am), false);
});

test('formatHours formats afternoon and midnight-crossing schedules', () => {
  assert.equal(formatHours([]), 'Hours variable');
  assert.equal(formatHours([{ days: [1], openHour: 17.5, closeHour: 23 }]), '5:30 PM to 11:00 PM');
});

test('calculateDistance and formatDistance compute miles and walk hints', () => {
  assert.equal(calculateDistance(40.73, -74.0, 40.73, -74.0), 0);
  assert.equal(formatDistance(0.05), 'Steps away');
  assert.equal(formatDistance(0.5), '0.5 mi (10 min walk)');
  assert.equal(formatDistance(1.8), '1.8 mi');
});

test('calculateBestStack picks highest arbitrage platform (incl. Seated+Bilt+Amex triple-stack) and applies Rent Day boost', () => {
  const overlapped: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true },
  };
  const regular = calculateBestStack(overlapped, cards, false);
  // Seated (15%) + Amex Gold 4x (8%) + Bilt Neighborhood Dining 5x (9%) = 32% beats inKind (26%)
  assert.equal(regular.primaryPlatform, 'Seated');
  assert.equal(regular.rawPercentValue, 32);
  assert.match(regular.directive, /linked in Bilt/i);
  assert.ok(regular.details.some((d) => d.includes('Also on:')));

  const rentDayOnlyBilt = calculateBestStack(
    { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } },
    cards,
    true
  );
  assert.equal(rentDayOnlyBilt.primaryPlatform, 'Bilt');
  assert.match(rentDayOnlyBilt.headline, /Rent Day Peak: 11x/);

  const resyVenue = calculateBestStack(
    { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } },
    cards,
    false
  );
  assert.equal(resyVenue.primaryPlatform, 'Resy Rewards');
  assert.equal(resyVenue.rawPercentValue, 16);
  assert.match(resyVenue.directive, /Resy iOS Rewards tab/i);
});

test('calculateBestStack falls back to Direct Card when no platform enrolled', () => {
  const direct = calculateBestStack(baseVenue, cards, false);
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.equal(direct.rawPercentValue, 8);
});

test('storage helpers hide, unhide, and reset venues in localStorage', () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  assert.deepEqual(resetHiddenVenues(), []);
  assert.deepEqual(hideVenue('v-1'), ['v-1']);
  assert.deepEqual(hideVenue('v-1'), ['v-1']);
  assert.deepEqual(getHiddenVenueIds(), ['v-1']);
  assert.deepEqual(unhideVenue('v-1'), []);
});

// JER-788: reward terms freshness thresholds and captions
import {
  freshnessState,
  catalogAgeDays,
  rewardTermsLine,
} from '../src/utils/freshness';

test('freshness thresholds: fresh to 14d, muted to 45d, hidden after', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  assert.equal(freshnessState('2026-11-26', now), 'fresh');
  assert.equal(freshnessState('2026-11-12', now), 'fresh');   // exactly 14d
  assert.equal(freshnessState('2026-11-11', now), 'muted');   // 15d
  assert.equal(freshnessState('2026-10-12', now), 'muted');   // exactly 45d
  assert.equal(freshnessState('2026-10-11', now), 'hidden');  // 46d
  assert.equal(catalogAgeDays('2026-12-01', now), 0);         // clock skew never negative
});

test('terms line: muted flags staleness, hidden withholds numbers and names the date', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const fresh = rewardTermsLine('2026-11-20', ['inKind', 'Bilt'], now);
  assert.match(fresh, /as of Nov 20, 2026/);
  assert.match(fresh, /inKind \/ Bilt/);
  assert.doesNotMatch(fresh, /stale/);
  const muted = rewardTermsLine('2026-10-25', ['Seated'], now);
  assert.match(muted, /may be stale/);
  const hidden = rewardTermsLine('2026-09-01', ['Seated'], now);
  assert.match(hidden, /too stale to show/);
  assert.match(hidden, /Sep 1, 2026/);
});


// JER-788 piece 2: Near Me never invents a position
import { locationOutcome, requestLocation, LOCATION_OFF_NOTICE } from '../src/utils/location';

test('granted location sorts closest with no notice', () => {
  const o = locationOutcome({ kind: 'granted', lat: 40.7, lng: -74.0 });
  assert.deepEqual(o.userLocation, { lat: 40.7, lng: -74.0 });
  assert.equal(o.setClosest, true);
  assert.equal(o.notice, null);
});

test('denied, unavailable and error keep the list and say so', () => {
  for (const kind of ['denied', 'unavailable', 'error'] as const) {
    const o = locationOutcome({ kind });
    assert.equal(o.userLocation, null);
    assert.equal(o.setClosest, false);
    assert.equal(o.notice, LOCATION_OFF_NOTICE);
  }
});

test('requestLocation maps browser outcomes, never fabricates coordinates', async () => {
  const granted = await requestLocation({
    getCurrentPosition: (ok) => ok({ coords: { latitude: 1, longitude: 2 } }),
  });
  assert.deepEqual(granted, { kind: 'granted', lat: 1, lng: 2 });
  const denied = await requestLocation({
    getCurrentPosition: (_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 }),
  });
  assert.deepEqual(denied, { kind: 'denied' });
  const failed = await requestLocation({
    getCurrentPosition: (_ok, err) => err({ code: 2, PERMISSION_DENIED: 1 }),
  });
  assert.deepEqual(failed, { kind: 'error' });
  assert.deepEqual(await requestLocation(undefined), { kind: 'unavailable' });
});

// JER-788 piece 3: data-layer venue dedupe
import { normalizeVenueName, dedupeVenues } from '../src/utils/dedupe';
import { VENUES, VENUE_DEDUPE_DROPS } from '../src/data/venues';

test('normalizeVenueName folds case, punctuation and a trailing nyc', () => {
  assert.equal(normalizeVenueName('Pesce lulu Seafood Kitchen NYC'), 'pesce lulu seafood kitchen');
  assert.equal(normalizeVenueName('Pesce Lulu Seafood Kitchen'), 'pesce lulu seafood kitchen');
  assert.equal(normalizeVenueName("L'Artusi"), 'l artusi');
});

test('same place within 300m collapses to the richer record; far twins survive', () => {
  const base = {
    neighborhood: 'Midtown', cuisine: 'Italian', priceRange: '$$', description: 'x', hours: [],
  };
  const rich = { ...base, id: 'a', name: 'Pesce Lulu Seafood Kitchen', address: '157 E 53rd St, New York, NY 10022', lat: 40.758083, lng: -73.970009, description: 'real record', bilt: { available: true } };
  const thin = { ...base, id: 'b', name: 'Pesce lulu Seafood Kitchen NYC', address: 'Pesce lulu Seafood Kitchen NYC, Midtown East', lat: 40.7585, lng: -73.9705 };
  const farTwin = { ...thin, id: 'c', lat: 40.9, lng: -73.9 };
  const centroidNear = { ...thin, id: 'd', lat: 40.745, lng: -73.968 };  // ~600m out, no street address
  const chainBranch = { ...rich, id: 'e', address: '200 W 44th St, New York, NY 10036', lat: 40.758, lng: -73.986 };
  const r1 = dedupeVenues([thin, rich]);
  assert.deepEqual(r1.venues.map(v => v.id), ['a']);
  assert.deepEqual(r1.dropped, [{ keptId: 'a', droppedId: 'b', name: 'Pesce Lulu Seafood Kitchen' }]);
  const r2 = dedupeVenues([rich, farTwin]);
  assert.equal(r2.venues.length, 2);   // beyond 2 miles: survives
  assert.equal(r2.dropped.length, 0);
  const r3 = dedupeVenues([rich, centroidNear]);
  assert.deepEqual(r3.venues.map(v => v.id), ['a']);  // centroid geocode collapses within 2 miles
  const r4 = dedupeVenues([rich, chainBranch]);
  assert.equal(r4.venues.length, 2);   // two real street addresses: a chain keeps both
});

test('the shipped catalog drops the Pesce Lulu duplicate and keeps the 53rd St record', () => {
  const ids = new Set(VENUES.map(v => v.id));
  assert.ok(ids.has('pesce-lulu-seafood-kitchen'));
  assert.ok(!ids.has('pesce-lulu-seafood-kitchen-nyc'));
  assert.ok(VENUES.length + VENUE_DEDUPE_DROPS.length > 3000);
  assert.ok(VENUE_DEDUPE_DROPS.some(d => d.droppedId === 'pesce-lulu-seafood-kitchen-nyc'));
});

// JER-788 piece 4: one next action per available program
import { venueNextActions } from '../src/utils/nextActions';

test('next actions cover each available program with its own number, directions always present', () => {
  const venue = {
    id: 'v1', name: 'Test Spot', neighborhood: 'Soho', address: '1 Spring St', lat: 40.7, lng: -74.0,
    cuisine: 'Italian', priceRange: '$$', description: '', hours: [],
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: true },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true },
    blackbird: { available: true, flyEarn: 50 },
    bookingUrl: 'https://example.test/book',
  };
  const acts = venueNextActions(venue, 'https://maps.test/v1');
  const byProgram = Object.fromEntries(acts.map(a => [a.program, a]));
  assert.match(byProgram.inKind.action, /20%/);
  assert.match(byProgram.Seated.action, /Book through Seated/);
  assert.match(byProgram.Seated.action, /15%/);
  // The venue's booking page is not Seated; linking it would skip the program (JER-1035)
  assert.equal(byProgram.Seated.url, undefined);
  assert.equal(byProgram.Bilt.url, undefined);
  assert.match(byProgram.Bilt.action, /neighborhood partner/);
  assert.match(byProgram.Bilt.action, /5x/);
  assert.match(byProgram.Blackbird.action, /50 \$FLY/);
  assert.equal(byProgram.Go.url, 'https://maps.test/v1');
  assert.equal(byProgram.Book.url, 'https://example.test/book');
});

test('venue with no programs still gets directions, and no booking action without a bookingUrl', () => {
  const venue = {
    id: 'v2', name: 'Plain Spot', neighborhood: 'Soho', address: '2 Spring St', lat: 40.7, lng: -74.0,
    cuisine: 'Cafe', priceRange: '$', description: '', hours: [],
  };
  const acts = venueNextActions(venue, 'https://maps.test/v2');
  assert.deepEqual(acts.map(a => a.program), ['Go']);
});

// JER-788 piece 5: neighborhood filter persistence
import { getSavedNeighborhood, saveNeighborhood, getSavedCards, saveCards } from '../src/utils/storage';
import { USER_CARDS } from '../src/data/venues';

test('neighborhood filter round-trips through storage; junk falls back to null', () => {
  assert.equal(getSavedNeighborhood(), null);
  saveNeighborhood('West Village');
  assert.equal(getSavedNeighborhood(), 'West Village');
  localStorage.setItem('dining_arbitrage_neighborhood_v1', '{not json');
  assert.equal(getSavedNeighborhood(), null);
  localStorage.setItem('dining_arbitrage_neighborhood_v1', '123');
  assert.equal(getSavedNeighborhood(), null);
  localStorage.removeItem('dining_arbitrage_neighborhood_v1');
});

// Wallet card stacking math across single-card and empty wallets
function walletWithOnly(enabledIds: string[]): CardProfile[] {
  return USER_CARDS.map((c) => ({ ...c, enabled: enabledIds.includes(c.id) }));
}

test('CSR-only wallet uses 3x Chase UR (6%) across platforms and gates Resy Rewards', () => {
  const csrOnly = walletWithOnly(['csr']);

  const direct = calculateBestStack(baseVenue, csrOnly, false);
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.equal(direct.rawPercentValue, 6);
  assert.equal(direct.recommendedCard, 'Chase Sapphire Reserve');
  assert.match(direct.directive, /Chase Sapphire/);
  assert.match(direct.directive, /3x Chase UR/);

  const biltVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } };
  const biltRegular = calculateBestStack(biltVenue, csrOnly, false);
  assert.equal(biltRegular.primaryPlatform, 'Bilt');
  assert.equal(biltRegular.rawPercentValue, 15); // 5x Bilt (9%) + 3x Chase UR (6%)
  assert.equal(biltRegular.recommendedCard, 'Chase Sapphire Reserve');
  assert.match(biltRegular.headline, /8x combined \(Chase Sapphire \+ Bilt Dining\)/);
  assert.match(biltRegular.directive, /3x Chase UR \+ 5x Bilt/);
  assert.doesNotMatch(biltRegular.directive, /Amex|MR|Bilt Card/i);

  const biltRentDay = calculateBestStack(biltVenue, csrOnly, true);
  assert.doesNotMatch(biltRentDay.headline, /Rent Day Peak/i);
  assert.equal(biltRentDay.rawPercentValue, 15);

  const resyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const resy = calculateBestStack(resyVenue, csrOnly, false);
  assert.equal(resy.primaryPlatform, 'Direct Card');
  assert.equal(resy.recommendedCard, 'Chase Sapphire Reserve');
  assert.doesNotMatch(resy.directive, /Amex/i);

  const seatedVenue: Venue = { ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: false } };
  const seated = calculateBestStack(seatedVenue, csrOnly, false);
  assert.equal(seated.primaryPlatform, 'Seated');
  assert.equal(seated.rawPercentValue, 21); // 15% + 6%
  assert.ok(seated.details.some((d) => d.includes('3x Chase UR from Chase Sapphire')));
});

test('Robinhood-only wallet uses 3% Cash Back across platforms and gates Resy Rewards', () => {
  const rhOnly = walletWithOnly(['robinhood']);

  const direct = calculateBestStack(baseVenue, rhOnly, false);
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.equal(direct.rawPercentValue, 3);
  assert.equal(direct.recommendedCard, 'Robinhood Gold Card');
  assert.match(direct.directive, /Robinhood Gold/);
  assert.match(direct.directive, /3% Cash Back/);

  const biltVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } };
  const bilt = calculateBestStack(biltVenue, rhOnly, true);
  assert.equal(bilt.primaryPlatform, 'Bilt');
  assert.equal(bilt.rawPercentValue, 12); // 5x Bilt (9%) + 3% Cash Back
  assert.doesNotMatch(bilt.headline, /Rent Day Peak/i);
  assert.match(bilt.directive, /Robinhood Gold/);
  assert.match(bilt.directive, /3% Cash Back/);
  assert.doesNotMatch(bilt.directive, /Amex|MR|Bilt Card/i);

  const seatedVenue: Venue = { ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: true } };
  const seated = calculateBestStack(seatedVenue, rhOnly, false);
  assert.equal(seated.primaryPlatform, 'Seated');
  assert.equal(seated.rawPercentValue, 18); // 15% + 3%
  assert.ok(seated.details.some((d) => d.includes('3% Cash Back from Robinhood Gold')));

  const resyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const resy = calculateBestStack(resyVenue, rhOnly, false);
  assert.equal(resy.primaryPlatform, 'Direct Card');
  assert.equal(resy.rawPercentValue, 3);
});

test('Amex-only wallet on Rent Day never leaks Rent Day Peak or Bilt Card copy', () => {
  const amexOnly = walletWithOnly(['amex-gold']);
  const biltVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } };
  const res = calculateBestStack(biltVenue, amexOnly, true);
  assert.equal(res.primaryPlatform, 'Bilt');
  assert.equal(res.rawPercentValue, 17); // 9% + 8%
  assert.equal(res.recommendedCard, 'American Express Gold');
  assert.doesNotMatch(res.headline, /Rent Day Peak/i);
  assert.match(res.headline, /9x combined \(Amex Gold \+ Bilt Dining\)/);
  assert.ok(res.details.every((d) => !d.includes('Bilt Card')));

  const resyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const resy = calculateBestStack(resyVenue, amexOnly, true);
  assert.equal(resy.primaryPlatform, 'Resy Rewards');
  assert.equal(resy.rawPercentValue, 16);
});

test('Bilt-only wallet computes regular and Rent Day multipliers and gates Resy Rewards', () => {
  const biltOnly = walletWithOnly(['bilt']);
  const biltVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } };

  const regular = calculateBestStack(biltVenue, biltOnly, false);
  assert.equal(regular.primaryPlatform, 'Bilt');
  assert.equal(regular.rawPercentValue, 14); // 5x (9%) + 3x (5%)
  assert.equal(regular.recommendedCard, 'Bilt Mastercard');
  assert.match(regular.headline, /8x combined \(Bilt Card \+ Bilt Dining\)/);
  assert.doesNotMatch(regular.headline, /Rent Day Peak/i);

  const rentDay = calculateBestStack(biltVenue, biltOnly, true);
  assert.equal(rentDay.primaryPlatform, 'Bilt');
  assert.equal(rentDay.rawPercentValue, 20); // 5x (9%) + 6x (11%)
  assert.match(rentDay.headline, /Rent Day Peak: 11x Bilt Points/);

  const resyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const resy = calculateBestStack(resyVenue, biltOnly, false);
  assert.equal(resy.primaryPlatform, 'Direct Card');
  assert.equal(resy.recommendedCard, 'Bilt Mastercard');
  assert.equal(resy.rawPercentValue, 5);
});

test('empty wallet (all cards disabled) omits disabled card names across all platforms and returns 0% Direct Card', () => {
  const emptyWallet = walletWithOnly([]);
  const disabledCardPattern = /Amex|American Express|Bilt Card|Bilt Mastercard|Chase|Sapphire|Robinhood/i;

  const direct = calculateBestStack(baseVenue, emptyWallet, true);
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.equal(direct.rawPercentValue, 0);
  assert.equal(direct.effectiveValue, '0% back');
  assert.doesNotMatch(direct.recommendedCard, disabledCardPattern);
  assert.doesNotMatch(direct.directive, disabledCardPattern);
  assert.ok(direct.details.every((d) => !disabledCardPattern.test(d)));

  const inKind = calculateBestStack(
    { ...baseVenue, inKind: { available: true, bonusPercentage: 20 } },
    emptyWallet,
    false
  );
  assert.equal(inKind.primaryPlatform, 'inKind');
  assert.equal(inKind.rawPercentValue, 20);
  assert.doesNotMatch(inKind.recommendedCard, disabledCardPattern);
  assert.doesNotMatch(inKind.directive, disabledCardPattern);
  assert.ok(inKind.details.every((d) => !disabledCardPattern.test(d)));

  const seated = calculateBestStack(
    { ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    emptyWallet,
    false
  );
  assert.equal(seated.primaryPlatform, 'Seated');
  assert.equal(seated.rawPercentValue, 15);
  assert.doesNotMatch(seated.recommendedCard, disabledCardPattern);
  assert.doesNotMatch(seated.directive, disabledCardPattern);
  assert.ok(seated.details.every((d) => !disabledCardPattern.test(d)));

  const bilt = calculateBestStack(
    { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true } },
    emptyWallet,
    true
  );
  assert.equal(bilt.primaryPlatform, 'Bilt');
  assert.equal(bilt.rawPercentValue, 9);
  assert.doesNotMatch(bilt.headline, /Rent Day Peak/i);
  assert.doesNotMatch(bilt.recommendedCard, disabledCardPattern);
  assert.doesNotMatch(bilt.directive, disabledCardPattern);
  assert.ok(bilt.details.every((d) => !disabledCardPattern.test(d)));

  const blackbird = calculateBestStack(
    { ...baseVenue, blackbird: { available: true, flyEarn: 50 } },
    emptyWallet,
    false
  );
  assert.equal(blackbird.primaryPlatform, 'Blackbird');
  assert.doesNotMatch(blackbird.recommendedCard, disabledCardPattern);
  assert.doesNotMatch(blackbird.directive, disabledCardPattern);
  assert.ok(blackbird.details.every((d) => !disabledCardPattern.test(d)));

  const resy = calculateBestStack(
    { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } },
    emptyWallet,
    false
  );
  assert.equal(resy.primaryPlatform, 'Direct Card');
  assert.equal(resy.rawPercentValue, 0);
});

test('getSavedCards validates localStorage and merges enabled flags onto USER_CARDS', () => {
  const key = 'dining_arbitrage_cards_v1';
  localStorage.removeItem(key);

  // Default when unset
  const initial = getSavedCards();
  assert.equal(initial.length, USER_CARDS.length);
  assert.deepEqual(initial.map((c) => c.id), USER_CARDS.map((c) => c.id));

  // Valid full array round-trip via saveCards
  const toggled = initial.map((c) =>
    c.id === 'bilt' || c.id === 'amex-gold' ? { ...c, enabled: false } : { ...c, enabled: true }
  );
  saveCards(toggled);
  const loaded = getSavedCards();
  assert.equal(loaded.length, USER_CARDS.length);
  assert.equal(loaded.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(loaded.find((c) => c.id === 'amex-gold')?.enabled, false);
  assert.equal(loaded.find((c) => c.id === 'csr')?.enabled, true);
  assert.equal(loaded.find((c) => c.id === 'robinhood')?.enabled, true);

  // Partial array merges onto USER_CARDS without dropping cards
  localStorage.setItem(key, JSON.stringify([{ id: 'csr', enabled: false }]));
  const partial = getSavedCards();
  assert.equal(partial.length, USER_CARDS.length);
  assert.equal(partial.find((c) => c.id === 'csr')?.enabled, false);
  assert.equal(partial.find((c) => c.id === 'bilt')?.enabled, undefined);

  // Empty array keeps all USER_CARDS
  localStorage.setItem(key, '[]');
  const empty = getSavedCards();
  assert.equal(empty.length, USER_CARDS.length);

  // Non-array JSON and corrupt JSON fall back to USER_CARDS without throwing
  for (const bad of ['null', '{}', '123', '"hello"', '{not json']) {
    localStorage.setItem(key, bad);
    const fallback = getSavedCards();
    assert.equal(fallback.length, USER_CARDS.length);
    assert.deepEqual(fallback.map((c) => c.id), USER_CARDS.map((c) => c.id));
  }

  localStorage.removeItem(key);
});
