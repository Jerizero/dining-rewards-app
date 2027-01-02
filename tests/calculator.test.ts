import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import './search.test';
import './emptyStateRecovery.test';
import {
  isOpenNow,
  hasEstimatedHours,
  isNycRentDay,
  formatHours,
  formatSchedule,
  isTemplateEcho,
  sanitizeVenueDescription,
  calculateDistance,
  formatDistance,
  calculateBestStack,
  calculateRankedStacks,
  calculateScopedRewardScore,
  pickBestDiningCard,
  prepareWalletContext,
  selectScopedStack,
  getPlatformDisplayName,
  formatStackEquation,
  getPointCpp,
  isVerifiedBilt,
  NYC_SALES_TAX_RATE,
  DEFAULT_TIP_PERCENT,
  MIN_TIP_PERCENT,
  MAX_TIP_PERCENT,
  clampTipPercent,
  clampInKindDiscount,
} from '../src/utils/calculator';
import {
  isTemplateEchoDescription,
  getEditorialDescription,
  sanitizeVenueDescription as sanitizeVenueDescriptionFromDescription,
} from '../src/utils/description';
import {
  INKIND_DISCOUNT_KEY,
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  resetHiddenVenues,
  loadInKindCreditDiscount,
  saveInKindCreditDiscount,
} from '../src/utils/storage';
import {
  normalizeSearchText,
  tokenizeSearchQuery,
  buildVenueSearchText,
  createVenueSearchIndex,
  matchesSearchTokens,
  getVenueSearchRelevanceTier,
  compareSearchRankedVenues,
  SEARCH_RELEVANCE_TIER,
} from '../src/utils/search';
import type { CardProfile, DiningProgram, PointType, Recommendation, Venue } from '../src/types';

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
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
];

test('isOpenNow respects standard and overnight carry-over windows', () => {
  const fridayHours = [{ days: [5], openHour: 17, closeHour: 26 }]; // Friday 5 PM -> Sat 2 AM ET
  const fri8pm = new Date('2026-11-13T20:00:00-05:00'); // Friday Nov 13 2026 8:00 PM EST
  const sat1am = new Date('2026-11-14T01:00:00-05:00'); // Saturday Nov 14 2026 1:00 AM EST
  const sat11am = new Date('2026-11-14T11:00:00-05:00'); // Saturday Nov 14 2026 11:00 AM EST
  assert.equal(isOpenNow(fridayHours, fri8pm), true);
  assert.equal(isOpenNow(fridayHours, sat1am), true);
  assert.equal(isOpenNow(fridayHours, sat11am), false);
});

test('isOpenNow evaluates EST, EDT, midnight, and overnight carry-over in America/New_York', () => {
  const fridayLate = [{ days: [5], openHour: 17, closeHour: 26 }]; // Fri 5:00 PM -> Sat 2:00 AM ET
  const weekdayLunch = [{ days: [1, 2, 3, 4, 5], openHour: 11.5, closeHour: 15 }]; // 11:30 AM -> 3:00 PM ET

  // EST (UTC-5): Friday Dec 11 2026 12:55 PM EST = 2026-12-11T17:55:00Z
  assert.equal(isOpenNow(weekdayLunch, new Date('2026-12-11T17:55:00Z')), true);
  assert.equal(isOpenNow(fridayLate, new Date('2026-12-11T17:55:00Z')), false);

  // EST (UTC-5) midnight boundary: Saturday Dec 12 2026 12:00 AM EST = 2026-12-12T05:00:00Z
  assert.equal(isOpenNow(fridayLate, new Date('2026-12-12T05:00:00Z')), true);
  // Saturday Dec 12 2026 2:00 AM EST = 2026-12-12T07:00:00Z (inclusive close)
  assert.equal(isOpenNow(fridayLate, new Date('2026-12-12T07:00:00Z')), true);
  // Saturday Dec 12 2026 2:01 AM EST = 2026-12-12T07:01:00Z (closed)
  assert.equal(isOpenNow(fridayLate, new Date('2026-12-12T07:01:00Z')), false);

  // EDT (UTC-4): Friday Jul 10 2026 11:30 AM EDT = 2026-07-10T15:30:00Z
  assert.equal(isOpenNow(weekdayLunch, new Date('2026-07-10T15:30:00Z')), true);
  // Friday Jul 10 2026 11:29 AM EDT = 2026-07-10T15:29:00Z
  assert.equal(isOpenNow(weekdayLunch, new Date('2026-07-10T15:29:00Z')), false);

  // EDT (UTC-4) overnight carry-over: Saturday Jul 11 2026 12:00 AM EDT = 2026-07-11T04:00:00Z
  assert.equal(isOpenNow(fridayLate, new Date('2026-07-11T04:00:00Z')), true);
  // Saturday Jul 11 2026 1:30 AM EDT = 2026-07-11T05:30:00Z (Fri 10:30 PM PDT)
  assert.equal(isOpenNow(fridayLate, new Date('2026-07-11T05:30:00Z')), true);
  // Saturday Jul 11 2026 2:01 AM EDT = 2026-07-11T06:01:00Z
  assert.equal(isOpenNow(fridayLate, new Date('2026-07-11T06:01:00Z')), false);
});

test('isNycRentDay activates only on the 1st of the month in America/New_York across EST and EDT', () => {
  // EST (UTC-5) month boundary: Dec 1 2026 starts at 2026-12-01T05:00:00Z
  assert.equal(isNycRentDay(new Date('2026-12-01T02:00:00Z')), false); // Nov 30 9:00 PM EST
  assert.equal(isNycRentDay(new Date('2026-12-01T04:59:59Z')), false); // Nov 30 11:59:59 PM EST
  assert.equal(isNycRentDay(new Date('2026-12-01T05:00:00Z')), true);  // Dec 1 12:00:00 AM EST
  assert.equal(isNycRentDay(new Date('2026-12-02T01:00:00Z')), true);  // Dec 1 8:00 PM EST
  assert.equal(isNycRentDay(new Date('2026-12-02T04:59:59Z')), true);  // Dec 1 11:59:59 PM EST
  assert.equal(isNycRentDay(new Date('2026-12-02T05:00:00Z')), false); // Dec 2 12:00:00 AM EST

  // EDT (UTC-4) month boundary: Jul 1 2026 starts at 2026-07-01T04:00:00Z
  assert.equal(isNycRentDay(new Date('2026-07-01T03:59:59Z')), false); // Jun 30 11:59:59 PM EDT
  assert.equal(isNycRentDay(new Date('2026-07-01T04:00:00Z')), true);  // Jul 1 12:00:00 AM EDT
  assert.equal(isNycRentDay(new Date('2026-07-02T03:59:59Z')), true);  // Jul 1 11:59:59 PM EDT
  assert.equal(isNycRentDay(new Date('2026-07-02T04:00:00Z')), false); // Jul 2 12:00:00 AM EDT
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
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };
  const regular = calculateBestStack(overlapped, cards, false);
  // Seated (15% F&B -> 11.6%) + Amex Gold 4x (8%) + Bilt Neighborhood Dining 5x (9%) = 28.6% beats inKind (17.3%)
  assert.equal(regular.primaryPlatform, 'Seated');
  assert.equal(regular.rawPercentValue, 28.6);
  assert.match(regular.directive, /linked in Bilt/i);
  assert.ok(regular.details.some((d) => d.includes('Also on:')));

  const rentDayOnlyBilt = calculateBestStack(
    { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true } },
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
  assert.equal(resyVenue.rawPercentValue, 14.2);
  assert.match(resyVenue.directive, /Resy iOS Rewards tab/i);
});

test('calculateBestStack falls back to Direct Card when no platform enrolled', () => {
  const direct = calculateBestStack(baseVenue, cards, false);
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.equal(direct.rawPercentValue, 8);
});

test('calculateBestStack respects disabled Bilt, disabled Amex Gold, Rent Day, and empty wallet states', () => {
  const fullWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];
  const noBiltNoAmex = fullWallet.map((c) =>
    c.id === 'bilt' || c.id === 'amex-gold' ? { ...c, enabled: false } : c
  );
  const noAmexOnly = fullWallet.map((c) =>
    c.id === 'amex-gold' ? { ...c, enabled: false } : c
  );
  const emptyWallet = fullWallet.map((c) => ({ ...c, enabled: false }));

  // Bilt-primary venue with Bilt + Amex Gold disabled -> uses CSR (3x Chase UR + 3x Bilt = 6x)
  const biltVenue: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const biltNoBiltNoAmex = calculateBestStack(biltVenue, noBiltNoAmex, true);
  assert.equal(biltNoBiltNoAmex.primaryPlatform, 'Bilt');
  assert.equal(biltNoBiltNoAmex.recommendedCard, 'Chase Sapphire Reserve');
  assert.match(biltNoBiltNoAmex.directive, /Chase Sapphire/);
  assert.match(biltNoBiltNoAmex.directive, /3x Chase UR \+ 3x Bilt/);
  assert.doesNotMatch(biltNoBiltNoAmex.headline, /Rent Day/i);
  assert.doesNotMatch(biltNoBiltNoAmex.directive, /4x MR|Amex Gold|Bilt Card/i);
  assert.ok(biltNoBiltNoAmex.details.every((d) => !/4x MR|Amex Gold|Bilt Card/i.test(d)));

  // Resy Rewards + Bilt venue with CSR on and Amex Gold off -> Bilt + CSR wins instead of unattainable Resy
  const resyAndBiltVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const resyAndBiltNoAmex = calculateBestStack(resyAndBiltVenue, noBiltNoAmex, false);
  assert.equal(resyAndBiltNoAmex.primaryPlatform, 'Bilt');
  assert.equal(resyAndBiltNoAmex.recommendedCard, 'Chase Sapphire Reserve');
  assert.equal(resyAndBiltNoAmex.rawPercentValue, 11.4);
  assert.match(resyAndBiltNoAmex.directive, /Chase Sapphire/);
  assert.doesNotMatch(resyAndBiltNoAmex.directive, /Resy|Amex/i);

  // Resy-only venue with Amex Gold disabled -> falls back to achievable Direct Card play instead of Resy
  const resyVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4 },
  };
  const resyNoAmex = calculateBestStack(resyVenue, noAmexOnly, false);
  assert.equal(resyNoAmex.primaryPlatform, 'Direct Card');
  assert.equal(resyNoAmex.recommendedCard, 'Chase Sapphire Reserve');
  assert.doesNotMatch(resyNoAmex.recommendedCard, /Gold/i);
  assert.doesNotMatch(resyNoAmex.directive, /Amex Gold|4x MR|enrolled Amex/i);
  assert.ok(resyNoAmex.details.every((d) => !/Amex Gold|4x MR/i.test(d)));

  // Empty wallet -> neutral direct-card fallback without disabled card names
  const directEmpty = calculateBestStack(baseVenue, emptyWallet, false);
  assert.equal(directEmpty.primaryPlatform, 'Direct Card');
  assert.equal(directEmpty.rawPercentValue, 0);
  assert.doesNotMatch(directEmpty.directive, /Amex|Bilt|Chase|Robinhood/i);

  const biltEmpty = calculateBestStack(biltVenue, emptyWallet, true);
  assert.equal(biltEmpty.primaryPlatform, 'Bilt');
  assert.match(biltEmpty.effectiveValue, /\+3x Bilt/);
  assert.doesNotMatch(biltEmpty.directive, /Amex|Bilt Card|Chase|Robinhood/i);
});

test('wallet consistency audit: all deduplicated catalog venues have zero contradictions when Bilt and Amex Gold are disabled', () => {
  const noBiltNoAmex: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: false },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: false },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];
  const emptyWallet = noBiltNoAmex.map((c) => ({ ...c, enabled: false }));

  assert.ok(
    VENUES.length + VENUE_DEDUPE_DROPS.length >= 3400 && VENUES.length >= 3200,
    `expected >= 3400 catalog venues (>= 3200 after dedupe), got ${VENUES.length} kept + ${VENUE_DEDUPE_DROPS.length} dropped`
  );

  const contradictions: string[] = [];
  for (const venue of VENUES) {
    const mapsUrl = `https://maps.test/?q=${encodeURIComponent(venue.name)}`;
    for (const isRentDay of [false, true]) {
      const stack = calculateBestStack(venue, noBiltNoAmex, isRentDay);
      const stackText = [stack.headline, stack.directive, stack.effectiveValue, stack.recommendedCard, ...stack.details].join(' | ');
      if (/Amex Gold|American Express Gold|4x MR|Bilt Card|Rent Day|8x total/i.test(stackText)) {
        contradictions.push(`stack(${venue.id}, rentDay=${isRentDay}): ${stackText}`);
      }
      const actions = venueNextActions(venue, mapsUrl, noBiltNoAmex, isRentDay);
      for (const a of actions) {
        if (/Amex Gold|American Express Gold|Gold Card|\+3x on Bilt Card|\+6x on Bilt Card|4x MR|8x total/i.test(a.action)) {
          contradictions.push(`action(${venue.id}, ${a.program}, rentDay=${isRentDay}): ${a.action}`);
        }
      }
    }

    const emptyStack = calculateBestStack(venue, emptyWallet, false);
    const emptyText = [emptyStack.headline, emptyStack.directive, emptyStack.effectiveValue, emptyStack.recommendedCard, ...emptyStack.details].join(' | ');
    if (/Amex Gold|American Express Gold|Bilt Card|Bilt Mastercard|Chase Sapphire|Robinhood/i.test(emptyText)) {
      contradictions.push(`emptyStack(${venue.id}): ${emptyText}`);
    }
  }

  assert.deepEqual(contradictions, [], `Found wallet contradictions:\n${contradictions.slice(0, 5).join('\n')}`);
});

test('wallet parity audit: Bilt stack and Next Actions recommend the same card across all Bilt venues on Rent Day and non-Rent Day', () => {
  const fullWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];

  const biltVenues = VENUES.filter((v) => v.bilt?.available);
  assert.ok(biltVenues.length > 0, 'expected Bilt venues in catalog');

  const mismatches: string[] = [];
  for (const venue of biltVenues) {
    const mapsUrl = `https://maps.test/?q=${encodeURIComponent(venue.name)}`;
    for (const isRentDay of [false, true]) {
      const biltStack = calculateRankedStacks(venue, fullWallet, isRentDay).find((s) => s.primaryPlatform === 'Bilt');
      const biltAction = venueNextActions(venue, mapsUrl, fullWallet, isRentDay).find((a) => a.program === 'Bilt');
      if (!biltStack || !biltAction) continue;
      if (isRentDay) {
        if (biltStack.recommendedCard !== 'Bilt Mastercard' || !/\+6x on Bilt Card Rent Day/.test(biltAction.action)) {
          mismatches.push(`rentDay(${venue.id}): stack=${biltStack.recommendedCard}, action=${biltAction.action}`);
        }
      } else {
        if (biltStack.recommendedCard !== 'American Express Gold' || !/American Express Gold linked in Bilt/.test(biltAction.action)) {
          mismatches.push(`nonRentDay(${venue.id}): stack=${biltStack.recommendedCard}, action=${biltAction.action}`);
        }
      }
    }
  }

  assert.deepEqual(mismatches, [], `Found Bilt stack/action mismatches:\n${mismatches.slice(0, 5).join('\n')}`);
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
  venueRewardTermsLine,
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
  const inKindAndBilt: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  const seatedOnly: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
  };
  const fresh = venueRewardTermsLine(inKindAndBilt, '2026-11-20', now);
  assert.match(fresh, /as of Nov 20, 2026/);
  assert.match(fresh, /inKind \/ Bilt/);
  assert.doesNotMatch(fresh, /stale/);
  const muted = venueRewardTermsLine(seatedOnly, '2026-10-25', now);
  assert.match(muted, /may be stale/);
  const hidden = venueRewardTermsLine(seatedOnly, '2026-09-01', now);
  assert.match(hidden, /too stale to show/);
  assert.match(hidden, /Sep 1, 2026/);
});


// JER-788 piece 2: Near Me never invents a position
import {
  locationOutcome,
  requestLocation,
  LOCATION_OFF_NOTICE,
  LOCATION_UNAVAILABLE_NOTICE,
  LOCATION_TIMEOUT_NOTICE,
  LOCATION_ERROR_NOTICE,
} from '../src/utils/location';

test('granted location sorts closest with no notice', () => {
  const o = locationOutcome({ kind: 'granted', lat: 40.7, lng: -74.0 });
  assert.deepEqual(o.userLocation, { lat: 40.7, lng: -74.0 });
  assert.equal(o.notice, null);
  assert.equal(o.canRetry, false);
});

test('denied, unavailable, timeout and error keep the list and return distinct notices', () => {
  const cases = [
    { kind: 'denied' as const, notice: LOCATION_OFF_NOTICE, canRetry: true },
    { kind: 'unavailable' as const, notice: LOCATION_UNAVAILABLE_NOTICE, canRetry: false },
    { kind: 'timeout' as const, notice: LOCATION_TIMEOUT_NOTICE, canRetry: true },
    { kind: 'error' as const, notice: LOCATION_ERROR_NOTICE, canRetry: true },
  ];
  for (const { kind, notice, canRetry } of cases) {
    const o = locationOutcome({ kind });
    assert.equal(o.userLocation, null);
    assert.equal(o.notice, notice);
    assert.equal(o.canRetry, canRetry);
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
  const timedOut = await requestLocation({
    getCurrentPosition: (_ok, err) => err({ code: 3, PERMISSION_DENIED: 1, TIMEOUT: 3 }),
  });
  assert.deepEqual(timedOut, { kind: 'timeout' });
  const failed = await requestLocation({
    getCurrentPosition: (_ok, err) => err({ code: 2, PERMISSION_DENIED: 1 }),
  });
  assert.deepEqual(failed, { kind: 'error' });
  assert.deepEqual(await requestLocation(undefined), { kind: 'unavailable' });
});

// JER-788 piece 3: data-layer venue dedupe
import { normalizeVenueName, dedupeVenues, mergeVenues, richerVenue } from '../src/utils/dedupe';
import { VENUES, VENUE_DEDUPE_DROPS } from '../src/data/venues';
import catalogSample from './fixtures/catalog-sample.json';

// Real rows from Dec 24, 2026. Rules are checked against these: restaurants join and leave programs every week, and
// checking them in the live catalog blocked the weekly refresh. VENUES is only for what must hold for any catalog.
const SAMPLE = dedupeVenues(catalogSample as Venue[]);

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

test('dedupeVenues merges active programs, bookingUrl, rating, reviewCount, and unique tags without mutating inputs', () => {
  const winnerInput: Venue = {
    ...baseVenue,
    id: 'dup-winner',
    name: 'Merge Bistro',
    address: '100 Spring St, New York, NY 10012',
    lat: 40.722,
    lng: -73.998,
    description: 'Winner description with street address',
    hours: [],
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true },
    inKind: { available: true, bonusPercentage: 25 },
    tags: ['Italian', 'SoHo'],
  };
  const loserInput: Venue = {
    ...baseVenue,
    id: 'dup-loser',
    name: 'Merge Bistro NYC',
    address: 'Merge Bistro NYC, SoHo',
    lat: 40.7221,
    lng: -73.9981,
    description: 'Loser centroid row',
    hours: [],
    inKind: { available: true, bonusPercentage: 15 },
    seated: { available: true, rewardPercentage: 22, bookingRequired: false },
    blackbird: { available: true, flyEarn: 200 },
    resyRewards: { available: true, bonusMultiplier: 4 },
    bookingUrl: 'https://resy.com/cities/ny/merge-bistro',
    rating: 4.7,
    reviewCount: 312,
    tags: ['SoHo', 'Cocktails'],
  };

  const res = dedupeVenues([loserInput, winnerInput]);
  assert.equal(res.venues.length, 1);
  assert.deepEqual(res.dropped, [
    { keptId: 'dup-winner', droppedId: 'dup-loser', name: 'Merge Bistro' },
  ]);

  const merged = res.venues[0];
  assert.notEqual(merged, winnerInput);
  assert.equal(merged.id, 'dup-winner');
  assert.equal(merged.address, '100 Spring St, New York, NY 10012');
  // Keeps winner terms when both have an active entry for the same program
  assert.equal(merged.inKind?.bonusPercentage, 25);
  // Copies missing active programs from loser
  assert.equal(merged.bilt?.baseMultiplier, 5);
  assert.equal(merged.seated?.rewardPercentage, 22);
  assert.equal(merged.blackbird?.flyEarn, 200);
  assert.equal(merged.resyRewards?.bonusMultiplier, 4);
  // Fills missing bookingUrl, rating, reviewCount and combines unique tags
  assert.equal(merged.bookingUrl, 'https://resy.com/cities/ny/merge-bistro');
  assert.equal(merged.rating, 4.7);
  assert.equal(merged.reviewCount, 312);
  assert.deepEqual(merged.tags, ['Italian', 'SoHo', 'Cocktails']);
  // Original winnerInput was not mutated
  assert.equal(winnerInput.seated, undefined);
  assert.equal(winnerInput.bookingUrl, undefined);
  assert.deepEqual(winnerInput.tags, ['Italian', 'SoHo']);
});

test('richerVenue counts resyRewards and ignores disabled reward objects', () => {
  const base: Venue = {
    ...baseVenue,
    address: '50 Greene St, New York, NY 10013',
    description: 'same length',
    hours: [],
  };
  const withResy: Venue = {
    ...base,
    id: 'with-resy',
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    resyRewards: { available: true, bonusMultiplier: 4 },
  };
  const withDisabled: Venue = {
    ...base,
    id: 'with-disabled',
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    inKind: { available: false, bonusPercentage: 20 },
    seated: { available: false, rewardPercentage: 15, bookingRequired: false },
    blackbird: { available: false, flyEarn: 100 },
  };
  assert.equal(richerVenue(withDisabled, withResy).id, 'with-resy');
  assert.equal(richerVenue(withResy, withDisabled).id, 'with-resy');

  // Active program on loser replaces disabled program on winner; disabled program on loser is not copied
  const merged = mergeVenues(
    {
      ...base,
      id: 'w',
      seated: { available: false, rewardPercentage: 10, bookingRequired: true },
    },
    {
      ...base,
      id: 'l',
      seated: { available: true, rewardPercentage: 20, bookingRequired: false },
      blackbird: { available: false, flyEarn: 50 },
    }
  );
  assert.equal(merged.seated?.available, true);
  assert.equal(merged.seated?.rewardPercentage, 20);
  assert.equal(merged.blackbird, undefined);
});

test('dedupeVenues preserves all programs across three chained duplicates', () => {
  const common = {
    ...baseVenue,
    name: 'Triple Threat',
    address: '200 Mercer St, New York, NY 10012',
    lat: 40.727,
    lng: -73.996,
    description: 'desc',
    hours: [],
  };
  const v1: Venue = {
    ...common,
    id: 'triple-1',
    inKind: { available: true, bonusPercentage: 20 },
    tags: ['Wine'],
  };
  const v2: Venue = {
    ...common,
    id: 'triple-2',
    name: 'Triple Threat NYC',
    seated: { available: true, rewardPercentage: 18, bookingRequired: false },
    bookingUrl: 'https://www.opentable.com/r/triple-threat',
    tags: ['Wine', 'Dinner'],
  };
  const v3: Venue = {
    ...common,
    id: 'triple-3',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true },
    blackbird: { available: true, flyEarn: 200 },
    resyRewards: { available: true, bonusMultiplier: 4 },
    tags: ['Late Night'],
  };

  const res = dedupeVenues([v1, v2, v3]);
  assert.equal(res.venues.length, 1);
  assert.equal(res.dropped.length, 2);
  const kept = res.venues[0];
  assert.equal(kept.id, 'triple-3');
  assert.equal(kept.inKind?.bonusPercentage, 20);
  assert.equal(kept.seated?.rewardPercentage, 18);
  assert.equal(kept.bilt?.baseMultiplier, 5);
  assert.equal(kept.blackbird?.flyEarn, 200);
  assert.equal(kept.resyRewards?.bonusMultiplier, 4);
  assert.equal(kept.bookingUrl, 'https://www.opentable.com/r/triple-threat');
  assert.deepEqual(kept.tags, ['Late Night', 'Wine', 'Dinner']);
});

test('dedupe drops the Pesce Lulu duplicate and keeps the 53rd St record', () => {
  const ids = new Set(SAMPLE.venues.map(v => v.id));
  assert.ok(ids.has('pesce-lulu-seafood-kitchen'));
  assert.ok(!ids.has('pesce-lulu-seafood-kitchen-nyc'));
  assert.ok(SAMPLE.dropped.some(d => d.droppedId === 'pesce-lulu-seafood-kitchen-nyc'));
});

test('dedupe merges duplicate programs and bookingUrl for Pesce Lulu, Salvaje Social Club, and Sip + Co', () => {
  const byId = new Map(SAMPLE.venues.map(v => [v.id, v]));

  const pesceLulu = byId.get('pesce-lulu-seafood-kitchen');
  assert.ok(pesceLulu);
  assert.equal(pesceLulu.bilt?.available, true);
  assert.equal(pesceLulu.bilt?.baseMultiplier, 3);
  assert.equal(pesceLulu.blackbird?.available, true);
  assert.equal(pesceLulu.blackbird?.flyEarn, 200);

  const salvaje = byId.get('salvaje-social-club');
  assert.ok(salvaje);
  assert.equal(salvaje.bilt?.available, true);
  assert.equal(salvaje.seated?.available, true);
  assert.equal(salvaje.seated?.rewardPercentage, 26);
  assert.equal(salvaje.bookingUrl, 'https://www.opentable.com/r/salvaje-queens?ref=1068');
  const salvajeStack = calculateBestStack(salvaje, cards, false, { includeUnverifiedBilt: true });
  assert.equal(salvajeStack.primaryPlatform, 'Seated');
  assert.ok(salvajeStack.rawPercentValue >= 33, `Expected Salvaje stack >= 33%, got ${salvajeStack.rawPercentValue}`);

  const sipCo = byId.get('sip-co');
  assert.ok(sipCo);
  assert.equal(sipCo.inKind?.available, true);
  assert.equal(sipCo.seated?.available, true);
  assert.equal(sipCo.seated?.rewardPercentage, 21);
  assert.equal(sipCo.bilt?.available, true);
  assert.equal(sipCo.bilt?.baseMultiplier, 3);
  const sipCoStack = calculateBestStack(sipCo, cards, false, { includeUnverifiedBilt: true });
  assert.equal(sipCoStack.primaryPlatform, 'Seated');
  assert.ok(sipCoStack.rawPercentValue >= 29, `Expected Sip + Co stack >= 29%, got ${sipCoStack.rawPercentValue}`);
});

