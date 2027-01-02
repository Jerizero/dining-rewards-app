import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_DINING_PROGRAMS,
  CARDS_STORAGE_KEY,
  CARDS_V2_KEY,
  HIDDEN_KEY,
  KEYBOARD_SHORTCUTS_KEY,
  MAX_RECENT_SEARCHES,
  PROGRAMS_STORAGE_KEY,
  RECENT_SEARCHES_KEY,
  SAVED_VENUES_STORAGE_KEY,
  SESSION_LOCATION_KEY,
  SESSION_LOCATION_TTL_MS,
  TIP_PERCENT_KEY,
  VALID_CUISINES,
  VALID_PLATFORMS,
  VALUATIONS_KEY,
  VIEW_MODE_KEY,
  VIEW_STATE_KEY,
  WALLET_CONFIRMED_KEY,
  clearAppStorage,
  clearRecentSearches,
  clearRecentSearchesWithStatus,
  clearSavedVenues,
  clearSessionLocation,
  getHiddenVenueIds,
  getLocalDateKey,
  getSavedPrograms,
  getSavedVenueIds,
  hideVenue,
  isWalletConfirmed,
  loadKeyboardShortcutsEnabled,
  loadPointValuations,
  loadRecentSearches,
  loadSessionLocation,
  loadTipPercent,
  loadViewMode,
  loadViewState,
  loadWalletCards,
  markWalletConfirmed,
  recordRecentSearch,
  recordRecentSearchWithStatus,
  removeRecentSearch,
  removeRecentSearchWithStatus,
  resetHiddenVenues,
  restoreHiddenVenues,
  saveKeyboardShortcutsEnabled,
  savePointValuations,
  savePrograms,
  saveSessionLocation,
  saveTipPercent,
  saveViewMode,
  saveViewState,
  saveWalletCards,
  toggleSavedVenue,
  unhideVenue,
  unhideVenues,
} from '../src/utils/storage';
import { DEFAULT_POINT_VALUATIONS, DEFAULT_TIP_PERCENT, MAX_TIP_PERCENT, MIN_TIP_PERCENT } from '../src/utils/calculator';
import { USER_CARDS } from '../src/data/venues';

function createMemoryStorage(options?: { throwOnSet?: boolean; throwOnGet?: boolean; throwOnRemove?: boolean }) {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      if (options?.throwOnGet) {
        const err = new Error('Storage access blocked');
        err.name = 'SecurityError';
        throw err;
      }
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options?.throwOnSet) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      if (options?.throwOnRemove) {
        const err = new Error('Storage access blocked');
        err.name = 'SecurityError';
        throw err;
      }
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

