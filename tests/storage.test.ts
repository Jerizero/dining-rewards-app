import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS_STORAGE_KEY,
  HIDDEN_KEY,
  NEIGHBORHOOD_KEY,
  getSavedCards,
  toggleSavedCard,
  getHiddenVenueIds,
  getSavedNeighborhood,
  subscribeStorageSync,
} from '../src/utils/storage';
import type { CardProfile } from '../src/types';

const DEFAULT_CARDS: CardProfile[] = [
  {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
  },
  {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
  },
  {
    id: 'csr',
    name: 'Chase Sapphire Reserve',
    diningMultiplier: 3,
    pointType: 'Chase UR',
  },
];

function installMockStorage(options?: { throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (options?.throwOnSet) {
        throw new Error('QuotaExceededError');
      }
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as Record<string, unknown>).localStorage = mockStorage;
  return { store, mockStorage };
}

function installMockWindow() {
  const listeners = new Map<string, Set<(event: StorageEvent) => void>>();
  const mockWindow = {
    addEventListener: (type: string, cb: (event: StorageEvent) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: (event: StorageEvent) => void) => {
      listeners.get(type)?.delete(cb);
    },
    dispatchStorageEvent: (key: string | null, storageArea?: Storage | null) => {
      const event = { key, storageArea: storageArea ?? null } as StorageEvent;
      for (const cb of listeners.get('storage') ?? []) {
        cb(event);
      }
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
  (globalThis as Record<string, unknown>).window = mockWindow;
  return mockWindow;
}

test('storage exports canonical keys', () => {
  assert.equal(CARDS_STORAGE_KEY, 'dining_arbitrage_cards_v1');
  assert.equal(HIDDEN_KEY, 'dining_arbitrage_hidden_venues_v1');
  assert.equal(NEIGHBORHOOD_KEY, 'dining_arbitrage_neighborhood_v1');
});

test('getSavedCards returns defaults when empty or corrupt and parses valid payloads', () => {
  const { store } = installMockStorage();

  assert.deepEqual(getSavedCards(DEFAULT_CARDS), DEFAULT_CARDS);

  // Corrupt JSON, non-array, empty array, and invalid card objects all fall back to defaults
  for (const bad of ['{not json', '{"id":"bilt"}', '123', 'null', '[]', '[null]', '[{"id":123}]']) {
    store.set(CARDS_STORAGE_KEY, bad);
    assert.deepEqual(getSavedCards(DEFAULT_CARDS), DEFAULT_CARDS);
  }

  const saved = DEFAULT_CARDS.map((c) => (c.id === 'bilt' ? { ...c, enabled: false } : c));
  store.set(CARDS_STORAGE_KEY, JSON.stringify(saved));
  assert.deepEqual(getSavedCards(DEFAULT_CARDS), saved);
});

test('toggleSavedCard reads latest storage before writing so concurrent tabs do not overwrite each other', () => {
  installMockStorage();

  // Tab A disables Bilt Mastercard
  const afterTabA = toggleSavedCard('bilt', DEFAULT_CARDS);
  assert.equal(afterTabA.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(afterTabA.find((c) => c.id === 'amex-gold')?.enabled, undefined);

  // Tab B (with stale DEFAULT_CARDS in memory) toggles Amex Gold
  const afterTabB = toggleSavedCard('amex-gold', DEFAULT_CARDS);
  assert.equal(afterTabB.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(afterTabB.find((c) => c.id === 'amex-gold')?.enabled, false);

  // Re-reading storage confirms both edits survived
  const persisted = getSavedCards(DEFAULT_CARDS);
  assert.equal(persisted.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(persisted.find((c) => c.id === 'amex-gold')?.enabled, false);

  // Toggling Bilt again re-enables only Bilt
  const reEnabled = toggleSavedCard('bilt', DEFAULT_CARDS);
  assert.equal(reEnabled.find((c) => c.id === 'bilt')?.enabled, true);
  assert.equal(reEnabled.find((c) => c.id === 'amex-gold')?.enabled, false);
});

test('toggleSavedCard returns toggled list even when localStorage.setItem throws', () => {
  installMockStorage({ throwOnSet: true });

  const updated = toggleSavedCard('bilt', DEFAULT_CARDS, DEFAULT_CARDS);
  assert.equal(updated.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(updated.find((c) => c.id === 'amex-gold')?.enabled, undefined);

  // Toggling a different card preserves the earlier in-memory toggle instead of resetting from defaults
  const afterSecondCard = toggleSavedCard('amex-gold', DEFAULT_CARDS, updated);
  assert.equal(afterSecondCard.find((c) => c.id === 'bilt')?.enabled, false);
  assert.equal(afterSecondCard.find((c) => c.id === 'amex-gold')?.enabled, false);

  // Toggling Bilt again re-enables it from in-memory state even though storage writes keep failing
  const afterReEnable = toggleSavedCard('bilt', DEFAULT_CARDS, afterSecondCard);
  assert.equal(afterReEnable.find((c) => c.id === 'bilt')?.enabled, true);
  assert.equal(afterReEnable.find((c) => c.id === 'amex-gold')?.enabled, false);
});

test('getHiddenVenueIds falls back to [] on corrupt JSON, non-array, or non-string entries', () => {
  const { store } = installMockStorage();

  for (const bad of ['{bad', '{"v":1}', '42', 'null', '[1, "v-1"]', '["v-1", null]']) {
    store.set(HIDDEN_KEY, bad);
    assert.deepEqual(getHiddenVenueIds(), []);
  }

  store.set(HIDDEN_KEY, JSON.stringify(['v-1', 'v-2']));
  assert.deepEqual(getHiddenVenueIds(), ['v-1', 'v-2']);
});

test('subscribeStorageSync dispatches per-key handlers, handles event.key === null, and unsubscribes cleanly', () => {
  const { store } = installMockStorage();
  const win = installMockWindow();

  let cardsCalls = 0;
  let hiddenCalls = 0;
  let neighborhoodCalls = 0;

  const unsubscribe = subscribeStorageSync({
    onCardsChange: () => {
      cardsCalls += 1;
    },
    onHiddenChange: () => {
      hiddenCalls += 1;
    },
    onNeighborhoodChange: () => {
      neighborhoodCalls += 1;
    },
  });

  assert.equal(win.listenerCount('storage'), 1);

  win.dispatchStorageEvent(CARDS_STORAGE_KEY);
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [1, 0, 0]);

  win.dispatchStorageEvent(HIDDEN_KEY);
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [1, 1, 0]);

  win.dispatchStorageEvent(NEIGHBORHOOD_KEY);
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [1, 1, 1]);

  // Unrelated key is ignored
  win.dispatchStorageEvent('some_other_key');
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [1, 1, 1]);

  // localStorage.clear() in another tab fires event.key === null and triggers all three
  store.clear();
  win.dispatchStorageEvent(null);
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [2, 2, 2]);
  assert.deepEqual(getSavedCards(DEFAULT_CARDS), DEFAULT_CARDS);
  assert.deepEqual(getHiddenVenueIds(), []);
  assert.equal(getSavedNeighborhood(), null);

  // Unsubscribe removes the listener
  unsubscribe();
  assert.equal(win.listenerCount('storage'), 0);
  win.dispatchStorageEvent(CARDS_STORAGE_KEY);
  assert.deepEqual([cardsCalls, hiddenCalls, neighborhoodCalls], [2, 2, 2]);
});