test('dedupeVenues preserves kept/dropped outputs across multi-branch chains, centroids, and scales linearly', () => {
  const base = {
    neighborhood: 'Midtown',
    cuisine: 'American' as const,
    priceRange: '$$' as const,
    description: 'short',
    hours: [],
  };
  const branch1: Venue = {
    ...base,
    id: 'chain-1',
    name: 'Sweetgreen',
    address: '100 Lexington Ave, New York, NY',
    lat: 40.742,
    lng: -73.982,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  const branch2Thin: Venue = {
    ...base,
    id: 'chain-2-thin',
    name: 'Sweetgreen NYC',
    address: '500 W 42nd St, New York, NY',
    lat: 40.759,
    lng: -73.995,
  };
  const branch2Rich: Venue = {
    ...base,
    id: 'chain-2-rich',
    name: 'Sweetgreen',
    address: '500 W 42nd St, New York, NY',
    lat: 40.7591,
    lng: -73.9951,
    description: 'richer branch description',
    inKind: { available: true, bonusPercentage: 20 },
  };
  const centroidNearBranch1: Venue = {
    ...base,
    id: 'chain-1-centroid',
    name: 'Sweetgreen NYC',
    address: 'Sweetgreen, Midtown',
    lat: 40.748,
    lng: -73.982,
  };

  const res = dedupeVenues([branch1, branch2Thin, branch2Rich, centroidNearBranch1]);
  assert.deepEqual(
    res.venues.map((v) => v.id),
    ['chain-1', 'chain-2-rich']
  );
  assert.deepEqual(res.dropped, [
    { keptId: 'chain-2-rich', droppedId: 'chain-2-thin', name: 'Sweetgreen' },
    { keptId: 'chain-1', droppedId: 'chain-1-centroid', name: 'Sweetgreen' },
  ]);

  // Linear-time regression guard: 4,000 distinct venues + duplicates should complete well under 250ms
  const largeBatch: Venue[] = [];
  for (let i = 0; i < 4000; i++) {
    largeBatch.push({
      ...base,
      id: `perf-${i}`,
      name: `Venue ${i}`,
      address: `${i + 1} Broadway, New York, NY`,
      lat: 40.7 + (i % 100) * 0.001,
      lng: -74.0 + Math.floor(i / 100) * 0.001,
    });
  }
  largeBatch.push({ ...largeBatch[1234], id: 'perf-1234-dup', description: 'longer winning description' });
  const t0 = performance.now();
  const largeRes = dedupeVenues(largeBatch);
  const elapsed = performance.now() - t0;
  assert.equal(largeRes.venues.length, 4000);
  assert.equal(largeRes.dropped.length, 1);
  assert.equal(largeRes.dropped[0].keptId, 'perf-1234-dup');
  assert.equal(largeRes.dropped[0].droppedId, 'perf-1234');
  assert.ok(elapsed < 250, `Expected linear-time dedupe under 250ms, got ${elapsed.toFixed(1)}ms`);
});

test('normalizeVenueName folds Unicode diacritics with NFD while preserving existing ASCII outputs', () => {
  assert.equal(normalizeVenueName('Ánimo!'), 'animo');
  assert.equal(normalizeVenueName('Animo!'), 'animo');
  assert.equal(normalizeVenueName('Festivál'), 'festival');
  assert.equal(normalizeVenueName('Festival'), 'festival');
  assert.equal(normalizeVenueName('MáLà Project - East Village'), 'mala project east village');
  assert.equal(normalizeVenueName('MaLa Project - East Village'), 'mala project east village');
  assert.equal(normalizeVenueName("L'Artusi"), 'l artusi');
  assert.equal(normalizeVenueName('Pesce lulu Seafood Kitchen NYC'), 'pesce lulu seafood kitchen');
});

test('dedupeVenues merges diacritic, apostrophe/ampersand, suffix, and three-way chained same-address variants', () => {
  const base = {
    neighborhood: 'Midtown',
    cuisine: 'American' as const,
    priceRange: '$$' as const,
    description: 'desc',
    hours: [],
  };

  // Diacritic pair
  const animoRes = dedupeVenues([
    { ...base, id: 'nimo', name: 'Ánimo!', address: '1004 2nd Avenue, New York, NY 10022', lat: 40.7568, lng: -73.9668, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'animo', name: 'Animo!', address: '1004 2nd Ave, New York, NY 10022', lat: 40.7569, lng: -73.9671, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(animoRes.venues.length, 1);
  assert.equal(animoRes.venues[0].inKind?.available, true);
  assert.equal(animoRes.venues[0].bilt?.available, true);

  // Apostrophe and ampersand variants
  const vacationRes = dedupeVenues([
    { ...base, id: 'vacation-s', name: "Vacation's", address: '48 Cypress Avenue, Brooklyn, NY 11237', lat: 40.7083, lng: -73.9203, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'vacations-bar-rooftop', name: 'Vacations Bar & Rooftop', address: '48 Cypress Ave, New York City, NY 11237', lat: 40.7084, lng: -73.9204, seated: { available: true, rewardPercentage: 15, bookingRequired: false }, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(vacationRes.venues.length, 1);
  assert.equal(vacationRes.venues[0].inKind?.available, true);
  assert.equal(vacationRes.venues[0].seated?.available, true);
  assert.equal(vacationRes.venues[0].bilt?.available, true);

  const butcherRes = dedupeVenues([
    { ...base, id: 'tbd-1', name: "The Butcher's Daughter", address: '271 Metropolitan Ave., New York, NY 11211', lat: 40.7149, lng: -73.9585, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'tbd-2', name: 'The Butchers Daughter - Williamsburg', address: '271 Metropolitan Ave, Brooklyn, NY 11211', lat: 40.7147, lng: -73.9585, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(butcherRes.venues.length, 1);
  assert.equal(butcherRes.venues[0].inKind?.available, true);
  assert.equal(butcherRes.venues[0].bilt?.available, true);

  // Suffix variants: Hutong, Ivan Ramen, Starchild Rooftop
  const suffixRes = dedupeVenues([
    { ...base, id: 'hutong-1', name: 'Hutong', address: '731 Lexington Ave, New York, NY 10022', lat: 40.7618, lng: -73.9688, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
    { ...base, id: 'hutong-2', name: 'Hutong New York', address: '731 Lexington Ave, New York, NY 10022', lat: 40.7617, lng: -73.9675, seated: { available: true, rewardPercentage: 20, bookingRequired: false } },
    { ...base, id: 'ivan-1', name: 'Ivan Ramen', address: '25 Clinton Street, New York, NY 10002', lat: 40.7206, lng: -73.9845, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'ivan-2', name: 'Ivan Ramen - Clinton St.', address: '25 Clinton St, New York, NY 10002', lat: 40.7205, lng: -73.9846, seated: { available: true, rewardPercentage: 18, bookingRequired: false } },
    { ...base, id: 'starchild-1', name: 'Starchild Rooftop', address: '305 West 48th Street, New York, NY 10036', lat: 40.7614, lng: -73.9876, inKind: { available: true, bonusPercentage: 20 }, blackbird: { available: true, flyEarn: 100 } },
    { ...base, id: 'starchild-2', name: 'Starchild Rooftop Bar & Lounge', address: '305 W 48th St, New York, NY 10036', lat: 40.7614, lng: -73.9874, seated: { available: true, rewardPercentage: 15, bookingRequired: false }, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(suffixRes.venues.length, 3);
  assert.equal(suffixRes.dropped.length, 3);
  const mergedStarchild = suffixRes.venues.find((v) => /starchild/i.test(v.name));
  assert.ok(mergedStarchild);
  assert.equal(mergedStarchild.inKind?.available, true);
  assert.equal(mergedStarchild.seated?.available, true);
  assert.equal(mergedStarchild.bilt?.available, true);
  assert.equal(mergedStarchild.blackbird?.available, true);

  // Three-way chained merge: Amelie at 566 Amsterdam Ave
  const amelieRes = dedupeVenues([
    { ...base, id: 'amelie-1', name: 'Amelie Bistro & Wine Bar - Upper West Side', address: '566 Amsterdam Ave, New York, NY 10024', lat: 40.7888, lng: -73.9746, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'amelie-2', name: 'Amelie Wine Bar - Upper West Side', address: '566 Amsterdam Ave, New York City, NY 10024', lat: 40.7887, lng: -73.9745, seated: { available: true, rewardPercentage: 18, bookingRequired: false } },
    { ...base, id: 'amelie-3', name: 'Amelie Wine Bar', address: '566 Amsterdam Ave, New York, NY 10024', lat: 40.7886, lng: -73.9743, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(amelieRes.venues.length, 1);
  assert.equal(amelieRes.dropped.length, 2);
  assert.equal(amelieRes.venues[0].inKind?.available, true);
  assert.equal(amelieRes.venues[0].seated?.available, true);
  assert.equal(amelieRes.venues[0].bilt?.available, true);
});

test('dedupeVenues keeps food hall vendors, shared-address neighbors, sibling hotel concepts, and chain branches separate', () => {
  const base = {
    neighborhood: 'Midtown',
    cuisine: 'American' as const,
    priceRange: '$$' as const,
    description: 'desc',
    hours: [],
  };

  // Food hall vendors at 601 Lexington Ave
  const hughRes = dedupeVenues([
    { ...base, id: 'maman-hugh', name: 'Maman - The Hugh', address: '601 Lexington Ave, New York, NY 10022', lat: 40.7584, lng: -73.9698, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'alidoro-hugh', name: 'Alidoro - The Hugh', address: '601 Lexington Ave, New York, NY 10022', lat: 40.7586, lng: -73.9704, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ]);
  assert.equal(hughRes.venues.length, 2);
  assert.equal(hughRes.dropped.length, 0);

  // Shared-address neighbors at 19 Kenmare St
  const kenmareRes = dedupeVenues([
    { ...base, id: 'otwo-nolita', name: 'Only the Wild Ones - Nolita', address: '19 Kenmare Street, New York, NY 10012', lat: 40.7207, lng: -73.9947, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'tbd-nolita', name: "The Butcher's Daughter - Nolita", address: '19 Kenmare St., New York, NY 10012', lat: 40.7207, lng: -73.9946, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
  ]);
  assert.equal(kenmareRes.venues.length, 2);
  assert.equal(kenmareRes.dropped.length, 0);

  // Sibling hotel concepts at 305 W 48th St and 22 E 29th St
  const hotelRes = dedupeVenues([
    { ...base, id: 'rosevale-cocktail', name: 'Rosevale Cocktail Room', address: '305 W 48th St, New York, NY 10036', lat: 40.7614, lng: -73.9876, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'rosevale-kitchen', name: 'Rosevale Kitchen', address: '305 West 48th Street, New York, NY 10036', lat: 40.7614, lng: -73.9876, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    { ...base, id: 'the-seville', name: 'The Seville', address: '22 East 29th Street, New York, NY 10016', lat: 40.7445, lng: -73.9852, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'lobby-seville', name: 'Lobby Bar @ Hotel Seville', address: '22 East 29th Street, New York, NY 10016', lat: 40.7445, lng: -73.9852, inKind: { available: true, bonusPercentage: 20 } },
  ]);
  assert.equal(hotelRes.venues.length, 4);
  assert.equal(hotelRes.dropped.length, 0);

  // Pure street-number collision guard and multi-branch chain at different addresses
  const branchAndNumberRes = dedupeVenues([
    { ...base, id: '138-bk-bar', name: '138 BK Bar', address: '138 Havemeyer Street, Brooklyn, NY 11211', lat: 40.713, lng: -73.957, inKind: { available: true, bonusPercentage: 20 } },
    { ...base, id: 'cantina-138', name: 'CANTINA 138', address: '138 Havemeyer St, New York City, NY 11211', lat: 40.713, lng: -73.957, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    { ...base, id: 'mala-ev', name: 'MáLà Project - East Village', address: '122 1st Ave., New York, NY 10009', lat: 40.7271, lng: -73.9854, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    { ...base, id: 'mala-gp', name: 'MáLà Project - Greenpoint', address: '603 Manhattan Ave, New York City, NY 11222', lat: 40.7232, lng: -73.9506, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
  ]);
  assert.equal(branchAndNumberRes.venues.length, 4);
  assert.equal(branchAndNumberRes.dropped.length, 0);
});

test('dedupe collapses diacritic and same-address duplicates and surfaces merged programs and inKind conflicts', () => {
  // Diacritic pairs collapse to one venue each with combined programs
  const animos = SAMPLE.venues.filter((v) => /animo/i.test(normalizeVenueName(v.name)));
  assert.equal(animos.length, 1);
  assert.equal(animos[0].inKind?.available, true);
  assert.equal(animos[0].seated?.available, true);
  assert.equal(animos[0].bilt?.available, true);
  assert.equal(animos[0].blackbird?.available, true);
  assert.ok(detectVenueConflicts(animos[0]).some((c) => c.programs.includes('inKind')));

  const festivals = SAMPLE.venues.filter((v) => normalizeVenueName(v.name) === 'festival');
  assert.equal(festivals.length, 1);
  assert.equal(festivals[0].inKind?.available, true);
  assert.equal(festivals[0].bilt?.available, true);

  // Same-address cross-platform duplicates merge cleanly
  const starchilds = SAMPLE.venues.filter((v) => /starchild/i.test(v.name));
  assert.equal(starchilds.length, 1);
  assert.equal(starchilds[0].inKind?.available, true);
  assert.equal(starchilds[0].seated?.available, true);
  assert.equal(starchilds[0].bilt?.available, true);
  assert.equal(starchilds[0].blackbird?.available, true);
  assert.ok(detectVenueConflicts(starchilds[0]).some((c) => c.programs.includes('inKind')));

  const hutongs = SAMPLE.venues.filter((v) => /^hutong\b/i.test(v.name));
  assert.equal(hutongs.length, 1);
  assert.equal(hutongs[0].seated?.available, true);
  assert.equal(hutongs[0].bilt?.available, true);
  assert.equal(hutongs[0].blackbird?.available, true);

  const ivans = SAMPLE.venues.filter((v) => /^ivan ramen\b/i.test(v.name));
  assert.equal(ivans.length, 1);
  assert.equal(ivans[0].inKind?.available, true);
  assert.equal(ivans[0].seated?.available, true);
  assert.equal(ivans[0].bilt?.available, true);

  // Amelie: 2 distinct NYC branches (566 Amsterdam Ave + 22 W 8th St), each merged across platforms
  const amelies = SAMPLE.venues.filter((v) => /^amelie\b/i.test(v.name));
  assert.equal(amelies.length, 2);
  const amelieUws = amelies.find((v) => /566 amsterdam/i.test(v.address));
  assert.ok(amelieUws);
  assert.equal(amelieUws.inKind?.available, true);
  assert.equal(amelieUws.seated?.available, true);
  assert.equal(amelieUws.bilt?.available, true);

  // Distinct concepts in multi-tenant buildings remain separate
  assert.ok(SAMPLE.venues.some((v) => v.name === 'Maman - The Hugh'));
  assert.ok(SAMPLE.venues.some((v) => v.name === 'Alidoro - The Hugh'));
  assert.ok(SAMPLE.venues.some((v) => v.name === 'Rosevale Cocktail Room'));
  assert.ok(SAMPLE.venues.some((v) => v.name === 'Rosevale Kitchen'));
  assert.ok(SAMPLE.venues.some((v) => v.name === 'Only the Wild Ones - Nolita'));
  assert.ok(SAMPLE.venues.some((v) => v.name === "The Butcher's Daughter - Nolita"));
});

test('isOpenNow returns consistent results when sharing a single Date instance across calls', () => {
  const sharedNow = new Date('2026-11-14T01:30:00-05:00'); // Saturday Nov 14 2026, 1:30 AM EST
  const originalTime = sharedNow.getTime();
  const lateFriday = [{ days: [5], openHour: 18, closeHour: 26 }]; // Fri 6 PM -> Sat 2 AM
  const satLunch = [{ days: [6], openHour: 11.5, closeHour: 15 }]; // Sat 11:30 AM -> 3 PM
  const emptyHours: { days: number[]; openHour: number; closeHour: number }[] = [];

  for (let i = 0; i < 5; i++) {
    assert.equal(isOpenNow(lateFriday, sharedNow), true);
    assert.equal(isOpenNow(satLunch, sharedNow), false);
    assert.equal(isOpenNow(emptyHours, sharedNow), true);
  }
  assert.equal(sharedNow.getTime(), originalTime);
});

// JER-788 piece 4: one next action per available program
import { venueNextActions } from '../src/utils/nextActions';

test('next actions cover each available program with its own number, directions always present', () => {
  const venue = {
    id: 'v1', name: 'Test Spot', neighborhood: 'Soho', address: '1 Spring St', lat: 40.7, lng: -74.0,
    cuisine: 'Italian', priceRange: '$$', description: '', hours: [],
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: true },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 50 },
    bookingUrl: 'https://example.test/book',
  };
  const acts = venueNextActions(venue, 'https://maps.test/v1');
  const byProgram = Object.fromEntries(acts.map(a => [a.program, a]));
  assert.match(byProgram.inKind.action, /20%/);
  assert.match(byProgram.Seated.action, /activate this restaurant for the month in Seated/i);
  assert.match(byProgram.Seated.action, /15%/);
  // The venue's booking page is not Seated; linking it would skip the program (JER-1035)
  assert.equal(byProgram.Seated.url, 'https://seatedapp.io/');
  assert.equal(byProgram.Bilt.url, 'https://www.bilt.com/neighborhood');
  assert.notEqual(byProgram.Seated.url, venue.bookingUrl);
  assert.notEqual(byProgram.Bilt.url, venue.bookingUrl);
  assert.match(byProgram.Bilt.action, /neighborhood partner/);
  assert.match(byProgram.Bilt.action, /5x/);
  assert.match(byProgram.Blackbird.action, /50 \$FLY/);
  assert.equal(byProgram.Go.url, 'https://maps.test/v1');
  assert.equal(byProgram.Book.url, 'https://example.test/book');
});

test('calculateBestStack ranks Seated by baseline rate, shows range, and never mentions receipt upload', () => {
  const seatedRange = {
    available: true,
    rewardPercentage: 10,
    baseRewardPercentage: 10,
    maxRewardPercentage: 30,
    activationRequired: true,
    bookingRequired: false,
  };
  const venueWithRange: Venue = { ...baseVenue, inKind: { available: true, bonusPercentage: 20 }, seated: seatedRange };
  // inKind (20% F&B + Amex on tax & 20% tip = 17.3%) beats Seated baseline (10% F&B + 8% Amex = 15.8%), even though off-peak max is 30%
  const winner = calculateBestStack(venueWithRange, cards, false);
  assert.equal(winner.primaryPlatform, 'inKind');
  assert.equal(winner.rawPercentValue, 17.3);

  // Seated-only venue displays base-to-max range and monthly activation copy without receipt upload
  const seatedStack = calculateBestStack({ ...baseVenue, seated: seatedRange }, cards, false);
  assert.equal(seatedStack.primaryPlatform, 'Seated');
  assert.equal(seatedStack.rawPercentValue, 15.8); // 10% F&B (7.8%) + 8% Amex Gold
  assert.match(seatedStack.headline, /10% to 30%/);
  assert.match(seatedStack.directive, /Activate in Seated monthly/i);
  assert.doesNotMatch(seatedStack.directive, /upload receipt/i);
  assert.ok(seatedStack.details.some((d) => /10% to 30%/.test(d) && /no receipt upload/i.test(d)));

  const legacyBookingStack = calculateBestStack({ ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: true } }, cards, false);
  assert.match(legacyBookingStack.directive, /Activate in Seated monthly/i);
  assert.ok(legacyBookingStack.details.some((d) => /activate restaurant monthly in Seated/i.test(d) && /no receipt upload/i.test(d)));
});

test('calculateBestStack labels unverified Bilt proxy venues with app-confirmation copy', () => {
  const proxyBilt = { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, source: 'rewards-network-proxy' as const, verified: false };
  const seatedAndProxyBilt: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 10, baseRewardPercentage: 10, maxRewardPercentage: 30, activationRequired: true, bookingRequired: false },
    bilt: proxyBilt,
  };
  const stacked = calculateBestStack(seatedAndProxyBilt, cards, false, { includeUnverifiedBilt: true });
  assert.equal(stacked.primaryPlatform, 'Seated');
  assert.equal(stacked.rawPercentValue, 21.2); // 10% Seated F&B (7.8%) + 8% Amex + 5.4% Bilt
  assert.match(stacked.directive, /Activate in Seated monthly/i);
  assert.match(stacked.directive, /confirm Bilt in app/i);
  assert.ok(stacked.details.some((d) => /unverified proxy/i.test(d)));

  const proxyBiltOnly: Venue = { ...baseVenue, bilt: proxyBilt };
  const biltStack = calculateBestStack(proxyBiltOnly, cards, false, { includeUnverifiedBilt: true });
  assert.equal(biltStack.primaryPlatform, 'Bilt');
  assert.match(biltStack.headline, /~3x Bilt \+ 4x Amex MR \(unverified\)/);
  assert.match(biltStack.directive, /confirm Bilt in app/i);
  assert.equal(biltStack.effectiveValue, '~13.4% back');
  assert.ok(biltStack.details.some((d) => /confirm enrollment in the Bilt app/i.test(d)));

  const biltCardOnly = cards.filter((c) => c.id === 'bilt');
  const biltCardStack = calculateBestStack(proxyBiltOnly, biltCardOnly, false, { includeUnverifiedBilt: true });
  assert.match(biltCardStack.headline, /~6x Bilt Points.*unverified/i);
  assert.match(biltCardStack.effectiveValue, /^~6x/);
});

test('isVerifiedBilt and calculateRankedStacks fail closed across Bilt, Seated, Resy Rewards, and Blackbird', () => {
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true }), true);
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false }), false);
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true }), false);
  assert.equal(isVerifiedBilt({ available: false, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true }), false);
  assert.equal(isVerifiedBilt(undefined), false);
  assert.equal(isVerifiedBilt(null), false);

  for (const verified of [undefined, false, true] as const) {
    const isVerified = verified === true;
    const biltOffer = {
      available: true,
      baseMultiplier: 3,
      isNeighborhoodPartner: true,
      ...(verified !== undefined ? { verified } : {}),
    };

    // 1. Bilt-only (standard wallet, Bilt card Rent Day, and empty wallet)
    const biltOnlyVenue: Venue = { ...baseVenue, bilt: biltOffer };
    const biltOpts = { includeUnverifiedBilt: true };
    const biltStd = calculateRankedStacks(biltOnlyVenue, cards, false, biltOpts)[0];
    assert.equal(biltStd.primaryPlatform, 'Bilt');
    assert.equal(biltStd.rawPercentValue, 13.4);
    assert.equal(biltStd.breakdown?.find((l) => l.label === 'Bilt Dining')?.formula.startsWith('~'), !isVerified);
    if (isVerified) {
      assert.equal(biltStd.headline, '3x Bilt + 4x Amex MR');
      assert.doesNotMatch(biltStd.directive, /confirm Bilt in app/i);
      assert.ok(biltStd.details.some((d) => d.includes('+3x Bilt Neighborhood Dining bonus automatically')));
    } else {
      assert.equal(biltStd.headline, '~3x Bilt + 4x Amex MR (unverified)');
      assert.match(biltStd.directive, /confirm Bilt in app/i);
      assert.ok(biltStd.details.some((d) => d.includes('~+3x Bilt Neighborhood Dining bonus (unverified proxy listing')));
    }

    const biltRentDay = calculateRankedStacks(biltOnlyVenue, cards, true, biltOpts)[0];
    assert.equal(biltRentDay.primaryPlatform, 'Bilt');
    assert.equal(biltRentDay.rawPercentValue, 16.2);
    assert.equal(biltRentDay.headline, isVerified ? 'Rent Day Peak: 9x Bilt Points' : 'Rent Day Peak: ~9x Bilt Points (unverified)');

    const biltEmpty = calculateRankedStacks(biltOnlyVenue, [], false, biltOpts)[0];
    assert.equal(biltEmpty.primaryPlatform, 'Bilt');
    assert.equal(biltEmpty.rawPercentValue, 5.4);
    assert.equal(biltEmpty.headline, isVerified ? '+3x Bilt Neighborhood Dining' : '~+3x Bilt Neighborhood Dining (unverified)');

    // 2. Seated + Bilt
    const seatedBiltVenue: Venue = {
      ...baseVenue,
      seated: { available: true, rewardPercentage: 10, bookingRequired: false },
      bilt: biltOffer,
    };
    const seatedStack = calculateRankedStacks(seatedBiltVenue, cards, false, biltOpts).find((s) => s.primaryPlatform === 'Seated')!;
    assert.equal(seatedStack.rawPercentValue, 21.2); // 7.8% Seated F&B + 8% Amex + 5.4% Bilt
    assert.equal(seatedStack.breakdown?.find((l) => l.label === 'Bilt')?.formula.startsWith('~'), !isVerified);
    assert.equal(/confirm Bilt in app/i.test(seatedStack.directive), !isVerified);
    assert.equal(seatedStack.details.some((d) => /unverified proxy/i.test(d)), !isVerified);

    // 3. Resy Rewards + Bilt
    const resyBiltVenue: Venue = {
      ...baseVenue,
      resyRewards: { available: true, bonusMultiplier: 4 },
      bilt: biltOffer,
    };
    const resyStack = calculateRankedStacks(resyBiltVenue, cards, false, biltOpts).find((s) => s.primaryPlatform === 'Resy Rewards')!;
    assert.equal(resyStack.rawPercentValue, 19.6); // 6.2% Resy F&B + 8% Amex + 5.4% Bilt
    assert.equal(resyStack.breakdown?.find((l) => l.label === 'Bilt')?.formula.startsWith('~'), !isVerified);
    if (isVerified) {
      assert.match(resyStack.directive, /\(\+3x Bilt if linked\)/);
      assert.doesNotMatch(resyStack.directive, /confirm Bilt in app/i);
      assert.ok(resyStack.details.some((d) => d.includes('+3x Bilt Neighborhood Dining bonus auto-stacks')));
    } else {
      assert.match(resyStack.directive, /confirm Bilt in app/i);
      assert.doesNotMatch(resyStack.directive, /\(\+3x Bilt if linked\)/);
      assert.ok(resyStack.details.some((d) => d.includes('~+3x Bilt Neighborhood Dining bonus (unverified proxy listing')));
    }

    // 4. Blackbird + Bilt (standard wallet and empty wallet)
    const blackbirdBiltVenue: Venue = {
      ...baseVenue,
      blackbird: { available: true, flyEarn: 200 },
      bilt: biltOffer,
    };
    const bbStack = calculateRankedStacks(blackbirdBiltVenue, cards, false, biltOpts).find((s) => s.primaryPlatform === 'Blackbird')!;
    assert.equal(bbStack.rawPercentValue, 15); // 8% Amex + 1.6% FLY + 5.4% Bilt
    assert.equal(bbStack.breakdown?.find((l) => l.label === 'Bilt')?.formula.startsWith('~'), !isVerified);
    if (isVerified) {
      assert.match(bbStack.directive, /linked in Bilt for \+3x/i);
      assert.doesNotMatch(bbStack.directive, /confirm Bilt in app/i);
      assert.ok(bbStack.details.some((d) => d.includes('+3x Bilt Neighborhood Dining bonus auto-stacks')));
    } else {
      assert.match(bbStack.directive, /confirm Bilt in app/i);
      assert.doesNotMatch(bbStack.directive, /linked in Bilt for \+3x/i);
      assert.ok(bbStack.details.some((d) => d.includes('~+3x Bilt Neighborhood Dining bonus (unverified proxy listing')));
    }

    const bbEmpty = calculateRankedStacks(blackbirdBiltVenue, [], false, biltOpts).find((s) => s.primaryPlatform === 'Blackbird')!;
    assert.equal(bbEmpty.rawPercentValue, 7); // 1.6% FLY + 5.4% Bilt
    assert.equal(/confirm Bilt in app/i.test(bbEmpty.directive), !isVerified);
  }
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
import {
  VIEW_STATE_KEY,
  getSavedNeighborhood,
  clearAppStorage,
  loadViewState,
  saveViewState,
  getLocalDateKey,
} from '../src/utils/storage';
import { USER_CARDS } from '../src/data/venues';
import {
  normalizeNeighborhood,
  buildNeighborhoodOptions,
} from '../src/utils/neighborhoods';

test('neighborhood filter round-trips through storage; junk falls back to null', () => {
  assert.equal(getSavedNeighborhood(), null);
  localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('West Village'));
  assert.equal(getSavedNeighborhood(), 'West Village');
  localStorage.setItem('dining_arbitrage_neighborhood_v1', '{not json');
  assert.equal(getSavedNeighborhood(), null);
  localStorage.setItem('dining_arbitrage_neighborhood_v1', '123');
  assert.equal(getSavedNeighborhood(), null);
  localStorage.removeItem('dining_arbitrage_neighborhood_v1');
});

// Unified versioned view-state persistence & safe storage fallbacks
const VALID_TEST_NEIGHBORHOODS = ['West Village', 'SoHo', 'East Village', 'Midtown'];

function createMockStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    storage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  };
}

function withMockStorage(storage: unknown, fn: () => void) {
  const globalObj = globalThis as Record<string, unknown>;
  const prev = globalObj.localStorage;
  globalObj.localStorage = storage;
  try {
    fn();
  } finally {
    globalObj.localStorage = prev;
  }
}

test('loadViewState returns defaults and respects defaultIsRentDay when storage is empty', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
      includeUnverifiedBilt: false,
    });

    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, true);
    assert.equal(storage.getItem(VIEW_STATE_KEY), null);
  });
});

test('saveViewState and loadViewState round-trip all valid view-state fields', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    saveViewState({
      searchQuery: 'pasta',
      selectedCuisine: 'Italian',
      selectedNeighborhood: 'West Village',
      openNowOnly: true,
      platformFilter: 'Bilt',
      sortMode: 'closest',
      isRentDay: true,
    });

    const saved = JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}');
    assert.equal(saved.isRentDay, true);
    assert.equal(saved.rentDayDate, getLocalDateKey());
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
      searchQuery: 'pasta',
      selectedCuisine: 'Italian',
      selectedNeighborhood: 'West Village',
      openNowOnly: true,
      platformFilter: 'Bilt',
      sortMode: 'closest',
      isRentDay: true,
      includeUnverifiedBilt: false,
    });

    // Explicit false isRentDay overrides defaultIsRentDay = true
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
    });
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, false);
  });
});

test('saveViewState without explicit isRentDay preserves defaultIsRentDay on load', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    saveViewState({
      searchQuery: 'sushi',
      selectedCuisine: 'Japanese',
      selectedNeighborhood: 'SoHo',
      openNowOnly: false,
      platformFilter: 'inKind',
      sortMode: 'top-reward',
    });

    const saved = JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}');
    assert.equal(saved.isRentDay, undefined);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, true);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).isRentDay, false);
  });
});

test('loadViewState migrates legacy dining_arbitrage_neighborhood_v1 when unified key is absent', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('West Village'));
    const migrated = loadViewState(VALID_TEST_NEIGHBORHOODS, false);
    assert.equal(migrated.selectedNeighborhood, 'West Village');
    assert.equal(migrated.selectedCuisine, 'All');

    // Invalid legacy neighborhood falls back to All
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('Atlantis'));
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).selectedNeighborhood, 'All');

    // Once unified key exists (even reset to All), legacy key does not override it
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('SoHo'));
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
    });
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).selectedNeighborhood, 'All');
  });
});

test('loadViewState validates schema and falls back cleanly on corrupt JSON or unknown enums', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    // Corrupt JSON
    storage.setItem(VIEW_STATE_KEY, '{not valid json');
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
      includeUnverifiedBilt: false,
    });

    // Non-object JSON values
    for (const raw of ['null', '[]', '"text"', '42']) {
      storage.setItem(VIEW_STATE_KEY, raw);
      assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).selectedCuisine, 'All');
    }

    // Partially valid payload with invalid enum/type fields
    storage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        searchQuery: 123,
        selectedCuisine: 'Martian',
        selectedNeighborhood: 'Nonexistent Area',
        openNowOnly: 'yes',
        platformFilter: 'UnknownProgram',
        sortMode: 'price-asc',
        isRentDay: 'true',
      })
    );
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, true), {
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: true,
      includeUnverifiedBilt: false,
    });

    // Mix of valid and invalid fields keeps the valid ones
    storage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        searchQuery: 'ramen',
        selectedCuisine: 'Japanese',
        selectedNeighborhood: 'InvalidNeighborhood',
        openNowOnly: true,
        platformFilter: 'Seated',
        sortMode: 'invalid-sort',
        isRentDay: true,
        rentDayDate: getLocalDateKey(),
      })
    );
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
      searchQuery: 'ramen',
      selectedCuisine: 'Japanese',
      selectedNeighborhood: 'All',
      openNowOnly: true,
      platformFilter: 'Seated',
      sortMode: 'top-reward',
      isRentDay: true,
      includeUnverifiedBilt: false,
    });
  });
});

test('hideVenue and unhideVenue preserve in-memory updates when localStorage.setItem throws QuotaExceededError', () => {
  const quotaError = new Error('QuotaExceededError');
  quotaError.name = 'QuotaExceededError';

  const { storage } = createMockStorage();
  const throwingStorage = {
    ...storage,
    setItem: () => {
      throw quotaError;
    },
  };
  withMockStorage(throwingStorage, () => {
    // Hiding a second venue when setItem throws must keep both venues in memory
    const afterFirst = hideVenue('v-2', ['v-1']);
    assert.deepEqual(afterFirst, ['v-1', 'v-2']);

    // Duplicate hide is idempotent
    assert.deepEqual(hideVenue('v-2', afterFirst), ['v-1', 'v-2']);

    // Unhiding when setItem throws must remove only the target venue, not wipe to []
    const afterUnhide = unhideVenue('v-2', ['v-1', 'v-2', 'v-3']);
    assert.deepEqual(afterUnhide, ['v-1', 'v-3']);
  });
});

test('blocked localStorage (getItem and setItem throw) never crashes storage helpers', () => {
  const securityError = new Error('SecurityError');
  securityError.name = 'SecurityError';

  withMockStorage(
    {
      getItem: () => {
        throw securityError;
      },
      setItem: () => {
        throw securityError;
      },
      removeItem: () => {
        throw securityError;
      },
    },
    () => {
      assert.deepEqual(getHiddenVenueIds(), []);
      assert.deepEqual(hideVenue('v-2', ['v-1']), ['v-1', 'v-2']);
      assert.deepEqual(unhideVenue('v-1', ['v-1', 'v-2']), ['v-2']);
      assert.deepEqual(resetHiddenVenues(), []);
      assert.doesNotThrow(() =>
        saveViewState({
          searchQuery: 'tacos',
          selectedCuisine: 'Mexican',
          selectedNeighborhood: 'East Village',
          openNowOnly: true,
          platformFilter: 'Blackbird',
          sortMode: 'closest',
          isRentDay: true,
        })
      );
      assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
        searchQuery: '',
        selectedCuisine: 'All',
        selectedNeighborhood: 'All',
        openNowOnly: false,
        platformFilter: 'all',
        sortMode: 'top-reward',
        isRentDay: false,
        includeUnverifiedBilt: false,
      });
    }
  );
});

test('getHiddenVenueIds handles corrupt JSON and non-array payloads safely', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    storage.setItem('dining_arbitrage_hidden_venues_v1', '{broken');
    assert.deepEqual(getHiddenVenueIds(), []);

    storage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify({ id: 'v-1' }));
    assert.deepEqual(getHiddenVenueIds(), []);

    storage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify(['v-1', 42, null, 'v-2']));
    assert.deepEqual(getHiddenVenueIds(), ['v-1', 'v-2']);
  });
});

test('hideVenue and unhideVenue preserve venues hidden in another tab when called with a stale snapshot', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    // Tab 1 hides venue A
    assert.deepEqual(hideVenue('A', []), ['A']);
    assert.deepEqual(getHiddenVenueIds(), ['A']);

    // Tab 2 still has stale state [] and hides venue B -> must keep A and add B
    assert.deepEqual(hideVenue('B', []), ['A', 'B']);
    assert.deepEqual(getHiddenVenueIds(), ['A', 'B']);

    // Tab 1 has stale state ['A'] and unhides A -> must keep B
    assert.deepEqual(unhideVenue('A', ['A']), ['B']);
    assert.deepEqual(getHiddenVenueIds(), ['B']);
  });
});

test('saved isRentDay override applies only on the same local date and expires on later dates', () => {
  const { storage } = createMockStorage();
  const dec12 = new Date(2026, 11, 12, 14, 0, 0);
  const dec13 = new Date(2026, 11, 13, 14, 0, 0);
  const jan1 = new Date(2027, 0, 1, 14, 0, 0);

  withMockStorage(storage, () => {
    // Toggling Rent Day on then off on Dec 12 saves false with Dec 12 date
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
      rentDayDate: getLocalDateKey(dec12),
    });

    assert.equal(JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}').rentDayDate, getLocalDateKey(dec12));
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true, dec12).isRentDay, false);

    // On Jan 1 (actual Rent Day), the stale Dec 12 override is ignored
    assert.notEqual(JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}').rentDayDate, getLocalDateKey(jan1));
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true, jan1).isRentDay, true);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, undefined, jan1).isRentDay, true);

    // Leaving Rent Day on on Dec 12 does not keep it on on Dec 13
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: true,
      rentDayDate: getLocalDateKey(dec12),
    });
    assert.equal(JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}').rentDayDate, getLocalDateKey(dec12));
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec12).isRentDay, true);
    assert.notEqual(JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}').rentDayDate, getLocalDateKey(dec13));
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec13).isRentDay, false);

    // Undated legacy isRentDay payload is ignored so automatic detection is never stuck
    storage.setItem(VIEW_STATE_KEY, JSON.stringify({ isRentDay: true }));
    assert.equal(JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}').rentDayDate, undefined);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec13).isRentDay, false);
  });
});

test('saveViewState merges with existing stored object so omitted Rent Day override is not deleted', () => {
  const { storage } = createMockStorage();
  const today = getLocalDateKey();

  withMockStorage(storage, () => {
    // Tab 1 saves West Village + same-day Rent Day override
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'West Village',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: true,
      rentDayDate: today,
    });

    // Another write without isRentDay/rentDayDate must preserve the stored Rent Day override
    saveViewState({
      searchQuery: 'pasta',
      selectedCuisine: 'All',
      selectedNeighborhood: 'West Village',
      openNowOnly: true,
      platformFilter: 'all',
      sortMode: 'top-reward',
    });

    const saved = JSON.parse(storage.getItem(VIEW_STATE_KEY) ?? '{}');
    assert.equal(saved.isRentDay, true);
    assert.equal(saved.rentDayDate, today);
    const loaded = loadViewState(VALID_TEST_NEIGHBORHOODS, false);
    assert.equal(loaded.searchQuery, 'pasta');
    assert.equal(loaded.selectedNeighborhood, 'West Village');
    assert.equal(loaded.openNowOnly, true);
    assert.equal(loaded.isRentDay, true);

    // Explicit isRentDay still updates the stored override
    saveViewState({
      searchQuery: 'pasta',
      selectedCuisine: 'All',
      selectedNeighborhood: 'West Village',
      openNowOnly: true,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
      rentDayDate: today,
    });
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, false);

    // Corrupt existing JSON is safely overwritten without throwing
    storage.setItem(VIEW_STATE_KEY, '{broken');
    saveViewState({
      searchQuery: 'ramen',
      selectedCuisine: 'Japanese',
      selectedNeighborhood: 'SoHo',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
    });
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).searchQuery, 'ramen');
  });
});

test('clearAppStorage also removes unified VIEW_STATE_KEY', () => {
  const { store, storage } = createMockStorage({
    [VIEW_STATE_KEY]: JSON.stringify({ selectedNeighborhood: 'West Village' }),
    unrelated_key: 'keep',
  });
  withMockStorage(storage, () => {
    clearAppStorage();
    assert.equal(store.has(VIEW_STATE_KEY), false);
    assert.equal(store.get('unrelated_key'), 'keep');
  });
});

test('hideVenue and unhideVenue do not resurrect venues cleared by another tab when given stale currentIds', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    // Tab 2 cleared hidden list (storage is empty), while Tab 1 still has stale ['A', 'B']
    assert.deepEqual(unhideVenue('A', ['A', 'B']), []);
    assert.deepEqual(getHiddenVenueIds(), []);

    // Tab 1 hides 'C' with stale ['A', 'B'] -> must persist only ['C'], not resurrect A or B
    assert.deepEqual(hideVenue('C', ['A', 'B']), ['C']);
    assert.deepEqual(getHiddenVenueIds(), ['C']);
  });
});

test('saveViewState partial patch preserves other tabs filters and migrates legacy neighborhood on first write', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    // Legacy neighborhood exists before unified key is written
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('West Village'));
    saveViewState({ openNowOnly: true });
    const afterFirstPatch = loadViewState(VALID_TEST_NEIGHBORHOODS, false);
    assert.equal(afterFirstPatch.selectedNeighborhood, 'West Village');
    assert.equal(afterFirstPatch.openNowOnly, true);

    // Another tab updates searchQuery without overwriting neighborhood or openNowOnly
    saveViewState({ searchQuery: 'pasta' });
    const afterSecondPatch = loadViewState(VALID_TEST_NEIGHBORHOODS, false);
    assert.equal(afterSecondPatch.selectedNeighborhood, 'West Village');
    assert.equal(afterSecondPatch.openNowOnly, true);
    assert.equal(afterSecondPatch.searchQuery, 'pasta');
  });
});