describe('storage hidden venue helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('persists hidden and unhidden venue IDs when localStorage works', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });

    assert.deepEqual(getHiddenVenueIds(), []);
    assert.deepEqual(hideVenue('v1'), ['v1']);
    assert.deepEqual(hideVenue('v2'), ['v1', 'v2']);
    assert.deepEqual(hideVenue('v2'), ['v1', 'v2']);
    assert.deepEqual(getHiddenVenueIds(), ['v1', 'v2']);

    assert.deepEqual(unhideVenue('v1'), ['v2']);
    assert.deepEqual(getHiddenVenueIds(), ['v2']);

    assert.deepEqual(resetHiddenVenues(), []);
    assert.deepEqual(getHiddenVenueIds(), []);
  });

  it('preserves in-memory hidden IDs across sequential hides when localStorage.setItem throws QuotaExceededError', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    const afterFirst = hideVenue('v1', []);
    assert.deepEqual(afterFirst, ['v1']);

    const afterSecond = hideVenue('v2', afterFirst);
    assert.deepEqual(afterSecond, ['v1', 'v2']);

    // Deduplicating an already-hidden venue preserves the list.
    const afterDuplicate = hideVenue('v1', afterSecond);
    assert.deepEqual(afterDuplicate, ['v1', 'v2']);
  });

  it('preserves remaining hidden IDs on unhideVenue when localStorage.setItem throws QuotaExceededError', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    const remaining = unhideVenue('v1', ['v1', 'v2', 'v3']);
    assert.deepEqual(remaining, ['v2', 'v3']);
  });

  it('defaults to all 5 dining programs, persists subsets & empty selection, handles malformed JSON/quota errors, and clears on reset', () => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: mem, configurable: true, writable: true });

    assert.deepEqual(getSavedPrograms(), [...ALL_DINING_PROGRAMS]);
    savePrograms(['Bilt', 'inKind']);
    assert.deepEqual(getSavedPrograms(), ['inKind', 'Bilt']);
    savePrograms([]);
    assert.deepEqual(getSavedPrograms(), []);

    for (const bad of ['', '{broken', '{"a":1}', '"Bilt"', '["Unknown", 123]']) {
      mem.setItem(PROGRAMS_STORAGE_KEY, bad);
      assert.deepEqual(getSavedPrograms(), [...ALL_DINING_PROGRAMS]);
    }

    savePrograms(['Bilt']);
    clearAppStorage();
    assert.equal(mem.getItem(PROGRAMS_STORAGE_KEY), null);
    assert.deepEqual(getSavedPrograms(), [...ALL_DINING_PROGRAMS]);

    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage({ throwOnSet: true }), configurable: true, writable: true });
    assert.doesNotThrow(() => savePrograms(['inKind']));
  });

  it('returns an empty list from resetHiddenVenues when localStorage.removeItem throws SecurityError', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnRemove: true }),
      configurable: true,
      writable: true,
    });

    assert.deepEqual(resetHiddenVenues(), []);
  });

  it('persists, toggles, deduplicates, and clears saved venue IDs and handles corrupted or blocked storage', () => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: mem, configurable: true, writable: true });

    assert.deepEqual(getSavedVenueIds(), []);
    assert.deepEqual(toggleSavedVenue('v1'), ['v1']);
    assert.deepEqual(toggleSavedVenue('v2'), ['v1', 'v2']);
    assert.deepEqual(toggleSavedVenue('v1'), ['v2']);
    assert.deepEqual(getSavedVenueIds(), ['v2']);

    mem.setItem(SAVED_VENUES_STORAGE_KEY, '{bad json');
    assert.deepEqual(getSavedVenueIds(), []);
    mem.setItem(SAVED_VENUES_STORAGE_KEY, '{"a":1}');
    assert.deepEqual(getSavedVenueIds(), []);
    mem.setItem(SAVED_VENUES_STORAGE_KEY, JSON.stringify(['v1', '', '  ', 42, 'v1', 'v2']));
    assert.deepEqual(getSavedVenueIds(), ['v1', 'v2']);

    clearAppStorage();
    assert.equal(mem.getItem(SAVED_VENUES_STORAGE_KEY), null);
    toggleSavedVenue('v3');
    assert.deepEqual(clearSavedVenues(), []);
    assert.equal(mem.getItem(SAVED_VENUES_STORAGE_KEY), null);

    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('QuotaExceededError'); },
        removeItem() { throw new Error('SecurityError'); },
      },
      configurable: true,
      writable: true,
    });
    assert.deepEqual(getSavedVenueIds(), []);
    const unchangedAdd = toggleSavedVenue('v1', []);
    assert.deepEqual(unchangedAdd, []);
    const existing = ['v1'];
    const unchangedRemove = toggleSavedVenue('v1', existing);
    assert.strictEqual(unchangedRemove, existing);
    assert.deepEqual(unchangedRemove, ['v1']);
    assert.deepEqual(clearSavedVenues(), []);
  });

  it('deduplicates hidden venue IDs in first-seen order and persists the cleaned list', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    storage.setItem(HIDDEN_KEY, JSON.stringify(['v2', 'v1', 'v2', 'v3', 'v1', '', '   ']));

    const result = getHiddenVenueIds();
    assert.deepEqual(result, ['v2', 'v1', 'v3']);
    assert.equal(storage.getItem(HIDDEN_KEY), JSON.stringify(['v2', 'v1', 'v3']));
  });

  it('prunes IDs absent from validIds and writes back only when the list changes', () => {
    const baseStorage = createMemoryStorage();
    let setItemCalls = 0;
    const trackedStorage = {
      ...baseStorage,
      setItem(key: string, value: string) {
        setItemCalls += 1;
        baseStorage.setItem(key, value);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: trackedStorage,
      configurable: true,
      writable: true,
    });

    baseStorage.setItem(HIDDEN_KEY, JSON.stringify(['orphan-1', 'v2', 'v2', 'orphan-2', 'v1']));
    const validIds = new Set(['v1', 'v2', 'v3']);

    const reconciled = getHiddenVenueIds(validIds);
    assert.deepEqual(reconciled, ['v2', 'v1']);
    assert.equal(baseStorage.getItem(HIDDEN_KEY), JSON.stringify(['v2', 'v1']));
    assert.equal(setItemCalls, 1, 'should write back once when pruning changed the stored list');

    // Second read with already-clean data should not rewrite localStorage.
    const secondRead = getHiddenVenueIds(validIds);
    assert.deepEqual(secondRead, ['v2', 'v1']);
    assert.equal(setItemCalls, 1, 'should not rewrite localStorage when stored list is already clean');
  });

  it('returns the reconciled list in memory when localStorage.setItem throws QuotaExceededError during write-back', () => {
    const rawPayload = JSON.stringify(['orphan-1', 'v1', 'v1', 'orphan-2']);
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem(key: string) {
          return key === HIDDEN_KEY ? rawPayload : null;
        },
        setItem() {
          const err = new Error('Storage quota exceeded');
          err.name = 'QuotaExceededError';
          throw err;
        },
        removeItem() {},
        clear() {},
      },
      configurable: true,
      writable: true,
    });

    const validIds = new Set(['v1', 'v2']);
    const reconciled = getHiddenVenueIds(validIds);
    assert.deepEqual(reconciled, ['v1']);
  });

  it('batch unhides and restores hidden venue IDs in localStorage with deduplication', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    storage.setItem(HIDDEN_KEY, JSON.stringify(['v1', 'v2', 'v3', 'v4']));

    const afterBatchUnhide = unhideVenues(['v2', 'v4']);
    assert.deepEqual(afterBatchUnhide, ['v1', 'v3']);
    assert.equal(storage.getItem(HIDDEN_KEY), JSON.stringify(['v1', 'v3']));

    const afterRestore = restoreHiddenVenues(['v2', 'v3', 'v4', 'v2', '']);
    assert.deepEqual(afterRestore, ['v1', 'v3', 'v2', 'v4']);
    assert.equal(storage.getItem(HIDDEN_KEY), JSON.stringify(['v1', 'v3', 'v2', 'v4']));
  });

  it('falls back to in-memory state for unhideVenues and restoreHiddenVenues on QuotaExceededError or blocked storage', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    const afterUnhide = unhideVenues(['v2'], ['v1', 'v2', 'v3']);
    assert.deepEqual(afterUnhide, ['v1', 'v3']);

    const afterRestore = restoreHiddenVenues(['v2', 'v4'], afterUnhide);
    assert.deepEqual(afterRestore, ['v1', 'v3', 'v2', 'v4']);
  });
});

