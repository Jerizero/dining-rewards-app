import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS_STORAGE_KEY,
  SESSION_LOCATION_KEY,
  SESSION_LOCATION_TTL_MS,
  WALLET_CONFIRMED_KEY,
  clearAppStorage,
  clearSessionLocation,
  getHiddenVenueIds,
  hideVenue,
  isWalletConfirmed,
  loadSessionLocation,
  markWalletConfirmed,
  resetHiddenVenues,
  saveCards,
  saveSessionLocation,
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