test('getHiddenVenueIds validates array and string elements and tolerates storage errors', () => {
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  (globalThis as Record<string, unknown>).localStorage = mockStorage;

  try {
    // Missing key
    assert.deepEqual(getHiddenVenueIds(), []);

    // Malformed JSON
    store.set('dining_arbitrage_hidden_venues_v1', '{bad json');
    assert.deepEqual(getHiddenVenueIds(), []);

    // Non-array JSON values
    for (const raw of ['{}', '123', 'null', '"v-1"', 'true']) {
      store.set('dining_arbitrage_hidden_venues_v1', raw);
      assert.deepEqual(getHiddenVenueIds(), [], `expected [] for ${raw}`);
    }

    // Empty array
    store.set('dining_arbitrage_hidden_venues_v1', '[]');
    assert.deepEqual(getHiddenVenueIds(), []);

    // Mixed invalid and valid elements
    store.set(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify([123, null, '', '   ', {}, ['nested'], 'v-1', 'v-2'])
    );
    assert.deepEqual(getHiddenVenueIds(), ['v-1', 'v-2']);

    // Storage throwing SecurityError
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    assert.deepEqual(getHiddenVenueIds(), []);
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('loadWalletCards and saveWalletCards handle missing keys, corrupt v1 payloads, preset merging, and storage errors', () => {
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  (globalThis as Record<string, unknown>).localStorage = mockStorage;

  try {
    // Missing key returns all USER_CARDS
    const initial = loadWalletCards(USER_CARDS);
    assert.equal(initial.length, USER_CARDS.length);
    assert.deepEqual(
      initial.map((c) => c.id),
      USER_CARDS.map((c) => c.id)
    );

    // Malformed JSON and non-array JSON in v1 key return all defaults
    for (const raw of ['{not json', '{}', '123', 'null', '"bilt"', '[]']) {
      store.delete('dining_arbitrage_cards_v2');
      store.set('dining_arbitrage_cards_v1', raw);
      const loaded = loadWalletCards(USER_CARDS);
      assert.equal(loaded.length, USER_CARDS.length, `expected full defaults for ${raw}`);
      assert.ok(loaded.every((c) => c.enabled !== false));
    }

    // Round-trip saveWalletCards -> loadWalletCards
    const toggled = USER_CARDS.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c));
    saveWalletCards(toggled);
    const roundTripped = loadWalletCards(USER_CARDS);
    assert.equal(roundTripped.find((c) => c.id === 'amex-gold')?.enabled, false);
    assert.equal(roundTripped.find((c) => c.id === 'bilt')?.enabled, true);

    // Mixed invalid elements in v1 payload and new default preset entries
    store.delete('dining_arbitrage_cards_v2');
    store.set(
      'dining_arbitrage_cards_v1',
      JSON.stringify([
        null,
        123,
        'bilt',
        { id: 42, enabled: false },
        { id: 'csr', enabled: 'false' },
        { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, pointType: 'Bilt Points', enabled: false },
      ])
    );
    const extendedDefaults: CardProfile[] = [
      ...USER_CARDS,
      { id: 'capone-savor-test', name: 'Capital One Savor Test', diningMultiplier: 3, pointType: 'CapOne Miles' },
    ];
    const merged = loadWalletCards(extendedDefaults);
    assert.equal(merged.length, extendedDefaults.length);
    const bilt = merged.find((c) => c.id === 'bilt')!;
    assert.equal(bilt.enabled, false);
    assert.equal(bilt.name, 'Bilt Mastercard');
    assert.equal(bilt.diningMultiplier, 3);
    assert.equal(merged.find((c) => c.id === 'csr')?.enabled, false);
    assert.ok(merged.some((c) => c.id === 'capone-savor-test'));
    assert.equal(merged.find((c) => c.id === 'capone-savor-test')?.enabled, false);
    assert.ok(store.has('dining_arbitrage_cards_v2'));

    // Storage throwing SecurityError / QuotaExceededError fails silently
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    assert.doesNotThrow(() => saveWalletCards(USER_CARDS));
    assert.equal(loadWalletCards(USER_CARDS).length, USER_CARDS.length);
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('clearAppStorage removes all three app storage keys and ignores storage errors', () => {
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const store = new Map<string, string>([
    ['dining_arbitrage_hidden_venues_v1', '["v-1"]'],
    ['dining_arbitrage_neighborhood_v1', '"West Village"'],
    ['dining_arbitrage_cards_v1', '[]'],
    ['unrelated_key', 'keep'],
  ]);
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    clearAppStorage();
    assert.equal(store.has('dining_arbitrage_hidden_venues_v1'), false);
    assert.equal(store.has('dining_arbitrage_neighborhood_v1'), false);
    assert.equal(store.has('dining_arbitrage_cards_v1'), false);
    assert.equal(store.get('unrelated_key'), 'keep');

    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    assert.doesNotThrow(() => clearAppStorage());
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('normalizeNeighborhood trims whitespace and maps known typos and venue-prefixed labels', () => {
  assert.equal(normalizeNeighborhood('Husdon Yards'), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Hudon Yards'), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('  Husdon Yards  '), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Upper West Side 440'), 'Upper West Side');
  assert.equal(normalizeNeighborhood('Upper West Side (Broadway)'), 'Upper West Side');
  assert.equal(
    normalizeNeighborhood('Pera Mediterranean Brasserie - Bryant Park'),
    'Bryant Park'
  );
  assert.equal(
    normalizeNeighborhood('Thai Pavilion NYC - Midtown West'),
    'Midtown'
  );
  assert.equal(normalizeNeighborhood('  Brooklyn  '), 'Brooklyn');
  assert.equal(normalizeNeighborhood('Gramercy'), 'Gramercy & Murray Hill');
  assert.equal(normalizeNeighborhood('Murray Hill'), 'Gramercy & Murray Hill');
  assert.equal(normalizeNeighborhood('West Village'), 'West Village');
  assert.equal(normalizeNeighborhood(''), '');
  assert.equal(normalizeNeighborhood('   \t\n  '), '');
});

test('buildNeighborhoodOptions skips blank values, deduplicates normalized areas, prepends All, and sorts alphabetically', () => {
  const options = buildNeighborhoodOptions([
    { neighborhood: 'SoHo' },
    { neighborhood: 'Husdon Yards' },
    { neighborhood: 'Hudon Yards' },
    { neighborhood: 'Hudson Yards' },
    { neighborhood: '' },
    { neighborhood: '   ' },
    { neighborhood: 'Brooklyn' },
    { neighborhood: 'All' },
    { neighborhood: 'Astoria' },
  ]);

  assert.deepEqual(options, ['All', 'Astoria', 'Brooklyn', 'Hudson Yards', 'SoHo']);
});

test('buildNeighborhoodOptions covers 100% of deduplicated catalog VENUES in alphabetical order after All', () => {
  const options = buildNeighborhoodOptions(VENUES);
  assert.equal(options[0], 'All');

  const areas = options.slice(1);
  const expectedSorted = [...areas].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(areas, expectedSorted);
  assert.equal(new Set(areas).size, areas.length);

  // Every deduplicated venue must match an option in the dropdown
  const optionSet = new Set<string>(areas);
  const uncovered = VENUES.filter(
    (v) => !optionSet.has(normalizeNeighborhood(v.neighborhood))
  );
  assert.equal(uncovered.length, 0);

  // Previously unlisted neighborhoods are now selectable
  for (const area of [
    'Brooklyn',
    'Queens',
    'The Bronx',
    'Staten Island',
    'Flatiron & NoMad',
    'Harlem',
    'Hudson Yards',
    'Bryant Park',
  ]) {
    assert.ok(optionSet.has(area), `Expected ${area} to be selectable`);
  }

  // Known typos, split Flatiron/NoMad labels, and non-neighborhood labels are collapsed into canonical names
  for (const alias of [
    'Husdon Yards',
    'Hudon Yards',
    'Upper West Side 440',
    'Upper West Side (Broadway)',
    'Pera Mediterranean Brasserie - Bryant Park',
    'Thai Pavilion NYC - Midtown West',
    'Flatiron',
    'NoMad',
    'Manhatto',
    'The Hugh',
  ]) {
    assert.ok(!optionSet.has(alias), `Expected alias ${alias} to be normalized away`);
  }
});

test('expanded neighborhood aliases unify Flatiron & NoMad, map The Hugh and Manhatto, and preserve saved filters', () => {
  assert.equal(normalizeNeighborhood('Flatiron'), 'Flatiron & NoMad');
  assert.equal(normalizeNeighborhood('NoMad'), 'Flatiron & NoMad');
  assert.equal(normalizeNeighborhood('The Hugh'), 'Midtown');
  assert.equal(normalizeNeighborhood('Manhatto'), 'Area unknown');

  const options = buildNeighborhoodOptions(VENUES);
  const resolveLegacy = (saved: string) => {
    const { storage } = createMockStorage();
    let resolved = 'All';
    withMockStorage(storage, () => {
      storage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify(saved));
      resolved = loadViewState(options, false).selectedNeighborhood;
    });
    return resolved;
  };
  assert.equal(resolveLegacy('Flatiron'), 'Flatiron & NoMad');
  assert.equal(resolveLegacy('NoMad'), 'Flatiron & NoMad');
  assert.equal(resolveLegacy('The Hugh'), 'Midtown');
  assert.equal(resolveLegacy('Manhatto'), 'Area unknown');

  const badNyZero = VENUES.filter((v) => /, NY 0\d{4}/.test(v.address));
  assert.equal(badNyZero.length, 0, 'Loaded VENUES should contain 0 ", NY 0xxxx" addresses');

  const shokudo = VENUES.find((v) => v.id === 'shokudo');
  assert.ok(shokudo, 'Expected Shokudo in loaded VENUES');
  assert.equal(shokudo.address, '61 14th St, Hoboken, NJ 07030');

  const approxVenues = VENUES.filter((v) => v.approximateLocation);
  assert.ok(approxVenues.length >= 118, `Expected at least 118 approximateLocation venues, got ${approxVenues.length}`);
  assert.equal(
    VENUES.filter((v) => v.lat === 40.758 && v.lng === -73.9855 && !v.approximateLocation).length,
    0,
    'Every Times Square placeholder venue must be flagged approximateLocation: true'
  );
});

test('loadViewState and normalizeNeighborhood validate valid, aliased, and invalid legacy neighborhood values', () => {
  const options = buildNeighborhoodOptions(VENUES);
  const resolveLegacy = (saved: string | null | undefined) => {
    const { storage } = createMockStorage();
    let resolved = 'All';
    withMockStorage(storage, () => {
      if (saved !== undefined) {
        storage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify(saved));
      }
      resolved = loadViewState(options, false).selectedNeighborhood;
    });
    return resolved;
  };

  assert.equal(resolveLegacy('All'), 'All');
  assert.equal(resolveLegacy('Brooklyn'), 'Brooklyn');
  assert.equal(resolveLegacy('  Queens  '), 'Queens');
  assert.equal(normalizeNeighborhood('  Queens  '), 'Queens');

  // Legacy aliased values resolve to their canonical selectable option
  assert.equal(resolveLegacy('Husdon Yards'), 'Hudson Yards');
  assert.equal(resolveLegacy('Hudon Yards'), 'Hudson Yards');
  assert.equal(resolveLegacy('Upper West Side 440'), 'Upper West Side');
  assert.equal(resolveLegacy('Pera Mediterranean Brasserie - Bryant Park'), 'Bryant Park');
  assert.equal(resolveLegacy('Thai Pavilion NYC - Midtown West'), 'Midtown');
  assert.equal(normalizeNeighborhood('Husdon Yards'), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Pera Mediterranean Brasserie - Bryant Park'), 'Bryant Park');

  // Invalid, removed, blank, or null values fall back cleanly to 'All'
  assert.equal(resolveLegacy('Atlantis'), 'All');
  assert.equal(resolveLegacy(''), 'All');
  assert.equal(resolveLegacy('   '), 'All');
  assert.equal(resolveLegacy(null), 'All');
  assert.equal(resolveLegacy(undefined), 'All');
});

// Engine freshness gating, Rent Day cap warnings, and program exclusivity conflicts
import {
  evaluateVenueFreshness,
  formatAsOf,
  isOfferExpired,
  offerFreshnessState,
  venueFreshnessState,
} from '../src/utils/freshness';
import { CATALOG_AS_OF } from '../src/data/venues';
import { detectVenueConflicts } from '../src/utils/calculator';

test('isOfferExpired and offerFreshnessState evaluate expiresAt and verifiedAt fallback', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  assert.equal(isOfferExpired({ expiresAt: '2026-12-10' }, now), true);
  assert.equal(isOfferExpired({ expiresAt: '2026-12-11' }, now), false);
  assert.equal(isOfferExpired({ expiresAt: '2026-12-12' }, now), false);
  assert.equal(isOfferExpired({ expiresAt: '2026-12-11T08:00:00Z' }, now), true);
  assert.equal(isOfferExpired({}, now), false);

  assert.equal(
    offerFreshnessState({ verifiedAt: '2026-12-10', expiresAt: '2026-12-01' }, '2026-12-10', now),
    'hidden'
  );
  assert.equal(
    offerFreshnessState({ verifiedAt: '2026-10-01' }, '2026-12-10', now),
    'hidden'
  );
  assert.equal(
    offerFreshnessState({}, '2026-12-06', now),
    'fresh'
  );
  assert.equal(
    offerFreshnessState({}, '2026-11-15', now),
    'muted'
  );
});

test('venueFreshnessState returns hidden when catalog > 45d or all available offers expired', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const singleExpired: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
  };
  assert.equal(venueFreshnessState(singleExpired, '2026-12-06', now), 'hidden');

  const partialExpired: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true },
  };
  assert.equal(venueFreshnessState(partialExpired, '2026-12-06', now), 'fresh');

  // Stale catalog hides even venues with no enrolled programs
  assert.equal(venueFreshnessState(baseVenue, '2026-10-01', now), 'hidden');
});

test('calculateBestStack gates hidden freshness and withholds all reward percentages', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const venue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 30, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  const stale = calculateBestStack(venue, cards, true, { asOf: '2026-10-15', now });
  assert.equal(stale.freshness, 'hidden');
  assert.equal(stale.rawPercentValue, 0);
  assert.equal(stale.effectiveValue, 'Re-verify');
  assert.doesNotMatch(stale.headline, /%/);
  assert.doesNotMatch(stale.directive, /%/);
  assert.doesNotMatch(stale.effectiveValue, /%/);
  assert.match(stale.directive, /Re-verify before relying/);
  assert.equal(stale.warnings[0]?.code, 'stale-terms');
  assert.deepEqual(stale.conflicts, []);
});

test('calculateBestStack excludes expired offers while keeping valid offers and avoids false conflicts', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const venue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 35, expiresAt: '2026-12-01' },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };
  const rec = calculateBestStack(venue, cards, false, { asOf: '2026-12-06', now });
  assert.equal(rec.primaryPlatform, 'Bilt');
  assert.equal(rec.conflicts.length, 0);
});

test('calculateBestStack flags Rent Day 1,000 bonus-point cap, $333.33 drop, and $692.31 Amex Gold crossover on Bilt-recommended Rent Day stacks and omits it on Resy Rewards', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const biltRecommendedVenues: Venue[] = [
    baseVenue,
    { ...baseVenue, inKind: { available: true, bonusPercentage: 20 } },
    { ...baseVenue, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
    { ...baseVenue, seated: { available: true, rewardPercentage: 30, bookingRequired: false }, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
  ];
  for (const v of biltRecommendedVenues) {
    const rec = calculateBestStack(v, cards, true, { asOf: '2026-12-06', now });
    const cap = rec.warnings.find((w) => w.code === 'rent-day-cap');
    assert.ok(cap, `expected rent-day-cap warning for ${rec.primaryPlatform}`);
    assert.match(cap.label, /1,000 pt cap/);
    assert.match(cap.detail, /\$333\.33/);
    assert.match(cap.detail, /\$692\.31/);
    assert.match(cap.detail, /Amex Gold/);
  }

  const resyRec = calculateBestStack(
    { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } },
    cards,
    true,
    { asOf: '2026-12-06', now }
  );
  assert.equal(resyRec.primaryPlatform, 'Resy Rewards');
  assert.equal(resyRec.recommendedCard, 'Amex Gold');
  assert.equal(resyRec.warnings.some((w) => w.code === 'rent-day-cap'), false);
});

test('calculateBestStack surfaces per-offer capNote warnings', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const venue: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 20, bookingRequired: false, capNote: '$50 max reward per check' },
  };
  const rec = calculateBestStack(venue, cards, false, { asOf: '2026-12-06', now });
  assert.ok(rec.warnings.some((w) => w.code === 'offer-cap' && w.label === '$50 max reward per check'));
});

test('detectVenueConflicts flags all mutually exclusive program pairs deterministically', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const opts = { asOf: '2026-12-06', now };

  const inKindAndBilt = detectVenueConflicts(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 20 },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    },
    opts
  );
  assert.deepEqual(inKindAndBilt.map((c) => c.programs), [['inKind', 'Bilt']]);

  const inKindAndSeated = detectVenueConflicts(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    },
    opts
  );
  assert.deepEqual(inKindAndSeated.map((c) => c.programs), [['inKind', 'Seated']]);

  const allThreeAndBooking = detectVenueConflicts(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 20 },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
      seated: { available: true, rewardPercentage: 30, bookingRequired: true },
      bookingUrl: 'https://resy.com/cities/ny/test',
    },
    opts
  );
  assert.deepEqual(
    allThreeAndBooking.map((c) => c.programs),
    [
      ['inKind', 'Bilt'],
      ['inKind', 'Seated'],
      ['Seated', 'Book'],
    ]
  );

  // Walk-in Seated does not conflict with bookingUrl
  const walkInSeated = detectVenueConflicts(
    {
      ...baseVenue,
      seated: { available: true, rewardPercentage: 15, bookingRequired: false },
      bookingUrl: 'https://resy.com/cities/ny/test',
    },
    opts
  );
  assert.deepEqual(walkInSeated, []);
});

test('evaluateVenueFreshness and venueRewardTermsLine use fallbackAsOf per offer and exclude hidden offers when others are visible', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const mixedFallback: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verifiedAt: '2026-12-10' },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
  };
  assert.equal(evaluateVenueFreshness(mixedFallback, '2026-11-01', now).effectiveVerifiedAt, '2026-11-01');
  assert.match(venueRewardTermsLine(mixedFallback, '2026-11-01', now), /Nov 1, 2026 \(may be stale - re-verify\) · Seated \/ Bilt/);

  const hiddenAndFresh: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-09-01' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  assert.equal(evaluateVenueFreshness(hiddenAndFresh, '2026-12-06', now).effectiveVerifiedAt, '2026-12-06');
  const terms = venueRewardTermsLine(hiddenAndFresh, '2026-12-06', now);
  assert.match(terms, /Dec 6, 2026 · Bilt$/);
  assert.doesNotMatch(terms, /Sep 1|inKind/);
});

test('formatAsOf formats YYYY-MM-DD strings, ISO timestamps, Date instances, cached CATALOG_AS_OF, and invalid inputs', () => {
  assert.equal(formatAsOf('2026-10-25'), 'Oct 25, 2026');
  assert.equal(formatAsOf('2026-09-01'), 'Sep 1, 2026');
  assert.equal(formatAsOf('2026-12-06T15:30:00Z'), 'Dec 6, 2026');
  assert.equal(formatAsOf('2026-12-06T23:30:00-05:00'), 'Dec 7, 2026');
  assert.equal(formatAsOf(new Date('2026-12-06T00:00:00Z')), 'Dec 6, 2026');

  // Repeated calls with CATALOG_AS_OF return identical cached values
  const expectedCatalogDate = new Date(CATALOG_AS_OF).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  assert.equal(formatAsOf(CATALOG_AS_OF), expectedCatalogDate);
  assert.equal(formatAsOf(CATALOG_AS_OF), expectedCatalogDate);

  // Invalid inputs return 'Invalid Date' without throwing RangeError
  assert.equal(formatAsOf('not-a-date'), 'Invalid Date');
  assert.equal(formatAsOf(''), 'Invalid Date');
  assert.equal(formatAsOf(new Date('invalid')), 'Invalid Date');

  // Bounded cache (>64 distinct strings) continues formatting accurately
  for (let i = 0; i < 80; i += 1) {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    const iso = d.toISOString().slice(0, 10);
    const expected = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    assert.equal(formatAsOf(iso), expected);
  }
});

test('evaluateVenueFreshness matches individual freshness helpers across fresh, muted, partially expired, fully hidden, and empty venues', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const dateAsOf = new Date('2026-12-06T00:00:00Z');
  const cases: Array<{ label: string; venue: Venue; asOf: string | Date; expectedVerifiedAt: string | Date }> = [
    {
      label: 'fresh multi-offer venue',
      asOf: '2026-12-06',
      expectedVerifiedAt: '2026-12-06',
      venue: {
        ...baseVenue,
        inKind: { available: true, bonusPercentage: 20 },
        seated: { available: true, rewardPercentage: 15, bookingRequired: false, verifiedAt: '2026-12-10' },
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
        blackbird: { available: true, flyEarn: 100 },
        resyRewards: { available: true, bonusMultiplier: 4 },
      },
    },
    {
      label: 'muted venue via fallbackAsOf and newer offer',
      asOf: '2026-11-01',
      expectedVerifiedAt: '2026-11-01',
      venue: {
        ...baseVenue,
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verifiedAt: '2026-12-10' },
        seated: { available: true, rewardPercentage: 15, bookingRequired: false },
      },
    },
    {
      label: 'partially expired venue',
      asOf: '2026-12-06',
      expectedVerifiedAt: '2026-12-08',
      venue: {
        ...baseVenue,
        inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
        seated: { available: true, rewardPercentage: 25, bookingRequired: false, verifiedAt: '2026-09-01' },
        bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verifiedAt: '2026-12-08' },
      },
    },
    {
      label: 'fully expired venue (hidden by expiresAt)',
      asOf: '2026-12-06',
      expectedVerifiedAt: '2026-12-05',
      venue: {
        ...baseVenue,
        inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01', verifiedAt: '2026-12-05' },
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, expiresAt: '2026-12-02' },
      },
    },
    {
      label: 'fully stale venue (hidden by catalog age)',
      asOf: '2026-10-01',
      expectedVerifiedAt: '2026-10-01',
      venue: {
        ...baseVenue,
        inKind: { available: true, bonusPercentage: 20 },
        resyRewards: { available: true, bonusMultiplier: 4 },
      },
    },
    {
      label: 'zero-offer fresh venue with Date asOf',
      asOf: dateAsOf,
      expectedVerifiedAt: dateAsOf,
      venue: baseVenue,
    },
    {
      label: 'zero-offer stale venue',
      asOf: '2026-10-01',
      expectedVerifiedAt: '2026-10-01',
      venue: baseVenue,
    },
  ];

  for (const { label, venue, asOf, expectedVerifiedAt } of cases) {
    const evaluated = evaluateVenueFreshness(venue, asOf, now);
    assert.equal(evaluated.freshness, venueFreshnessState(venue, asOf, now), `${label}: freshness`);
    assert.equal(evaluated.effectiveVerifiedAt, expectedVerifiedAt, `${label}: effectiveVerifiedAt`);
    assert.equal(evaluated.termsLine, venueRewardTermsLine(venue, asOf, now), `${label}: termsLine`);
    assert.deepEqual(
      evaluated.visibleOffers,
      {
        inKind: Boolean(venue.inKind?.available) && offerFreshnessState(venue.inKind, asOf, now) !== 'hidden',
        seated: Boolean(venue.seated?.available) && offerFreshnessState(venue.seated, asOf, now) !== 'hidden',
        bilt: Boolean(venue.bilt?.available) && offerFreshnessState(venue.bilt, asOf, now) !== 'hidden',
        blackbird: Boolean(venue.blackbird?.available) && offerFreshnessState(venue.blackbird, asOf, now) !== 'hidden',
        resyRewards: Boolean(venue.resyRewards?.available) && offerFreshnessState(venue.resyRewards, asOf, now) !== 'hidden',
      },
      `${label}: visibleOffers`
    );
  }
});

test('freshness helpers preserve parity for future dates, invalid dates, Date inputs, and oldest verifiedAt tie-breaking', () => {
  const now = new Date('2026-12-12T12:00:00Z');

  // Future dates clamp age to 0 and classify as fresh
  const futureString = '2026-12-20';
  const futureDate = new Date('2026-12-20T00:00:00Z');
  assert.equal(catalogAgeDays(futureString, now), 0);
  assert.equal(catalogAgeDays(futureDate, now), 0);
  assert.equal(freshnessState(futureString, now), 'fresh');
  assert.equal(freshnessState(futureDate, now), 'fresh');
  assert.equal(venueFreshnessState(baseVenue, futureString, now), 'fresh');
  assert.equal(venueFreshnessState(baseVenue, futureDate, now), 'fresh');
  assert.equal(evaluateVenueFreshness(baseVenue, futureDate, now).effectiveVerifiedAt, futureDate);

  // Invalid / NaN dates yield NaN age and classify as hidden
  const invalidString = 'not-a-date';
  const invalidDate = new Date('invalid');
  assert.ok(Number.isNaN(catalogAgeDays(invalidString, now)));
  assert.ok(Number.isNaN(catalogAgeDays(invalidDate, now)));
  assert.equal(freshnessState(invalidString, now), 'hidden');
  assert.equal(freshnessState(invalidDate, now), 'hidden');
  assert.equal(venueFreshnessState(baseVenue, invalidString, now), 'hidden');
  assert.equal(venueFreshnessState(baseVenue, invalidDate, now), 'hidden');
  assert.equal(evaluateVenueFreshness(baseVenue, invalidString, now).effectiveVerifiedAt, invalidString);
  assert.equal(evaluateVenueFreshness(baseVenue, invalidDate, now).effectiveVerifiedAt, invalidDate);

  const invalidOfferVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, verifiedAt: invalidString },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verifiedAt: '2026-12-10' },
  };
  const invalidOfferEval = evaluateVenueFreshness(invalidOfferVenue, '2026-12-06', now);
  assert.equal(invalidOfferEval.freshness, 'fresh');
  assert.equal(venueFreshnessState(invalidOfferVenue, '2026-12-06', now), 'fresh');
  assert.equal(invalidOfferEval.effectiveVerifiedAt, '2026-12-10');
  assert.equal(evaluateVenueFreshness(invalidOfferVenue, '2026-12-06', now).effectiveVerifiedAt, '2026-12-10');
  assert.equal(invalidOfferEval.visibleOffers.inKind, false);
  assert.equal(invalidOfferEval.visibleOffers.bilt, true);

  // Date inputs across threshold boundaries (14d fresh, 15d muted, 45d muted, 46d hidden)
  assert.equal(freshnessState(new Date('2026-11-28T12:00:00Z'), now), 'fresh');  // 14d
  assert.equal(freshnessState(new Date('2026-11-27T12:00:00Z'), now), 'muted');  // 15d
  assert.equal(freshnessState(new Date('2026-10-28T12:00:00Z'), now), 'muted');  // 45d
  assert.equal(freshnessState(new Date('2026-10-27T12:00:00Z'), now), 'hidden'); // 46d
  const dateBoundaryVenue: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
  };
  const mutedDate = new Date('2026-10-28T12:00:00Z');
  assert.equal(venueFreshnessState(dateBoundaryVenue, mutedDate, now), 'muted');
  assert.equal(evaluateVenueFreshness(dateBoundaryVenue, mutedDate, now).effectiveVerifiedAt, mutedDate);
  assert.equal(
    venueRewardTermsLine(dateBoundaryVenue, mutedDate, now),
    evaluateVenueFreshness(dateBoundaryVenue, mutedDate, now).termsLine
  );

  // Strict < tie-breaking preserves the first offer's verifiedAt when timestamps are equal
  const tiedVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-12-05T00:00:00Z' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verifiedAt: '2026-12-05' },
  };
  assert.equal(evaluateVenueFreshness(tiedVenue, '2026-12-06', now).effectiveVerifiedAt, '2026-12-05T00:00:00Z');
  assert.equal(
    evaluateVenueFreshness(tiedVenue, '2026-12-06', now).effectiveVerifiedAt,
    '2026-12-05T00:00:00Z'
  );
});

test('calculateBestStack omits Rent Day cap warning when no Bilt card is enabled', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const noBiltCards: CardProfile[] = [
    { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: false },
  ];
  const rec = calculateBestStack(
    { ...baseVenue, inKind: { available: true, bonusPercentage: 20 } },
    noBiltCards,
    true,
    { asOf: '2026-12-06', now }
  );
  assert.ok(!rec.warnings.some((w) => w.code === 'rent-day-cap'));
});

// Dynamic wallet and $FLY valuation tests
import {
  POINT_TYPE_CENTS_PER_POINT,
  FLY_CENTS_PER_TOKEN,
  REFERENCE_CHECK_DOLLARS,
  DEFAULT_POINT_VALUATIONS,
  clampMultiplier,
  clampValuation,
} from '../src/utils/calculator';
import {
  loadWalletCards,
  saveWalletCards,
  loadPointValuations,
  savePointValuations,
} from '../src/utils/storage';
import type { PointValuations } from '../src/types';

function walletWithOnly(enabledIds: string[]): CardProfile[] {
  return USER_CARDS.map((card) => ({
    ...card,
    enabled: enabledIds.includes(card.id),
  }));
}

test('inKind valuation reflects active wallet cards and Rent Day boosts instead of a fixed 6% constant', () => {
  const inKindVenue: Venue = {
    ...baseVenue,
    id: 'inkind-test',
    inKind: { available: true, bonusPercentage: 20 },
  };

  const amex = calculateBestStack(inKindVenue, walletWithOnly(['amex-gold']), false);
  const csr = calculateBestStack(inKindVenue, walletWithOnly(['csr']), false);
  const bilt = calculateBestStack(inKindVenue, walletWithOnly(['bilt']), false);
  const biltRentDay = calculateBestStack(inKindVenue, walletWithOnly(['bilt']), true);
  const robinhood = calculateBestStack(inKindVenue, walletWithOnly(['robinhood']), false);

  assert.equal(amex.rawPercentValue, 17.3);
  assert.equal(csr.rawPercentValue, 16.9);
  assert.equal(bilt.rawPercentValue, 16.7);
  assert.equal(biltRentDay.rawPercentValue, 17.9);
  assert.equal(robinhood.rawPercentValue, 16.2);

  assert.equal(amex.effectiveValue, '~17.3% back');
  assert.equal(robinhood.effectiveValue, '~16.2% back');
  assert.equal(robinhood.recommendedCard, 'Robinhood Gold Card');

  // When all cards are disabled, uses neutral fallback (inKind bonus only normalized to total bill, 0% card earn, no disabled card names)
  const allDisabled = calculateBestStack(inKindVenue, walletWithOnly([]), false);
  assert.equal(allDisabled.rawPercentValue, 15.5);
  assert.equal(allDisabled.effectiveValue, '~15.5% back');
  assert.doesNotMatch(allDisabled.recommendedCard, /Amex|Bilt|Chase|Robinhood/i);
});

test('Blackbird valuation scales strictly across 100, 200, and 350 $FLY and reflects active wallet cards', () => {
  const fly100: Venue = { ...baseVenue, id: 'bb-100', blackbird: { available: true, flyEarn: 100 } };
  const fly200: Venue = { ...baseVenue, id: 'bb-200', blackbird: { available: true, flyEarn: 200 } };
  const fly350: Venue = { ...baseVenue, id: 'bb-350', blackbird: { available: true, flyEarn: 350 } };

  const amexWallet = walletWithOnly(['amex-gold']);
  const robinhoodWallet = walletWithOnly(['robinhood']);

  const r100 = calculateBestStack(fly100, amexWallet, false);
  const r200 = calculateBestStack(fly200, amexWallet, false);
  const r350 = calculateBestStack(fly350, amexWallet, false);

  const totalBillMult = 1 + NYC_SALES_TAX_RATE + DEFAULT_TIP_PERCENT / 100;
  const expectedFly100 = Math.round(((100 * FLY_CENTS_PER_TOKEN) / (REFERENCE_CHECK_DOLLARS * totalBillMult)) * 10) / 10;
  const expectedFly200 = Math.round(((200 * FLY_CENTS_PER_TOKEN) / (REFERENCE_CHECK_DOLLARS * totalBillMult)) * 10) / 10;
  const expectedFly350 = Math.round(((350 * FLY_CENTS_PER_TOKEN) / (REFERENCE_CHECK_DOLLARS * totalBillMult)) * 10) / 10;

  assert.equal(r100.rawPercentValue, Math.round((8 + expectedFly100) * 10) / 10);
  assert.equal(r200.rawPercentValue, Math.round((8 + expectedFly200) * 10) / 10);
  assert.equal(r350.rawPercentValue, Math.round((8 + expectedFly350) * 10) / 10);
  assert.ok(r350.rawPercentValue > r200.rawPercentValue);
  assert.ok(r200.rawPercentValue > r100.rawPercentValue);

  // Switching wallet from Amex Gold (8%) to Robinhood Gold (3%) lowers Blackbird return by 5%
  const r350Robinhood = calculateBestStack(fly350, robinhoodWallet, false);
  assert.equal(r350Robinhood.rawPercentValue, Math.round((3 + expectedFly350) * 10) / 10);
  assert.ok(r350Robinhood.rawPercentValue < r350.rawPercentValue);
});

test('Rent Day with Bilt Mastercard boosts Blackbird-only and Blackbird+Bilt overlap venues', () => {
  const blackbirdOnly: Venue = {
    ...baseVenue,
    id: 'bb-only',
    blackbird: { available: true, flyEarn: 250 },
  };
  const normalOnly = calculateBestStack(blackbirdOnly, USER_CARDS, false);
  const rentDayOnly = calculateBestStack(blackbirdOnly, USER_CARDS, true);
  assert.equal(normalOnly.primaryPlatform, 'Blackbird');
  assert.equal(rentDayOnly.primaryPlatform, 'Blackbird');
  assert.ok(rentDayOnly.rawPercentValue > normalOnly.rawPercentValue);

  // Catalog venues: crown-shy (350 $FLY + 8x Bilt) > cervos (250 $FLY) > abracadabra-nyc (100 $FLY)
  const crownShy = SAMPLE.venues.find((v) => v.id === 'crown-shy');
  const cervos = SAMPLE.venues.find((v) => v.id === 'cervos');
  const abracadabra = SAMPLE.venues.find((v) => v.id === 'abracadabra-nyc');
  assert.ok(crownShy && cervos && abracadabra);

  const crownNormal = calculateBestStack(crownShy, USER_CARDS, false);
  const crownRentDay = calculateBestStack(crownShy, USER_CARDS, true);
  const cervosNormal = calculateBestStack(cervos, USER_CARDS, false);
  const abraNormal = calculateBestStack(abracadabra, USER_CARDS, false);

  assert.equal(crownNormal.primaryPlatform, 'Bilt');
  assert.equal(crownRentDay.primaryPlatform, 'Bilt');
  assert.equal(crownNormal.rawPercentValue, 25.1);
  assert.equal(crownRentDay.rawPercentValue, 27.9);
  assert.ok(crownRentDay.rawPercentValue > crownNormal.rawPercentValue);
  assert.ok(crownNormal.rawPercentValue > cervosNormal.rawPercentValue);
  assert.ok(cervosNormal.rawPercentValue > abraNormal.rawPercentValue);
});

test('POINT_TYPE_CENTS_PER_POINT maps all supported CardProfile point types including CapOne Miles', () => {
  assert.equal(POINT_TYPE_CENTS_PER_POINT['Amex MR'], 2.0);
  assert.equal(POINT_TYPE_CENTS_PER_POINT['Chase UR'], 2.0);
  assert.equal(POINT_TYPE_CENTS_PER_POINT['Bilt Points'], 1.8);
  assert.equal(POINT_TYPE_CENTS_PER_POINT['CapOne Miles'], 1.8);
  assert.equal(POINT_TYPE_CENTS_PER_POINT['Cash Back'], 1.0);

  const capOneCard: CardProfile[] = [
    { id: 'savor', name: 'Capital One Savor', diningMultiplier: 3, pointType: 'CapOne Miles', enabled: true },
  ];
  const direct = calculateBestStack(baseVenue, capOneCard, false);
  assert.equal(direct.rawPercentValue, 5.4);
});

test('Bilt Neighborhood Dining only combines Nx with Bilt Points cards and keeps other currencies separate', () => {
  const biltVenue: Venue = {
    ...baseVenue,
    id: 'bilt-only',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };

  // Cash-back card (Robinhood 3%) must not be summed as 5 + 3 = 8x
  const robinhood = calculateBestStack(biltVenue, walletWithOnly(['robinhood']), false);
  assert.equal(robinhood.primaryPlatform, 'Bilt');
  assert.equal(robinhood.rawPercentValue, 12);
  assert.equal(robinhood.headline, '5x Bilt + 3% Cash Back');
  assert.equal(robinhood.effectiveValue, '~12% back');
  assert.doesNotMatch(robinhood.headline, /\b8x\b/);
  assert.doesNotMatch(robinhood.effectiveValue, /\b8x\b/);

  // CapOne Miles (Savor 3x) must not be summed as 5 + 3 = 8x
  const savorWallet: CardProfile[] = [
    { id: 'savor', name: 'Capital One Savor', diningMultiplier: 3, pointType: 'CapOne Miles', enabled: true },
  ];
  const savor = calculateBestStack(biltVenue, savorWallet, false);
  assert.equal(savor.primaryPlatform, 'Bilt');
  assert.equal(savor.rawPercentValue, 14.4);
  assert.equal(savor.headline, '5x Bilt + 3x CapOne Miles');
  assert.equal(savor.effectiveValue, '~14.4% back');
  assert.doesNotMatch(savor.headline, /\b8x\b/);

  // Chase UR (CSR 3x) and Amex MR (Amex Gold 4x) keep Bilt bonus separate
  const csr = calculateBestStack(biltVenue, walletWithOnly(['csr']), false);
  assert.equal(csr.rawPercentValue, 15);
  assert.equal(csr.headline, '5x Bilt + 3x Chase UR');
  assert.equal(csr.effectiveValue, '~15% back');

  const amex = calculateBestStack(biltVenue, walletWithOnly(['amex-gold']), false);
  assert.equal(amex.rawPercentValue, 17);
  assert.equal(amex.headline, '5x Bilt + 4x Amex MR');
  assert.equal(amex.effectiveValue, '~17% back');

  // Bilt Mastercard (Bilt Points) combines 5x + 3x = 8x (normal) and 5x + 6x = 11x (Rent Day)
  const biltNormal = calculateBestStack(biltVenue, walletWithOnly(['bilt']), false);
  assert.equal(biltNormal.rawPercentValue, 14.4);
  assert.equal(biltNormal.headline, '8x Bilt Points (Bilt Card + Bilt Dining)');
  assert.equal(biltNormal.effectiveValue, '8x (~14.4%)');

  const biltRentDay = calculateBestStack(biltVenue, walletWithOnly(['bilt']), true);
  assert.equal(biltRentDay.rawPercentValue, 19.8);
  assert.equal(biltRentDay.headline, 'Rent Day Peak: 11x Bilt Points');
  assert.equal(biltRentDay.effectiveValue, '11x (~19.8%)');
});

const multiProgramVenue: Venue = {
  ...baseVenue,
  inKind: { available: true, bonusPercentage: 20 },
  seated: { available: true, rewardPercentage: 15, bookingRequired: false },
  bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
};

test('calculateRankedStacks returns all eligible stacks sorted descending without Also on text', () => {
  const ranked = calculateRankedStacks(multiProgramVenue, cards, false);
  assert.deepEqual(ranked.map((r) => r.primaryPlatform), ['Seated', 'inKind', 'Bilt']);
  assert.deepEqual(ranked.map((r) => r.rawPercentValue), [28.6, 17.3, 17]);
  for (const item of ranked) {
    assert.equal(item.details.some((d) => d.includes('Also on:')), false);
  }
  const directOnly = calculateRankedStacks(baseVenue, cards, false);
  assert.equal(directOnly.length, 1);
  assert.equal(directOnly[0].primaryPlatform, 'Direct Card');
});

test('selectScopedStack scopes primary stack to active filter and exposes higherOverallStack only when beaten', () => {
  const ranked = calculateRankedStacks(multiProgramVenue, cards, false);

  const allScoped = selectScopedStack(ranked, 'all');
  assert.equal(allScoped.stack.primaryPlatform, 'Seated');
  assert.equal(allScoped.higherOverallStack, undefined);

  const seatedScoped = selectScopedStack(ranked, 'Seated');
  assert.equal(seatedScoped.stack.primaryPlatform, 'Seated');
  assert.equal(seatedScoped.higherOverallStack, undefined);

  const biltScoped = selectScopedStack(ranked, 'Bilt');
  assert.equal(biltScoped.stack.primaryPlatform, 'Bilt');
  assert.equal(biltScoped.stack.rawPercentValue, 17);
  assert.equal(biltScoped.higherOverallStack?.primaryPlatform, 'Seated');
  assert.equal(biltScoped.higherOverallStack?.rawPercentValue, 28.6);

  assert.equal(getPlatformDisplayName('Bilt'), 'Bilt Dining');
  assert.equal(getPlatformDisplayName('Seated'), 'Seated');
});

test('program-scoped ranking on shipped catalog leads every filtered venue with the chosen program', () => {
  const programs = [
    { filter: 'Bilt', check: (v: Venue) => Boolean(v.bilt?.available) },
    { filter: 'Blackbird', check: (v: Venue) => Boolean(v.blackbird?.available) },
    { filter: 'Seated', check: (v: Venue) => Boolean(v.seated?.available) },
    { filter: 'inKind', check: (v: Venue) => Boolean(v.inKind?.available) },
    { filter: 'Resy Rewards', check: (v: Venue) => Boolean(v.resyRewards?.available) },
  ] as const;

  for (const { filter, check } of programs) {
    const matching = VENUES.filter(check).map((venue) => ({
      venue,
      ...selectScopedStack(
        calculateRankedStacks(venue, cards, false, { includeUnverifiedBilt: filter === 'Bilt' }),
        filter
      ),
    }));
    assert.ok(matching.length > 0, `expected at least one ${filter} venue`);
    matching.sort((a, b) => b.stack.rawPercentValue - a.stack.rawPercentValue);

    for (let i = 0; i < matching.length; i++) {
      const item = matching[i];
      assert.equal(item.stack.primaryPlatform, filter);
      if (item.higherOverallStack) {
        assert.ok(item.higherOverallStack.rawPercentValue > item.stack.rawPercentValue);
        assert.notEqual(item.higherOverallStack.primaryPlatform, filter);
      }
      if (i > 0) assert.ok(matching[i - 1].stack.rawPercentValue >= item.stack.rawPercentValue);
    }
  }
});

// Wallet card stacking math across single-card and empty wallets
const biltVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true } };
const resyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
const seatedVenue: Venue = { ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: false } };