describe('storage wallet confirmation helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('returns false on first visit and true after markWalletConfirmed or when saved cards exist', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    assert.equal(isWalletConfirmed(), false);

    markWalletConfirmed();
    assert.equal(storage.getItem(WALLET_CONFIRMED_KEY), 'true');
    assert.equal(isWalletConfirmed(), true);

    clearAppStorage();
    assert.equal(storage.getItem(WALLET_CONFIRMED_KEY), null);
    assert.equal(isWalletConfirmed(), false);

    // Existing user with saved cards is treated as confirmed even without the confirmation key
    storage.setItem(CARDS_STORAGE_KEY, JSON.stringify(USER_CARDS));
    assert.notEqual(storage.getItem(CARDS_STORAGE_KEY), null);
    assert.equal(storage.getItem(WALLET_CONFIRMED_KEY), null);
    assert.equal(isWalletConfirmed(), true);

    clearAppStorage();
    assert.equal(storage.getItem(CARDS_STORAGE_KEY), null);
    assert.equal(isWalletConfirmed(), false);
    saveWalletCards(USER_CARDS);
    assert.notEqual(storage.getItem(CARDS_V2_KEY), null);
    assert.equal(isWalletConfirmed(), true);
    clearAppStorage();
    assert.equal(storage.getItem(CARDS_V2_KEY), null);
  });

  it('catches localStorage errors in isWalletConfirmed, markWalletConfirmed, and clearAppStorage', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true, throwOnRemove: true }),
      configurable: true,
      writable: true,
    });

    assert.equal(isWalletConfirmed(), false);
    assert.doesNotThrow(() => markWalletConfirmed());
    assert.doesNotThrow(() => clearAppStorage());
  });

  it('rescales stale Bilt rentDayMultiplier on load and persists isRentDay: false across reloads or blocked writes', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    storage.setItem(
      CARDS_V2_KEY,
      JSON.stringify([
        { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 6, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
      ])
    );
    const loaded6x = loadWalletCards(USER_CARDS);
    assert.equal(loaded6x.find((c) => c.id === 'bilt')?.rentDayMultiplier, 12);

    storage.setItem(
      CARDS_V2_KEY,
      JSON.stringify([
        { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 20, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
      ])
    );
    const loaded20x = loadWalletCards(USER_CARDS);
    assert.equal(loaded20x.find((c) => c.id === 'bilt')?.rentDayMultiplier, 20);

    const today = new Date('2026-12-01T12:00:00');
    assert.equal(saveViewState({ isRentDay: false, rentDayDate: getLocalDateKey(today) }), true);
    assert.equal(JSON.parse(storage.getItem(VIEW_STATE_KEY) || '{}').isRentDay, false);
    assert.equal(loadViewState(['All'], true, today).isRentDay, false);

    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });
    assert.equal(saveViewState({ isRentDay: false, rentDayDate: getLocalDateKey(today) }), false);
  });
});

