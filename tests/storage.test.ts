import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS_STORAGE_KEY,
  SAVED_VENUES_STORAGE_KEY,
  WALLET_CONFIRMED_KEY,
  clearAppStorage,
  clearSavedVenues,
  getHiddenVenueIds,
  getSavedVenueIds,
  hideVenue,
  isWalletConfirmed,
  markWalletConfirmed,
  resetHiddenVenues,
  saveCards,
  toggleSavedVenue,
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
    const afterSave = toggleSavedVenue('v1', []);
    assert.deepEqual(afterSave, ['v1']);
    assert.deepEqual(toggleSavedVenue('v1', afterSave), []);
    assert.deepEqual(clearSavedVenues(), []);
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
});