test('single-card wallets (CSR, Robinhood, Amex, Bilt) compute accurate stacks and gate Resy/Rent Day', () => {
  // CSR-only: 3x Chase UR (6%), no Amex/MR/Bilt Card leaks, Resy gated
  const csrOnly = walletWithOnly(['csr']);
  const csrDirect = calculateBestStack(baseVenue, csrOnly, false);
  assert.equal(csrDirect.rawPercentValue, 6);
  assert.equal(csrDirect.recommendedCard, 'Chase Sapphire Reserve');
  assert.match(csrDirect.directive, /Chase Sapphire.*3x Chase UR/);

  const csrBilt = calculateBestStack(biltVenue, csrOnly, true);
  assert.equal(csrBilt.rawPercentValue, 15);
  assert.equal(csrBilt.headline, '5x Bilt + 3x Chase UR');
  assert.match(csrBilt.directive, /3x Chase UR \+ 5x Bilt/);
  assert.doesNotMatch(csrBilt.headline + csrBilt.directive, /Rent Day Peak|Amex|MR|Bilt Card/i);
  assert.equal(calculateBestStack(resyVenue, csrOnly, false).primaryPlatform, 'Direct Card');
  assert.equal(calculateBestStack(seatedVenue, csrOnly, false).rawPercentValue, 17.6);

  // Robinhood-only: 3% Cash Back, Resy gated
  const rhOnly = walletWithOnly(['robinhood']);
  const rhDirect = calculateBestStack(baseVenue, rhOnly, false);
  assert.equal(rhDirect.rawPercentValue, 3);
  assert.match(rhDirect.directive, /Robinhood Gold.*3% Cash Back/);

  const rhBilt = calculateBestStack(biltVenue, rhOnly, true);
  assert.equal(rhBilt.rawPercentValue, 12);
  assert.match(rhBilt.directive, /Robinhood Gold.*3% Cash Back/);
  assert.doesNotMatch(rhBilt.headline + rhBilt.directive, /Rent Day Peak|Amex|MR|Bilt Card/i);
  assert.equal(calculateBestStack(seatedVenue, rhOnly, false).rawPercentValue, 14.6);
  assert.equal(calculateBestStack(resyVenue, rhOnly, false).primaryPlatform, 'Direct Card');
  const rhInKindVsSeated = calculateBestStack(
    { ...baseVenue, inKind: { available: true, bonusPercentage: 14 }, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    rhOnly,
    false
  );
  assert.equal(rhInKindVsSeated.primaryPlatform, 'Seated');
  assert.equal(rhInKindVsSeated.rawPercentValue, 14.6);
  assert.ok(rhInKindVsSeated.details.some((d) => d.includes('inKind (~11.5% back)')));

  // Amex-only on Rent Day: no Rent Day Peak or Bilt Card copy; Resy Rewards active
  const amexOnly = walletWithOnly(['amex-gold']);
  const amexBilt = calculateBestStack(biltVenue, amexOnly, true);
  assert.equal(amexBilt.rawPercentValue, 17);
  assert.equal(amexBilt.headline, '5x Bilt + 4x Amex MR');
  assert.doesNotMatch(amexBilt.headline, /Rent Day Peak/i);
  assert.ok(amexBilt.details.every((d) => !d.includes('Bilt Card')));
  assert.equal(calculateBestStack(resyVenue, amexOnly, true).primaryPlatform, 'Resy Rewards');

  // Bilt-only: regular (14.4%) vs Rent Day Peak (19.8%), Resy gated
  const biltOnly = walletWithOnly(['bilt']);
  const biltReg = calculateBestStack(biltVenue, biltOnly, false);
  assert.equal(biltReg.rawPercentValue, 14.4);
  assert.doesNotMatch(biltReg.headline, /Rent Day Peak/i);
  const biltRent = calculateBestStack(biltVenue, biltOnly, true);
  assert.equal(biltRent.rawPercentValue, 19.8);
  assert.match(biltRent.headline, /Rent Day Peak: 11x Bilt Points/);
  assert.equal(calculateBestStack(resyVenue, biltOnly, false).primaryPlatform, 'Direct Card');
});

test('empty wallet omits card names across all platforms and returns 0% Direct Card', () => {
  const emptyWallet: CardProfile[] = [];
  const leakedCard = /Amex|American Express|Bilt Card|Bilt Mastercard|Chase|Sapphire|Robinhood/i;
  const cases: Array<[Venue, boolean, string, number]> = [
    [baseVenue, true, 'Direct Card', 0],
    [{ ...baseVenue, inKind: { available: true, bonusPercentage: 20 } }, false, 'inKind', 15.5],
    [seatedVenue, false, 'Seated', 11.6],
    [biltVenue, true, 'Bilt', 9],
    [{ ...baseVenue, blackbird: { available: true, flyEarn: 50 } }, false, 'Blackbird', 0.4],
    [resyVenue, false, 'Direct Card', 0],
  ];
  for (const [venue, rentDay, platform, pct] of cases) {
    const res = calculateBestStack(venue, emptyWallet, rentDay);
    assert.equal(res.primaryPlatform, platform);
    assert.equal(res.rawPercentValue, pct);
    assert.doesNotMatch(res.headline, /Rent Day Peak/i);
    assert.doesNotMatch([res.recommendedCard, res.directive, ...res.details].join(' '), leakedCard);
  }
  assert.equal(calculateBestStack(baseVenue, emptyWallet, true).effectiveValue, '0% back');
});

test('loadWalletCards validates localStorage and merges saved cards onto USER_CARDS', () => {
  const v1Key = 'dining_arbitrage_cards_v1';
  const v2Key = 'dining_arbitrage_cards_v2';
  localStorage.removeItem(v1Key);
  localStorage.removeItem(v2Key);
  assert.deepEqual(loadWalletCards(USER_CARDS).map((c) => c.id), USER_CARDS.map((c) => c.id));

  saveWalletCards(USER_CARDS.map((c) => ({ ...c, enabled: c.id !== 'bilt' && c.id !== 'amex-gold' })));
  const loaded = loadWalletCards(USER_CARDS);
  assert.equal(loaded.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(loaded.find((c) => c.id === 'csr')?.enabled, true);

  localStorage.removeItem(v2Key);
  localStorage.setItem(
    v1Key,
    JSON.stringify([{ id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: false }])
  );
  const partial = loadWalletCards(USER_CARDS);
  assert.equal(partial.length, USER_CARDS.length);
  assert.equal(partial.find((c) => c.id === 'csr')?.enabled, false);
  assert.equal(partial.find((c) => c.id === 'bilt')?.enabled, false);

  for (const bad of ['[]', 'null', '{}', '123', '"hello"', '{not json']) {
    localStorage.removeItem(v2Key);
    localStorage.setItem(v1Key, bad);
    assert.deepEqual(loadWalletCards(USER_CARDS).map((c) => c.id), USER_CARDS.map((c) => c.id));
  }
  localStorage.removeItem(v1Key);
  localStorage.removeItem(v2Key);
});

// Dynamic wallet valuations, CapOne presets, custom cards, and v1->v2 migration
test('USER_CARDS covers all 5 pointType ecosystems including CapOne Miles presets', () => {
  const covered = new Set<PointType>(USER_CARDS.map((c) => c.pointType));
  for (const pt of ['Amex MR', 'Bilt Points', 'Chase UR', 'CapOne Miles', 'Cash Back'] as PointType[]) {
    assert.ok(covered.has(pt), `Expected USER_CARDS to include preset for ${pt}`);
  }
  const savor = USER_CARDS.find((c) => c.id === 'capone-savor');
  assert.ok(savor && savor.diningMultiplier === 3 && savor.pointType === 'CapOne Miles');
  const vx = USER_CARDS.find((c) => c.id === 'capone-vx');
  assert.ok(vx && vx.diningMultiplier === 2 && vx.pointType === 'CapOne Miles');
  const csp = USER_CARDS.find((c) => c.id === 'csp');
  assert.ok(csp && csp.diningMultiplier === 3 && csp.pointType === 'Chase UR');
});

test('calculateBestStack dynamically scores CapOne, custom cards, edited multipliers, and custom cpp valuations', () => {
  const capOneOnly: CardProfile[] = [
    { id: 'capone-savor', name: 'Capital One Savor', diningMultiplier: 3, pointType: 'CapOne Miles', enabled: true },
  ];
  const savorDirect = calculateBestStack(baseVenue, capOneOnly, false);
  // 3x * 1.8 cpp = 5.4%
  assert.equal(savorDirect.recommendedCard, 'Capital One Savor');
  assert.equal(savorDirect.rawPercentValue, 5.4);

  const custom5x: CardProfile[] = [
    ...capOneOnly,
    { id: 'custom-1', name: 'Citi Custom Cash', diningMultiplier: 5, pointType: 'Cash Back', enabled: true, isCustom: true },
  ];
  // With CapOne lowered to 1.0 cpp (3%), 5x Cash Back (5%) wins
  const lowCpp: PointValuations = { ...DEFAULT_POINT_VALUATIONS, 'CapOne Miles': 1.0 };
  const customWins = calculateBestStack(baseVenue, custom5x, false, lowCpp);
  assert.equal(customWins.recommendedCard, 'Citi Custom Cash');
  assert.equal(customWins.rawPercentValue, 5);

  // Lowering Amex MR and Bilt Points to 1.0 cpp changes headline returns and flips winning platform
  const venue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 27 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };
  const atDefaults = calculateBestStack(venue, USER_CARDS, false, DEFAULT_POINT_VALUATIONS);
  assert.equal(atDefaults.primaryPlatform, 'Seated'); // 11.6 + 8 + 9 = 28.6% > inKind 22.2%
  const atCashCpp: PointValuations = {
    'Amex MR': 1.0,
    'Bilt Points': 1.0,
    'Chase UR': 1.0,
    'CapOne Miles': 1.0,
    'Cash Back': 1.0,
  };
  const atLowCpp = calculateBestStack(venue, USER_CARDS, false, atCashCpp);
  // Seated: 11.6 + 4 + 5 = 20.6% < inKind: 27*fbShare + 4*taxAndTipShare = 21.8%
  assert.equal(atLowCpp.primaryPlatform, 'inKind');
  assert.equal(atLowCpp.rawPercentValue, 21.8);

  // Resy Rewards requires an enabled Amex MR card; Rent Day requires an enabled rentDayMultiplier card
  const resyOnlyVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const noAmexResy = calculateBestStack(resyOnlyVenue, capOneOnly, false);
  assert.equal(noAmexResy.primaryPlatform, 'Direct Card');

  const biltOnlyVenue: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } };
  const noBiltRentDay = calculateBestStack(biltOnlyVenue, capOneOnly, true);
  assert.doesNotMatch(noBiltRentDay.headline, /Rent Day Peak/);

  // Guardrails clamp out-of-range multipliers and valuations without NaN
  assert.equal(clampMultiplier(-5), 0.5);
  assert.equal(clampMultiplier(99), 20);
  assert.equal(clampMultiplier(Number.NaN), 3);
  assert.equal(clampValuation(0.1), 0.5);
  assert.equal(clampValuation(10), 5.0);
  assert.equal(clampValuation(Number.NaN), 1.0);
});

test('storage migrates dining_arbitrage_cards_v1 to v2 while preserving toggles and persists valuations', () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  // Seed legacy v1 with Bilt disabled and Amex Gold enabled
  const legacyV1: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: false },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];
  store.set('dining_arbitrage_cards_v1', JSON.stringify(legacyV1));

  const migrated = loadWalletCards(USER_CARDS);
  assert.equal(migrated.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(migrated.find((c) => c.id === 'amex-gold')?.enabled, true);
  assert.ok(migrated.some((c) => c.id === 'capone-savor'), 'v1 migration merges new presets');
  assert.ok(store.has('dining_arbitrage_cards_v2'), 'migrated wallet saved under v2 key');

  // Custom cards & valuations round-trip with clamping
  const withCustom: CardProfile[] = [
    ...migrated,
    { id: 'custom-99', name: 'Dining 5x', diningMultiplier: 5, pointType: 'Cash Back', enabled: true, isCustom: true },
  ];
  saveWalletCards(withCustom);
  const reloaded = loadWalletCards(USER_CARDS);
  assert.ok(reloaded.some((c) => c.id === 'custom-99' && c.isCustom === true));

  savePointValuations({ ...DEFAULT_POINT_VALUATIONS, 'Amex MR': 1.5, 'Bilt Points': 99 });
  const loadedVals = loadPointValuations();
  assert.equal(loadedVals['Amex MR'], 1.5);
  assert.equal(loadedVals['Bilt Points'], 5.0);
});

test('Rent Day never drops a card below its edited diningMultiplier when diningMultiplier > rentDayMultiplier', () => {
  const boostedBilt: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 8, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const offRentDay = calculateBestStack(baseVenue, boostedBilt, false);
  const onRentDay = calculateBestStack(baseVenue, boostedBilt, true);
  assert.equal(offRentDay.rawPercentValue, 14.4);
  assert.equal(onRentDay.rawPercentValue, 14.4);
  assert.doesNotMatch(onRentDay.directive, /Rent Day 2x/);
  assert.ok(!onRentDay.warnings.some((w) => w.code === 'rent-day-cap'));
  const onRentDayBiltVenue = calculateBestStack(biltVenue, boostedBilt, true);
  assert.ok(!onRentDayBiltVenue.warnings.some((w) => w.code === 'rent-day-cap'));
});

// Diacritic folding and tokenized venue search tests

test('normalizeSearchText and tokenizeSearchQuery fold diacritics, lowercase, and split whitespace', () => {
  assert.equal(normalizeSearchText('Rezdôra'), 'rezdora');
  assert.equal(normalizeSearchText('OLIO E PIÙ'), 'olio e piu');
  assert.equal(normalizeSearchText('Café Cluny'), 'cafe cluny');
  assert.equal(normalizeSearchText(''), '');

  assert.deepEqual(tokenizeSearchQuery('italian soho'), ['italian', 'soho']);
  assert.deepEqual(tokenizeSearchQuery('  Italian   SoHo  '), ['italian', 'soho']);
  assert.deepEqual(tokenizeSearchQuery('\tPizza\n  Brooklyn \r\n'), ['pizza', 'brooklyn']);
  assert.deepEqual(tokenizeSearchQuery('Rezdôra'), ['rezdora']);
  assert.deepEqual(tokenizeSearchQuery('Olio e Più'), ['olio', 'e', 'piu']);
  assert.deepEqual(tokenizeSearchQuery(''), []);
  assert.deepEqual(tokenizeSearchQuery('   \t\n  '), []);
  assert.deepEqual(tokenizeSearchQuery('\u0301'), []);
});

test('tokenized venue search supports cross-field queries, reversed tokens, extra whitespace, and aliased neighborhoods', () => {
  const sohoItalian = buildVenueSearchText({
    name: "L'Artusi",
    cuisine: 'Italian',
    neighborhood: 'SoHo',
    tags: ['Handmade Pasta', 'Wine'],
    description: 'Lively spot for pasta and cocktails.',
  });
  const brooklynPizza = buildVenueSearchText({
    name: 'Lucali',
    cuisine: 'Italian',
    neighborhood: 'Brooklyn',
    tags: ['Pizza', 'BYOB'],
    description: 'Wood-fired brick oven pizza.',
  });
  const aliasedNeighborhood = buildVenueSearchText({
    name: 'Spygold',
    cuisine: 'Cocktails & Bar',
    neighborhood: 'Husdon Yards',
    tags: ['Cocktails'],
    description: 'Elevated cocktail lounge.',
  });

  // Prebuilt search text is already lowercased and diacritic-folded
  assert.equal(sohoItalian.includes("l'artusi"), true);
  assert.equal(sohoItalian.includes("L'Artusi"), false);

  // Cross-field, reversed order, and extra whitespace
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('italian soho')), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('soho italian')), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('  soho   italian  ')), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery("l'artusi")), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('italian brooklyn')), false);

  assert.equal(matchesSearchTokens(brooklynPizza, tokenizeSearchQuery('pizza brooklyn')), true);
  assert.equal(matchesSearchTokens(brooklynPizza, tokenizeSearchQuery('brooklyn pizza')), true);
  assert.equal(matchesSearchTokens(brooklynPizza, tokenizeSearchQuery('pizza soho')), false);

  // Aliased neighborhood matches canonical name and raw label
  assert.equal(matchesSearchTokens(aliasedNeighborhood, tokenizeSearchQuery('hudson yards')), true);
  assert.equal(matchesSearchTokens(aliasedNeighborhood, tokenizeSearchQuery('spygold hudson yards')), true);
  assert.equal(matchesSearchTokens(aliasedNeighborhood, tokenizeSearchQuery('husdon yards')), true);

  // Empty/whitespace queries match all venues; NUL boundary blocks single-token field spillover
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('')), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('   ')), true);
  assert.equal(matchesSearchTokens(sohoItalian, tokenizeSearchQuery('italiansoho')), false);
});

test('tokenized venue search folds diacritics for both accented queries and ASCII lookups', () => {
  const rezdora = buildVenueSearchText({
    name: 'Rezdôra',
    cuisine: 'Italian',
    neighborhood: 'Flatiron',
    tags: ['Pasta'],
    description: 'Emilia-Romagna pasta.',
  });
  const olioEPiu = buildVenueSearchText({
    name: 'OLIO E PIÙ',
    cuisine: 'Italian',
    neighborhood: 'West Village',
    tags: ['Trattoria'],
    description: 'Classic Italian trattoria.',
  });

  assert.equal(rezdora.includes('rezdora'), true);
  assert.equal(rezdora.includes('Rezdôra'), false);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('rezdora')), true);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('Rezdôra')), true);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('rezdora flatiron')), true);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('rezdora soho')), false);

  assert.equal(matchesSearchTokens(olioEPiu, tokenizeSearchQuery('olio e piu')), true);
  assert.equal(matchesSearchTokens(olioEPiu, tokenizeSearchQuery('Olio e Più')), true);
  assert.equal(matchesSearchTokens(olioEPiu, tokenizeSearchQuery('piu west village')), true);

  // Single-character tokens require a word-start boundary (avoiding mid-word noise while preserving prefix typing)
  const olioPiuMidWordE = buildVenueSearchText({
    name: 'Olio Più',
    cuisine: 'Italian',
    neighborhood: 'Midtown',
    tags: ['Trattoria'],
    description: 'Great Italian restaurant.',
  });
  assert.equal(matchesSearchTokens(olioPiuMidWordE, tokenizeSearchQuery('olio e piu')), false);
  assert.equal(matchesSearchTokens(olioEPiu, tokenizeSearchQuery('italian w')), true);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('italian s')), false);

  // buildVenueSearchText + tokenizeSearchQuery + matchesSearchTokens also fold diacritics
  const rezdoraVenue = {
    name: 'Rezdôra',
    cuisine: 'Italian',
    neighborhood: 'Flatiron',
    tags: ['Pasta'],
    description: 'Emilia-Romagna pasta.',
  };
  assert.equal(matchesSearchTokens(buildVenueSearchText(rezdoraVenue), tokenizeSearchQuery('rezdora')), true);
  assert.equal(matchesSearchTokens(buildVenueSearchText(rezdoraVenue), tokenizeSearchQuery('Rezdôra')), true);
  assert.equal(matchesSearchTokens(rezdora, tokenizeSearchQuery('rezdora')), true);
});

test('catalog lookups match cross-field, diacritic-folded, and aliased-neighborhood queries', () => {
  const index = new Map(SAMPLE.venues.map((v) => [v.id, buildVenueSearchText(v)]));
  const searchCatalog = (query: string) => {
    const tokens = tokenizeSearchQuery(query);
    return SAMPLE.venues.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens));
  };

  assert.equal(searchCatalog('').length, SAMPLE.venues.length);
  assert.equal(searchCatalog('   ').length, SAMPLE.venues.length);

  const italianSoho = searchCatalog('italian soho');
  assert.ok(italianSoho.length > 0, 'Expected matches for "italian soho"');
  assert.deepEqual(
    searchCatalog('soho italian').map((v) => v.id),
    italianSoho.map((v) => v.id)
  );

  const pizzaBrooklyn = searchCatalog('pizza brooklyn');
  assert.ok(pizzaBrooklyn.length > 0, 'Expected matches for "pizza brooklyn"');

  const rezdoraMatches = searchCatalog('rezdora');
  assert.ok(rezdoraMatches.some((v) => v.name === 'Rezdôra'), 'Expected "rezdora" to match Rezdôra');

  const olioMatches = searchCatalog('olio e piu');
  assert.ok(olioMatches.some((v) => v.name === 'OLIO E PIÙ'), 'Expected "olio e piu" to match OLIO E PIÙ');

  const hudsonYardsAliasMatches = searchCatalog('spygold hudson yards');
  assert.ok(
    hudsonYardsAliasMatches.some((v) => v.id === 'spygold'),
    'Expected "spygold hudson yards" to match aliased Husdon Yards venue'
  );
});

test('Rent Day with USER_CARDS ranks all 6 catalog Resy Rewards venues first with Amex Gold and zero rent-day-cap warnings', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const expectedNames = ['Carne Mare', 'Hearth', 'Kiko', 'Le Crocodile', 'Le Pavillon', 'OPTO'];
  const resyVenues = VENUES.filter((v) => v.resyRewards?.available);
  assert.deepEqual(resyVenues.map((v) => v.name).sort(), expectedNames);

  for (const venue of resyVenues) {
    const ranked = calculateRankedStacks(venue, USER_CARDS, true, { asOf: '2026-12-06', now });
    assert.equal(ranked[0].primaryPlatform, 'Resy Rewards', `expected Resy Rewards #1 for ${venue.name}`);
    assert.equal(ranked[0].recommendedCard, 'American Express Gold');
    assert.equal(
      ranked[0].warnings.some((w) => w.code === 'rent-day-cap'),
      false,
      `unexpected rent-day-cap on Resy Rewards for ${venue.name}`
    );
  }
});

test('Rent Day with a 6x Amex MR custom card enabled alongside Bilt emits zero rent-day-cap warnings', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const customWallet: CardProfile[] = [
    ...USER_CARDS,
    { id: 'custom-6x-mr', name: 'Custom 6x MR', diningMultiplier: 6, pointType: 'Amex MR', enabled: true },
  ];
  const sampleVenues: Venue[] = [
    baseVenue,
    { ...baseVenue, inKind: { available: true, bonusPercentage: 20 } },
    { ...baseVenue, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
    { ...baseVenue, bilt: { available: true, verified: true, baseMultiplier: 3, isNeighborhoodPartner: true } },
    { ...baseVenue, blackbird: { available: true, flyEarn: 500 } },
    { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } },
  ];
  for (const venue of sampleVenues) {
    const rec = calculateBestStack(venue, customWallet, true, { asOf: '2026-12-06', now });
    assert.equal(rec.warnings.some((w) => w.code === 'rent-day-cap'), false);
    if (rec.primaryPlatform !== 'Resy Rewards') {
      assert.equal(rec.recommendedCard, 'Custom 6x MR');
    }
  }
});

test('Rent Day crossover text adapts dynamically to enabled runner-up cards and omits crossover when none beat Bilt base earn', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const opts = { asOf: '2026-12-06', now };

  // Bilt (3x * 1.8 = 5.4) + CSR (3x * 2.0 = 6.0): crossover = 1800 / 0.6 = $3,000.00
  const biltAndCsr = calculateBestStack(baseVenue, walletWithOnly(['bilt', 'csr']), true, opts);
  const csrCap = biltAndCsr.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(csrCap);
  assert.equal(csrCap.label, '1,000 pt cap ($333 max)');
  assert.match(csrCap.detail, /\$333\.33/);
  assert.match(csrCap.detail, /Chase Sapphire wins above \$3,000\.00/);
  assert.doesNotMatch(csrCap.detail, /Amex Gold/);

  // Bilt (5.4) + custom 5x Amex MR (10.0): crossover = 1800 / 4.6 = $391.30
  const customWallet: CardProfile[] = [
    ...walletWithOnly(['bilt']),
    { id: 'custom-5x-mr', name: 'Dining 5x MR', diningMultiplier: 5, pointType: 'Amex MR', enabled: true },
  ];
  const biltAndCustom = calculateBestStack(baseVenue, customWallet, true, opts);
  const customCap = biltAndCustom.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(customCap);
  assert.match(customCap.detail, /Dining 5x MR wins above \$391\.30/);
  assert.doesNotMatch(customCap.detail, /Amex Gold/);

  // Bilt (5.4) + Robinhood Gold (3% = 3.0 < 5.4): no runner-up beats Bilt base earn
  const biltAndRobinhood = calculateBestStack(baseVenue, walletWithOnly(['bilt', 'robinhood']), true, opts);
  const noRunnerCap = biltAndRobinhood.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(noRunnerCap);
  assert.match(noRunnerCap.detail, /1,000 bonus pts \(\$333\.33 spend\)\. Bonus earn drops after \$333\.33\.$/);
  assert.doesNotMatch(noRunnerCap.detail, /wins above|Amex Gold|Robinhood/);
});

test('calculateRankedStacks creates distinct warnings arrays per candidate and scopes offer capNotes to stacks using them', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const multiVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, capNote: 'inKind $100 cap' },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false, capNote: 'Seated $50 cap' },
    bilt: { available: true, verified: true, baseMultiplier: 3, isNeighborhoodPartner: true, capNote: 'Bilt dining cap' },
    resyRewards: { available: true, bonusMultiplier: 4, capNote: 'Resy $250 cap' },
    blackbird: { available: true, flyEarn: 500, capNote: 'Blackbird daily cap' },
  };
  const ranked = calculateRankedStacks(multiVenue, USER_CARDS, true, { asOf: '2026-12-06', now });
  assert.equal(ranked.length, 5);

  // Every candidate has a distinct warnings array reference
  for (let i = 0; i < ranked.length; i++) {
    for (let j = i + 1; j < ranked.length; j++) {
      assert.notEqual(ranked[i].warnings, ranked[j].warnings);
    }
  }

  const byPlatform = Object.fromEntries(ranked.map((r) => [r.primaryPlatform, r]));
  assert.deepEqual(
    byPlatform.inKind.warnings.map((w) => `${w.code}:${w.label}`),
    ['rent-day-cap:1,000 pt cap ($333 max)', 'offer-cap:inKind $100 cap']
  );
  assert.deepEqual(
    byPlatform.Seated.warnings.map((w) => `${w.code}:${w.label}`),
    [
      'rent-day-cap:1,000 pt cap ($333 max)',
      'offer-cap:Seated $50 cap',
      'offer-cap:Bilt dining cap',
      'offer-cap:Blackbird daily cap',
    ]
  );
  assert.deepEqual(
    byPlatform['Resy Rewards'].warnings.map((w) => `${w.code}:${w.label}`),
    ['offer-cap:Resy $250 cap', 'offer-cap:Bilt dining cap', 'offer-cap:Blackbird daily cap']
  );
  assert.deepEqual(
    byPlatform.Bilt.warnings.map((w) => `${w.code}:${w.label}`),
    ['rent-day-cap:1,000 pt cap ($333 max)', 'offer-cap:Bilt dining cap', 'offer-cap:Blackbird daily cap']
  );
  assert.deepEqual(
    byPlatform.Blackbird.warnings.map((w) => `${w.code}:${w.label}`),
    ['rent-day-cap:1,000 pt cap ($333 max)', 'offer-cap:Blackbird daily cap', 'offer-cap:Bilt dining cap']
  );

  // When Bilt bonus multiplier and Blackbird flyEarn are 0, Seated/Resy/Bilt/Blackbird omit their non-stacking capNotes
  const zeroBonusVenue: Venue = {
    ...multiVenue,
    bilt: { available: true, verified: true, baseMultiplier: 0, isNeighborhoodPartner: false, capNote: 'Bilt zero cap' },
    blackbird: { available: true, flyEarn: 0, capNote: 'Blackbird zero cap' },
  };
  const zeroRanked = Object.fromEntries(
    calculateRankedStacks(zeroBonusVenue, USER_CARDS, false, { asOf: '2026-12-06', now }).map((r) => [r.primaryPlatform, r])
  );
  assert.deepEqual(zeroRanked.Seated.warnings.map((w) => w.label), ['Seated $50 cap']);
  assert.deepEqual(zeroRanked['Resy Rewards'].warnings.map((w) => w.label), ['Resy $250 cap']);
  assert.deepEqual(zeroRanked.Blackbird.warnings.map((w) => w.label), ['Blackbird zero cap']);
  assert.deepEqual(zeroRanked.Bilt.warnings.map((w) => w.label), ['Bilt zero cap']);
});

test('calculateRankedStacks Direct Card fallback preserves active offer capNote warnings on Rent Day and regular days', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const opts = { asOf: '2026-12-06', now };
  const resyCappedVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4, capNote: '  Resy $250 cap  ' },
  };

  // Without an Amex MR card enabled, Resy Rewards is skipped and Direct Card fallback is emitted
  const nonAmexWallet = walletWithOnly(['bilt', 'csr']);

  const rentDayFallback = calculateRankedStacks(resyCappedVenue, nonAmexWallet, true, opts);
  assert.equal(rentDayFallback.length, 1);
  assert.equal(rentDayFallback[0].primaryPlatform, 'Direct Card');
  assert.deepEqual(
    rentDayFallback[0].warnings.map((w) => `${w.code}:${w.label}`),
    ['rent-day-cap:1,000 pt cap ($333 max)', 'offer-cap:Resy $250 cap']
  );
  assert.equal(rentDayFallback[0].warnings[1].detail, 'Resy Rewards: Resy $250 cap');

  const regularDayFallback = calculateRankedStacks(resyCappedVenue, nonAmexWallet, false, opts);
  assert.equal(regularDayFallback.length, 1);
  assert.equal(regularDayFallback[0].primaryPlatform, 'Direct Card');
  assert.deepEqual(
    regularDayFallback[0].warnings.map((w) => `${w.code}:${w.label}`),
    ['offer-cap:Resy $250 cap']
  );

  const emptyWalletFallback = calculateRankedStacks(resyCappedVenue, [], true, opts);
  assert.equal(emptyWalletFallback.length, 1);
  assert.equal(emptyWalletFallback[0].primaryPlatform, 'Direct Card');
  assert.deepEqual(
    emptyWalletFallback[0].warnings.map((w) => `${w.code}:${w.label}`),
    ['offer-cap:Resy $250 cap']
  );
});

test('detectVenueConflicts includes inKind vs Resy Rewards individually and alongside Bilt and Seated', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const opts = { asOf: '2026-12-06', now };

  const inKindAndResy = detectVenueConflicts(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 20 },
      resyRewards: { available: true, bonusMultiplier: 4 },
    },
    opts
  );
  assert.deepEqual(inKindAndResy.map((c) => c.programs), [['inKind', 'Resy Rewards']]);
  assert.equal(inKindAndResy[0].code, 'inkind-vs-card-linked');

  const allCardLinked = detectVenueConflicts(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 20 },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
      seated: { available: true, rewardPercentage: 15, bookingRequired: false },
      resyRewards: { available: true, bonusMultiplier: 4 },
    },
    opts
  );
  assert.deepEqual(
    allCardLinked.map((c) => c.programs),
    [
      ['inKind', 'Bilt'],
      ['inKind', 'Seated'],
      ['inKind', 'Resy Rewards'],
    ]
  );
});

test('normalizeSearchText, tokenizeSearchQuery, and matchesSearchTokens fold apostrophe variants and dashes', () => {
  // Unicode apostrophe variants map to ASCII '
  for (const apos of ["'", '\u2018', '\u2019', '`', '\u02bc', '\u2032', '\uff07']) {
    assert.equal(normalizeSearchText(`Xi${apos}an`), "xi'an");
    assert.deepEqual(tokenizeSearchQuery(`Xi${apos}an Famous Foods`), ['xian', 'famous', 'foods']);
  }

  // ASCII hyphen and Unicode dashes map to spaces and split cleanly into tokens
  for (const dash of ['-', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212']) {
    assert.equal(normalizeSearchText(`Emilia${dash}Romagna`), 'emilia romagna');
    assert.deepEqual(tokenizeSearchQuery(`Xi\u2019an${dash}Greenpoint`), ['xian', 'greenpoint']);
  }

  // Punctuation-only queries produce empty token lists and match all venues
  for (const punct of ["'", '\u2019', '-', '\u2013', " ' \u2019 - \u2013 "]) {
    assert.deepEqual(tokenizeSearchQuery(punct), []);
    assert.equal(matchesSearchTokens("l'artusi\0lartusi", tokenizeSearchQuery(punct)), true);
  }

  // Direct callers passing normalizeSearchText(...) without buildVenueSearchText still match omitted apostrophes
  const rawJoe = normalizeSearchText("Joe\u2019s Pizza");
  assert.equal(matchesSearchTokens(rawJoe, tokenizeSearchQuery('Joes Pizza')), true);
  assert.equal(matchesSearchTokens(rawJoe, tokenizeSearchQuery("Joe's Pizza")), true);
  assert.equal(matchesSearchTokens(rawJoe, tokenizeSearchQuery("Joe\u2019s Pizza")), true);
  assert.equal(matchesSearchTokens(rawJoe, tokenizeSearchQuery('Joes Ramen')), false);

  // Single-character boundary checks remain intact alongside apostrophe folding
  const lArtusi = buildVenueSearchText({
    name: "L\u2019Artusi",
    cuisine: 'Italian',
    neighborhood: 'West Village',
    tags: ['Pasta'],
    description: 'West Village pasta bar.',
  });
  assert.equal(lArtusi.includes("l'artusi"), true);
  assert.equal(matchesSearchTokens(lArtusi, tokenizeSearchQuery('lartusi')), true);
  assert.equal(matchesSearchTokens(lArtusi, tokenizeSearchQuery("L'Artusi")), true);
  assert.equal(matchesSearchTokens(lArtusi, tokenizeSearchQuery("L\u2019Artusi")), true);
  assert.equal(matchesSearchTokens(lArtusi, tokenizeSearchQuery('italian w')), true);
  assert.equal(matchesSearchTokens(lArtusi, tokenizeSearchQuery('italian z')), false);
});

test('catalog VENUES tokenized search achieves parity across apostrophe and dash variants', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const searchIds = (query: string) => {
    const tokens = tokenizeSearchQuery(query);
    return VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens)).map((v) => v.id);
  };

  for (const punct of ["'", '\u2019', '-', '\u2013']) {
    assert.equal(searchIds(punct).length, VENUES.length);
  }

  const xianIds = searchIds("Xi'an Famous Foods");
  assert.equal(xianIds.length, 19, 'Expected all 19 Xi\u2019an Famous Foods spots to match');
  for (const variant of [
    "Xi\u2019an Famous Foods",
    "Xi\u02bcan Famous Foods",
    'Xian Famous Foods',
  ]) {
    assert.deepEqual(searchIds(variant), xianIds, `Expected parity for ${JSON.stringify(variant)}`);
  }

  const xianGreenpoint = searchIds("Xi'an Famous Foods - Greenpoint");
  assert.ok(xianGreenpoint.length > 0);
  assert.deepEqual(searchIds("Xi\u2019an Famous Foods \u2013 Greenpoint"), xianGreenpoint);
  assert.deepEqual(searchIds('Xian Famous Foods Greenpoint'), xianGreenpoint);

  for (const variants of [
    ["Joe's Pizza", "Joe\u2019s Pizza", 'Joes Pizza'],
    ["Duke's Ramen", "Duke\u2019s Ramen", 'Dukes Ramen'],
    ["Katz's", "Katz\u2019s", 'Katzs'],
    ["L'Artusi", "L\u2019Artusi", 'LArtusi'],
    ["gertrude's", "gertrude\u2019s", 'gertrudes'],
  ] as const) {
    const baseline = searchIds(variants[0]);
    assert.ok(baseline.length > 0, `Expected catalog matches for ${variants[0]}`);
    for (const variant of variants.slice(1)) {
      assert.deepEqual(searchIds(variant), baseline, `Expected parity for ${JSON.stringify(variant)}`);
    }
  }
});

test('calculateRankedStacks gates programs by enabledPrograms, suppresses Bilt & Blackbird auto-stacking, and falls back to Direct Card', () => {
  const multiVenue: Venue = {
    ...baseVenue,
    id: 'v-multi-programs',
    inKind: { available: true, bonusPercentage: 25 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, verified: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    blackbird: { available: true, flyEarn: 200 },
    resyRewards: { available: true, bonusMultiplier: 4 },
  };

  // Default (omitted enabledPrograms): all 5 programs rank; use taxRate=0, tipPercent=0 for clean F&B-only math
  const zeroTaxTip = { taxRate: 0, tipPercent: 0 };
  const allRanked = calculateRankedStacks(multiVenue, cards, false, zeroTaxTip);
  assert.equal(allRanked.length, 5);
  assert.equal(allRanked[0].primaryPlatform, 'Seated');
  assert.equal(allRanked[0].rawPercentValue, 30.4);
  assert.equal(allRanked.find((s) => s.primaryPlatform === 'inKind')?.rawPercentValue, 27);
  assert.equal(allRanked.find((s) => s.primaryPlatform === 'Blackbird')?.rawPercentValue, 15.4);

  // Disabling Blackbird suppresses +2% Blackbird check-in stacking on inKind (25%) and omits Resy conflict when Resy disabled
  const inKindOnly = calculateRankedStacks(multiVenue, cards, false, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(['inKind']),
  });
  assert.deepEqual(inKindOnly.map((s) => s.primaryPlatform), ['inKind']);
  assert.equal(inKindOnly[0].rawPercentValue, 25);
  assert.equal(inKindOnly[0].directive.includes('Blackbird'), false);
  assert.equal(inKindOnly[0].conflicts.length, 0);

  // Partial membership: disabling inKind and Seated promotes Resy Rewards (16% + 5.4% Bilt + 2% Blackbird = 23.4%)
  const withoutInKindSeated = calculateRankedStacks(multiVenue, cards, false, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(['Bilt', 'Blackbird', 'Resy Rewards']),
  });
  assert.deepEqual(
    withoutInKindSeated.map((s) => s.primaryPlatform),
    ['Resy Rewards', 'Bilt', 'Blackbird']
  );
  assert.equal(withoutInKindSeated[0].rawPercentValue, 23.4);
  assert.equal(withoutInKindSeated[0].conflicts.length, 0);

  // Disabling Bilt removes Bilt stack and suppresses +3x Bilt auto-stacking on Seated (25% with Blackbird) & Blackbird (10%)
  const withoutBilt = calculateRankedStacks(multiVenue, cards, false, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(['Seated', 'Blackbird']),
  });
  assert.deepEqual(withoutBilt.map((s) => s.primaryPlatform), ['Seated', 'Blackbird']);
  assert.equal(withoutBilt[0].rawPercentValue, 25);
  assert.equal(withoutBilt[0].directive.includes('Bilt'), false);
  assert.equal(withoutBilt[1].rawPercentValue, 10);
  assert.equal(withoutBilt[1].directive.includes('Bilt'), false);

  // Disabling Blackbird also suppresses +2% Blackbird check-in stacking on Seated (23%)
  const seatedOnlyEnabled = calculateRankedStacks(multiVenue, cards, false, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(['Seated']),
  });
  assert.deepEqual(seatedOnlyEnabled.map((s) => s.primaryPlatform), ['Seated']);
  assert.equal(seatedOnlyEnabled[0].rawPercentValue, 23);
  assert.equal(seatedOnlyEnabled[0].directive.includes('Blackbird'), false);

  // Disabling all 5 programs falls back cleanly to Direct Card using highest enabled card multiplier
  const noneEnabled = calculateRankedStacks(multiVenue, cards, false, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(),
  });
  assert.equal(noneEnabled.length, 1);
  assert.equal(noneEnabled[0].primaryPlatform, 'Direct Card');
  assert.equal(noneEnabled[0].recommendedCard, 'Amex Gold');
  assert.equal(noneEnabled[0].rawPercentValue, 8);

  const noneEnabledRentDay = calculateRankedStacks(multiVenue, cards, true, {
    ...zeroTaxTip,
    enabledPrograms: new Set<DiningProgram>(),
  });
  assert.equal(noneEnabledRentDay[0].primaryPlatform, 'Direct Card');
  assert.equal(noneEnabledRentDay[0].recommendedCard, 'Bilt');
  assert.equal(noneEnabledRentDay[0].rawPercentValue, 10.8);
});