describe('sessionStorage location cache helpers', () => {
  const origSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const origLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  afterEach(() => {
    if (origSession) Object.defineProperty(globalThis, 'sessionStorage', origSession);
    else delete (globalThis as Record<string, unknown>).sessionStorage;
    if (origLocal) Object.defineProperty(globalThis, 'localStorage', origLocal);
    else delete (globalThis as Record<string, unknown>).localStorage;
  });

  it('persists valid coordinates, expires after 15-minute TTL, rejects invalid values, and clears via clearAppStorage', () => {
    const session = createMemoryStorage();
    Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true });

    const t0 = 1_700_000_000_000;
    assert.equal(saveSessionLocation({ lat: Number.NaN, lng: -74 }, t0), false);
    assert.equal(saveSessionLocation({ lat: 95, lng: -74 }, t0), false);
    assert.equal(saveSessionLocation({ lat: 40.7336, lng: -74.0027 }, t0), true);
    assert.deepEqual(loadSessionLocation(t0 + SESSION_LOCATION_TTL_MS), { lat: 40.7336, lng: -74.0027 });
    assert.equal(loadSessionLocation(t0 + SESSION_LOCATION_TTL_MS + 1), null);
    assert.equal(session.getItem(SESSION_LOCATION_KEY), null, 'expired entry removed on read');

    saveSessionLocation({ lat: 40.7336, lng: -74.0027 }, t0);
    clearAppStorage();
    assert.equal(session.getItem(SESSION_LOCATION_KEY), null, 'clearAppStorage removes session location');
  });

  it('degrades cleanly without throwing when sessionStorage is blocked or throws QuotaExceededError', () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true, throwOnRemove: true }),
      configurable: true,
      writable: true,
    });
    assert.equal(saveSessionLocation({ lat: 40.7336, lng: -74.0027 }), false);
    assert.equal(loadSessionLocation(), null);
    assert.doesNotThrow(() => clearSessionLocation());

    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    assert.equal(saveSessionLocation({ lat: 40.7336, lng: -74.0027 }), false);
    assert.equal(loadSessionLocation(), null);
    assert.doesNotThrow(() => clearSessionLocation());
  });
});

