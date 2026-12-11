import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEW_STATE_KEY,
  loadViewState,
  saveViewState,
  hasSavedRentDay,
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  resetHiddenVenues,
  saveNeighborhood,
} from '../src/utils/storage';

const VALID_NEIGHBORHOODS = ['West Village', 'SoHo', 'East Village', 'Midtown'];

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

function setGlobalStorage(storage: unknown) {
  (globalThis as Record<string, unknown>).localStorage = storage;
}

test('loadViewState returns defaults and respects defaultIsRentDay when storage is empty', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, false), {
    searchQuery: '',
    selectedCuisine: 'All',
    selectedNeighborhood: 'All',
    openNowOnly: false,
    platformFilter: 'all',
    sortMode: 'top-reward',
    isRentDay: false,
  });

  assert.equal(loadViewState(VALID_NEIGHBORHOODS, true).isRentDay, true);
  assert.equal(hasSavedRentDay(), false);
});

test('saveViewState and loadViewState round-trip all valid view-state fields', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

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
  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, false), {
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
  assert.equal(loadViewState(VALID_NEIGHBORHOODS, true).isRentDay, false);
});

test('saveViewState without explicit isRentDay preserves defaultIsRentDay on load', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

  saveViewState({
    searchQuery: 'sushi',
    selectedCuisine: 'Japanese',
    selectedNeighborhood: 'SoHo',
    openNowOnly: false,
    platformFilter: 'inKind',
    sortMode: 'top-reward',
  });

  assert.equal(hasSavedRentDay(), false);
  assert.equal(loadViewState(VALID_NEIGHBORHOODS, true).isRentDay, true);
  assert.equal(loadViewState(VALID_NEIGHBORHOODS, false).isRentDay, false);
});

test('loadViewState migrates legacy dining_arbitrage_neighborhood_v1 when unified key is absent', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

  saveNeighborhood('West Village');
  const migrated = loadViewState(VALID_NEIGHBORHOODS, false);
  assert.equal(migrated.selectedNeighborhood, 'West Village');
  assert.equal(migrated.selectedCuisine, 'All');

  // Invalid legacy neighborhood falls back to All
  saveNeighborhood('Atlantis');
  assert.equal(loadViewState(VALID_NEIGHBORHOODS, false).selectedNeighborhood, 'All');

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
  assert.equal(loadViewState(VALID_NEIGHBORHOODS, false).selectedNeighborhood, 'All');
});

test('loadViewState validates schema and falls back cleanly on corrupt JSON or unknown enums', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

  // Corrupt JSON
  storage.setItem(VIEW_STATE_KEY, '{not valid json');
  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, false), {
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
    assert.equal(loadViewState(VALID_NEIGHBORHOODS, false).selectedCuisine, 'All');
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
  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, true), {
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
    })
  );
  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, false), {
    searchQuery: 'ramen',
    selectedCuisine: 'Japanese',
    selectedNeighborhood: 'All',
    openNowOnly: true,
    platformFilter: 'Seated',
    sortMode: 'top-reward',
    isRentDay: true,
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
  setGlobalStorage(throwingStorage);

  // Hiding a second venue when setItem throws must keep both venues in memory
  const afterFirst = hideVenue(['v-1'], 'v-2');
  assert.deepEqual(afterFirst, ['v-1', 'v-2']);

  // Duplicate hide is idempotent
  assert.deepEqual(hideVenue(afterFirst, 'v-2'), ['v-1', 'v-2']);

  // Unhiding when setItem throws must remove only the target venue, not wipe to []
  const afterUnhide = unhideVenue(['v-1', 'v-2', 'v-3'], 'v-2');
  assert.deepEqual(afterUnhide, ['v-1', 'v-3']);
});

test('blocked localStorage (getItem and setItem throw) never crashes storage helpers', () => {
  const securityError = new Error('SecurityError');
  securityError.name = 'SecurityError';

  setGlobalStorage({
    getItem: () => {
      throw securityError;
    },
    setItem: () => {
      throw securityError;
    },
    removeItem: () => {
      throw securityError;
    },
  });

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
  assert.deepEqual(loadViewState(VALID_NEIGHBORHOODS, false), {
    searchQuery: '',
    selectedCuisine: 'All',
    selectedNeighborhood: 'All',
    openNowOnly: false,
    platformFilter: 'all',
    sortMode: 'top-reward',
    isRentDay: false,
  });
});

test('getHiddenVenueIds handles corrupt JSON and non-array payloads safely', () => {
  const { storage } = createMockStorage();
  setGlobalStorage(storage);

  storage.setItem('dining_arbitrage_hidden_venues_v1', '{broken');
  assert.deepEqual(getHiddenVenueIds(), []);

  storage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify({ id: 'v-1' }));
  assert.deepEqual(getHiddenVenueIds(), []);

  storage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify(['v-1', 42, null, 'v-2']));
  assert.deepEqual(getHiddenVenueIds(), ['v-1', 'v-2']);
});