test('hasEstimatedHours detects explicit flag and 7-day 11/11.5/12-23 placeholders', () => {
  const daily = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 11, closeHour: 23 }] }), true);
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 11.5, closeHour: 23 }] }), true);
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 12, closeHour: 23 }] }), true);
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 17, closeHour: 22 }], hoursEstimated: true }), true);
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 12, closeHour: 23 }], hoursEstimated: false }), false);
  assert.equal(hasEstimatedHours({ hours: [{ days: daily, openHour: 17, closeHour: 23 }] }), false);
  assert.equal(hasEstimatedHours({ hours: [{ days: [2, 3, 4, 5, 6, 0], openHour: 12, closeHour: 23 }] }), false);
});

test('formatSchedule renders multi-schedule entries and weekday closures cleanly', () => {
  assert.equal(formatSchedule([]), 'Hours variable');
  assert.equal(formatSchedule([{ days: [1], openHour: 17.5, closeHour: 23 }]), 'Mon 5:30 PM to 11:00 PM');
  assert.equal(
    formatSchedule([
      { days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 },
      { days: [0, 6], openHour: 11, closeHour: 15 },
    ]),
    'Daily 5:00 PM to 11:00 PM · Sat–Sun 11:00 AM to 3:00 PM'
  );
  assert.equal(
    formatSchedule([
      { days: [1, 2, 3, 4, 5], openHour: 11.5, closeHour: 23 },
      { days: [0, 6], openHour: 16, closeHour: 22.5 },
    ]),
    'Mon–Fri 11:30 AM to 11:00 PM · Sat–Sun 4:00 PM to 10:30 PM'
  );
  assert.equal(formatSchedule([{ days: [2, 3, 4, 5, 6, 0], openHour: 17, closeHour: 25 }]), 'Tue–Sun 5:00 PM to 1:00 AM');
  assert.equal(formatSchedule([{ days: [3, 4, 5, 6, 0], openHour: 17, closeHour: 24 }]), 'Wed–Sun 5:00 PM to 12:00 AM');
  assert.equal(formatSchedule([{ days: [1, 3, 5], openHour: 12, closeHour: 21 }]), 'Mon, Wed, Fri 12:00 PM to 9:00 PM');
  assert.equal(formatSchedule([{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 22 }]), '5:00 PM to 10:00 PM');
});

test('sanitizeVenueDescription hides template echoes, strips unclosed quotes, and fixes mid-word ellipses', () => {
  assert.equal(isTemplateEcho('Foo in SoHo offering signature Italian fare. Rated 4.5★.'), true);
  assert.equal(sanitizeVenueDescription('Foo in SoHo offering signature Italian fare. Rated 4.5★.'), '');
  assert.equal(sanitizeVenueDescription('"Best pasta in town."'), '"Best pasta in town."');
  assert.equal(
    sanitizeVenueDescription('Modern ramen spot with warm vibe....'),
    'Modern ramen spot with warm vibe.'
  );

  const swagat = VENUES.find((v) => v.name === 'Swagat');
  const grotta = VENUES.find((v) => v.name === 'Grotta Azzurra');
  const namkeen = VENUES.find((v) => v.name === 'Namkeen');
  assert.ok(swagat && grotta && namkeen);

  const swagatClean = sanitizeVenueDescription(swagat.description);
  assert.ok(!swagatClean.startsWith('"') && !swagatClean.endsWith('intric...'));
  assert.ok(swagatClean.endsWith('The rich...'));

  const grottaClean = sanitizeVenueDescription(grotta.description);
  assert.ok(!grottaClean.endsWith('earne...'));
  assert.ok(grottaClean.endsWith('excellence...'));

  const namkeenClean = sanitizeVenueDescription(namkeen.description);
  assert.ok(!namkeenClean.startsWith('"'));

  // Sweep entire catalog: no unmatched leading quotes or template echoes survive
  for (const v of VENUES) {
    const clean = sanitizeVenueDescription(v.description);
    assert.equal(isTemplateEcho(clean), false, `template echo leaked for ${v.name}`);
    if (clean.startsWith('"')) {
      assert.equal((clean.match(/"/g)?.length ?? 0) % 2, 0, `unclosed quote for ${v.name}`);
    }
  }
});

test('description utilities maintain single-source parity across description.ts and calculator.ts re-exports', () => {
  assert.strictEqual(isTemplateEcho, isTemplateEchoDescription);
  assert.strictEqual(sanitizeVenueDescription, sanitizeVenueDescriptionFromDescription);

  const emptyInputs: Array<string | undefined> = [undefined, '', '   ', '\t\n  '];
  for (const input of emptyInputs) {
    assert.equal(isTemplateEchoDescription(input), false);
    assert.equal(isTemplateEcho(input), false);
    assert.equal(getEditorialDescription(input), '');
    assert.equal(sanitizeVenueDescription(input), '');
  }

  const boilerplateInputs = [
    'Foo in SoHo offering signature Italian fare. Rated 4.5★.',
    '  Pasta Place in West Village offering signature pasta fare. Rated 4.8 stars on Google.  ',
    'OFFERING SIGNATURE French FARE. RATED 5 out of 5.',
  ];
  for (const input of boilerplateInputs) {
    assert.equal(isTemplateEchoDescription(input), true);
    assert.equal(isTemplateEcho(input), true);
    assert.equal(getEditorialDescription(input), '');
    assert.equal(sanitizeVenueDescription(input), '');
  }

  // Quoted inputs (matched and unmatched straight and curly quotes)
  assert.equal(getEditorialDescription('  "Best pasta in town."  '), '"Best pasta in town."');
  assert.equal(sanitizeVenueDescription('  "Best pasta in town."  '), '"Best pasta in town."');
  assert.equal(sanitizeVenueDescription('"Unmatched leading quote copy.'), 'Unmatched leading quote copy.');
  assert.equal(sanitizeVenueDescription('“Unmatched curly quote copy.'), 'Unmatched curly quote copy.');
  assert.equal(sanitizeVenueDescription('“Matched curly quote copy.”'), '“Matched curly quote copy.”');

  // Truncated and trailing-dot inputs
  assert.equal(sanitizeVenueDescription('Modern ramen spot with warm vibe....'), 'Modern ramen spot with warm vibe.');
  assert.equal(sanitizeVenueDescription('Cozy wine bar with natural bottles!...'), 'Cozy wine bar with natural bottles!');
  assert.equal(sanitizeVenueDescription('Short teaser copy   ...'), 'Short teaser copy...');
  const longTruncated = `"${'Neighborhood bistro serving handmade pasta, seasonal market vegetables, wood-fired seafood, and natural wines in a candlelit dining room every evening with warm hospit'}...`;
  const longClean = sanitizeVenueDescription(longTruncated);
  assert.equal(isTemplateEchoDescription(longTruncated), false);
  assert.equal(getEditorialDescription(longTruncated), longTruncated);
  assert.ok(!longClean.startsWith('"'), 'Expected unmatched leading quote to be stripped after truncation cleanup');
  assert.ok(!longClean.endsWith('hospit...'), 'Expected partial trailing word to be dropped');
  assert.ok(longClean.endsWith('warm...'));

  // Full catalog parity between predicate, editorial search helper, and UI sanitizer
  for (const venue of VENUES) {
    const echo = isTemplateEchoDescription(venue.description);
    assert.equal(isTemplateEcho(venue.description), echo, `predicate mismatch for ${venue.name}`);
    const editorial = getEditorialDescription(venue.description);
    const sanitized = sanitizeVenueDescription(venue.description);
    if (echo || !(venue.description || '').trim()) {
      assert.equal(editorial, '', `expected empty editorial description for ${venue.name}`);
      assert.equal(sanitized, '', `expected empty sanitized description for ${venue.name}`);
    } else {
      assert.equal(editorial, venue.description!.trim(), `unexpected editorial trim for ${venue.name}`);
      assert.ok(sanitized.length > 0, `expected non-empty sanitized description for ${venue.name}`);
      assert.equal(isTemplateEchoDescription(sanitized), false, `template echo leaked for ${venue.name}`);
    }
  }
});

test('tiered search ranking puts exact names first, indexes venue.address, and strips boilerplate descriptions', () => {
  const index = new Map(SAMPLE.venues.map((v) => [v.id, buildVenueSearchText(v)]));
  const exactTier = getVenueSearchRelevanceTier(
    { name: 'The Modern', cuisine: 'American', neighborhood: 'Midtown', address: '9 W 53rd St, New York, NY 10019', tags: [], description: 'Fine dining at MoMA.' },
    'the modern'
  );
  const descTier = getVenueSearchRelevanceTier(
    { name: 'Other Bistro', cuisine: 'French', neighborhood: 'SoHo', address: '100 Spring St, New York, NY 10012', tags: [], description: 'Inspired by the modern art movement.' },
    'the modern'
  );
  assert.equal(exactTier, SEARCH_RELEVANCE_TIER.EXACT_NAME);
  assert.equal(descTier, SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION);
  assert.ok(compareSearchRankedVenues({ relevanceTier: exactTier, distance: 2, stack: { rawPercentValue: 10 } }, { relevanceTier: descTier, distance: 0.2, stack: { rawPercentValue: 35 } }, 'top-reward', true) < 0);

  const brooklynMatches = SAMPLE.venues.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokenizeSearchQuery('Brooklyn')));
  assert.ok(brooklynMatches.some((v) => v.name === 'Lilia'));
  assert.ok(brooklynMatches.some((v) => v.name === 'Misi'));

  const boilerplateSearchText = buildVenueSearchText({
    name: 'Demo Spot', cuisine: 'Italian', neighborhood: 'SoHo', address: '100 Spring St, New York, NY 10012', tags: [], description: 'Demo Spot in SoHo offering signature Italian fare. Rated 4.5 stars.',
  });
  assert.equal(matchesSearchTokens(boilerplateSearchText, tokenizeSearchQuery('offering signature')), false);
  assert.equal(matchesSearchTokens(boilerplateSearchText, tokenizeSearchQuery('10012')), true);
});

test('Blackbird check-in stacks onto Seated and Resy Rewards for Amali, David Burke Tavern, and Le Pavillon', () => {
  const byId = new Map(SAMPLE.venues.map((v) => [v.id, v]));

  // Amali: Seated 20% F&B (15.5%) + Amex Gold 8% + Blackbird 1.6% (200 $FLY) = 25.1% beats inKind 18.9%
  const amali = byId.get('amali');
  assert.ok(amali, 'Expected Amali in catalog');
  const amaliRanked = calculateRankedStacks(amali, USER_CARDS, false);
  const amaliBest = calculateBestStack(amali, USER_CARDS, false);
  assert.equal(amaliBest.primaryPlatform, 'Seated');
  assert.equal(amaliBest.rawPercentValue, 25.1);
  assert.equal(amaliBest.effectiveValue, '~25.1% back');
  assert.match(amaliBest.directive, /tap Blackbird puck at arrival/i);
  assert.ok(amaliBest.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));

  const amaliSeated = amaliRanked.find((r) => r.primaryPlatform === 'Seated');
  assert.ok(amaliSeated);
  assert.equal(amaliSeated.rawPercentValue, 25.1);
  assert.equal(amaliSeated.effectiveValue, '~25.1% back');
  assert.match(amaliSeated.directive, /tap Blackbird puck at arrival/i);
  assert.ok(amaliSeated.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));

  const amaliInKind = amaliRanked.find((r) => r.primaryPlatform === 'inKind');
  assert.ok(amaliInKind);
  assert.equal(amaliInKind.rawPercentValue, 18.9);
  assert.match(amaliInKind.directive, /tap Blackbird puck at arrival/i);

  const amaliBlackbirdScoped = selectScopedStack(amaliRanked, 'Blackbird');
  assert.equal(amaliBlackbirdScoped.stack.primaryPlatform, 'Blackbird');
  assert.equal(amaliBlackbirdScoped.stack.rawPercentValue, 9.6);
  assert.equal(amaliBlackbirdScoped.higherOverallStack?.primaryPlatform, 'Seated');
  assert.equal(amaliBlackbirdScoped.higherOverallStack?.rawPercentValue, 25.1);

  // David Burke Tavern: Seated 13% F&B (10.1%) + Amex Gold 8% + Bilt 3x (5.4%) + Blackbird 1.6% (200 $FLY) = 25.1%
  const rawDavidBurke = byId.get('david-burke-tavern');
  assert.ok(rawDavidBurke, 'Expected David Burke Tavern in catalog');
  const davidBurke = { ...rawDavidBurke, bilt: rawDavidBurke.bilt ? { ...rawDavidBurke.bilt, verified: true } : undefined };
  const dbtRanked = calculateRankedStacks(davidBurke, USER_CARDS, false);
  const dbtSeated = dbtRanked.find((r) => r.primaryPlatform === 'Seated');
  assert.ok(dbtSeated);
  assert.equal(dbtSeated.rawPercentValue, 25.1);
  assert.equal(dbtSeated.effectiveValue, '~25.1% back');
  assert.match(dbtSeated.directive, /linked in Bilt for \+3x/i);
  assert.match(dbtSeated.directive, /tap Blackbird puck at arrival/i);
  assert.ok(dbtSeated.details.some((d) => d.includes('+3x Bilt Neighborhood Dining')));
  assert.ok(dbtSeated.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));

  // Le Pavillon: Resy Rewards 8x MR (6.2% + 8% = 14.2%) + Blackbird 1.6% (200 $FLY) = 15.8%
  const lePavillon = byId.get('le-pavillon');
  assert.ok(lePavillon, 'Expected Le Pavillon in catalog');
  const lePavillonBest = calculateBestStack(lePavillon, USER_CARDS, false);
  assert.equal(lePavillonBest.primaryPlatform, 'Resy Rewards');
  assert.equal(lePavillonBest.rawPercentValue, 15.8);
  assert.equal(lePavillonBest.effectiveValue, '8x MR (~15.8%)');
  assert.match(lePavillonBest.directive, /tap Blackbird puck at arrival/i);
  assert.ok(lePavillonBest.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));

  const lePavillonBlackbird = selectScopedStack(
    calculateRankedStacks(lePavillon, USER_CARDS, false),
    'Blackbird'
  );
  assert.equal(lePavillonBlackbird.stack.primaryPlatform, 'Blackbird');
  assert.equal(lePavillonBlackbird.stack.rawPercentValue, 9.6);
});

test('Blackbird stacking controls: omits Blackbird when absent, unavailable, stale, or zero, handles fractional flyPct, and leaks no cards on empty wallet', () => {
  // Controls: Seated-only and Resy-only without Blackbird
  const seatedOnly = calculateBestStack(seatedVenue, USER_CARDS, false);
  assert.equal(seatedOnly.primaryPlatform, 'Seated');
  assert.equal(seatedOnly.rawPercentValue, 19.6); // 11.6% + 8%
  assert.doesNotMatch(seatedOnly.directive, /Blackbird/i);
  assert.equal(seatedOnly.details.some((d) => /Blackbird|\$FLY/i.test(d)), false);

  const resyOnly = calculateBestStack(resyVenue, USER_CARDS, false);
  assert.equal(resyOnly.primaryPlatform, 'Resy Rewards');
  assert.equal(resyOnly.rawPercentValue, 14.2); // 6.2% + 8%
  assert.doesNotMatch(resyOnly.directive, /Blackbird/i);
  assert.equal(resyOnly.details.some((d) => /Blackbird|\$FLY/i.test(d)), false);

  // Unavailable or zero-earn Blackbird terms do not stack
  const unavailableBbSeated: Venue = {
    ...seatedVenue,
    blackbird: { available: false, flyEarn: 200 },
  };
  const unavailableRes = calculateBestStack(unavailableBbSeated, USER_CARDS, false);
  assert.equal(unavailableRes.rawPercentValue, 19.6);
  assert.doesNotMatch(unavailableRes.directive, /Blackbird/i);

  const zeroFlyResy: Venue = {
    ...resyVenue,
    blackbird: { available: true, flyEarn: 0 },
  };
  const zeroFlyRes = calculateBestStack(zeroFlyResy, USER_CARDS, false);
  assert.equal(zeroFlyRes.primaryPlatform, 'Resy Rewards');
  assert.equal(zeroFlyRes.rawPercentValue, 14.2);
  assert.doesNotMatch(zeroFlyRes.directive, /Blackbird/i);

  // Stale (hidden by freshness) Blackbird offer does not stack while fresh Seated/Resy still work
  const now = new Date('2026-12-06T12:00:00Z');
  const staleBbVenue: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: false, verifiedAt: '2026-12-01' },
    resyRewards: { available: true, bonusMultiplier: 4, verifiedAt: '2026-12-01' },
    blackbird: { available: true, flyEarn: 200, verifiedAt: '2026-10-01' }, // >45 days -> hidden
  };
  const staleRanked = calculateRankedStacks(staleBbVenue, USER_CARDS, false, { asOf: '2026-12-06', now });
  const staleSeated = staleRanked.find((r) => r.primaryPlatform === 'Seated');
  const staleResy = staleRanked.find((r) => r.primaryPlatform === 'Resy Rewards');
  assert.ok(staleSeated && staleResy);
  assert.equal(staleSeated.rawPercentValue, 19.6);
  assert.doesNotMatch(staleSeated.directive, /Blackbird/i);
  assert.equal(staleResy.rawPercentValue, 14.2);
  assert.doesNotMatch(staleResy.directive, /Blackbird/i);
  assert.equal(staleRanked.some((r) => r.primaryPlatform === 'Blackbird'), false);

  // Fractional flyPct (1.2% and 1.9% normalized) rounds cleanly without floating-point drift
  const fractionalResy: Venue = {
    ...resyVenue,
    blackbird: { available: true, flyEarn: 150 }, // 1.2% normalized
  };
  const fractionalResyStack = calculateBestStack(fractionalResy, USER_CARDS, false);
  assert.equal(fractionalResyStack.rawPercentValue, 15.4);
  assert.equal(fractionalResyStack.effectiveValue, '8x MR (~15.4%)');
  assert.ok(fractionalResyStack.details.some((d) => d.includes('+150 $FLY') && d.includes('1.2%')));

  const fractionalSeated: Venue = {
    ...seatedVenue,
    blackbird: { available: true, flyEarn: 250 }, // 1.9% normalized
  };
  const fractionalSeatedStack = calculateBestStack(fractionalSeated, USER_CARDS, false);
  assert.equal(fractionalSeatedStack.rawPercentValue, 21.5);
  assert.equal(fractionalSeatedStack.effectiveValue, '~21.5% back');

  // Empty wallet: Seated + Blackbird (+ Bilt) stacks without leaking any card names
  const emptyWallet: CardProfile[] = [];
  const leakedCard = /Amex|American Express|Bilt Card|Bilt Mastercard|Chase|Sapphire|Robinhood/i;
  const seatedBbBiltVenue: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 200 },
  };
  const emptyRes = calculateBestStack(seatedBbBiltVenue, emptyWallet, false);
  assert.equal(emptyRes.primaryPlatform, 'Seated');
  assert.equal(emptyRes.rawPercentValue, 18.6); // 11.6% Seated + 5.4% Bilt + 1.6% Blackbird
  assert.match(emptyRes.directive, /tap Blackbird puck at arrival/i);
  assert.ok(emptyRes.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));
  assert.doesNotMatch([emptyRes.recommendedCard, emptyRes.directive, ...emptyRes.details].join(' '), leakedCard);
});

test('Blackbird check-in stacks onto Bilt across all overlapping catalog venues, removes false higher-offer banners, and restores Rent Day peak headlines', () => {
  const byId = new Map(VENUES.map((v) => [v.id, v]));

  // Concrete catalog venues: Crown Shy, L'Artusi, and Hutong New York
  const crownShy = byId.get('crown-shy');
  const lArtusi = byId.get('l-artusi');
  const hutong = VENUES.find((v) => /^hutong\b/i.test(v.name));
  assert.ok(crownShy && lArtusi && hutong, 'Expected Crown Shy, L\'Artusi, and Hutong New York in catalog');

  // Crown Shy: 8x Bilt (14.4%) + Amex Gold (8%) + 350 $FLY (2.7% normalized) = 25.1% normal; Rent Day 14x Bilt (14.4% + 10.8%) + 2.7% = 27.9%
  const crownNormalRanked = calculateRankedStacks(crownShy, USER_CARDS, false);
  const crownRentDayRanked = calculateRankedStacks(crownShy, USER_CARDS, true);
  assert.equal(crownNormalRanked[0].primaryPlatform, 'Bilt');
  assert.equal(crownNormalRanked[0].rawPercentValue, 25.1);
  assert.equal(crownNormalRanked[1].primaryPlatform, 'Blackbird');
  assert.equal(crownNormalRanked[1].rawPercentValue, 25.1);
  assert.match(crownNormalRanked[0].directive, /; tap Blackbird puck at arrival$/);
  assert.ok(crownNormalRanked[0].details.some((d) => d.includes('+350 $FLY') && d.includes('2.7%')));
  assert.equal(selectScopedStack(crownNormalRanked, 'Bilt').higherOverallStack, undefined);
  assert.equal(selectScopedStack(crownNormalRanked, 'Blackbird').higherOverallStack, undefined);

  const crownRentDayBest = calculateBestStack(crownShy, USER_CARDS, true);
  assert.equal(crownRentDayBest.primaryPlatform, 'Bilt');
  assert.equal(crownRentDayBest.rawPercentValue, 27.9);
  assert.equal(crownRentDayBest.headline, 'Rent Day Peak: 14x Bilt Points');
  assert.equal(crownRentDayBest.effectiveValue, '14x (~27.9%)');
  assert.match(crownRentDayBest.directive, /; tap Blackbird puck at arrival$/);
  assert.ok(crownRentDayBest.details.some((d) => d.includes('+350 $FLY') && d.includes('2.7%')));
  assert.equal(crownRentDayRanked.find((r) => r.primaryPlatform === 'Blackbird')?.rawPercentValue, 27.9);

  // L'Artusi: 5x Bilt (9%) + Amex Gold (8%) + 200 $FLY (1.6% normalized) = 18.6% normal; Rent Day 11x Bilt (9% + 10.8%) + 1.6% = 21.4%
  const lArtusiNormal = calculateRankedStacks(lArtusi, USER_CARDS, false);
  const lArtusiRentDay = calculateRankedStacks(lArtusi, USER_CARDS, true);
  assert.equal(lArtusiNormal[0].primaryPlatform, 'Bilt');
  assert.equal(lArtusiNormal[0].rawPercentValue, 18.6);
  assert.equal(lArtusiNormal[1].primaryPlatform, 'Blackbird');
  assert.equal(lArtusiNormal[1].rawPercentValue, 18.6);
  assert.equal(selectScopedStack(lArtusiNormal, 'Bilt').higherOverallStack, undefined);
  assert.equal(selectScopedStack(lArtusiNormal, 'Blackbird').higherOverallStack, undefined);
  assert.equal(lArtusiRentDay[0].primaryPlatform, 'Bilt');
  assert.equal(lArtusiRentDay[0].rawPercentValue, 21.4);
  assert.equal(lArtusiRentDay[0].headline, 'Rent Day Peak: 11x Bilt Points');
  assert.equal(lArtusiRentDay[1].primaryPlatform, 'Blackbird');
  assert.equal(lArtusiRentDay[1].rawPercentValue, 21.4);

  // Hutong New York: 6x Bilt (10.8%) + Amex Gold (8%) + 200 $FLY (1.6%) = 20.4% normal; Rent Day 10.8% + 10.8% + 1.6% = 23.2%
  const hutongNormal = calculateRankedStacks(hutong, USER_CARDS, false);
  const hutongRentDay = calculateRankedStacks(hutong, USER_CARDS, true);
  assert.equal(hutongNormal.find((r) => r.primaryPlatform === 'Bilt')?.rawPercentValue, 20.4);
  assert.equal(hutongNormal.find((r) => r.primaryPlatform === 'Blackbird')?.rawPercentValue, 20.4);
  assert.equal(hutongRentDay.find((r) => r.primaryPlatform === 'Bilt')?.rawPercentValue, 23.2);
  assert.equal(hutongRentDay.find((r) => r.primaryPlatform === 'Blackbird')?.rawPercentValue, 23.2);

  // Catalog-wide invariant: every overlapping Bilt + Blackbird venue has identical Bilt and Blackbird totals
  let overlapCount = 0;
  let biltBlackbirdOnlyCount = 0;
  for (const venue of VENUES) {
    for (const isRentDay of [false, true]) {
      const ranked = calculateRankedStacks(venue, USER_CARDS, isRentDay, { includeUnverifiedBilt: true });
      const bilt = ranked.find((r) => r.primaryPlatform === 'Bilt');
      const blackbird = ranked.find((r) => r.primaryPlatform === 'Blackbird');
      if (!bilt || !blackbird) continue;
      if (!isRentDay) overlapCount += 1;
      assert.equal(
        bilt.rawPercentValue,
        blackbird.rawPercentValue,
        `${venue.id} (rentDay=${isRentDay}): expected Bilt (${bilt.rawPercentValue}%) to match Blackbird (${blackbird.rawPercentValue}%)`
      );
      if (ranked.length === 2) {
        if (!isRentDay) biltBlackbirdOnlyCount += 1;
        assert.equal(ranked[0].primaryPlatform, 'Bilt', `${venue.id}: expected Bilt to rank first on tie`);
        assert.equal(selectScopedStack(ranked, 'Bilt').higherOverallStack, undefined, `${venue.id}: unexpected higherOverallStack under Bilt filter`);
        assert.equal(selectScopedStack(ranked, 'Blackbird').higherOverallStack, undefined, `${venue.id}: unexpected higherOverallStack under Blackbird filter`);
        if (isRentDay) {
          assert.match(calculateBestStack(venue, USER_CARDS, true, { includeUnverifiedBilt: true }).headline, /^Rent Day Peak:/);
        }
      }
    }
  }
  assert.ok(overlapCount >= 21, `Expected at least 21 Bilt+Blackbird overlap venues, found ${overlapCount}`);
  assert.ok(biltBlackbirdOnlyCount >= 8, `Expected at least 8 Bilt+Blackbird-only venues, found ${biltBlackbirdOnlyCount}`);
});

test('Bilt + Blackbird stacking covers Bilt card (normal & Rent Day), non-Bilt card, empty wallet, proxy listing, and negative controls', () => {
  const biltBlackbirdVenue: Venue = {
    ...baseVenue,
    id: 'bilt-bb-test',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 200 },
  };

  // 1. Bilt card on normal day: 5x Bilt (9%) + 3x Bilt Card (5.4%) + 200 $FLY (1.6% normalized) = 16%
  const biltCardNormal = calculateBestStack(biltBlackbirdVenue, walletWithOnly(['bilt']), false);
  assert.equal(biltCardNormal.primaryPlatform, 'Bilt');
  assert.equal(biltCardNormal.rawPercentValue, 16);
  assert.equal(biltCardNormal.effectiveValue, '8x (~16%)');
  assert.equal(biltCardNormal.directive, 'Pay with Bilt Card (8x total Bilt pts); tap Blackbird puck at arrival');
  assert.ok(biltCardNormal.details.some((d) => d.includes('Tap the Blackbird puck at arrival to earn +200 $FLY (~+1.6% on $100 F&B check)')));
  assert.deepEqual(
    biltCardNormal.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['Bilt Dining', 'program', 9], ['Bilt Card', 'card', 5.4], ['Blackbird', 'bonus', 1.6]]
  );

  // 2. Bilt card on Rent Day: 5x Bilt (9%) + 6x Bilt Card (10.8%) + 200 $FLY (1.6% normalized) = 21.4%
  const biltCardRentDay = calculateBestStack(biltBlackbirdVenue, walletWithOnly(['bilt']), true);
  assert.equal(biltCardRentDay.primaryPlatform, 'Bilt');
  assert.equal(biltCardRentDay.rawPercentValue, 21.4);
  assert.equal(biltCardRentDay.headline, 'Rent Day Peak: 11x Bilt Points');
  assert.equal(biltCardRentDay.effectiveValue, '11x (~21.4%)');
  assert.equal(biltCardRentDay.directive, 'Pay with Bilt Card (Rent Day 2x, 1k bonus pt cap); tap Blackbird puck at arrival');
  assert.ok(biltCardRentDay.warnings.some((w) => w.code === 'rent-day-cap'));
  assert.ok(biltCardRentDay.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));
  assert.deepEqual(
    biltCardRentDay.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['Bilt Dining', 'program', 9], ['Bilt Card', 'card', 10.8], ['Blackbird', 'bonus', 1.6]]
  );

  // 3. Non-Bilt card (Amex Gold): 5x Bilt (9%) + 4x Amex MR (8%) + 200 $FLY (1.6% normalized) = 18.6%
  const nonBilt = calculateBestStack(biltBlackbirdVenue, walletWithOnly(['amex-gold']), false);
  assert.equal(nonBilt.primaryPlatform, 'Bilt');
  assert.equal(nonBilt.rawPercentValue, 18.6);
  assert.equal(nonBilt.effectiveValue, '~18.6% back');
  assert.equal(nonBilt.directive, 'Pay with Amex Gold linked in Bilt Wallet (4x Amex MR + 5x Bilt); tap Blackbird puck at arrival');
  assert.ok(nonBilt.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));
  assert.deepEqual(
    nonBilt.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['Bilt Dining', 'program', 9], ['Amex Gold', 'card', 8], ['Blackbird', 'bonus', 1.6]]
  );

  // 4. Empty card wallet: 5x Bilt (9%) + 200 $FLY (1.6% normalized) = 10.6%, no card names leaked
  const leakedCard = /Amex|American Express|Bilt Card|Bilt Mastercard|Chase|Sapphire|Robinhood/i;
  const emptyWalletRes = calculateBestStack(biltBlackbirdVenue, [], false);
  assert.equal(emptyWalletRes.primaryPlatform, 'Bilt');
  assert.equal(emptyWalletRes.rawPercentValue, 10.6);
  assert.equal(emptyWalletRes.effectiveValue, '+5x Bilt (~10.6%)');
  assert.equal(emptyWalletRes.directive, 'Link a card in Bilt Wallet for +5x Bilt Neighborhood Dining; tap Blackbird puck at arrival');
  assert.ok(emptyWalletRes.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));
  assert.deepEqual(
    emptyWalletRes.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['Bilt Dining', 'program', 9], ['Blackbird', 'bonus', 1.6]]
  );
  assert.doesNotMatch([emptyWalletRes.recommendedCard, emptyWalletRes.directive, ...emptyWalletRes.details].join(' '), leakedCard);

  // 5. Unverified Bilt proxy listing (verified: false) fails closed by default and stacks Blackbird when opted in
  const proxyBiltBbVenue: Venue = {
    ...baseVenue,
    id: 'bilt-proxy-bb-test',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: false },
    blackbird: { available: true, flyEarn: 200 },
  };
  const proxyDefaultRes = calculateBestStack(proxyBiltBbVenue, walletWithOnly(['amex-gold']), false);
  assert.equal(proxyDefaultRes.primaryPlatform, 'Blackbird');
  assert.equal(proxyDefaultRes.rawPercentValue, 9.6);

  const proxyRes = calculateBestStack(proxyBiltBbVenue, walletWithOnly(['amex-gold']), false, { includeUnverifiedBilt: true });
  assert.equal(proxyRes.primaryPlatform, 'Bilt');
  assert.equal(proxyRes.rawPercentValue, 18.6);
  assert.equal(proxyRes.headline, '~5x Bilt + 4x Amex MR (unverified)');
  assert.equal(
    proxyRes.directive,
    'Pay with Amex Gold linked in Bilt Wallet (4x Amex MR + ~5x Bilt) (confirm Bilt in app); tap Blackbird puck at arrival'
  );
  assert.ok(proxyRes.details.some((d) => d.includes('unverified proxy listing')));
  assert.ok(proxyRes.details.some((d) => d.includes('+200 $FLY') && d.includes('1.6%')));

  // 6. Negative controls: Blackbird absent, unavailable, stale, or 0 flyEarn add 0% and emit no Blackbird clause/detail/layer
  const biltOnlyVenue: Venue = {
    ...baseVenue,
    id: 'bilt-no-bb',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };
  const unavailableBbVenue: Venue = {
    ...biltOnlyVenue,
    blackbird: { available: false, flyEarn: 200 },
  };
  const zeroFlyBbVenue: Venue = {
    ...biltOnlyVenue,
    blackbird: { available: true, flyEarn: 0 },
  };
  for (const [label, venue] of [
    ['absent', biltOnlyVenue],
    ['unavailable', unavailableBbVenue],
    ['zero-fly', zeroFlyBbVenue],
  ] as const) {
    const ranked = calculateRankedStacks(venue, walletWithOnly(['amex-gold']), false);
    const res = ranked[0];
    assert.equal(res.primaryPlatform, 'Bilt', `${label}: expected Bilt`);
    assert.equal(res.rawPercentValue, 17, `${label}: expected 17% (9% Bilt + 8% Amex Gold)`);
    assert.doesNotMatch(res.directive, /Blackbird/i, `${label}: unexpected Blackbird in directive`);
    assert.equal(res.details.some((d) => /Blackbird|\$FLY/i.test(d)), false, `${label}: unexpected Blackbird in details`);
    assert.deepEqual(
      res.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
      [['Bilt Dining', 'program', 9], ['Amex Gold', 'card', 8]],
      `${label}: unexpected Blackbird layer in breakdown`
    );
  }

  // Stale (hidden by freshness) Blackbird offer does not stack onto fresh Bilt
  const now = new Date('2026-12-06T12:00:00Z');
  const staleBbBiltVenue: Venue = {
    ...baseVenue,
    id: 'bilt-stale-bb',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, verifiedAt: '2026-12-01' },
    blackbird: { available: true, flyEarn: 200, verifiedAt: '2026-10-01' }, // >45 days -> hidden
  };
  const staleRanked = calculateRankedStacks(staleBbBiltVenue, walletWithOnly(['amex-gold']), false, { asOf: '2026-12-06', now });
  assert.equal(staleRanked.length, 1);
  assert.equal(staleRanked[0].primaryPlatform, 'Bilt');
  assert.equal(staleRanked[0].rawPercentValue, 17);
  assert.doesNotMatch(staleRanked[0].directive, /Blackbird/i);
  assert.equal(staleRanked[0].details.some((d) => /Blackbird|\$FLY/i.test(d)), false);
  assert.deepEqual(
    staleRanked[0].breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['Bilt Dining', 'program', 9], ['Amex Gold', 'card', 8]]
  );
});