describe('storage view state option validation', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('keeps all 19 cuisines in VALID_CUISINES with Cocktails & Bar at index 3', () => {
    assert.equal(VALID_CUISINES.length, 19);
    assert.equal(VALID_CUISINES[2], 'Japanese');
    assert.equal(VALID_CUISINES[3], 'Cocktails & Bar');
  });

  it('accepts every value in VALID_CUISINES and VALID_PLATFORMS in loadViewState', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    for (const cuisine of VALID_CUISINES) {
      storage.setItem(VIEW_STATE_KEY, JSON.stringify({ selectedCuisine: cuisine }));
      const loaded = loadViewState(['All']);
      assert.equal(loaded.selectedCuisine, cuisine);
    }

    for (const platform of VALID_PLATFORMS) {
      storage.setItem(VIEW_STATE_KEY, JSON.stringify({ platformFilter: platform }));
      const loaded = loadViewState(['All']);
      assert.equal(loaded.platformFilter, platform);
    }
  });

  it('falls back to defaults in loadViewState for invalid cuisine and platform values', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    storage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        selectedCuisine: 'Not A Cuisine',
        platformFilter: 'Bilt Dining',
      })
    );

    const loaded = loadViewState(['All']);
    assert.equal(loaded.selectedCuisine, 'All');
    assert.equal(loaded.platformFilter, 'all');
  });

  it('defaults, persists, and validates includeUnverifiedHours with legacy payload compatibility', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    // Empty storage defaults includeUnverifiedHours to false
    assert.equal(loadViewState(['All', 'Upper West Side']).includeUnverifiedHours, false);

    // Legacy payload omitting includeUnverifiedHours loads cleanly with false
    storage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        selectedNeighborhood: 'Upper West Side',
        openNowOnly: true,
      })
    );
    const fromLegacy = loadViewState(['All', 'Upper West Side']);
    assert.equal(fromLegacy.selectedNeighborhood, 'Upper West Side');
    assert.equal(fromLegacy.openNowOnly, true);
    assert.equal(fromLegacy.includeUnverifiedHours, false);

    // saveViewState persists includeUnverifiedHours without clobbering existing fields
    assert.equal(saveViewState({ includeUnverifiedHours: true }), true);
    const afterSave = loadViewState(['All', 'Upper West Side']);
    assert.equal(afterSave.openNowOnly, true);
    assert.equal(afterSave.includeUnverifiedHours, true);

    // Resetting to false persists cleanly
    assert.equal(saveViewState({ includeUnverifiedHours: false }), true);
    assert.equal(loadViewState(['All', 'Upper West Side']).includeUnverifiedHours, false);

    // Non-boolean values fall back to false
    storage.setItem(VIEW_STATE_KEY, JSON.stringify({ includeUnverifiedHours: 'yes' }));
    assert.equal(loadViewState(['All']).includeUnverifiedHours, false);
  });
});

