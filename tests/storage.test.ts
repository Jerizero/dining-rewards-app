import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getHiddenVenueIds, hideVenue, unhideVenue, resetHiddenVenues, getSavedIncludeOutsideNyc, saveIncludeOutsideNyc, clearAppStorage } from '../src/utils/storage';

function createMemoryStorage(options?: { throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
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

  it('persists includeOutsideNyc preference, clears it, and handles invalid/throwing storage', () => {
    const store = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
    assert.equal(getSavedIncludeOutsideNyc(), false);
    saveIncludeOutsideNyc(true); assert.equal(getSavedIncludeOutsideNyc(), true);
    saveIncludeOutsideNyc(false); assert.equal(getSavedIncludeOutsideNyc(), false);
    saveIncludeOutsideNyc(true); clearAppStorage(); assert.equal(getSavedIncludeOutsideNyc(), false);
    store.setItem('dining_arbitrage_include_outside_nyc_v1', '{bad-json');
    assert.equal(getSavedIncludeOutsideNyc(), false);
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage({ throwOnSet: true }), configurable: true, writable: true });
    assert.doesNotThrow(() => saveIncludeOutsideNyc(true));
  });
});