test('clearAppStorage removes v1, v2 wallet keys and valuations so loadWalletCards returns defaults', () => {
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    // Seed v1 wallet with Amex Gold disabled, migrate to v2, and save custom valuations
    store.set(
      'dining_arbitrage_cards_v1',
      JSON.stringify(USER_CARDS.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c)))
    );
    const migrated = loadWalletCards(USER_CARDS);
    assert.equal(migrated.find((c) => c.id === 'amex-gold')?.enabled, false);
    assert.ok(store.has('dining_arbitrage_cards_v1'));
    assert.ok(store.has('dining_arbitrage_cards_v2'));

    savePointValuations({ ...DEFAULT_POINT_VALUATIONS, 'Amex MR': 3.5 });
    assert.ok(store.has('dining_arbitrage_valuations_v1'));

    clearAppStorage();
    assert.equal(store.has('dining_arbitrage_cards_v1'), false);
    assert.equal(store.has('dining_arbitrage_cards_v2'), false);
    assert.equal(store.has('dining_arbitrage_valuations_v1'), false);

    // Next load must return default presets rather than re-migrating old v1 state
    const reloaded = loadWalletCards(USER_CARDS);
    assert.equal(reloaded.find((c) => c.id === 'amex-gold')?.enabled, true);
    assert.equal(loadPointValuations()['Amex MR'], DEFAULT_POINT_VALUATIONS['Amex MR']);
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('calculateRankedStacks populates itemized breakdown layers for all 6 platform types and sums to rawPercentValue', () => {
  const fullWallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const multiVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 200 },
    resyRewards: { available: true, bonusMultiplier: 4 },
  };
  const byPlatform = new Map(calculateRankedStacks(multiVenue, fullWallet, false).map((r) => [r.primaryPlatform, r]));
  const layersOf = (p: Recommendation['primaryPlatform']) =>
    byPlatform.get(p)!.breakdown.map((l) => [l.label, l.kind, l.percentValue]);

  assert.equal(formatStackEquation(byPlatform.get('Seated')!), '11.6% Seated + 8% Amex Gold + 9% Bilt + 1.6% Blackbird = ~30.2%');
  assert.deepEqual(layersOf('Seated'), [['Seated', 'program', 11.6], ['Amex Gold', 'card', 8], ['Bilt', 'bonus', 9], ['Blackbird', 'bonus', 1.6]]);
  assert.deepEqual(layersOf('inKind'), [['inKind', 'program', 15.5], ['Amex Gold', 'card', 1.8], ['Blackbird', 'bonus', 1.6]]);
  assert.deepEqual(layersOf('Resy Rewards'), [['Resy Rewards', 'program', 6.2], ['Amex Gold', 'card', 8], ['Bilt', 'bonus', 9], ['Blackbird', 'bonus', 1.6]]);
  assert.deepEqual(layersOf('Blackbird'), [['Blackbird', 'program', 1.6], ['Amex Gold', 'card', 8], ['Bilt', 'bonus', 9]]);
  assert.deepEqual(layersOf('Bilt'), [['Bilt Dining', 'program', 9], ['Amex Gold', 'card', 8], ['Blackbird', 'bonus', 1.6]]);

  const direct = calculateRankedStacks(baseVenue, fullWallet, false)[0];
  assert.equal(direct.primaryPlatform, 'Direct Card');
  assert.deepEqual(direct.breakdown.map((l) => [l.label, l.kind, l.percentValue]), [['Amex Gold', 'card', 8]]);

  // Catalog-wide invariant: every calculated stack breakdown sums to rawPercentValue
  for (const venue of VENUES) {
    for (const rec of calculateRankedStacks(venue, USER_CARDS, false)) {
      const sum = Math.round(rec.breakdown.reduce((acc, l) => acc + l.percentValue, 0) * 10) / 10;
      assert.equal(sum, rec.rawPercentValue, `Breakdown sum mismatch for ${venue.id} (${rec.primaryPlatform})`);
    }
  }
});

test('calculateRankedStacks breaks exact ties in favor of card-linked stacks, tracks close margins, and reflects 1.0 cpp valuation flips', () => {
  const byName = new Map(SAMPLE.venues.map((v) => [v.name, v]));

  // Exact tie at 15.5%: Seated 20% (empty wallet = 15.5%) vs inKind 20% (empty wallet = 15.5%) prefers card-linked Seated
  const exactTieVenue: Venue = {
    ...baseVenue,
    id: 'exact-tie-venue',
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 20, bookingRequired: false },
  };
  const tieRanked = calculateRankedStacks(exactTieVenue, [], false);
  assert.equal(tieRanked[0].primaryPlatform, 'Seated');
  assert.equal(tieRanked[0].rawPercentValue, 15.5);
  assert.equal(tieRanked[0].marginVsNextPct, 0);
  assert.equal(tieRanked[0].runnerUpPlatform, 'inKind');
  assert.equal(tieRanked[0].isExactTie, true);
  assert.equal(tieRanked[1].primaryPlatform, 'inKind');
  assert.equal(tieRanked[1].marginVsNextPct, 0);
  assert.equal(tieRanked[1].isExactTie, true);

  // Scarpetta & The Deep End: normalized Seated beats runner-ups cleanly
  // At Scarpetta, Bilt 8x (22.4% total bill) now outranks inKind (17.3% normalized).
  const expectedRunners: Record<string, string> = {
    Scarpetta: 'Bilt',
    'The Deep End': 'inKind',
  };
  for (const name of ['Scarpetta', 'The Deep End']) {
    const ranked = calculateRankedStacks(byName.get(name)!, USER_CARDS, false, undefined, { includeUnverifiedBilt: true });
    assert.equal(ranked[0].primaryPlatform, 'Seated', `${name} should prefer Seated`);
    assert.ok(ranked[0].rawPercentValue > ranked[1].rawPercentValue);
    assert.equal(ranked[0].runnerUpPlatform, expectedRunners[name]);
  }

  // Amali stacks Blackbird (+1.6%) onto Seated (15.5%) + Amex Gold (8%) = 25.1%, beating inKind (15.5% + 1.8% + 1.6% = 18.9%) by +6.2pp
  const amaliRanked = calculateRankedStacks(byName.get('Amali')!, USER_CARDS, false);
  assert.equal(amaliRanked[0].primaryPlatform, 'Seated');
  assert.equal(amaliRanked[0].rawPercentValue, 25.1);
  assert.equal(amaliRanked[0].marginVsNextPct, 6.2);
  assert.equal(amaliRanked[0].runnerUpPlatform, 'inKind');
  assert.equal(amaliRanked[0].isExactTie, false);
  assert.equal(amaliRanked[1].primaryPlatform, 'inKind');
  assert.equal(amaliRanked[1].marginVsNextPct, -6.2);

  const cashValuations = { 'Amex MR': 1.0, 'Chase UR': 1.0, 'Bilt Points': 1.0, 'CapOne Miles': 1.0, 'Cash Back': 1.0 };
  const ellaDefault = calculateRankedStacks(byName.get('Ella Funt')!, USER_CARDS, false, undefined, { includeUnverifiedBilt: true });
  assert.equal(ellaDefault[0].primaryPlatform, 'Seated');
  assert.equal(ellaDefault[0].rawPercentValue, 26.6);
  assert.equal(ellaDefault[0].marginVsNextPct, 9.3);
  assert.equal(ellaDefault[0].runnerUpPlatform, 'inKind');
  assert.equal(ellaDefault[0].isExactTie, false);
  assert.equal(ellaDefault[1].marginVsNextPct, -9.3);

  // Under 1.0 cpp cash valuation, Ella Funt narrows margin while Seated stays ahead of inKind
  const ellaCash = calculateRankedStacks(byName.get('Ella Funt')!, USER_CARDS, false, cashValuations, { includeUnverifiedBilt: true });
  assert.equal(ellaCash[0].primaryPlatform, 'Seated');
  assert.equal(ellaCash[0].rawPercentValue, 20.2);
  assert.ok((ellaCash[0].marginVsNextPct ?? 0) < (ellaDefault[0].marginVsNextPct ?? 0));

  // selectScopedStack preserves breakdown and higherOverallStack when platform filter is active
  const scoped = selectScopedStack(ellaDefault, 'inKind');
  assert.equal(scoped.stack.primaryPlatform, 'inKind');
  assert.equal(scoped.stack.marginVsNextPct, -9.3);
  assert.equal(scoped.higherOverallStack?.primaryPlatform, 'Seated');
});

test('breakdown respects disabled cards, empty wallet, and hidden freshness', () => {
  const disabledAmex: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: false },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];
  const emptyWallet: CardProfile[] = disabledAmex.map((c) => ({ ...c, enabled: false }));
  const venue: Venue = { ...baseVenue, inKind: { available: true, bonusPercentage: 20 }, seated: { available: true, rewardPercentage: 15, bookingRequired: false } };

  const withRobinhood = calculateRankedStacks(venue, disabledAmex, false)[0];
  assert.equal(withRobinhood.rawPercentValue, 16.2);
  assert.deepEqual(withRobinhood.breakdown.map((l) => [l.label, l.percentValue]), [['inKind', 15.5], ['Robinhood Gold', 0.7]]);

  const withEmpty = calculateRankedStacks(venue, emptyWallet, false)[0];
  assert.equal(withEmpty.rawPercentValue, 15.5);
  assert.deepEqual(withEmpty.breakdown.map((l) => l.label), ['inKind']);

  const directEmpty = calculateRankedStacks(baseVenue, emptyWallet, false)[0];
  assert.deepEqual(directEmpty.breakdown, []);
  assert.equal(directEmpty.rawPercentValue, 0);

  const staleHidden = calculateRankedStacks(venue, disabledAmex, false, { asOf: '2026-01-01', now: new Date('2026-06-01T12:00:00Z') })[0];
  assert.equal(staleHidden.freshness, 'hidden');
  assert.deepEqual(staleHidden.breakdown, []);
  assert.equal(staleHidden.marginVsNextPct, undefined);
});

test('Bilt breakdown layers fail closed when verified is undefined or false across Seated, Resy Rewards, Bilt, and Blackbird', () => {
  const wallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];
  const makeVenue = (verified?: boolean): Venue => ({
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    resyRewards: { available: true, bonusMultiplier: 4 },
    blackbird: { available: true, flyEarn: 200 },
    bilt: {
      available: true,
      baseMultiplier: 5,
      isNeighborhoodPartner: true,
      ...(verified !== undefined ? { verified } : {}),
    },
  });

  const platforms: Array<Recommendation['primaryPlatform']> = ['Seated', 'Resy Rewards', 'Bilt', 'Blackbird'];
  for (const verified of [undefined, false, true] as const) {
    const byPlatform = new Map(
      calculateRankedStacks(makeVenue(verified), wallet, false, { includeUnverifiedBilt: true }).map((r) => [r.primaryPlatform, r])
    );
    const expectedFormula = verified === true ? '+5x Bilt @ 1.8¢' : '~+5x Bilt @ 1.8¢';
    for (const platform of platforms) {
      const biltLayer = byPlatform
        .get(platform)!
        .breakdown.find((l) => l.label === 'Bilt' || l.label === 'Bilt Dining');
      assert.ok(biltLayer, `Expected Bilt breakdown layer for ${platform} (verified=${String(verified)})`);
      assert.equal(
        biltLayer.formula,
        expectedFormula,
        `Expected ${platform} Bilt layer formula to fail closed for verified=${String(verified)}`
      );
    }
  }
});

test('calculateRankedStacks emits accurate stackComponents across all platform branches, disabled cards, proxy Bilt, Rent Day, and hidden freshness', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const opts = { asOf: '2026-12-06', now };
  const optsWithUnverifiedBilt = { ...opts, includeUnverifiedBilt: true };

  // 1. Seated + Bilt (verified) + Amex Gold
  const seatedBiltVenue: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 20, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const seatedStack = calculateRankedStacks(seatedBiltVenue, cards, false, opts).find(
    (s) => s.primaryPlatform === 'Seated'
  )!;
  assert.deepEqual(seatedStack.stackComponents, [
    { kind: 'platform', label: 'Seated 20%' },
    { kind: 'bonus', label: 'Bilt 3x' },
    { kind: 'card', label: 'Amex Gold 4x' },
  ]);

  // 1b. Seated + Bilt with verified omitted fails closed to unverified pill when opted in
  const seatedUnverifiedBilt = calculateRankedStacks(
    {
      ...baseVenue,
      seated: { available: true, rewardPercentage: 20, bookingRequired: false },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    },
    cards,
    false,
    optsWithUnverifiedBilt
  ).find((s) => s.primaryPlatform === 'Seated')!;
  assert.deepEqual(seatedUnverifiedBilt.stackComponents, [
    { kind: 'platform', label: 'Seated 20%' },
    { kind: 'bonus', label: '~Bilt 3x', unverified: true },
    { kind: 'card', label: 'Amex Gold 4x' },
  ]);

  // 2. inKind + Amex Gold, and inKind with all cards disabled
  const inKindVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
  };
  const inKindStack = calculateRankedStacks(inKindVenue, cards, false, opts)[0];
  assert.deepEqual(inKindStack.stackComponents, [
    { kind: 'platform', label: 'inKind 20%' },
    { kind: 'card', label: 'Amex Gold 4x' },
  ]);
  const disabledWallet = cards.map((c) => ({ ...c, enabled: false }));
  const inKindNoCard = calculateRankedStacks(inKindVenue, disabledWallet, false, opts)[0];
  assert.deepEqual(inKindNoCard.stackComponents, [{ kind: 'platform', label: 'inKind 20%' }]);

  // 3. Resy Rewards + Bilt (verified vs omitted) + Amex Gold
  const resyVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const resyStack = calculateRankedStacks(resyVenue, cards, false, opts).find(
    (s) => s.primaryPlatform === 'Resy Rewards'
  )!;
  assert.deepEqual(resyStack.stackComponents, [
    { kind: 'platform', label: 'Resy +4x MR' },
    { kind: 'bonus', label: 'Bilt 3x' },
    { kind: 'card', label: 'Amex Gold 4x' },
  ]);
  const resyUnverified = calculateRankedStacks(
    {
      ...baseVenue,
      resyRewards: { available: true, bonusMultiplier: 4 },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    },
    cards,
    false,
    optsWithUnverifiedBilt
  ).find((s) => s.primaryPlatform === 'Resy Rewards')!;
  assert.deepEqual(resyUnverified.stackComponents, [
    { kind: 'platform', label: 'Resy +4x MR' },
    { kind: 'bonus', label: '~Bilt 3x', unverified: true },
    { kind: 'card', label: 'Amex Gold 4x' },
  ]);

  // 4. Bilt proxy-unverified (false and undefined) + Rent Day 2x
  const proxyBiltVenue: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
  };
  const biltRentDay = calculateRankedStacks(proxyBiltVenue, cards, true, optsWithUnverifiedBilt)[0];
  assert.deepEqual(biltRentDay.stackComponents, [
    { kind: 'platform', label: '~Bilt 3x', unverified: true },
    { kind: 'card', label: 'Bilt Card 6x Rent Day', rentDay: true },
  ]);
  const undefinedBiltVenue: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  const biltUndefinedRentDay = calculateRankedStacks(undefinedBiltVenue, cards, true, optsWithUnverifiedBilt)[0];
  assert.deepEqual(biltUndefinedRentDay.stackComponents, [
    { kind: 'platform', label: '~Bilt 3x', unverified: true },
    { kind: 'card', label: 'Bilt Card 6x Rent Day', rentDay: true },
  ]);

  // 5. Blackbird + Bilt (verified vs omitted) + Cash Back single card
  const blackbirdVenue: Venue = {
    ...baseVenue,
    blackbird: { available: true, flyEarn: 200 },
    bilt: { available: true, baseMultiplier: 2, isNeighborhoodPartner: true, verified: true },
  };
  const cashBackOnly = USER_CARDS.map((c) => ({ ...c, enabled: c.pointType === 'Cash Back' }));
  const bbStack = calculateRankedStacks(blackbirdVenue, cashBackOnly, false, opts).find(
    (s) => s.primaryPlatform === 'Blackbird'
  )!;
  assert.deepEqual(bbStack.stackComponents, [
    { kind: 'platform', label: 'Blackbird 200 $FLY' },
    { kind: 'bonus', label: 'Bilt 2x' },
    { kind: 'card', label: 'Robinhood Gold 3%' },
  ]);
  const bbUnverified = calculateRankedStacks(
    {
      ...baseVenue,
      blackbird: { available: true, flyEarn: 200 },
      bilt: { available: true, baseMultiplier: 2, isNeighborhoodPartner: true },
    },
    cashBackOnly,
    false,
    optsWithUnverifiedBilt
  ).find((s) => s.primaryPlatform === 'Blackbird')!;
  assert.deepEqual(bbUnverified.stackComponents, [
    { kind: 'platform', label: 'Blackbird 200 $FLY' },
    { kind: 'bonus', label: '~Bilt 2x', unverified: true },
    { kind: 'card', label: 'Robinhood Gold 3%' },
  ]);

  // 6. Direct Card (with card vs no active card)
  const directStack = calculateRankedStacks(baseVenue, cards, false, opts)[0];
  assert.deepEqual(directStack.stackComponents, [{ kind: 'card', label: 'Amex Gold 4x' }]);
  const directNoCard = calculateRankedStacks(baseVenue, disabledWallet, false, opts)[0];
  assert.deepEqual(directNoCard.stackComponents, []);

  // 7. Hidden freshness omits stackComponents
  const hiddenStack = calculateRankedStacks(seatedBiltVenue, cards, false, {
    asOf: '2026-09-01',
    now,
  })[0];
  assert.equal(hiddenStack.freshness, 'hidden');
  assert.deepEqual(hiddenStack.stackComponents, []);
});

test('prepareWalletContext + shared now produces identical calculateRankedStacks output across all catalog venues and wallet modes', () => {
  const fixedNow = new Date('2026-12-10T12:00:00Z');
  const customValuations = { ...DEFAULT_POINT_VALUATIONS, 'Amex MR': 1.5, 'Bilt Points': 2.5 };
  const noBiltNoAmex = USER_CARDS.map((c) =>
    c.id === 'bilt' || c.id === 'amex-gold' ? { ...c, enabled: false } : c
  );
  const singleBilt = USER_CARDS.filter((c) => c.id === 'bilt');
  const allDisabled = USER_CARDS.map((c) => ({ ...c, enabled: false }));

  const scenarios: Array<{
    name: string;
    wallet: CardProfile[];
    isRentDay: boolean;
    valuations?: typeof DEFAULT_POINT_VALUATIONS;
  }> = [
    { name: 'default-regular', wallet: USER_CARDS, isRentDay: false },
    { name: 'default-rentday', wallet: USER_CARDS, isRentDay: true },
    { name: 'custom-valuations-regular', wallet: USER_CARDS, isRentDay: false, valuations: customValuations },
    { name: 'custom-valuations-rentday', wallet: USER_CARDS, isRentDay: true, valuations: customValuations },
    { name: 'no-bilt-no-amex', wallet: noBiltNoAmex, isRentDay: true },
    { name: 'single-bilt', wallet: singleBilt, isRentDay: true },
    { name: 'all-disabled', wallet: allDisabled, isRentDay: true },
    { name: 'empty-wallet', wallet: [], isRentDay: false },
  ];

  assert.ok(VENUES.length >= 3200, `expected >= 3200 venues, got ${VENUES.length}`);

  for (const { name, wallet, isRentDay, valuations } of scenarios) {
    const resolvedValuations = valuations ?? DEFAULT_POINT_VALUATIONS;
    const walletContext = prepareWalletContext(wallet, isRentDay, resolvedValuations);
    const hoistedOptions = { now: fixedNow, walletContext };

    for (const venue of VENUES) {
      const expected = valuations
        ? calculateRankedStacks(venue, wallet, isRentDay, valuations, { now: fixedNow })
        : calculateRankedStacks(venue, wallet, isRentDay, { now: fixedNow });
      const actual = valuations
        ? calculateRankedStacks(venue, wallet, isRentDay, valuations, hoistedOptions)
        : calculateRankedStacks(venue, wallet, isRentDay, hoistedOptions);
      assert.deepEqual(actual, expected, `Mismatch in scenario=${name} venue=${venue.id}`);
    }
  }
});

test('catalogAgeDays and freshnessState cache string dates safely across invalid strings, mutated Dates, and >512 unique dates', () => {
  const fixedNow = new Date('2026-12-10T12:00:00Z');

  // Invalid date strings preserve exact NaN / hidden behavior on first and cached repeat calls
  for (const invalid of ['not-a-date', '', '2026-99-99']) {
    assert.ok(Number.isNaN(catalogAgeDays(invalid, fixedNow)));
    assert.ok(Number.isNaN(catalogAgeDays(invalid, fixedNow)));
    assert.equal(freshnessState(invalid, fixedNow), 'hidden');
    assert.equal(freshnessState(invalid, fixedNow), 'hidden');
  }

  // Mutated Date instances are read live via getTime(), never cached
  const mutableAsOf = new Date('2026-12-08T00:00:00Z');
  assert.equal(catalogAgeDays(mutableAsOf, fixedNow), 2);
  assert.equal(freshnessState(mutableAsOf, fixedNow), 'fresh');
  mutableAsOf.setUTCDate(mutableAsOf.getUTCDate() - 60);
  assert.equal(catalogAgeDays(mutableAsOf, fixedNow), 62);
  assert.equal(freshnessState(mutableAsOf, fixedNow), 'hidden');

  // Bounded cache (>512 unique strings) stays accurate after reaching capacity
  const baseMs = Date.parse('2025-01-01T00:00:00Z');
  for (let i = 0; i < 600; i++) {
    const iso = new Date(baseMs + i * 86_400_000).toISOString().slice(0, 10);
    const expectedDays = Math.max(0, Math.floor((fixedNow.getTime() - Date.parse(iso)) / 86_400_000));
    assert.equal(catalogAgeDays(iso, fixedNow), expectedDays);
  }
});

test('hoisted full-catalog ranking pass eliminates per-venue Date allocations', () => {
  const RealDate = globalThis.Date;
  let dateAllocs = 0;
  const ProxyDate = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      dateAllocs += 1;
      return Reflect.construct(target, args, newTarget);
    },
  });

  // Prime cache for CATALOG_AS_OF
  const passNow = new RealDate('2026-12-10T12:00:00Z');
  const walletContext = prepareWalletContext(USER_CARDS, false, DEFAULT_POINT_VALUATIONS);
  calculateRankedStacks(VENUES[0], USER_CARDS, false, DEFAULT_POINT_VALUATIONS, {
    now: passNow,
    walletContext,
  });

  (globalThis as Record<string, unknown>).Date = ProxyDate;
  try {
    const options = { now: passNow, walletContext };
    for (const venue of VENUES) {
      calculateRankedStacks(venue, USER_CARDS, false, DEFAULT_POINT_VALUATIONS, options);
    }
  } finally {
    (globalThis as Record<string, unknown>).Date = RealDate;
  }

  assert.equal(dateAllocs, 0, `Expected 0 Date allocations in hoisted pass, got ${dateAllocs}`);
});

test('getPointCpp and calculateRankedStacks resolve all five canonical pointType values and combine Bilt Points', () => {
  const canonicalCases: Array<{ pointType: PointType; expectedCpp: number; mult: number; expectedPct: number }> = [
    { pointType: 'Amex MR', expectedCpp: 2.0, mult: 4, expectedPct: 8.0 },
    { pointType: 'Bilt Points', expectedCpp: 1.8, mult: 3, expectedPct: 5.4 },
    { pointType: 'Chase UR', expectedCpp: 2.0, mult: 3, expectedPct: 6.0 },
    { pointType: 'CapOne Miles', expectedCpp: 1.8, mult: 3, expectedPct: 5.4 },
    { pointType: 'Cash Back', expectedCpp: 1.0, mult: 3, expectedPct: 3.0 },
  ];

  for (const { pointType, expectedCpp, mult, expectedPct } of canonicalCases) {
    assert.equal(getPointCpp(pointType), expectedCpp, `Expected default CPP for ${pointType}`);
    const singleCard: CardProfile[] = [
      { id: `test-${pointType}`, name: `Card ${pointType}`, diningMultiplier: mult, pointType, enabled: true },
    ];
    const [direct] = calculateRankedStacks(baseVenue, singleCard, false);
    assert.equal(direct.primaryPlatform, 'Direct Card');
    assert.equal(direct.rawPercentValue, expectedPct, `Expected Direct Card yield for ${pointType}`);
  }

  // Unknown runtime strings (including retired shorthands) fall back defensively to 1.0 cpp
  for (const unknown of ['MR', 'UR', 'Bilt', 'CapOne', 'Unknown Points']) {
    assert.equal(getPointCpp(unknown), 1.0, `Expected 1.0 cpp fallback for ${unknown}`);
  }

  // Canonical 'Bilt Points' card combines with Bilt Dining bonus points (standard and Rent Day)
  const biltVenue: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const biltWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const [standardBilt] = calculateRankedStacks(biltVenue, biltWallet, false);
  assert.equal(standardBilt.primaryPlatform, 'Bilt');
  assert.match(standardBilt.headline, /6x Bilt Points/);
  assert.equal(standardBilt.rawPercentValue, 10.8); // 5.4% Bilt Dining bonus (3*1.8) + 5.4% card (3*1.8)

  const [rentDayBilt] = calculateRankedStacks(biltVenue, biltWallet, true);
  assert.equal(rentDayBilt.primaryPlatform, 'Bilt');
  assert.match(rentDayBilt.headline, /Rent Day Peak: 9x Bilt Points/);
  assert.equal(rentDayBilt.rawPercentValue, 16.2); // 5.4% Bilt Dining bonus + 10.8% card (6*1.8)

  // Disabled canonical card does not combine with Bilt Dining
  const disabledBiltWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: false },
  ];
  const [biltNoCard] = calculateRankedStacks(biltVenue, disabledBiltWallet, false);
  assert.equal(biltNoCard.primaryPlatform, 'Bilt');
  assert.match(biltNoCard.headline, /\+3x Bilt Neighborhood Dining/);
  assert.equal(biltNoCard.rawPercentValue, 5.4);

  // Canonical 'Amex MR' card activates Resy Rewards; non-Amex cards do not
  const resyVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4, requiresEnrollment: true },
  };
  const amexWallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];
  const [resyStack] = calculateRankedStacks(resyVenue, amexWallet, false);
  assert.equal(resyStack.primaryPlatform, 'Resy Rewards');
  assert.match(resyStack.headline, /8x Amex MR via Resy Rewards/);
  assert.equal(resyStack.rawPercentValue, 14.2); // 4x F&B (6.2%) + 4x total (8%)
});

test('pickBestDiningCard sorts by exact unrounded yield on near-ties and handles IEEE-754 equality', () => {
  const amexGold: CardProfile = {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  };
  const csr: CardProfile = {
    id: 'csr',
    name: 'Chase Sapphire Reserve',
    diningMultiplier: 3,
    pointType: 'Chase UR',
    enabled: true,
  };
  const ventureX: CardProfile = {
    id: 'venture-x',
    name: 'Capital One Venture X',
    diningMultiplier: 2,
    pointType: 'CapOne Miles',
    enabled: true,
  };

  // Near-tie: Amex Gold 4x * 1.37 = 5.48% vs CSR 3x * 1.84 = 5.52% (both round to 5.5%)
  const goldVsCsrValuations = {
    ...DEFAULT_POINT_VALUATIONS,
    'Amex MR': 1.37,
    'Chase UR': 1.84,
  };
  const csrWinnerA = pickBestDiningCard([amexGold, csr], false, goldVsCsrValuations);
  const csrWinnerB = pickBestDiningCard([csr, amexGold], false, goldVsCsrValuations);
  assert.equal(csrWinnerA?.card.id, 'csr');
  assert.equal(csrWinnerB?.card.id, 'csr');
  assert.equal(csrWinnerA?.pct, 5.5);

  // Near-tie: CSR 3x * 1.82 = 5.46% vs CapOne Venture X 2x * 2.77 = 5.54% (both round to 5.5%)
  const csrVsVentureValuations = {
    ...DEFAULT_POINT_VALUATIONS,
    'Chase UR': 1.82,
    'CapOne Miles': 2.77,
  };
  const vxWinnerA = pickBestDiningCard([csr, ventureX], false, csrVsVentureValuations);
  const vxWinnerB = pickBestDiningCard([ventureX, csr], false, csrVsVentureValuations);
  assert.equal(vxWinnerA?.card.id, 'venture-x');
  assert.equal(vxWinnerB?.card.id, 'venture-x');
  assert.equal(vxWinnerA?.pct, 5.5);

  // IEEE-754 floating-point equality: 3 * 1.4 = 4.199999999999999 vs 2 * 2.1 = 4.2
  // Within FLOAT_TIE_EPSILON, both uncapped -> higher multiplier (CSR 3x) wins regardless of input order
  const floatTieValuations = {
    ...DEFAULT_POINT_VALUATIONS,
    'Chase UR': 1.4,
    'CapOne Miles': 2.1,
  };
  const floatTieA = pickBestDiningCard([csr, ventureX], false, floatTieValuations);
  const floatTieB = pickBestDiningCard([ventureX, csr], false, floatTieValuations);
  assert.equal(floatTieA?.card.id, 'csr');
  assert.equal(floatTieB?.card.id, 'csr');
  assert.equal(floatTieA?.pct, 4.2);
});

test('pickBestDiningCard prefers uncapped cards over Rent Day capped cards on exact ties and handles empty/disabled wallets', () => {
  const bilt: CardProfile = {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
    enabled: true,
  };
  const amexGold: CardProfile = {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  };
  const csr: CardProfile = {
    id: 'csr',
    name: 'Chase Sapphire Reserve',
    diningMultiplier: 3,
    pointType: 'Chase UR',
    enabled: true,
  };

  // Exact Rent Day tie: capped Bilt 6x * 1.0 = 6.00% vs uncapped Amex Gold 4x * 1.5 = 6.00%
  const exactRentDayTieValuations = {
    ...DEFAULT_POINT_VALUATIONS,
    'Bilt Points': 1.0,
    'Amex MR': 1.5,
  };
  const rentDayA = pickBestDiningCard([bilt, amexGold], true, exactRentDayTieValuations);
  const rentDayB = pickBestDiningCard([amexGold, bilt], true, exactRentDayTieValuations);
  assert.equal(rentDayA?.card.id, 'amex-gold');
  assert.equal(rentDayB?.card.id, 'amex-gold');
  assert.equal(rentDayA?.pct, 6);
  assert.equal(rentDayA?.isBiltRentDay, false);

  const stackOnTie = calculateBestStack(baseVenue, [bilt, amexGold], true, exactRentDayTieValuations);
  assert.equal(stackOnTie.recommendedCard, 'American Express Gold');
  assert.equal(stackOnTie.warnings.some((w) => w.code === 'rent-day-cap'), false);

  // Same cap status (both uncapped on non-Rent Day) exact tie: Amex Gold 4x * 1.5 = 6.0% vs CSR 3x * 2.0 = 6.0% -> higher multiplier wins
  const uncappedTie = pickBestDiningCard([csr, amexGold], false, {
    ...DEFAULT_POINT_VALUATIONS,
    'Amex MR': 1.5,
    'Chase UR': 2.0,
  });
  assert.equal(uncappedTie?.card.id, 'amex-gold');

  // Disabled card fallback: disabling Amex Gold lets Bilt Rent Day win
  const disabledGold = pickBestDiningCard(
    [bilt, { ...amexGold, enabled: false }],
    true,
    exactRentDayTieValuations
  );
  assert.equal(disabledGold?.card.id, 'bilt');
  assert.equal(disabledGold?.isBiltRentDay, true);

  // Empty wallet and all-disabled wallet return null
  assert.equal(pickBestDiningCard([], false), null);
  assert.equal(
    pickBestDiningCard(
      [
        { ...bilt, enabled: false },
        { ...amexGold, enabled: false },
      ],
      true
    ),
    null
  );
});

test('calculateRankedStacks breaks exact platform ties deterministically in favor of card-linked platforms over inKind', () => {
  const wallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];

  // inKind (23% F&B + 8% card on tax+tip = 19.6%) vs Seated (15% F&B + 8% card = 19.6%) -> Seated wins
  const inKindVsSeated = calculateRankedStacks(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 23 },
      seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    },
    wallet,
    false
  );
  assert.deepEqual(
    inKindVsSeated.map((r) => [r.primaryPlatform, r.rawPercentValue]),
    [
      ['Seated', 19.6],
      ['inKind', 19.6],
    ]
  );

  // inKind (16% F&B + 8% card on tax+tip = 14.2%) vs Resy Rewards (+4x MR F&B + 4x MR @ 2.0c = 14.2%) -> Resy Rewards wins
  const inKindVsResy = calculateRankedStacks(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 16 },
      resyRewards: { available: true, bonusMultiplier: 4 },
    },
    wallet,
    false
  );
  assert.deepEqual(
    inKindVsResy.map((r) => [r.primaryPlatform, r.rawPercentValue]),
    [
      ['Resy Rewards', 14.2],
      ['inKind', 14.2],
    ]
  );

  // inKind (19.6% F&B + 8% card on tax+tip = 17%) vs Bilt (5x @ 1.8c = 9%, + 8% = 17%) -> Bilt wins
  const inKindVsBilt = calculateRankedStacks(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 19.6 },
      bilt: { available: true, verified: true, baseMultiplier: 5, isNeighborhoodPartner: true },
    },
    wallet,
    false
  );
  assert.deepEqual(
    inKindVsBilt.map((r) => [r.primaryPlatform, r.rawPercentValue]),
    [
      ['Bilt', 17],
      ['inKind', 17],
    ]
  );

  // inKind (8% F&B + 8% card on tax+tip + 3.9% Blackbird = 11.9%) vs Blackbird (500 $FLY = 3.9% normalized, + 8% = 11.9%) -> Blackbird wins
  const inKindVsBlackbird = calculateRankedStacks(
    {
      ...baseVenue,
      inKind: { available: true, bonusPercentage: 8 },
      blackbird: { available: true, flyEarn: 500 },
    },
    wallet,
    false
  );
  assert.deepEqual(
    inKindVsBlackbird.map((r) => [r.primaryPlatform, r.rawPercentValue]),
    [
      ['Blackbird', 11.9],
      ['inKind', 11.9],
    ]
  );

  // Resy Rewards (4x MR F&B + 4x MR @ 1.0c + 3.9% Blackbird check-in = 11%) vs Blackbird (4x UR @ 1.78c = 7.1% + 3.9% = 11%) -> Resy Rewards wins
  const resyVsBlackbird = calculateRankedStacks(
    {
      ...baseVenue,
      resyRewards: { available: true, bonusMultiplier: 4 },
      blackbird: { available: true, flyEarn: 500 },
    },
    [
      ...wallet,
      { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 4, pointType: 'Chase UR', enabled: true },
    ],
    false,
    {
      ...DEFAULT_POINT_VALUATIONS,
      'Amex MR': 1.0,
      'Chase UR': 1.78,
    }
  );
  assert.deepEqual(
    resyVsBlackbird.map((r) => [r.primaryPlatform, r.rawPercentValue]),
    [
      ['Resy Rewards', 11],
      ['Blackbird', 11],
    ]
  );

  // Disabled platforms fall back to Direct Card
  const disabledPlatforms = calculateRankedStacks(
    {
      ...baseVenue,
      inKind: { available: false, bonusPercentage: 20 },
      seated: { available: false, rewardPercentage: 20, bookingRequired: false },
      bilt: { available: false, baseMultiplier: 5, isNeighborhoodPartner: true },
      resyRewards: { available: false, bonusMultiplier: 4 },
      blackbird: { available: false, flyEarn: 500 },
    },
    wallet,
    false
  );
  assert.equal(disabledPlatforms.length, 1);
  assert.equal(disabledPlatforms[0].primaryPlatform, 'Direct Card');
  assert.equal(disabledPlatforms[0].rawPercentValue, 8);
});

test('getNycDateParts caches formatToParts per timestamp across repeated isOpenNow and isNycRentDay calls', () => {
  const originalFormatToParts = Intl.DateTimeFormat.prototype.formatToParts;
  let formatCalls = 0;
  Intl.DateTimeFormat.prototype.formatToParts = function (...args) {
    formatCalls += 1;
    return originalFormatToParts.apply(this, args);
  };

  try {
    const lunch = [{ days: [1, 2, 3, 4, 5], openHour: 11.5, closeHour: 15 }];
    const dinner = [{ days: [5], openHour: 17, closeHour: 26 }];

    // Fresh unique timestamp (with non-zero ms) to guarantee an initial cache miss:
    // Friday, Aug 14 2026 12:30:00.123 PM EDT = 2026-08-14T16:30:00.123Z
    const sharedDate = new Date('2026-08-14T16:30:00.123Z');
    const sameTimestampCopy = new Date(sharedDate.getTime());

    for (let i = 0; i < 20; i++) {
      assert.equal(isOpenNow(lunch, sharedDate), true);
      assert.equal(isOpenNow(dinner, sharedDate), false);
    }
    assert.equal(isOpenNow(lunch, sameTimestampCopy), true);
    assert.equal(isNycRentDay(sharedDate), false);
    assert.equal(formatCalls, 1, 'Expected formatToParts to run once for repeated calls with the same timestamp');

    // Different timestamp triggers a new formatToParts call (Sat Aug 15 2026 1:30 AM EDT -> Fri overnight carryover)
    const overnightDate = new Date('2026-08-15T05:30:00.123Z');
    assert.equal(isOpenNow(dinner, overnightDate), true);
    assert.equal(isOpenNow(lunch, overnightDate), false);
    assert.equal(formatCalls, 2, 'Expected formatToParts to run again when timestamp changes');

    // Repeated calls with the new timestamp hit the cache
    assert.equal(isOpenNow(dinner, overnightDate), true);
    assert.equal(formatCalls, 2);
  } finally {
    Intl.DateTimeFormat.prototype.formatToParts = originalFormatToParts;
  }
});