describe('storage point valuation helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('sanitizes persisted non-1.0 Cash Back valuations back to 1.0 while preserving other custom valuations', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    for (const storedCashBack of [3.0, 0.5, 5.0, 'not-a-number']) {
      storage.setItem(
        VALUATIONS_KEY,
        JSON.stringify({
          'Amex MR': 2.5,
          'Bilt Points': 1.5,
          'Chase UR': 2.25,
          'CapOne Miles': 1.4,
          'Cash Back': storedCashBack,
        })
      );

      const loaded = loadPointValuations();
      assert.equal(loaded['Cash Back'], 1.0);
      assert.equal(loaded['Amex MR'], 2.5);
      assert.equal(loaded['Bilt Points'], 1.5);
      assert.equal(loaded['Chase UR'], 2.25);
      assert.equal(loaded['CapOne Miles'], 1.4);
    }
  });

  it('pins Cash Back to 1.0 in savePointValuations before writing to localStorage', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    savePointValuations({
      ...DEFAULT_POINT_VALUATIONS,
      'Amex MR': 2.4,
      'Cash Back': 3.0,
    });

    const raw = storage.getItem(VALUATIONS_KEY);
    assert.ok(raw, 'writes serialized valuations to localStorage');
    const parsed = JSON.parse(raw);
    assert.equal(parsed['Cash Back'], 1.0);
    assert.equal(parsed['Amex MR'], 2.4);
  });

  it('handles localStorage errors and corrupt JSON safely in loadPointValuations and savePointValuations', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    storage.setItem(VALUATIONS_KEY, '{corrupt json');
    assert.deepEqual(loadPointValuations(), DEFAULT_POINT_VALUATIONS);

    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    assert.deepEqual(loadPointValuations(), DEFAULT_POINT_VALUATIONS);
    assert.doesNotThrow(() =>
      savePointValuations({
        ...DEFAULT_POINT_VALUATIONS,
        'Cash Back': 3.0,
      })
    );
  });
});

describe('storage tip percent helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('persists, loads, and clears tip percentage in localStorage', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    assert.equal(loadTipPercent(), DEFAULT_TIP_PERCENT);

    saveTipPercent(18);
    assert.equal(storage.getItem(TIP_PERCENT_KEY), '18');
    assert.equal(loadTipPercent(), 18);

    saveTipPercent(22.5);
    assert.equal(loadTipPercent(), 22.5);

    saveTipPercent(0);
    assert.equal(loadTipPercent(), 0);

    clearAppStorage();
    assert.equal(storage.getItem(TIP_PERCENT_KEY), null);
    assert.equal(loadTipPercent(), DEFAULT_TIP_PERCENT);
  });

  it('clamps out-of-range values and falls back on NaN or corrupt JSON', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    saveTipPercent(-10);
    assert.equal(loadTipPercent(), MIN_TIP_PERCENT);

    saveTipPercent(99);
    assert.equal(loadTipPercent(), MAX_TIP_PERCENT);

    saveTipPercent(Number.NaN);
    assert.equal(loadTipPercent(), DEFAULT_TIP_PERCENT);

    storage.setItem(TIP_PERCENT_KEY, '75');
    assert.equal(loadTipPercent(), MAX_TIP_PERCENT);

    storage.setItem(TIP_PERCENT_KEY, '-5');
    assert.equal(loadTipPercent(), MIN_TIP_PERCENT);

    for (const bad of ['{not json', 'null', '""', '"abc"', '{}', '[]', 'true']) {
      storage.setItem(TIP_PERCENT_KEY, bad);
      assert.equal(loadTipPercent(), DEFAULT_TIP_PERCENT);
    }
  });

  it('falls back to DEFAULT_TIP_PERCENT without throwing when localStorage throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true, throwOnRemove: true }),
      configurable: true,
      writable: true,
    });

    assert.equal(loadTipPercent(), DEFAULT_TIP_PERCENT);
    assert.doesNotThrow(() => saveTipPercent(25));
    assert.doesNotThrow(() => clearAppStorage());
  });
});

