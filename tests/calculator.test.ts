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

test('isOpenNow returns consistent results when sharing a single Date instance across calls', () => {
  const sharedNow = new Date(2026, 10, 14, 1, 30); // Saturday Nov 14 2026, 1:30 AM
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
import {
  VIEW_STATE_KEY,
  getSavedNeighborhood,
  saveNeighborhood,
  loadViewState,
  saveViewState,
  hasSavedRentDay,
  getLocalDateKey,
} from '../src/utils/storage';
import {
  normalizeNeighborhood,
  buildNeighborhoodOptions,
  resolveSavedNeighborhood,
} from '../src/utils/neighborhoods';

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
    });

    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, true);
    assert.equal(hasSavedRentDay(), false);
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

    assert.equal(hasSavedRentDay(), true);
    assert.deepEqual(loadViewState(VALID_TEST_NEIGHBORHOODS, false), {
      searchQuery: 'pasta',
      selectedCuisine: 'Italian',
      selectedNeighborhood: 'West Village',
      openNowOnly: true,
      platformFilter: 'Bilt',
      sortMode: 'closest',
      isRentDay: true,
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

    assert.equal(hasSavedRentDay(), false);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true).isRentDay, true);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).isRentDay, false);
  });
});

test('loadViewState migrates legacy dining_arbitrage_neighborhood_v1 when unified key is absent', () => {
  const { storage } = createMockStorage();
  withMockStorage(storage, () => {
    saveNeighborhood('West Village');
    const migrated = loadViewState(VALID_TEST_NEIGHBORHOODS, false);
    assert.equal(migrated.selectedNeighborhood, 'West Village');
    assert.equal(migrated.selectedCuisine, 'All');

    // Invalid legacy neighborhood falls back to All
    saveNeighborhood('Atlantis');
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false).selectedNeighborhood, 'All');

    // Once unified key exists (even reset to All), legacy key does not override it
    saveNeighborhood('SoHo');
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
    const afterFirst = hideVenue(['v-1'], 'v-2');
    assert.deepEqual(afterFirst, ['v-1', 'v-2']);

    // Duplicate hide is idempotent
    assert.deepEqual(hideVenue(afterFirst, 'v-2'), ['v-1', 'v-2']);

    // Unhiding when setItem throws must remove only the target venue, not wipe to []
    const afterUnhide = unhideVenue(['v-1', 'v-2', 'v-3'], 'v-2');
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
      assert.deepEqual(hideVenue(['v-1'], 'v-2'), ['v-1', 'v-2']);
      assert.deepEqual(unhideVenue(['v-1', 'v-2'], 'v-1'), ['v-2']);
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
    assert.deepEqual(hideVenue([], 'A'), ['A']);
    assert.deepEqual(getHiddenVenueIds(), ['A']);

    // Tab 2 still has stale state [] and hides venue B -> must keep A and add B
    assert.deepEqual(hideVenue([], 'B'), ['A', 'B']);
    assert.deepEqual(getHiddenVenueIds(), ['A', 'B']);

    // Tab 1 has stale state ['A'] and unhides A -> must keep B
    assert.deepEqual(unhideVenue(['A'], 'A'), ['B']);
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

    assert.equal(hasSavedRentDay(dec12), true);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, true, dec12).isRentDay, false);

    // On Jan 1 (actual Rent Day), the stale Dec 12 override is ignored
    assert.equal(hasSavedRentDay(jan1), false);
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
    assert.equal(hasSavedRentDay(dec12), true);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec12).isRentDay, true);
    assert.equal(hasSavedRentDay(dec13), false);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec13).isRentDay, false);

    // Undated legacy isRentDay payload is ignored so automatic detection is never stuck
    storage.setItem(VIEW_STATE_KEY, JSON.stringify({ isRentDay: true }));
    assert.equal(hasSavedRentDay(dec13), false);
    assert.equal(loadViewState(VALID_TEST_NEIGHBORHOODS, false, dec13).isRentDay, false);
  });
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
    'Flatiron',
    'Harlem',
    'Hudson Yards',
    'Bryant Park',
  ]) {
    assert.ok(optionSet.has(area), `Expected ${area} to be selectable`);
  }

  // Known typos and venue-prefixed labels are collapsed into canonical names
  for (const alias of [
    'Husdon Yards',
    'Hudon Yards',
    'Upper West Side 440',
    'Upper West Side (Broadway)',
    'Pera Mediterranean Brasserie - Bryant Park',
    'Thai Pavilion NYC - Midtown West',
  ]) {
    assert.ok(!optionSet.has(alias), `Expected alias ${alias} to be normalized away`);
  }
});

test('resolveSavedNeighborhood validates valid, aliased, and invalid localStorage values', () => {
  const options = buildNeighborhoodOptions(VENUES);

  assert.equal(resolveSavedNeighborhood('All', options), 'All');
  assert.equal(resolveSavedNeighborhood('Brooklyn', options), 'Brooklyn');
  assert.equal(resolveSavedNeighborhood('  Queens  ', options), 'Queens');

  // Legacy aliased values resolve to their canonical selectable option
  assert.equal(resolveSavedNeighborhood('Husdon Yards', options), 'Hudson Yards');
  assert.equal(resolveSavedNeighborhood('Hudon Yards', options), 'Hudson Yards');
  assert.equal(resolveSavedNeighborhood('Upper West Side 440', options), 'Upper West Side');
  assert.equal(
    resolveSavedNeighborhood('Pera Mediterranean Brasserie - Bryant Park', options),
    'Bryant Park'
  );
  assert.equal(
    resolveSavedNeighborhood('Thai Pavilion NYC - Midtown West', options),
    'Midtown'
  );

  // Invalid, removed, blank, or null values fall back cleanly to 'All'
  assert.equal(resolveSavedNeighborhood('Atlantis', options), 'All');
  assert.equal(resolveSavedNeighborhood('', options), 'All');
  assert.equal(resolveSavedNeighborhood('   ', options), 'All');
  assert.equal(resolveSavedNeighborhood(null, options), 'All');
  assert.equal(resolveSavedNeighborhood(undefined, options), 'All');
});