test('getNycDateParts cache handles mutated Date via setTime, EST/EDT transitions, overnight carryover, and invalid Date', () => {
  const originalFormatToParts = Intl.DateTimeFormat.prototype.formatToParts;
  let formatCalls = 0;
  Intl.DateTimeFormat.prototype.formatToParts = function (...args) {
    formatCalls += 1;
    return originalFormatToParts.apply(this, args);
  };

  try {
    const sundayEarly = [{ days: [0], openHour: 2.5, closeHour: 5 }]; // Sun 2:30 AM -> 5:00 AM ET
    const satOvernight = [{ days: [6], openHour: 20, closeHour: 26 }]; // Sat 8:00 PM -> Sun 2:00 AM ET

    // Mutating the same Date instance via setTime must bust the cache:
    // Spring-forward 2026-03-08: 06:59:00.321Z = Sun 1:59 AM EST (inside Sat overnight, before Sun 2:30 AM)
    const mutableDate = new Date('2026-03-08T06:59:00.321Z');
    assert.equal(isOpenNow(satOvernight, mutableDate), true);
    assert.equal(isOpenNow(sundayEarly, mutableDate), false);
    assert.equal(formatCalls, 1);

    // 2 minutes later across spring-forward: 07:01:00.321Z = Sun 3:01 AM EDT (past Sat overnight, inside Sun 2:30-5 AM)
    mutableDate.setTime(Date.parse('2026-03-08T07:01:00.321Z'));
    assert.equal(isOpenNow(satOvernight, mutableDate), false);
    assert.equal(isOpenNow(sundayEarly, mutableDate), true);
    assert.equal(formatCalls, 2);

    // Fall-back 2026-11-01 (Rent Day!): 04:30:00.321Z = Sun Nov 1 12:30 AM EDT (inside Sat overnight & Rent Day)
    mutableDate.setTime(Date.parse('2026-11-01T04:30:00.321Z'));
    assert.equal(isOpenNow(satOvernight, mutableDate), true);
    assert.equal(isNycRentDay(mutableDate), true);
    assert.equal(formatCalls, 3);

    // Fall-back 2026-11-01: 06:30:00.321Z = Sun Nov 1 1:30 AM EST (repeated 1:30 AM hour, still inside Sat overnight)
    mutableDate.setTime(Date.parse('2026-11-01T06:30:00.321Z'));
    assert.equal(isOpenNow(satOvernight, mutableDate), true);
    assert.equal(isOpenNow(sundayEarly, mutableDate), false);
    assert.equal(formatCalls, 4);

    // Invalid Date still throws RangeError and does not corrupt the cached valid timestamp
    const invalidDate = new Date('invalid');
    assert.throws(() => isOpenNow(satOvernight, invalidDate), RangeError);
    assert.throws(() => isNycRentDay(invalidDate), RangeError);
    const callsAfterInvalid = formatCalls;
    assert.equal(isOpenNow(satOvernight, mutableDate), true);
    assert.equal(formatCalls, callsAfterInvalid, 'Expected valid cached entry to remain intact after invalid Date');
  } finally {
    Intl.DateTimeFormat.prototype.formatToParts = originalFormatToParts;
  }
});

test('calculateScopedRewardScore returns concrete numeric scores matching every platform branch and edge case', () => {
  const platformFilters = ['all', 'inKind', 'Seated', 'Bilt', 'Blackbird', 'Resy Rewards'] as const;
  const fixedNow = new Date('2026-06-01T12:00:00Z');
  const freshAsOf = '2026-05-25';

  // Multi-platform venue exercising inKind, Seated, Resy Rewards, Bilt, and Blackbird simultaneously
  const multiVenue: Venue = {
    ...baseVenue,
    id: 'multi-1',
    inKind: { available: true, bonusPercentage: 20, verifiedAt: freshAsOf },
    seated: { available: true, rewardPercentage: 15, baseRewardPercentage: 12, maxRewardPercentage: 25, bookingRequired: false, verifiedAt: freshAsOf },
    resyRewards: { available: true, bonusMultiplier: 4, verifiedAt: freshAsOf },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, verifiedAt: freshAsOf },
    blackbird: { available: true, flyEarn: 250, verifiedAt: freshAsOf },
  };

  // Concrete numeric checks (NYC default 8.875% tax + 20% tip -> totalBillMultiplier = 1.28875, fbShare = 1/1.28875, taxAndTipShare = 0.28875/1.28875;
  // non-Rent Day: Amex Gold 4x @ 2.0cpp = 8%, Bilt bonus 5x @ 1.8cpp = 9%, Blackbird 250 $FLY / $128.875 = 1.9%)
  // inKind: round(20 * fbShare + 8 * taxAndTipShare + 1.9) = 19.2 (Blackbird check-in stacks onto inKind)
  // Seated: round(12 * fbShare + 8 + 9 + 1.9) = 28.2
  // Resy Rewards: round(4 * 2.0 * fbShare + 4 * 2.0 + 9 + 1.9) = 25.1
  // Bilt: 9 + 8 + 1.9 = 18.9
  // Blackbird: 8 + 1.9 + 9 = 18.9
  // all (max): 28.2
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'inKind', { asOf: freshAsOf, now: fixedNow }), 19.2);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'Seated', { asOf: freshAsOf, now: fixedNow }), 28.2);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'Resy Rewards', { asOf: freshAsOf, now: fixedNow }), 25.1);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'Bilt', { asOf: freshAsOf, now: fixedNow }), 18.9);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'Blackbird', { asOf: freshAsOf, now: fixedNow }), 18.9);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, false, 'all', { asOf: freshAsOf, now: fixedNow }), 28.2);

  // Rent Day: Bilt 6x @ 1.8cpp = 10.8% beats Amex Gold 8%
  // inKind: round(20 * fbShare + 10.8 * taxAndTipShare + 1.9) = 19.8
  // Seated: round(12 * fbShare + 10.8 + 9 + 1.9) = 31
  // Resy Rewards: still uses Amex Gold -> 25.1
  // Bilt: 9 + 10.8 + 1.9 = 21.7
  // Blackbird: 10.8 + 1.9 + 9 = 21.7
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'inKind', { asOf: freshAsOf, now: fixedNow }), 19.8);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'Seated', { asOf: freshAsOf, now: fixedNow }), 31);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'Resy Rewards', { asOf: freshAsOf, now: fixedNow }), 25.1);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'Bilt', { asOf: freshAsOf, now: fixedNow }), 21.7);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'Blackbird', { asOf: freshAsOf, now: fixedNow }), 21.7);
  assert.equal(calculateScopedRewardScore(multiVenue, cards, true, 'all', { asOf: freshAsOf, now: fixedNow }), 31);

  // Custom tipPercent / taxRate (0% tax and 0% tip -> fbShare = 1, taxAndTipShare = 0, Blackbird 250 $FLY / $100 = 2.5%)
  assert.equal(
    calculateScopedRewardScore(multiVenue, cards, false, 'inKind', { asOf: freshAsOf, now: fixedNow, taxRate: 0, tipPercent: 0 }),
    22.5
  );

  // Direct Card fallback (no platforms)
  assert.equal(calculateScopedRewardScore(baseVenue, cards, false, 'all', { asOf: freshAsOf, now: fixedNow }), 8);
  assert.equal(calculateScopedRewardScore(baseVenue, cards, true, 'all', { asOf: freshAsOf, now: fixedNow }), 10.8);

  // Empty wallet (cards = [] and all cards disabled)
  const disabledCards = cards.map((c) => ({ ...c, enabled: false }));
  assert.equal(calculateScopedRewardScore(baseVenue, [], false, 'all', { asOf: freshAsOf, now: fixedNow }), 0);
  assert.equal(calculateScopedRewardScore(baseVenue, disabledCards, true, 'all', { asOf: freshAsOf, now: fixedNow }), 0);
  assert.equal(calculateScopedRewardScore(multiVenue, [], false, 'inKind', { asOf: freshAsOf, now: fixedNow }), 17.4);
  assert.equal(calculateScopedRewardScore(multiVenue, disabledCards, false, 'Seated', { asOf: freshAsOf, now: fixedNow }), 20.2);
  assert.equal(calculateScopedRewardScore(multiVenue, disabledCards, false, 'Bilt', { asOf: freshAsOf, now: fixedNow }), 10.9);
  assert.equal(calculateScopedRewardScore(multiVenue, disabledCards, false, 'Blackbird', { asOf: freshAsOf, now: fixedNow }), 10.9);
  // Resy Rewards unavailable when no enabled Amex MR card -> falls back to overall max (Seated 20.2)
  assert.equal(calculateScopedRewardScore(multiVenue, disabledCards, false, 'Resy Rewards', { asOf: freshAsOf, now: fixedNow }), 20.2);

  // Resy Rewards only venue with no enabled Amex MR card -> falls back to Direct Card (Bilt 3x @ 1.8 = 5.4)
  const noAmexCards: CardProfile[] = [
    { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: false },
    { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const resyOnlyVenue: Venue = {
    ...baseVenue,
    id: 'resy-only',
    resyRewards: { available: true, bonusMultiplier: 4, verifiedAt: freshAsOf },
  };
  assert.equal(calculateScopedRewardScore(resyOnlyVenue, noAmexCards, false, 'Resy Rewards', { asOf: freshAsOf, now: fixedNow }), 5.4);
  assert.equal(calculateScopedRewardScore(resyOnlyVenue, noAmexCards, true, 'Resy Rewards', { asOf: freshAsOf, now: fixedNow }), 10.8);

  // Expired offer (expiresAt in the past) -> hidden if only offer, skipped if other fresh offer exists
  const expiredOnlyVenue: Venue = {
    ...baseVenue,
    id: 'expired-only',
    inKind: { available: true, bonusPercentage: 25, verifiedAt: freshAsOf, expiresAt: '2026-05-01T00:00:00Z' },
  };
  const expiredPlusFreshVenue: Venue = {
    ...baseVenue,
    id: 'expired-plus-fresh',
    inKind: { available: true, bonusPercentage: 25, verifiedAt: freshAsOf, expiresAt: '2026-05-01T00:00:00Z' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true, verifiedAt: freshAsOf },
  };
  // Stale / hidden venue (> 90 days old)
  const staleVenue: Venue = {
    ...baseVenue,
    id: 'stale-venue',
    inKind: { available: true, bonusPercentage: 20, verifiedAt: '2025-01-01' },
  };
  // Unverified Bilt proxy offer (verified: false) fails closed by default and scores when includeUnverifiedBilt is true
  const unverifiedBiltVenue: Venue = {
    ...baseVenue,
    id: 'unverified-bilt',
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false, verifiedAt: freshAsOf },
  };
  // Weak inKind-only venue (5% F&B bonus < 8% Amex Gold dining rate): calculateRankedStacks only
  // emits Direct Card when candidates.length === 0, so both ranked[0] and calculateScopedRewardScore
  // evaluate to inKind at 5.7% (5 * fbShare + 8 * taxAndTipShare) under filter 'all' and 'inKind'.
  const weakInKindVenue: Venue = {
    ...baseVenue,
    id: 'weak-inkind-only',
    inKind: { available: true, bonusPercentage: 5, verifiedAt: freshAsOf },
  };
  assert.equal(calculateScopedRewardScore(expiredOnlyVenue, cards, false, 'all', { asOf: freshAsOf, now: fixedNow }), 0);
  assert.equal(calculateScopedRewardScore(staleVenue, cards, false, 'inKind', { asOf: freshAsOf, now: fixedNow }), 0);
  assert.equal(calculateScopedRewardScore(expiredPlusFreshVenue, cards, false, 'inKind', { asOf: freshAsOf, now: fixedNow }), 13.4);
  assert.equal(calculateScopedRewardScore(unverifiedBiltVenue, cards, false, 'Bilt', { asOf: freshAsOf, now: fixedNow }), 8);
  assert.equal(
    calculateScopedRewardScore(unverifiedBiltVenue, cards, false, 'Bilt', { asOf: freshAsOf, now: fixedNow, includeUnverifiedBilt: true }),
    13.4
  );
  const weakInKindRanked = calculateRankedStacks(weakInKindVenue, cards, false, { asOf: freshAsOf, now: fixedNow });
  assert.equal(weakInKindRanked[0].primaryPlatform, 'inKind');
  assert.equal(weakInKindRanked[0].rawPercentValue, 5.7);
  assert.equal(calculateScopedRewardScore(weakInKindVenue, cards, false, 'all', { asOf: freshAsOf, now: fixedNow }), 5.7);
  assert.equal(calculateScopedRewardScore(weakInKindVenue, cards, false, 'inKind', { asOf: freshAsOf, now: fixedNow }), 5.7);

  // Verify exact parity with selectScopedStack(calculateRankedStacks(...), filter).stack.rawPercentValue
  const edgeVenues = [
    baseVenue,
    multiVenue,
    resyOnlyVenue,
    expiredOnlyVenue,
    expiredPlusFreshVenue,
    staleVenue,
    unverifiedBiltVenue,
    weakInKindVenue,
  ];
  const wallets: CardProfile[][] = [cards, noAmexCards, disabledCards, []];
  for (const venue of edgeVenues) {
    for (const walletCards of wallets) {
      for (const isRentDay of [false, true]) {
        const walletContext = prepareWalletContext(walletCards, isRentDay);
        for (const includeUnverifiedBilt of [false, true]) {
          for (const tipPercent of [0, 20]) {
            const opts = { asOf: freshAsOf, now: fixedNow, walletContext, includeUnverifiedBilt, tipPercent };
            const ranked = calculateRankedStacks(venue, walletCards, isRentDay, opts);
            for (const filter of platformFilters) {
              const expected = selectScopedStack(ranked, filter).stack.rawPercentValue;
              const actual = calculateScopedRewardScore(venue, walletCards, isRentDay, filter, opts);
              assert.equal(
                actual,
                expected,
                `mismatch for venue=${venue.id} rentDay=${isRentDay} unverifiedBilt=${includeUnverifiedBilt} tip=${tipPercent} filter=${filter}`
              );
            }
          }
        }
      }
    }
  }
});

test('calculateScopedRewardScore has zero score or sort-order mismatches across full catalog and all platform filters', () => {
  const platformFilters = ['all', 'inKind', 'Seated', 'Bilt', 'Blackbird', 'Resy Rewards'] as const;
  const fixedNow = new Date();
  const fullWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];

  for (const isRentDay of [false, true]) {
    const walletContext = prepareWalletContext(fullWallet, isRentDay);
    for (const includeUnverifiedBilt of [false, true]) {
      const opts = { now: fixedNow, walletContext, includeUnverifiedBilt };
      const rankedByVenue = VENUES.map((venue) => ({
        venue,
        ranked: calculateRankedStacks(venue, fullWallet, isRentDay, opts),
      }));

      for (const filter of platformFilters) {
        let mismatches = 0;
        const eagerList = rankedByVenue.map(({ venue, ranked }) => ({
          id: venue.id,
          score: selectScopedStack(ranked, filter).stack.rawPercentValue,
        }));
        const scopedList = VENUES.map((venue) => ({
          id: venue.id,
          score: calculateScopedRewardScore(venue, fullWallet, isRentDay, filter, opts),
        }));

        for (let i = 0; i < VENUES.length; i++) {
          if (eagerList[i].score !== scopedList[i].score) {
            mismatches += 1;
          }
        }
        assert.equal(
          mismatches,
          0,
          `expected 0 score mismatches for rentDay=${isRentDay} unverifiedBilt=${includeUnverifiedBilt} filter=${filter}, got ${mismatches}`
        );

        eagerList.sort((a, b) => b.score - a.score);
        scopedList.sort((a, b) => b.score - a.score);
        for (let i = 0; i < VENUES.length; i++) {
          assert.equal(
            scopedList[i].id,
            eagerList[i].id,
            `sort-order mismatch at index ${i} for rentDay=${isRentDay} unverifiedBilt=${includeUnverifiedBilt} filter=${filter}`
          );
        }
      }
    }
  }
});

test('pins Cash Back to 1.0 cpp across getPointCpp, pickBestDiningCard, and stack calculations', () => {
  const robinhood: CardProfile = {
    id: 'robinhood',
    name: 'Robinhood Gold Card',
    diningMultiplier: 3,
    pointType: 'Cash Back',
    enabled: true,
  };
  const amexGold: CardProfile = {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  };
  const biltVenue: Venue = {
    ...baseVenue,
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };

  for (const bogusCashBackCpp of [3.0, 0.5, 5.0]) {
    const customValuations = {
      ...DEFAULT_POINT_VALUATIONS,
      'Cash Back': bogusCashBackCpp,
    };

    assert.equal(getPointCpp('Cash Back', customValuations), 1.0);
    assert.equal(pickBestDiningCard([robinhood], false, customValuations)?.pct, 3.0);

    // Direct card stack with Cash Back only stays at 3.0%
    const directStack = calculateBestStack(baseVenue, [robinhood], false, customValuations);
    assert.equal(directStack.primaryPlatform, 'Direct Card');
    assert.equal(directStack.recommendedCard, 'Robinhood Gold Card');
    assert.equal(directStack.rawPercentValue, 3.0);

    // Bilt 5x (9%) + 3% Cash Back = 12%, never inflated to 18%
    const biltCashBackStack = calculateBestStack(biltVenue, [robinhood], false, customValuations);
    assert.equal(biltCashBackStack.primaryPlatform, 'Bilt');
    assert.equal(biltCashBackStack.headline, '5x Bilt + 3% Cash Back');
    assert.equal(biltCashBackStack.rawPercentValue, 12.0);
    assert.equal(biltCashBackStack.effectiveValue, '~12% back');

    // Amex Gold (4x * 2.0¢ = 8.0%) still beats 3% Cash Back (3.0%) even when Cash Back is passed as 3.0¢
    const multiCardStack = calculateBestStack(biltVenue, [robinhood, amexGold], false, customValuations);
    assert.equal(multiCardStack.recommendedCard, 'American Express Gold');
    assert.equal(multiCardStack.rawPercentValue, 17.0); // 9% Bilt + 8% Amex Gold
  }

  // Disabled Cash Back card is skipped completely
  const disabledRobinhood: CardProfile = { ...robinhood, enabled: false };
  const disabledDirect = calculateBestStack(baseVenue, [disabledRobinhood], false, {
    ...DEFAULT_POINT_VALUATIONS,
    'Cash Back': 3.0,
  });
  assert.equal(disabledDirect.recommendedCard, 'None');
  assert.equal(disabledDirect.rawPercentValue, 0);

  const disabledBilt = calculateBestStack(biltVenue, [disabledRobinhood], false, {
    ...DEFAULT_POINT_VALUATIONS,
    'Cash Back': 3.0,
  });
  assert.equal(disabledBilt.primaryPlatform, 'Bilt');
  assert.equal(disabledBilt.recommendedCard, 'None');
  assert.equal(disabledBilt.rawPercentValue, 9.0);
});

test('Blackbird check-in stacks onto inKind for Employees Only, Superiority Burger, David Burke Tavern, and Sotto La Luna', () => {
  const byId = new Map(VENUES.map((v) => [v.id, v]));

  // Employees Only: inKind 20% F&B (15.5%) + Amex Gold on tax+tip (1.8%) + Blackbird 1.9% (250 $FLY) = 19.2%
  const employeesOnly = byId.get('employees-only');
  assert.ok(employeesOnly, 'Expected Employees Only in catalog');
  const eoBest = calculateBestStack(employeesOnly, USER_CARDS, false);
  assert.equal(eoBest.primaryPlatform, 'inKind');
  assert.equal(eoBest.rawPercentValue, 19.2);
  assert.equal(eoBest.effectiveValue, '~19.2% back');
  assert.match(eoBest.directive, /; tap Blackbird puck at arrival$/);
  assert.ok(eoBest.details.some((d) => d.includes('+250 $FLY') && d.includes('~+1.9%')));

  // Superiority Burger: inKind 20% F&B (15.5%) + Amex Gold on tax+tip (1.8%) + Blackbird 1.2% (150 $FLY) = 18.5%
  const superiorityBurger = byId.get('superiority-burger');
  assert.ok(superiorityBurger, 'Expected Superiority Burger in catalog');
  const sbBest = calculateBestStack(superiorityBurger, USER_CARDS, false);
  assert.equal(sbBest.primaryPlatform, 'inKind');
  assert.equal(sbBest.rawPercentValue, 18.5);
  assert.equal(sbBest.effectiveValue, '~18.5% back');
  assert.match(sbBest.directive, /; tap Blackbird puck at arrival$/);
  assert.ok(sbBest.details.some((d) => d.includes('+150 $FLY') && d.includes('~+1.2%')));

  // David Burke Tavern: inKind 20% F&B (15.5%) + Amex Gold on tax+tip (1.8%) + Blackbird 1.6% (200 $FLY) = 18.9%
  const davidBurke = byId.get('david-burke-tavern');
  assert.ok(davidBurke, 'Expected David Burke Tavern in catalog');
  const dbtRanked = calculateRankedStacks(davidBurke, USER_CARDS, false);
  const dbtInKind = dbtRanked.find((r) => r.primaryPlatform === 'inKind');
  assert.ok(dbtInKind, 'Expected inKind candidate for David Burke Tavern');
  assert.equal(dbtInKind.rawPercentValue, 18.9);
  assert.equal(dbtInKind.effectiveValue, '~18.9% back');
  assert.match(dbtInKind.directive, /; tap Blackbird puck at arrival$/);
  assert.ok(dbtInKind.details.some((d) => d.includes('+200 $FLY') && d.includes('~+1.6%')));

  // Sotto La Luna: inKind 20% F&B (15.5%) + Amex Gold on tax+tip (1.8%) + Blackbird 1.6% (200 $FLY) = 18.9%
  const sottoLaLuna = byId.get('sotto-la-luna');
  assert.ok(sottoLaLuna, 'Expected Sotto La Luna in catalog');
  const sllRanked = calculateRankedStacks(sottoLaLuna, USER_CARDS, false);
  const sllInKind = sllRanked.find((r) => r.primaryPlatform === 'inKind');
  assert.ok(sllInKind, 'Expected inKind candidate for Sotto La Luna');
  assert.equal(sllInKind.rawPercentValue, 18.9);
  assert.equal(sllInKind.effectiveValue, '~18.9% back');
  assert.match(sllInKind.directive, /; tap Blackbird puck at arrival$/);
  assert.ok(sllInKind.details.some((d) => d.includes('+200 $FLY') && d.includes('~+1.6%')));

  // Empty wallet: inKind 20% F&B (15.5%) + Blackbird 1.6% (200 $FLY) = 17.1% with no leaked card names
  const emptyWallet: CardProfile[] = [];
  const leakedCard = /Amex|American Express|Bilt Card|Bilt Mastercard|Chase|Sapphire|Robinhood/i;
  const emptyBest = calculateBestStack(sottoLaLuna, emptyWallet, false);
  assert.equal(emptyBest.primaryPlatform, 'inKind');
  assert.equal(emptyBest.rawPercentValue, 17.1);
  assert.equal(emptyBest.effectiveValue, '~17.1% back');
  assert.equal(emptyBest.directive, 'Pay in-app with inKind credit (20% F&B bonus); tap Blackbird puck at arrival');
  assert.ok(emptyBest.details.some((d) => d.includes('+200 $FLY') && d.includes('~+1.6%')));
  assert.doesNotMatch([emptyBest.recommendedCard, emptyBest.directive, ...emptyBest.details].join(' '), leakedCard);
});

test('inKind omits Blackbird when absent, unavailable, zero-earn, or hidden by staleness', () => {
  const inKindOnlyVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
  };
  const inKindOnly = calculateBestStack(inKindOnlyVenue, USER_CARDS, false);
  assert.equal(inKindOnly.primaryPlatform, 'inKind');
  assert.equal(inKindOnly.rawPercentValue, 17.3);
  assert.doesNotMatch(inKindOnly.directive, /Blackbird/i);
  assert.equal(inKindOnly.details.some((d) => /Blackbird|\$FLY/i.test(d)), false);

  const unavailableBb: Venue = {
    ...inKindOnlyVenue,
    blackbird: { available: false, flyEarn: 200 },
  };
  const unavailableRes = calculateBestStack(unavailableBb, USER_CARDS, false);
  assert.equal(unavailableRes.rawPercentValue, 17.3);
  assert.doesNotMatch(unavailableRes.directive, /Blackbird/i);

  const zeroFlyBb: Venue = {
    ...inKindOnlyVenue,
    blackbird: { available: true, flyEarn: 0 },
  };
  const zeroFlyRes = calculateBestStack(zeroFlyBb, USER_CARDS, false);
  assert.equal(zeroFlyRes.rawPercentValue, 17.3);
  assert.doesNotMatch(zeroFlyRes.directive, /Blackbird/i);

  const now = new Date('2026-12-06T12:00:00Z');
  const staleBb: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-12-01' },
    blackbird: { available: true, flyEarn: 200, verifiedAt: '2026-10-01' }, // >45 days -> hidden
  };
  const staleRanked = calculateRankedStacks(staleBb, USER_CARDS, false, { asOf: '2026-12-06', now });
  const staleInKind = staleRanked.find((r) => r.primaryPlatform === 'inKind');
  assert.ok(staleInKind);
  assert.equal(staleInKind.rawPercentValue, 17.3);
  assert.doesNotMatch(staleInKind.directive, /Blackbird/i);
  assert.equal(staleInKind.details.some((d) => /Blackbird|\$FLY/i.test(d)), false);
});

test('createVenueSearchIndex defers indexing until lookup and matches eager catalog search results', () => {
  const index = createVenueSearchIndex();
  assert.equal(index.size(), 0);

  const searchWithLazyIndex = (query: string) => {
    const tokens = tokenizeSearchQuery(query);
    if (tokens.length === 0) return VENUES;
    return VENUES.filter((v) => matchesSearchTokens(index.get(v), tokens));
  };

  // Browse-only empty query does not populate the search index
  assert.equal(searchWithLazyIndex('').length, VENUES.length);
  assert.equal(searchWithLazyIndex('   ').length, VENUES.length);
  assert.equal(index.size(), 0);

  // First non-empty query populates index and preserves diacritic, aliased, and boundary semantics
  const rezdoraMatches = searchWithLazyIndex('rezdora');
  assert.equal(index.size(), VENUES.length);
  assert.ok(rezdoraMatches.some((v) => v.name === 'Rezdôra'));
  assert.ok(searchWithLazyIndex('olio e piu').some((v) => v.name === 'OLIO E PIÙ'));
  assert.ok(searchWithLazyIndex('spygold hudson yards').some((v) => v.id === 'spygold'));
});

test('Bilt and Resy Rewards preserve one-decimal precision across 3x/6x/8x multipliers, stacks, Rent Day, and disabled fallbacks', () => {
  const byName = new Map(VENUES.map((v) => [v.name, v]));
  const biltOnlyWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const emptyWallet: CardProfile[] = USER_CARDS.map((c) => ({ ...c, enabled: false }));
  const noAmexNoBilt: CardProfile[] = USER_CARDS.map((c) =>
    c.id === 'amex-gold' || c.id === 'bilt' ? { ...c, enabled: false } : c
  );

  // 1. 3x (5.4%), 6x (10.8%), and 8x (14.4%) Bilt Dining rates with empty wallet and default wallet
  for (const [mult, expectedBonusPct] of [[3, 5.4], [6, 10.8], [8, 14.4]] as const) {
    const venue: Venue = {
      ...baseVenue,
      bilt: { available: true, baseMultiplier: mult, isNeighborhoodPartner: true, verified: true },
    };
    const [noCard] = calculateRankedStacks(venue, emptyWallet, false);
    assert.equal(noCard.primaryPlatform, 'Bilt');
    assert.equal(noCard.rawPercentValue, expectedBonusPct);
    assert.equal(noCard.effectiveValue, `+${mult}x Bilt (~${expectedBonusPct}%)`);
    assert.equal(noCard.breakdown[0].percentValue, expectedBonusPct);

    const [withDefault] = calculateRankedStacks(venue, USER_CARDS, false);
    const expectedDefault = Math.round((expectedBonusPct + 8) * 10) / 10;
    assert.equal(withDefault.rawPercentValue, expectedDefault);
    assert.equal(withDefault.effectiveValue, `~${expectedDefault}% back`);
  }

  // 2. Scarpetta and The Deep End: normalized Seated + one-decimal Bilt on normal days and Rent Day
  const scarpettaVenue = byName.get('Scarpetta')!;
  assert.ok(scarpettaVenue, 'Expected Scarpetta in catalog');
  const scarpettaNormal = calculateRankedStacks(scarpettaVenue, USER_CARDS, false, undefined, { includeUnverifiedBilt: true });
  assert.equal(scarpettaNormal[0].primaryPlatform, 'Seated');
  assert.equal(scarpettaNormal[0].rawPercentValue, 27.1); // 4.7% Seated F&B + 8% Amex + 14.4% Bilt
  assert.equal(scarpettaNormal[0].effectiveValue, '~27.1% back');
  assert.equal(scarpettaNormal[1].primaryPlatform, 'Bilt');
  assert.equal(scarpettaNormal[1].rawPercentValue, 22.4);

  const scarpettaRentDay = calculateRankedStacks(scarpettaVenue, USER_CARDS, true, undefined, { includeUnverifiedBilt: true });
  assert.equal(scarpettaRentDay[0].primaryPlatform, 'Seated');
  assert.equal(scarpettaRentDay[0].rawPercentValue, 29.9); // 4.7% Seated F&B + 10.8% Bilt card + 14.4% Bilt Dining
  assert.equal(scarpettaRentDay[0].effectiveValue, '~29.9% back');
  assert.equal(scarpettaRentDay[1].primaryPlatform, 'Bilt');
  assert.equal(scarpettaRentDay[1].rawPercentValue, 25.2);

  const deepEndVenue = byName.get('The Deep End')!;
  assert.ok(deepEndVenue, 'Expected The Deep End in catalog');
  const deepEndNormal = calculateRankedStacks(deepEndVenue, USER_CARDS, false, undefined, { includeUnverifiedBilt: true });
  assert.equal(deepEndNormal[0].primaryPlatform, 'Seated');
  assert.equal(deepEndNormal[0].rawPercentValue, 25); // 11.6% Seated F&B + 8% Amex + 5.4% Bilt
  assert.equal(deepEndNormal[0].effectiveValue, '~25% back');
  assert.equal(deepEndNormal[1].primaryPlatform, 'inKind');
  assert.equal(deepEndNormal[1].rawPercentValue, 17.3);

  const deepEndRentDay = calculateRankedStacks(deepEndVenue, USER_CARDS, true, undefined, { includeUnverifiedBilt: true });
  assert.equal(deepEndRentDay[0].primaryPlatform, 'Seated');
  assert.equal(deepEndRentDay[0].rawPercentValue, 27.8); // 11.6% Seated F&B + 10.8% Bilt card + 5.4% Bilt Dining
  assert.equal(deepEndRentDay[0].effectiveValue, '~27.8% back');
  assert.equal(deepEndRentDay[1].primaryPlatform, 'inKind');
  assert.equal(deepEndRentDay[1].rawPercentValue, 17.9);

  // 3. Charlie Bird (3x Bilt) and Scarpetta (8x Bilt) exact Nx (~Y%) labels on Bilt-only normal day and default Rent Day
  const charlieBird = byName.get('Charlie Bird')!;
  assert.ok(charlieBird, 'Expected Charlie Bird in catalog');
  const cbBiltOnly = calculateBestStack(charlieBird, biltOnlyWallet, false, { includeUnverifiedBilt: true });
  assert.equal(cbBiltOnly.primaryPlatform, 'Bilt');
  assert.equal(cbBiltOnly.rawPercentValue, 10.8);
  assert.equal(cbBiltOnly.effectiveValue, '6x (~10.8%)');

  const cbRentDay = calculateBestStack(charlieBird, USER_CARDS, true, { includeUnverifiedBilt: true });
  assert.equal(cbRentDay.primaryPlatform, 'Bilt');
  assert.equal(cbRentDay.rawPercentValue, 16.2);
  assert.equal(cbRentDay.effectiveValue, '9x (~16.2%)');

  const scarpetta = byName.get('Scarpetta')!;
  const scarpettaBiltOnly = calculateRankedStacks(scarpetta, biltOnlyWallet, false, undefined, { includeUnverifiedBilt: true }).find((s) => s.primaryPlatform === 'Bilt')!;
  assert.equal(scarpettaBiltOnly.rawPercentValue, 19.8);
  assert.equal(scarpettaBiltOnly.effectiveValue, '11x (~19.8%)');

  const scarpettaRentDayBilt = calculateRankedStacks(scarpetta, USER_CARDS, true, undefined, { includeUnverifiedBilt: true }).find((s) => s.primaryPlatform === 'Bilt')!;
  assert.equal(scarpettaRentDayBilt.rawPercentValue, 25.2);
  assert.equal(scarpettaRentDayBilt.effectiveValue, '14x (~25.2%)');

  // Bilt-only 8x venue via calculateBestStack matches 11x (~19.8%) and 14x (~25.2%)
  const bilt8xOnly: Venue = { ...baseVenue, bilt: { available: true, baseMultiplier: 8, isNeighborhoodPartner: true, verified: true } };
  assert.equal(calculateBestStack(bilt8xOnly, biltOnlyWallet, false).effectiveValue, '11x (~19.8%)');
  assert.equal(calculateBestStack(bilt8xOnly, USER_CARDS, true).effectiveValue, '14x (~25.2%)');

  // 4. Resy Rewards + Bilt (6.2% Resy F&B + 8% Amex + 5.4% Bilt = 19.6%) and fractional point valuation (1.75 cpp)
  const resyBiltVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const resyBilt = calculateBestStack(resyBiltVenue, USER_CARDS, false);
  assert.equal(resyBilt.primaryPlatform, 'Resy Rewards');
  assert.equal(resyBilt.rawPercentValue, 19.6);
  assert.equal(resyBilt.effectiveValue, '8x MR (~19.6%)');

  const fractionalValuations = { ...DEFAULT_POINT_VALUATIONS, 'Amex MR': 1.75, 'Bilt Points': 1.75 };
  const resyFractionalVenue: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 3 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const resyFractional = calculateBestStack(resyFractionalVenue, USER_CARDS, false, fractionalValuations);
  // 3 * 1.75 / 1.28875 = 4.07%; 4 * 1.75 = 7%; 3 * 1.75 = 5.25 -> 5.3%; total = 16.4%
  assert.equal(resyFractional.primaryPlatform, 'Resy Rewards');
  assert.equal(resyFractional.rawPercentValue, 16.4);
  assert.equal(resyFractional.effectiveValue, '7x MR (~16.4%)');

  // 5. Blackbird + Bilt (8% Amex + 1.6% Blackbird + 5.4% Bilt = 15%; Bilt wins tie-break, both report 15%)
  const bbBiltVenue: Venue = {
    ...baseVenue,
    blackbird: { available: true, flyEarn: 200 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const bbBiltRanked = calculateRankedStacks(bbBiltVenue, USER_CARDS, false);
  const bbBilt = bbBiltRanked[0];
  assert.equal(bbBilt.primaryPlatform, 'Bilt');
  assert.equal(bbBilt.rawPercentValue, 15);
  assert.equal(bbBilt.effectiveValue, '~15% back');
  const bbBiltBlackbird = bbBiltRanked.find((r) => r.primaryPlatform === 'Blackbird');
  assert.ok(bbBiltBlackbird);
  assert.equal(bbBiltBlackbird.rawPercentValue, 15);
  assert.equal(bbBiltBlackbird.effectiveValue, '200 $FLY (~15%)');

  // 6. Disabled-card and platform-disabled fallback branches
  const disabledCardResyBilt = calculateBestStack(resyBiltVenue, noAmexNoBilt, false);
  assert.equal(disabledCardResyBilt.primaryPlatform, 'Bilt');
  assert.equal(disabledCardResyBilt.rawPercentValue, 11.4); // 6% CSR + 5.4% Bilt
  assert.equal(disabledCardResyBilt.effectiveValue, '~11.4% back');

  const platformDisabledBilt: Venue = {
    ...baseVenue,
    resyRewards: { available: true, bonusMultiplier: 4 },
    bilt: { available: false, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const noBiltResy = calculateBestStack(platformDisabledBilt, USER_CARDS, false);
  assert.equal(noBiltResy.primaryPlatform, 'Resy Rewards');
  assert.equal(noBiltResy.rawPercentValue, 14.2); // 6.2% Resy F&B + 8% Amex without disabled Bilt

  const platformDisabledResy: Venue = {
    ...baseVenue,
    resyRewards: { available: false, bonusMultiplier: 4 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };
  const noResyBilt = calculateBestStack(platformDisabledResy, USER_CARDS, false);
  assert.equal(noResyBilt.primaryPlatform, 'Bilt');
  assert.equal(noResyBilt.rawPercentValue, 13.4); // 8% Amex + 5.4% Bilt

  // 7. Catalog-wide consistency: zero Bilt stacks have contradictory Nx (~Y%) labels on Rent Day or Bilt-only wallet
  const biltVenues = VENUES.filter((v) => v.bilt?.available);
  for (const venue of biltVenues) {
    for (const [wallet, isRentDay] of [[biltOnlyWallet, false], [USER_CARDS, true]] as const) {
      const biltStack = calculateRankedStacks(venue, wallet, isRentDay, undefined, { includeUnverifiedBilt: true }).find((s) => s.primaryPlatform === 'Bilt');
      if (!biltStack) continue;
      const match = biltStack.effectiveValue.match(/^~?(\d+)x \(~([\d.]+)%\)$/);
      assert.ok(match, `Unexpected Bilt effectiveValue format for ${venue.id}: ${biltStack.effectiveValue}`);
      const pts = Number(match[1]);
      const displayedPct = Number(match[2]);
      const blackbirdLayerPct = biltStack.breakdown.find((l) => l.label === 'Blackbird')?.percentValue ?? 0;
      const expectedPct = Math.round((pts * 1.8 + blackbirdLayerPct) * 10) / 10;
      assert.equal(
        displayedPct,
        expectedPct,
        `Contradictory Bilt label for ${venue.id} (rentDay=${isRentDay}): ${biltStack.effectiveValue} vs expected ${expectedPct}%`
      );
    }
  }
});

test('catalog integrity: curated Bilt records carry verified=true & source=curated, non-curated fail closed, and zero stacks contradict breakdown', () => {
  const rawVenues = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'src/data/venues.json'), 'utf8')
  ) as Venue[];

  let curatedCount = 0;
  let unverifiedCount = 0;
  for (const v of rawVenues) {
    if (!v.bilt?.available) continue;
    if (isVerifiedBilt(v.bilt)) {
      assert.equal(v.bilt.verified, true, `Verified venue ${v.id} should have verified=true`);
      assert.equal(v.bilt.source, 'curated', `Verified venue ${v.id} should have source=curated`);
      curatedCount++;
    } else {
      assert.notEqual(v.bilt.verified, true, `Unverified venue ${v.id} must not have verified=true`);
      unverifiedCount++;
    }
  }
  assert.equal(curatedCount, 44, 'Expected exactly 44 curated verified Bilt venues');
  assert.ok(unverifiedCount > 1700, `Expected >1700 unverified proxy Bilt venues, got ${unverifiedCount}`);

  // Verify zero contradictions between Bilt breakdown layer and stack copy / next actions across full deduped catalog
  const sharedNow = new Date('2026-12-24T17:00:00Z');
  const walletCtx = prepareWalletContext(USER_CARDS, false);
  for (const v of VENUES) {
    if (!v.bilt?.available) continue;
    const isVerified = isVerifiedBilt(v.bilt);
    const ranked = calculateRankedStacks(v, USER_CARDS, false, {
      now: sharedNow,
      walletContext: walletCtx,
      includeUnverifiedBilt: true,
    });
    for (const stack of ranked) {
      const biltLayer = stack.breakdown?.find((l) => l.label === 'Bilt' || l.label === 'Bilt Dining');
      if (!biltLayer) continue;
      const layerIsProxy = biltLayer.formula.startsWith('~');
      assert.equal(layerIsProxy, !isVerified, `${v.id} (${stack.primaryPlatform}) breakdown layer proxy mismatch`);
      assert.equal(
        /confirm Bilt in app/i.test(stack.directive),
        layerIsProxy,
        `${v.id} (${stack.primaryPlatform}) directive contradicts breakdown: ${stack.directive}`
      );
      assert.equal(
        stack.details.some((d) => /unverified proxy listing/i.test(d)),
        layerIsProxy,
        `${v.id} (${stack.primaryPlatform}) details contradict breakdown`
      );
      if (stack.primaryPlatform === 'Bilt') {
        assert.equal(
          stack.headline.includes('~'),
          layerIsProxy,
          `${v.id} Bilt headline contradicts breakdown: ${stack.headline}`
        );
      }
    }

    const biltAction = venueNextActions(v, 'https://maps.example.com', USER_CARDS, false, {
      now: sharedNow,
      includeUnverifiedBilt: true,
    }).find((a) => a.program === 'Bilt');
    assert.ok(biltAction, `Expected Bilt next action for ${v.id}`);
    assert.equal(
      /Confirm enrollment in the Bilt app/i.test(biltAction.action),
      !isVerified,
      `${v.id} next action contradicts verified=${String(v.bilt.verified)}`
    );
  }
});

test('isVerifiedBilt fails closed unless available === true and verified === true', () => {
  assert.equal(isVerifiedBilt(undefined), false);
  assert.equal(isVerifiedBilt({ available: false, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true }), false);
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false }), false);
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true }), false);
  assert.equal(isVerifiedBilt({ available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true }), true);
});