describe('storage recent searches helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('persists, deduplicates case-insensitively, moves repeats to top, caps at 5, removes, and clears', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    assert.equal(MAX_RECENT_SEARCHES, 5);
    assert.deepEqual(loadRecentSearches(), []);

    assert.deepEqual(recordRecentSearch('  West   Village '), ['West Village']);
    assert.deepEqual(recordRecentSearch('Omakase'), ['Omakase', 'West Village']);
    assert.deepEqual(recordRecentSearch('west village'), ['west village', 'Omakase']);

    recordRecentSearch('Carbone');
    recordRecentSearch('Ramen');
    recordRecentSearch('SoHo');
    const capped = recordRecentSearch('Steakhouse');
    assert.equal(capped.length, 5);
    assert.deepEqual(capped, ['Steakhouse', 'SoHo', 'Ramen', 'Carbone', 'west village']);
    assert.deepEqual(loadRecentSearches(), capped);

    const afterRemove = removeRecentSearch('RAMEN');
    assert.deepEqual(afterRemove, ['Steakhouse', 'SoHo', 'Carbone', 'west village']);

    assert.deepEqual(clearRecentSearches(), []);
    assert.equal(storage.getItem(RECENT_SEARCHES_KEY), null);
  });

  it('clears RECENT_SEARCHES_KEY inside clearAppStorage', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    recordRecentSearch('Via Carota');
    assert.equal(loadRecentSearches().length, 1);

    clearAppStorage();
    assert.equal(storage.getItem(RECENT_SEARCHES_KEY), null);
    assert.deepEqual(loadRecentSearches(), []);
  });

  it('degrades safely on corrupt JSON, blocked reads, and QuotaExceededError writes', () => {
    const corruptStorage = createMemoryStorage();
    corruptStorage.setItem(RECENT_SEARCHES_KEY, '{not-valid-json');
    Object.defineProperty(globalThis, 'localStorage', {
      value: corruptStorage,
      configurable: true,
      writable: true,
    });
    assert.deepEqual(loadRecentSearches(), []);

    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true, throwOnRemove: true }),
      configurable: true,
      writable: true,
    });

    assert.deepEqual(loadRecentSearches(), []);
    const first = recordRecentSearch('Carbone', []);
    assert.deepEqual(first, ['Carbone']);
    const second = recordRecentSearch('SoHo', first);
    assert.deepEqual(second, ['SoHo', 'Carbone']);
    const afterRemove = removeRecentSearch('carbone', second);
    assert.deepEqual(afterRemove, ['SoHo']);
    assert.deepEqual(clearRecentSearches(), []);
  });

  it('preserves in-memory searches when a prior setItem failed and a subsequent record or remove succeeds', () => {
    const store = new Map<string, string>();
    let failWrites = false;
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem(key: string) {
          return store.has(key) ? store.get(key)! : null;
        },
        setItem(key: string, value: string) {
          if (failWrites) {
            const err = new Error('Storage quota exceeded');
            err.name = 'QuotaExceededError';
            throw err;
          }
          store.set(key, value);
        },
        removeItem(key: string) {
          store.delete(key);
        },
        clear() {
          store.clear();
        },
      },
      configurable: true,
      writable: true,
    });

    // Initial write 'A' succeeds.
    const stateA = recordRecentSearch('A', []);
    assert.deepEqual(stateA, ['A']);
    assert.deepEqual(loadRecentSearches(), ['A']);

    // Write 'B' fails: React state holds ['B', 'A'], localStorage still holds ['A'].
    failWrites = true;
    const stateBA = recordRecentSearch('B', stateA);
    assert.deepEqual(stateBA, ['B', 'A']);
    assert.deepEqual(loadRecentSearches(), ['A']);

    // Storage recovers; recording 'C' must keep 'B' in both return value and localStorage.
    failWrites = false;
    const stateCBA = recordRecentSearch('C', stateBA);
    assert.deepEqual(stateCBA, ['C', 'B', 'A']);
    assert.deepEqual(loadRecentSearches(), ['C', 'B', 'A']);

    // Simulate drift again: localStorage has ['A'], React state has ['B', 'A'].
    store.set(RECENT_SEARCHES_KEY, JSON.stringify(['A']));
    const afterRemoveA = removeRecentSearch('A', ['B', 'A']);
    assert.deepEqual(afterRemoveA, ['B']);
    assert.deepEqual(loadRecentSearches(), ['B']);
  });

  it('reports persisted status accurately for record, remove, clear, and blank-query no-ops', () => {
    const store = new Map<string, string>();
    let failWrites = false;
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem(key: string) {
          return store.has(key) ? store.get(key)! : null;
        },
        setItem(key: string, value: string) {
          if (failWrites) {
            const err = new Error('Storage quota exceeded');
            err.name = 'QuotaExceededError';
            throw err;
          }
          store.set(key, value);
        },
        removeItem(key: string) {
          if (failWrites) {
            const err = new Error('Storage access blocked');
            err.name = 'SecurityError';
            throw err;
          }
          store.delete(key);
        },
        clear() {
          store.clear();
        },
      },
      configurable: true,
      writable: true,
    });

    assert.deepEqual(recordRecentSearchWithStatus('   ', ['A']), { searches: ['A'], persisted: null });
    assert.deepEqual(recordRecentSearchWithStatus('A', []), { searches: ['A'], persisted: true });

    failWrites = true;
    assert.deepEqual(recordRecentSearchWithStatus('B', ['A']), { searches: ['B', 'A'], persisted: false });
    assert.deepEqual(removeRecentSearchWithStatus('A', ['B', 'A']), { searches: ['B'], persisted: false });
    assert.deepEqual(clearRecentSearchesWithStatus(), { searches: [], persisted: false });

    failWrites = false;
    assert.deepEqual(removeRecentSearchWithStatus('A', ['B', 'A']), { searches: ['B'], persisted: true });
    assert.deepEqual(clearRecentSearchesWithStatus(), { searches: [], persisted: true });
  });
});

