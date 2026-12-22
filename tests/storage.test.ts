import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS_STORAGE_KEY,
  CARDS_V2_KEY,
  VIEW_STATE_KEY,
  WALLET_CONFIRMED_KEY,
  clearAppStorage,
  getHiddenVenueIds,
  getLocalDateKey,
  hideVenue,
  isWalletConfirmed,
  loadViewState,
  loadWalletCards,
  markWalletConfirmed,
  resetHiddenVenues,
  saveCards,
  saveViewState,
  unhideVenue,
} from '../src/utils/storage';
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
    saveCards(USER_CARDS);
    assert.notEqual(storage.getItem(CARDS_STORAGE_KEY), null);
    assert.equal(storage.getItem(WALLET_CONFIRMED_KEY), null);
    assert.equal(isWalletConfirmed(), true);

    clearAppStorage();
    assert.equal(storage.getItem(CARDS_STORAGE_KEY), null);
    assert.equal(isWalletConfirmed(), false);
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