test('calculateRankedStacks excludes unverified and missing-verified Bilt by default and opts in with unverified-proxy warning', () => {
  const wallet: CardProfile[] = [
    { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true }, // 4x * 2.0cpp = 8%
  ];

  const makeVenue = (verified: boolean | undefined): Venue => ({
    ...baseVenue,
    id: `bilt-fail-closed-${String(verified)}`,
    name: 'Fail Closed Bistro',
    seated: { available: true, rewardPercentage: 18, bookingRequired: false },
    inKind: { available: true, bonusPercentage: 20 },
    resyRewards: { available: true, bonusMultiplier: 4 }, // 4x * 2.0cpp = 8% + 8% card = 16%
    bilt: {
      available: true,
      baseMultiplier: 3, // 3x * 2.0cpp = 6%
      isNeighborhoodPartner: true,
      ...(verified === undefined ? {} : { verified }),
    },
  });

  // 1. verified: false — default (includeUnverifiedBilt: false)
  // Seated = 14% + 8% = 22% (Bilt excluded); inKind = 15.5% + 1.8% = 17.3%; Resy Rewards = 6.2% + 8% = 14.2% (Bilt excluded)
  const unverifiedVenue = makeVenue(false);
  const defaultUnverified = calculateRankedStacks(unverifiedVenue, wallet, false);
  assert.equal(defaultUnverified[0].primaryPlatform, 'Seated');
  assert.equal(defaultUnverified[0].rawPercentValue, 22);
  assert.equal(defaultUnverified.find((s) => s.primaryPlatform === 'inKind')?.rawPercentValue, 17.3);
  assert.equal(defaultUnverified.find((s) => s.primaryPlatform === 'Resy Rewards')?.rawPercentValue, 14.2);
  assert.equal(defaultUnverified.find((s) => s.primaryPlatform === 'Bilt'), undefined);
  assert.equal(
    defaultUnverified.some((s) => s.warnings?.some((w) => w.code === 'unverified-proxy')),
    false
  );

  // 2. verified: undefined — must behave identically to verified: false (fail closed)
  const missingVerifiedVenue = makeVenue(undefined);
  const defaultMissing = calculateRankedStacks(missingVerifiedVenue, wallet, false);
  assert.equal(defaultMissing[0].primaryPlatform, 'Seated');
  assert.equal(defaultMissing[0].rawPercentValue, 22);
  assert.equal(defaultMissing.find((s) => s.primaryPlatform === 'inKind')?.rawPercentValue, 17.3);
  assert.equal(defaultMissing.find((s) => s.primaryPlatform === 'Resy Rewards')?.rawPercentValue, 14.2);
  assert.equal(defaultMissing.find((s) => s.primaryPlatform === 'Bilt'), undefined);

  // 3. Opt-in (includeUnverifiedBilt: true) — Seated rises to 27% (14% + 5% Bilt at 1.8cpp + 8% Amex Gold) and beats inKind (17.3%)
  for (const venue of [unverifiedVenue, missingVerifiedVenue]) {
    const optedIn = calculateRankedStacks(venue, wallet, false, undefined, {
      includeUnverifiedBilt: true,
    });
    assert.equal(optedIn[0].primaryPlatform, 'Seated');
    assert.equal(optedIn[0].rawPercentValue, 27.4);
    assert.equal(
      optedIn[0].warnings?.some((w) => w.code === 'unverified-proxy'),
      true,
      'Winning Seated+Bilt stack should carry unverified-proxy warning'
    );

    const inKindStack = optedIn.find((s) => s.primaryPlatform === 'inKind');
    assert.equal(inKindStack?.rawPercentValue, 17.3);
    assert.equal(
      inKindStack?.warnings?.some((w) => w.code === 'unverified-proxy'),
      false,
      'inKind stack does not use Bilt and should not carry unverified-proxy warning'
    );

    const resyStack = optedIn.find((s) => s.primaryPlatform === 'Resy Rewards');
    assert.equal(resyStack?.rawPercentValue, 19.6);
    assert.equal(
      resyStack?.warnings?.some((w) => w.code === 'unverified-proxy'),
      true,
      'Runner-up Resy Rewards+Bilt stack should carry unverified-proxy warning'
    );

    const biltStack = optedIn.find((s) => s.primaryPlatform === 'Bilt');
    assert.equal(biltStack?.rawPercentValue, 13.4);
    assert.equal(
      biltStack?.warnings?.some((w) => w.code === 'unverified-proxy'),
      true,
      'Runner-up standalone Bilt stack should carry unverified-proxy warning'
    );
  }

  // 4. verified: true — included by default at 27.4% with NO unverified-proxy warning
  const verifiedVenue = makeVenue(true);
  const defaultVerified = calculateRankedStacks(verifiedVenue, wallet, false);
  assert.equal(defaultVerified[0].primaryPlatform, 'Seated');
  assert.equal(defaultVerified[0].rawPercentValue, 27.4);
  assert.equal(
    defaultVerified.some((s) => s.warnings?.some((w) => w.code === 'unverified-proxy')),
    false
  );
});

test('saveViewState and loadViewState persist includeUnverifiedBilt and fail closed on invalid types', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    saveViewState({
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      isRentDay: false,
      includeUnverifiedBilt: true,
    });
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).includeUnverifiedBilt, true);

    storage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({ includeUnverifiedBilt: 'yes' })
    );
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).includeUnverifiedBilt, false);
  });
});

test('catalog audit: curated Bilt venues are verified in venues.json, proxy rows fail closed, and generator backfill tags all Bilt rows', () => {
  const biltVenues = VENUES.filter((v) => v.bilt?.available);
  assert.ok(biltVenues.length > 0, 'Expected Bilt venues in catalog');

  const verifiedVenues = biltVenues.filter((v) => isVerifiedBilt(v.bilt));
  assert.ok(verifiedVenues.length > 0, 'Expected curated verified Bilt venues in catalog');
  for (const v of verifiedVenues) {
    assert.equal(v.bilt?.verified, true);
    assert.equal(v.bilt?.source, 'curated');
  }

  const unverifiedVenues = biltVenues.filter((v) => !isVerifiedBilt(v.bilt));
  assert.ok(unverifiedVenues.length > 0, 'Expected unverified proxy Bilt venues to fail closed');
  for (const v of unverifiedVenues) {
    assert.notEqual(v.bilt?.verified, true);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bilt-backfill-audit-'));
  const tmpOut = path.join(tmpDir, 'venues.json');
  try {
    execFileSync(process.execPath, ['scripts/generate_full_catalog.cjs'], {
      cwd: process.cwd(),
      env: { ...process.env, DINING_RAW_DIR: tmpDir, DINING_OUTPUT_PATH: tmpOut },
      stdio: 'pipe',
    });
    const rawVenues = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/venues.json'), 'utf8')) as Venue[];
    const rawBiltCount = rawVenues.filter((v) => v.bilt?.available).length;
    const backfilled = JSON.parse(fs.readFileSync(tmpOut, 'utf8')) as Venue[];
    const backfilledBilt = backfilled.filter((v) => v.bilt?.available);
    assert.equal(backfilledBilt.length, rawBiltCount);
    assert.equal(
      backfilledBilt.filter((v) => typeof v.bilt?.verified !== 'boolean').length,
      0,
      'Generator backfill must tag every Bilt venue with an explicit boolean verified flag'
    );
    assert.equal(
      backfilledBilt.filter((v) => typeof v.bilt?.source !== 'string' || v.bilt.source.trim().length === 0).length,
      0,
      'Generator backfill must tag every Bilt venue with a non-empty source'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('NYC total-bill normalization computes exact percentages on $100 F&B + 8.875% tax + 20% tip ($128.875 total)', () => {
  assert.equal(NYC_SALES_TAX_RATE, 0.08875);
  assert.equal(DEFAULT_TIP_PERCENT, 20);
  assert.equal(MIN_TIP_PERCENT, 0);
  assert.equal(MAX_TIP_PERCENT, 50);

  assert.equal(clampTipPercent(-5), 0);
  assert.equal(clampTipPercent(0), 0);
  assert.equal(clampTipPercent(18.5), 18.5);
  assert.equal(clampTipPercent(75), 50);
  assert.equal(clampTipPercent(Number.NaN), 20);

  const amexWallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];
  const biltAndAmexWallet: CardProfile[] = [
    ...amexWallet,
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const emptyWallet: CardProfile[] = [];

  // 1. inKind 20% with Amex Gold 4x -> 17.3% ($20.00 F&B + $2.31 tax & tip = $22.31 / $128.875)
  const inKindVenue: Venue = { ...baseVenue, inKind: { available: true, bonusPercentage: 20 } };
  const inKindAmex = calculateRankedStacks(inKindVenue, amexWallet, false)[0];
  assert.equal(inKindAmex.primaryPlatform, 'inKind');
  assert.equal(inKindAmex.rawPercentValue, 17.3);
  assert.deepEqual(inKindAmex.breakdown.map((l) => [l.label, l.percentValue]), [['inKind', 15.5], ['Amex Gold', 1.8]]);
  assert.match(inKindAmex.breakdown[1].formula, /on tax \+ 20% tip/);

  // 2. inKind 20% with zero enabled cards -> 15.5% ($20.00 / $128.875)
  const inKindEmpty = calculateRankedStacks(inKindVenue, emptyWallet, false)[0];
  assert.equal(inKindEmpty.primaryPlatform, 'inKind');
  assert.equal(inKindEmpty.rawPercentValue, 15.5);

  // 3. inKind 20% with Bilt 6x on Rent Day -> 17.9% ($20.00 + $3.1185 = $23.1185 / $128.875)
  const inKindRentDay = calculateRankedStacks(inKindVenue, biltAndAmexWallet, true)[0];
  assert.equal(inKindRentDay.primaryPlatform, 'inKind');
  assert.equal(inKindRentDay.rawPercentValue, 17.9);

  // 4. Seated 17% with Amex Gold 4x -> 21.2% ($17.00 + $10.31 = $27.31 / $128.875)
  const seated17Venue: Venue = { ...baseVenue, seated: { available: true, rewardPercentage: 17, bookingRequired: false } };
  const seatedAmex = calculateRankedStacks(seated17Venue, amexWallet, false)[0];
  assert.equal(seatedAmex.primaryPlatform, 'Seated');
  assert.equal(seatedAmex.rawPercentValue, 21.2);

  // 5. Seated 17% with zero enabled cards -> 13.2% ($17.00 / $128.875)
  const seatedEmpty = calculateRankedStacks(seated17Venue, emptyWallet, false)[0];
  assert.equal(seatedEmpty.primaryPlatform, 'Seated');
  assert.equal(seatedEmpty.rawPercentValue, 13.2);

  // 6. Resy Rewards +4x MR with Amex Gold 4x -> 14.2% ($8.00 + $10.31 = $18.31 / $128.875)
  const resy4xVenue: Venue = { ...baseVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
  const resyAmex = calculateRankedStacks(resy4xVenue, amexWallet, false)[0];
  assert.equal(resyAmex.primaryPlatform, 'Resy Rewards');
  assert.equal(resyAmex.rawPercentValue, 14.2);

  // 7. Standard day: inKind 20% (17.3% incl. tax & tip card earn) narrowly beats Bilt 5x + Amex Gold (17.0%), while Bilt 6x + Amex Gold (19.0%) beats inKind
  const inKindVsBiltVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
  };
  const standardOverlap = calculateRankedStacks(inKindVsBiltVenue, biltAndAmexWallet, false);
  assert.equal(standardOverlap[0].primaryPlatform, 'inKind');
  assert.equal(standardOverlap[0].rawPercentValue, 17.3);
  assert.equal(standardOverlap[1].primaryPlatform, 'Bilt');
  assert.equal(standardOverlap[1].rawPercentValue, 17.0);

  // 8. On Rent Day, Bilt 5x + Bilt Card 6x -> 19.8% ($25.52 / $128.875) beats inKind 20% (17.9%)
  const rentDayOverlap = calculateRankedStacks(inKindVsBiltVenue, biltAndAmexWallet, true);
  assert.equal(rentDayOverlap[0].primaryPlatform, 'Bilt');
  assert.equal(rentDayOverlap[0].rawPercentValue, 19.8);
  assert.equal(rentDayOverlap[1].primaryPlatform, 'inKind');
  assert.equal(rentDayOverlap[1].rawPercentValue, 17.9);

  // 9. Setting tipPercent: 0 still earns card rewards on NYC sales tax: $20.00 F&B + $0.71 tax = $20.71 / $108.875 -> 19.0%
  const zeroTipInKind = calculateRankedStacks(inKindVenue, amexWallet, false, { tipPercent: 0 })[0];
  assert.equal(zeroTipInKind.primaryPlatform, 'inKind');
  assert.equal(zeroTipInKind.rawPercentValue, 19);
  assert.deepEqual(zeroTipInKind.breakdown.map((l) => [l.label, l.percentValue]), [['inKind', 18.4], ['Amex Gold', 0.6]]);
  assert.match(zeroTipInKind.breakdown[1].formula, /on tax$/);

  // 10. Custom taxRate: 0 and tipPercent: 0 gives 20% with $0 card earn
  const noTaxNoTip = calculateRankedStacks(inKindVenue, amexWallet, false, { taxRate: 0, tipPercent: 0 })[0];
  assert.equal(noTaxNoTip.rawPercentValue, 20);
  assert.deepEqual(noTaxNoTip.breakdown.map((l) => [l.label, l.percentValue]), [['inKind', 20]]);
});

import { matchesPlatformFilter } from '../src/utils/emptyStateRecovery';

test('detectVenueConflicts and calculateRankedStacks omit inKind-vs-Bilt conflict on unverified Bilt unless opted in', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const baseOpts = { asOf: '2026-12-06', now };
  const unverifiedOverlap: Venue = {
    ...baseVenue,
    id: 'unverified-overlap',
    name: 'Unverified Overlap Spot',
    inKind: { available: true, bonusPercentage: 20 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
  };
  const missingVerifiedOverlap: Venue = {
    ...unverifiedOverlap,
    id: 'missing-verified-overlap',
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };

  for (const venue of [unverifiedOverlap, missingVerifiedOverlap]) {
    // Default (includeUnverifiedBilt off): zero inKind-vs-Bilt conflicts
    assert.deepEqual(detectVenueConflicts(venue, baseOpts), []);
    const defaultStacks = calculateRankedStacks(venue, cards, false, undefined, baseOpts);
    assert.equal(defaultStacks[0].primaryPlatform, 'inKind');
    assert.deepEqual(defaultStacks[0].conflicts, []);

    // Opt-in (includeUnverifiedBilt: true): inKind-vs-Bilt conflict restored
    const optedInOpts = { ...baseOpts, includeUnverifiedBilt: true };
    assert.deepEqual(
      detectVenueConflicts(venue, optedInOpts).map((c) => c.programs),
      [['inKind', 'Bilt']]
    );
    const optedInStacks = calculateRankedStacks(venue, cards, false, undefined, optedInOpts);
    assert.deepEqual(
      optedInStacks[0].conflicts?.map((c) => c.programs),
      [['inKind', 'Bilt']]
    );
  }
});

test('catalog audit: zero false inKind-vs-Bilt conflicts and 100% Bilt stack parity across default and opt-in modes', () => {
  const overlappingUnverified = VENUES.filter(
    (v) => v.inKind?.available && v.bilt?.available && !isVerifiedBilt(v.bilt)
  );
  assert.ok(overlappingUnverified.length > 0, 'Expected overlapping inKind + unverified Bilt venues');

  for (const venue of overlappingUnverified) {
    const defaultStacks = calculateRankedStacks(venue, cards, false);
    const hasDefaultBiltConflict = defaultStacks.some((s) =>
      (s.conflicts ?? []).some((c) => c.programs[0] === 'inKind' && c.programs[1] === 'Bilt')
    );
    assert.equal(
      hasDefaultBiltConflict,
      false,
      `Expected no inKind-vs-Bilt conflict in default mode for ${venue.name}`
    );
    assert.equal(
      detectVenueConflicts(venue).some((c) => c.programs[0] === 'inKind' && c.programs[1] === 'Bilt'),
      false,
      `Expected detectVenueConflicts to omit Bilt in default mode for ${venue.name}`
    );

    const optedInStacks = calculateRankedStacks(venue, cards, false, undefined, {
      includeUnverifiedBilt: true,
    });
    const hasOptInBiltConflict = optedInStacks.some((s) =>
      (s.conflicts ?? []).some((c) => c.programs[0] === 'inKind' && c.programs[1] === 'Bilt')
    );
    assert.equal(
      hasOptInBiltConflict,
      true,
      `Expected inKind-vs-Bilt conflict in opt-in mode for ${venue.name}`
    );
  }

  // Bilt platform filter parity: default returns only verified Bilt venues (all with Bilt stack); opt-in returns all Bilt venues
  const verifiedBiltCount = VENUES.filter((v) => isVerifiedBilt(v.bilt)).length;
  const totalBiltCount = VENUES.filter((v) => v.bilt?.available).length;

  const defaultBiltFiltered = VENUES.filter((v) => matchesPlatformFilter(v, 'Bilt', false));
  assert.equal(defaultBiltFiltered.length, verifiedBiltCount);
  for (const venue of defaultBiltFiltered) {
    const ranked = calculateRankedStacks(venue, cards, false);
    const { stack } = selectScopedStack(ranked, 'Bilt');
    assert.equal(
      stack.primaryPlatform,
      'Bilt',
      `Default Bilt-filtered venue ${venue.name} should have a Bilt stack without fallback`
    );
  }

  const optedInBiltFiltered = VENUES.filter((v) => matchesPlatformFilter(v, 'Bilt', true));
  assert.equal(optedInBiltFiltered.length, totalBiltCount);
  for (const venue of optedInBiltFiltered) {
    const ranked = calculateRankedStacks(venue, cards, false, undefined, {
      includeUnverifiedBilt: true,
    });
    const { stack } = selectScopedStack(ranked, 'Bilt');
    assert.equal(
      stack.primaryPlatform,
      'Bilt',
      `Opt-in Bilt-filtered venue ${venue.name} should have a Bilt stack without fallback`
    );
  }
});

test('bookingRequired Seated venues emit seated-booking-vs-third-party conflict without bookingUrl across catalog, empty wallet, walk-in, and inactive states', () => {
  const freshOpts = { asOf: CATALOG_AS_OF, now: new Date(`${CATALOG_AS_OF}T12:00:00Z`) };

  // 1. All 3 booking-required catalog venues lack bookingUrl yet must emit seated-booking-vs-third-party
  for (const venueId of ['quality-bistro', 'stk-midtown', 'delmonicos']) {
    const venue = VENUES.find((v) => v.id === venueId);
    assert.ok(venue, `Expected catalog venue ${venueId} to exist`);
    assert.equal(venue.bookingUrl, undefined, `${venue.name} has no third-party bookingUrl`);
    assert.equal(venue.seated?.bookingRequired, true, `${venue.name} requires Seated booking`);

    const conflicts = detectVenueConflicts(venue, freshOpts);
    assert.ok(
      conflicts.some((c) => c.code === 'seated-booking-vs-third-party'),
      `${venue.name} should emit seated-booking-vs-third-party conflict`
    );

    const stacks = calculateRankedStacks(venue, cards, false, freshOpts);
    const seatedStack = stacks.find((s) => s.primaryPlatform === 'Seated');
    assert.ok(seatedStack, `${venue.name} should include a Seated stack`);
    assert.ok(
      seatedStack.conflicts.some((c) => c.code === 'seated-booking-vs-third-party'),
      `${venue.name} Seated stack should carry seated-booking-vs-third-party conflict`
    );
  }

  // 2. Empty wallet bookingRequired venue emits conflict without bookingUrl; walk-in venue with bookingUrl emits none
  const bookingVenueNoUrl: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: true },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 50 },
  };
  const emptyWalletBooking = calculateBestStack(bookingVenueNoUrl, [], false, freshOpts);
  assert.equal(emptyWalletBooking.primaryPlatform, 'Seated');
  assert.ok(emptyWalletBooking.conflicts.some((c) => c.code === 'seated-booking-vs-third-party'));

  const walkInVenueWithUrl: Venue = {
    ...baseVenue,
    bookingUrl: 'https://resy.com/cities/ny/walk-in-test',
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
  };
  const emptyWalletWalkIn = calculateBestStack(walkInVenueWithUrl, [], false, freshOpts);
  assert.equal(emptyWalletWalkIn.primaryPlatform, 'Seated');
  assert.equal(emptyWalletWalkIn.directive, 'Activate in Seated monthly and pay with a linked card');
  assert.match(emptyWalletWalkIn.details[0], /activate restaurant monthly in Seated/i);
  assert.deepEqual(emptyWalletWalkIn.conflicts, []);
  assert.deepEqual(detectVenueConflicts(walkInVenueWithUrl, freshOpts), []);

  // 3. Inactive, expired, or stale/hidden Seated offers must not emit seated-booking-vs-third-party
  const unavailableSeated: Venue = {
    ...baseVenue,
    bookingUrl: 'https://resy.com/cities/ny/unavailable',
    seated: { available: false, rewardPercentage: 15, bookingRequired: true },
  };
  assert.deepEqual(detectVenueConflicts(unavailableSeated, freshOpts), []);

  const expiredSeated: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: true, expiresAt: '2026-11-01' },
  };
  assert.deepEqual(detectVenueConflicts(expiredSeated, { asOf: '2026-12-06', now: new Date('2026-12-12T12:00:00Z') }), []);

  const staleSeated: Venue = {
    ...baseVenue,
    seated: { available: true, rewardPercentage: 15, bookingRequired: true, verifiedAt: '2026-09-01' },
  };
  assert.deepEqual(detectVenueConflicts(staleSeated, { asOf: '2026-12-06', now: new Date('2026-12-12T12:00:00Z') }), []);
});

test('inKind recommendations omit Costco advice and disclose pre-tax F&B scope across active and empty wallets', () => {
  const inKindVenue: Venue = {
    ...baseVenue,
    id: 'inkind-copy-scope-test',
    inKind: { available: true, bonusPercentage: 20 },
  };

  const activeRec = calculateRankedStacks(inKindVenue, USER_CARDS, false)[0];
  const emptyWalletRec = calculateRankedStacks(inKindVenue, [], false)[0];
  const emptyZeroTaxTipRec = calculateRankedStacks(inKindVenue, [], false, DEFAULT_POINT_VALUATIONS, {
    taxRate: 0,
    tipPercent: 0,
  })[0];

  for (const rec of [activeRec, emptyWalletRec, emptyZeroTaxTipRec]) {
    const copy = [rec.directive, ...rec.details].join(' ');
    assert.doesNotMatch(copy, /Costco/i);
    assert.match(copy, /pre-tax food & beverage/i);
  }

  assert.equal(emptyWalletRec.recommendedCard, 'None');
  assert.match(emptyWalletRec.details[1], /Enable a card in My Card Wallet/i);
  assert.match(emptyWalletRec.details[1], /tax \+ 20% tip/i);
  assert.match(emptyZeroTaxTipRec.details[1], /Enable a card in My Card Wallet/i);
  assert.doesNotMatch(emptyZeroTaxTipRec.details[1], /0% tip/i);
});

test('inKindCreditDiscountPct clamps cleanly, normalizes onto pre-tax F&B, preserves breakdown sum, and updates rankings', () => {
  assert.equal(clampInKindDiscount(-5), 0);
  assert.equal(clampInKindDiscount(0), 0);
  assert.equal(clampInKindDiscount(10.25), 10.3);
  assert.equal(clampInKindDiscount(50), 35);
  assert.equal(clampInKindDiscount(Number.NaN), 0);
  assert.equal(clampInKindDiscount(Number.POSITIVE_INFINITY), 0);

  const inKindVenue: Venue = {
    ...baseVenue,
    id: 'inkind-discount-test',
    inKind: { available: true, bonusPercentage: 20 },
  };
  const amexOnly = walletWithOnly(['amex-gold']);

  const atDefault = calculateRankedStacks(inKindVenue, amexOnly, false)[0];
  assert.equal(atDefault.primaryPlatform, 'inKind');
  assert.equal(atDefault.headline, 'Save 20% upfront with inKind');
  assert.equal(atDefault.rawPercentValue, 17.3);
  assert.deepEqual(
    atDefault.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['inKind', 'program', 15.5], ['Amex Gold', 'card', 1.8]]
  );
  assert.doesNotMatch(atDefault.directive, /user credit discount/i);
  assert.ok(atDefault.details.every((d) => !/user-configured/i.test(d)));

  const atTenPct = calculateRankedStacks(inKindVenue, amexOnly, false, { inKindCreditDiscountPct: 10 })[0];
  assert.equal(atTenPct.primaryPlatform, 'inKind');
  assert.equal(atTenPct.headline, 'Save 30% upfront with inKind');
  assert.equal(atTenPct.rawPercentValue, 25.1);
  assert.deepEqual(
    atTenPct.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['inKind', 'program', 15.5], ['Credit discount', 'bonus', 7.8], ['Amex Gold', 'card', 1.8]]
  );
  assert.equal(formatStackEquation(atTenPct), '15.5% inKind + 7.8% Credit discount + 1.8% Amex Gold = ~25.1%');
  assert.match(atTenPct.directive, /\+ 10% user credit discount/i);
  assert.ok(atTenPct.details.some((d) => d.includes('+10%') && /user-configured/i.test(d) && d.includes('~+7.8%')));

  const atFractionalPct = calculateRankedStacks(inKindVenue, amexOnly, false, { inKindCreditDiscountPct: 12.5 })[0];
  assert.equal(atFractionalPct.headline, 'Save 32.5% upfront with inKind');

  const emptyWallet = USER_CARDS.map((c) => ({ ...c, enabled: false }));
  const emptyAtTenPct = calculateRankedStacks(inKindVenue, emptyWallet, false, { inKindCreditDiscountPct: 10 })[0];
  assert.equal(emptyAtTenPct.headline, 'Save 30% upfront with inKind');
  assert.equal(emptyAtTenPct.rawPercentValue, 23.3);
  assert.deepEqual(
    emptyAtTenPct.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['inKind', 'program', 15.5], ['Credit discount', 'bonus', 7.8]]
  );
  assert.doesNotMatch(
    [emptyAtTenPct.headline, emptyAtTenPct.directive, emptyAtTenPct.recommendedCard, ...emptyAtTenPct.details].join(' '),
    /Amex|American Express|Bilt|Chase|Sapphire|Robinhood|Capital One/i
  );

  const noTaxNoTip = calculateRankedStacks(inKindVenue, amexOnly, false, {
    taxRate: 0,
    tipPercent: 0,
    inKindCreditDiscountPct: 10,
  })[0];
  assert.equal(noTaxNoTip.headline, 'Save 30% upfront with inKind');
  assert.equal(noTaxNoTip.rawPercentValue, 30);
  assert.deepEqual(
    noTaxNoTip.breakdown.map((l) => [l.label, l.kind, l.percentValue]),
    [['inKind', 'program', 20], ['Credit discount', 'bonus', 10]]
  );

  const overlapVenue: Venue = {
    ...baseVenue,
    id: 'inkind-discount-flip-test',
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 20, bookingRequired: false },
  };
  const defaultRanked = calculateRankedStacks(overlapVenue, amexOnly, false);
  assert.equal(defaultRanked[0].primaryPlatform, 'Seated');
  assert.equal(defaultRanked[0].rawPercentValue, 23.5);
  const discountedRanked = calculateRankedStacks(overlapVenue, amexOnly, false, { inKindCreditDiscountPct: 10 });
  assert.equal(discountedRanked[0].primaryPlatform, 'inKind');
  assert.equal(discountedRanked[0].headline, 'Save 30% upfront with inKind');
  assert.equal(discountedRanked[0].rawPercentValue, 25.1);
});

test('inKind credit discount storage helpers persist, clamp, clear, and recover from errors', () => {
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  try {
    assert.equal(loadInKindCreditDiscount(), 0);
    saveInKindCreditDiscount(12.5);
    assert.equal(loadInKindCreditDiscount(), 12.5);
    saveInKindCreditDiscount(99);
    assert.equal(loadInKindCreditDiscount(), 35);
    store.set(INKIND_DISCOUNT_KEY, '{corrupt');
    assert.equal(loadInKindCreditDiscount(), 0);
    store.set(INKIND_DISCOUNT_KEY, '"not-a-number"');
    assert.equal(loadInKindCreditDiscount(), 0);
    saveInKindCreditDiscount(10);
    clearAppStorage();
    assert.equal(store.has(INKIND_DISCOUNT_KEY), false);
    assert.equal(loadInKindCreditDiscount(), 0);

    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    assert.equal(loadInKindCreditDiscount(), 0);
    assert.doesNotThrow(() => saveInKindCreditDiscount(15));
  } finally {
    (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('inKind stack gates Rent Day cap warning on showCardLayer and clarifies card-spend-only wording', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const inKindVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
  };

  // Zero tax and zero tip -> $0 card spend, so Rent Day cap warning is omitted
  const zeroCardSpend = calculateBestStack(inKindVenue, cards, true, {
    asOf: '2026-12-06',
    now,
    taxRate: 0,
    tipPercent: 0,
  });
  assert.equal(zeroCardSpend.primaryPlatform, 'inKind');
  assert.equal(zeroCardSpend.rawPercentValue, 20);
  assert.equal(zeroCardSpend.warnings.some((w) => w.code === 'rent-day-cap'), false);

  // Empty wallet -> no card layer, so Rent Day cap warning is omitted
  const emptyWalletRec = calculateBestStack(inKindVenue, [], true, {
    asOf: '2026-12-06',
    now,
  });
  assert.equal(emptyWalletRec.primaryPlatform, 'inKind');
  assert.equal(emptyWalletRec.warnings.some((w) => w.code === 'rent-day-cap'), false);

  // Default NYC tax + 20% tip -> Rent Day cap warning clarifies card spend on tax + 20% tip
  const defaultNyc = calculateBestStack(inKindVenue, cards, true, {
    asOf: '2026-12-06',
    now,
  });
  assert.equal(defaultNyc.primaryPlatform, 'inKind');
  const cap = defaultNyc.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(cap, 'expected rent-day-cap warning when card covers tax + tip');
  assert.equal(cap.label, '1,000 pt cap ($333 max)');
  assert.match(cap.detail, /\$333\.33 card spend on tax \+ 20% tip, not total bill/);
  assert.match(cap.detail, /Bonus earn drops after \$333\.33 in card spend/);
  assert.match(cap.detail, /Amex Gold wins above \$692\.31/);

  // Tax-only and tip-only card legs reflect exact leg wording
  const taxOnly = calculateBestStack(inKindVenue, cards, true, {
    asOf: '2026-12-06',
    now,
    tipPercent: 0,
  });
  const taxOnlyCap = taxOnly.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(taxOnlyCap);
  assert.match(taxOnlyCap.detail, /\$333\.33 card spend on tax, not total bill/);

  const tipOnly = calculateBestStack(inKindVenue, cards, true, {
    asOf: '2026-12-06',
    now,
    taxRate: 0,
    tipPercent: 20,
  });
  const tipOnlyCap = tipOnly.warnings.find((w) => w.code === 'rent-day-cap');
  assert.ok(tipOnlyCap);
  assert.match(tipOnlyCap.detail, /\$333\.33 card spend on 20% tip, not total bill/);
});

test('prepareWalletContext forwards explicit evaluation date into buildRentDayCapWarning when wall clock is post-sunset', (t) => {
  const prevTestContext = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-02-01T17:00:00Z') });
  try {
    const preSunset = new Date('2026-12-01T17:00:00Z');
    const wallet = prepareWalletContext(cards, true, undefined, preSunset);
    assert.equal(wallet.isRentDayWinner, true);
    assert.ok(wallet.rentDayCapWarning, 'expected Rent Day cap warning for pre-sunset evaluation date');
    assert.equal(wallet.rentDayCapWarning.label, '1,000 pt cap ($333 max)');
    assert.match(wallet.rentDayCapWarning.detail, /\$333\.33 spend/);
    assert.match(wallet.rentDayCapWarning.detail, /\$692\.31/);

    const ranked = calculateRankedStacks(baseVenue, cards, true, { asOf: '2026-12-01', now: preSunset });
    const cap = ranked[0].warnings.find((w) => w.code === 'rent-day-cap');
    assert.ok(cap);
    assert.equal(cap.label, '1,000 pt cap ($333 max)');

    // Post-sunset explicit date still fails closed with no Rent Day boost or cap warning
    const postSunset = new Date('2027-02-01T17:00:00Z');
    const postSunsetWallet = prepareWalletContext(cards, true, undefined, postSunset);
    assert.equal(postSunsetWallet.isRentDayWinner, false);
    assert.equal(postSunsetWallet.rentDayCapWarning, null);
  } finally {
    t.mock.timers.reset();
    if (prevTestContext !== undefined) {
      process.env.NODE_TEST_CONTEXT = prevTestContext;
    }
  }
});

test('calculateScopedRewardScore respects enabledPrograms subsets and matches calculateRankedStacks', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const multiProgramVenue: Venue = {
    ...baseVenue,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, rewardPercentage: 15, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 100 },
    resyRewards: { available: true, bonusMultiplier: 4 },
  };
  const filters = ['all', 'inKind', 'Seated', 'Bilt', 'Blackbird', 'Resy Rewards'] as const;
  const programSubsets = [
    undefined,
    new Set<'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards'>(['inKind', 'Seated', 'Bilt', 'Blackbird', 'Resy Rewards']),
    new Set<'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards'>(['Seated', 'Bilt']),
    new Set<'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards'>(['Resy Rewards']),
    new Set<'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards'>(),
  ];

  for (const enabledPrograms of programSubsets) {
    const opts = { asOf: '2026-12-06', now, enabledPrograms };
    const ranked = calculateRankedStacks(multiProgramVenue, cards, false, opts);
    for (const filter of filters) {
      const expected = selectScopedStack(ranked, filter).stack.rawPercentValue;
      const actual = calculateScopedRewardScore(multiProgramVenue, cards, false, filter, opts);
      assert.equal(
        actual,
        expected,
        `expected score parity for filter=${filter} with enabledPrograms=${enabledPrograms ? [...enabledPrograms].join(',') : 'all'}`
      );
    }
  }
});