describe('storage viewMode helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('persists valid viewMode values, falls back to cards on invalid values, and resets in clearAppStorage', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    assert.equal(loadViewMode(), 'cards');
    assert.equal(saveViewMode('table'), true);
    assert.equal(storage.getItem(VIEW_MODE_KEY), 'table');
    assert.equal(loadViewMode(), 'table');

    assert.equal(saveViewMode('cards'), true);
    assert.equal(loadViewMode(), 'cards');

    storage.setItem(VIEW_MODE_KEY, 'invalid-mode');
    assert.equal(loadViewMode(), 'cards');
    assert.equal(saveViewMode('invalid-mode' as 'cards'), false);

    saveViewMode('table');
    clearAppStorage();
    assert.equal(storage.getItem(VIEW_MODE_KEY), null);
    assert.equal(loadViewMode(), 'cards');
  });

  it('handles blocked storage and QuotaExceededError gracefully in loadViewMode and saveViewMode', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    assert.equal(loadViewMode(), 'cards');
    assert.equal(saveViewMode('table'), false);
  });
});

describe('storage keyboard shortcuts preference helpers', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = () => {};
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  it('defaults to true, persists false/true, falls back on invalid values, and clears in clearAppStorage', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });

    assert.equal(loadKeyboardShortcutsEnabled(), true);

    assert.equal(saveKeyboardShortcutsEnabled(false), true);
    assert.equal(storage.getItem(KEYBOARD_SHORTCUTS_KEY), 'false');
    assert.equal(loadKeyboardShortcutsEnabled(), false);

    assert.equal(saveKeyboardShortcutsEnabled(true), true);
    assert.equal(storage.getItem(KEYBOARD_SHORTCUTS_KEY), 'true');
    assert.equal(loadKeyboardShortcutsEnabled(), true);

    storage.setItem(KEYBOARD_SHORTCUTS_KEY, 'corrupt-value');
    assert.equal(loadKeyboardShortcutsEnabled(), true);

    saveKeyboardShortcutsEnabled(false);
    clearAppStorage();
    assert.equal(storage.getItem(KEYBOARD_SHORTCUTS_KEY), null);
    assert.equal(loadKeyboardShortcutsEnabled(), true);
  });

  it('handles blocked storage and QuotaExceededError gracefully in load/saveKeyboardShortcutsEnabled', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnGet: true, throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    assert.equal(loadKeyboardShortcutsEnabled(), true);
    assert.equal(saveKeyboardShortcutsEnabled(false), false);
  });
});
