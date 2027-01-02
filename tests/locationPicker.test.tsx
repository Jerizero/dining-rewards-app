import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { buildNeighborhoodOptions } from '../src/utils/neighborhoods';
import {
  buildLocationAnchors,
  resolveEffectiveSortMode,
  resolveManualAnchor,
  validateLocationQuery,
} from '../src/utils/location';
import {
  getSavedManualLocation,
  MANUAL_LOCATION_KEY,
  saveManualLocation,
} from '../src/utils/storage';

type GeoSuccess = (pos: { coords: { latitude: number; longitude: number } }) => void;
type GeoError = (e: { code: number; PERMISSION_DENIED: number }) => void;

function installStorage(opts?: { throwOnGet?: boolean; throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => {
        if (opts?.throwOnGet) throw new Error('blocked');
        return store.get(k) ?? null;
      },
      setItem: (k: string, v: string) => {
        if (opts?.throwOnSet) throw new Error('QuotaExceededError');
        store.set(k, v);
      },
      removeItem: (k: string) => {
        if (opts?.throwOnSet) throw new Error('blocked');
        store.delete(k);
      },
      clear: () => store.clear(),
    },
  });
  return store;
}

function installGeo(impl: (ok: GeoSuccess, err: GeoError) => void) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: impl },
  });
}

function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

async function mountApp(): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => root.render(<App />));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Offline location centroids and validation', () => {
  const catalog = buildLocationAnchors(VENUES);

  it('computes NYC-bounded centroids for all normalized neighborhoods and catalog NYC ZIPs', () => {
    const expectedNeighborhoods = buildNeighborhoodOptions(VENUES).filter((n) => n !== 'All');
    assert.deepEqual(catalog.neighborhoodNames, expectedNeighborhoods);
    assert.ok(catalog.neighborhoodNames.length >= 35, `expected >=35 normalized neighborhoods, got ${catalog.neighborhoodNames.length}`);
    assert.ok(catalog.zips.size >= 250, `expected >=250 NYC catalog ZIPs, got ${catalog.zips.size}`);
    const wv = catalog.neighborhoods.get('West Village');
    assert.ok(wv && wv.lat > 40.72 && wv.lat < 40.75 && wv.lng > -74.02 && wv.lng < -73.99);
    const z10014 = catalog.zips.get('10014');
    assert.ok(z10014 && z10014.lat > 40.72 && z10014.lat < 40.75);
    assert.equal(resolveManualAnchor({ anchorType: 'zip', value: '90210' }, catalog), null);
    assert.equal(resolveManualAnchor({ anchorType: 'neighborhood', value: 'Atlantis' }, catalog), null);
  });

  it('validates valid, malformed, and unknown ZIP codes and supports resolveEffectiveSortMode', () => {
    const ok = validateLocationQuery('10014', catalog);
    assert.ok(ok.anchor && ok.anchor.kind === 'manual' && ok.anchor.label === '10014' && ok.error === null);
    assert.equal(resolveEffectiveSortMode('closest', ok.anchor), 'closest');
    assert.equal(resolveEffectiveSortMode('closest', null), 'top-reward');

    const badShort = validateLocationQuery('100', catalog);
    assert.equal(badShort.anchor, null);
    assert.match(badShort.error!, /5-digit NYC ZIP/);

    const badUnknown = validateLocationQuery('90210', catalog);
    assert.equal(badUnknown.anchor, null);
    assert.match(badUnknown.error!, /not in our NYC catalog/);
  });

  it('handles localStorage read/write failures without throwing', () => {
    const origErr = console.error;
    console.error = () => {};
    try {
      installStorage({ throwOnGet: true, throwOnSet: true });
      assert.equal(getSavedManualLocation(), null);
      assert.doesNotThrow(() => saveManualLocation({ anchorType: 'zip', value: '10014' }));
      assert.doesNotThrow(() => saveManualLocation(null));
    } finally {
      console.error = origErr;
    }
  });
});

describe('Offline neighborhood and NYC ZIP picker UI', () => {
  beforeEach(() => {
    installStorage();
  });
  afterEach(() => {
    installStorage();
  });

  it('recovers from GPS denial via Start somewhere else, validates invalid ZIP, selects 10014, and shows walking times', async () => {
    installGeo((_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 }));
    const { container, unmount } = await mountApp();
    try {
      const sortBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Switch to Closest"]')!;
      await act(async () => sortBtn.click());

      const startElseBtn = Array.from(container.querySelectorAll('[data-sticky-chrome] [role="status"] button')).find((b) =>
        b.textContent?.includes('Start somewhere else')
      ) as HTMLButtonElement | undefined;
      assert.ok(startElseBtn, 'Start somewhere else renders in locationNotice');

      await act(async () => startElseBtn.click());
      const dialog = container.querySelector('[role="dialog"][aria-label="Choose starting point"]');
      assert.ok(dialog, 'picker dialog opens');

      // Invalid ZIP shows inline helper and keeps feed in top-reward order
      const input = dialog.querySelector<HTMLInputElement>('input[aria-label="Neighborhood or NYC ZIP"]')!;
      const form = input.closest('form')!;
      await act(async () => {
        setInput(input, '90210');
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.ok(dialog.querySelector('[role="alert"]')?.textContent?.includes('90210'));
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by highest reward/);

      // Valid ZIP 10014 activates Closest sort, clears notice, updates header & status, renders walking time
      await act(async () => {
        setInput(input, '10014');
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(container.querySelector('[role="dialog"]'), null, 'picker closes on selection');
      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'locationNotice cleared');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to 10014/);
      assert.ok(container.querySelector('header button[aria-label="Near 10014"]'), 'header shows Near 10014');
      assert.ok(
        Array.from(container.querySelectorAll('article span.font-mono')).some((el) => /min walk|Steps away/.test(el.textContent ?? '')),
        'renders walking-time badge on nearby VenueCards'
      );
    } finally {
      await unmount();
    }
  });

  it('cancels pending GPS when manual anchor is chosen, supports Escape focus return, Clear location, and storage sync', async () => {
    let pendingOk: GeoSuccess | null = null;
    installGeo((ok) => { pendingOk = ok; });
    const store = installStorage();

    const { container, unmount } = await mountApp();
    try {
      // Open picker from Choose starting point trigger, press Escape -> closes and returns focus to trigger
      const trigger = container.querySelector<HTMLButtonElement>('header button[aria-label="Choose starting point"]')!;
      await act(async () => trigger.click());
      assert.ok(container.querySelector('[role="dialog"]'));
      await act(async () => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
      assert.equal(container.querySelector('[role="dialog"]'), null);
      assert.equal(document.activeElement, trigger, 'Escape returns focus to Choose starting point trigger');

      // Start pending GPS lookup, then pick West Village via picker before GPS resolves
      const sortBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Switch to Closest"]')!;
      await act(async () => sortBtn.click());
      assert.ok(pendingOk, 'GPS request is in flight');

      // Resolve first pending GPS
      await act(async () => {
        pendingOk!({ coords: { latitude: 40.7831, longitude: -73.9712 } });
      });

      // Now switch to manual West Village from Choose starting point picker
      await act(async () => trigger.click());
      const wvBtn = Array.from(container.querySelectorAll('[role="dialog"] ul button')).find(
        (b) => b.textContent?.trim() === 'West Village'
      ) as HTMLButtonElement;
      assert.ok(wvBtn, 'West Village option exists');
      await act(async () => wvBtn.click());
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to West Village/);
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'), 'header shows Near West Village');
      assert.ok(store.get(MANUAL_LOCATION_KEY)?.includes('West Village'), 'persisted to localStorage');

      // Clear location resets anchor and returns to Top %
      await act(async () => trigger.click());
      const clearBtn = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Clear location')
      ) as HTMLButtonElement;
      assert.ok(clearBtn, 'Clear location button renders');
      await act(async () => clearBtn.click());
      assert.equal(store.get(MANUAL_LOCATION_KEY), undefined, 'removed from localStorage');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by highest reward/);

      // Cross-tab storage event updates manual location
      store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'Williamsburg' }));
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: MANUAL_LOCATION_KEY }));
      });
      assert.ok(container.querySelector('header button[aria-label="Near Williamsburg"]'), 'synced from cross-tab storage event');

      // Use my location inside picker switches from manual anchor back to live GPS
      await act(async () => trigger.click());
      const useMyLocBtn = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Use my location')
      ) as HTMLButtonElement;
      assert.ok(useMyLocBtn, 'Use my location renders inside picker');
      await act(async () => useMyLocBtn.click());
      await act(async () => pendingOk!({ coords: { latitude: 40.7336, longitude: -74.0027 } }));
      assert.ok(container.querySelector('header button[aria-label="Near Me"]'), 'header returns to Near Me for live GPS');
      assert.equal(store.get(MANUAL_LOCATION_KEY), undefined, 'manual anchor cleared when switching to live GPS');
    } finally {
      await unmount();
    }
  });

  it('prevents stale in-flight GPS response from overwriting a manual anchor chosen while GPS is pending', async () => {
    let calls = 0;
    let pendingOk: GeoSuccess | null = null;
    installGeo((ok, err) => {
      calls += 1;
      if (calls === 1) err({ code: 1, PERMISSION_DENIED: 1 });
      else pendingOk = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      // 1. Trigger denied notice
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label*="Switch to Closest"]')!.click());
      // 2. Click Try again so GPS #2 is in flight
      const tryAgain = Array.from(container.querySelectorAll('[data-sticky-chrome] [role="status"] button')).find((b) =>
        b.textContent?.includes('Try again')
      ) as HTMLButtonElement;
      await act(async () => tryAgain.click());
      assert.ok(pendingOk, 'GPS retry is pending');

      // 3. Click Start somewhere else while GPS retry is pending and select Williamsburg
      const startElse = Array.from(container.querySelectorAll('[data-sticky-chrome] [role="status"] button')).find((b) =>
        b.textContent?.includes('Start somewhere else')
      ) as HTMLButtonElement;
      await act(async () => startElse.click());
      const wburg = Array.from(container.querySelectorAll('[role="dialog"] ul button')).find(
        (b) => b.textContent?.trim() === 'Williamsburg'
      ) as HTMLButtonElement;
      await act(async () => wburg.click());

      // 4. Now late GPS response resolves — must NOT overwrite Williamsburg!
      await act(async () => pendingOk!({ coords: { latitude: 40.7831, longitude: -73.9712 } }));
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to Williamsburg/);
      assert.ok(container.querySelector('header button[aria-label="Near Williamsburg"]'));
    } finally {
      await unmount();
    }
  });

  it('preserves a persisted manual anchor on reload even when geolocation permission is denied', async () => {
    const store = installStorage();
    store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'West Village' }));
    store.set('dining_arbitrage_view_state_v1', JSON.stringify({ sortMode: 'closest' }));
    const origPerms = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'denied' }) },
    });
    let geoCalls = 0;
    installGeo(() => { geoCalls += 1; });

    const { container, unmount } = await mountApp();
    try {
      assert.equal(geoCalls, 0, 'does not query GPS when manual anchor is persisted');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to West Village/);
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'));
    } finally {
      await unmount();
      if (origPerms) Object.defineProperty(navigator, 'permissions', origPerms);
      else delete (navigator as unknown as Record<string, unknown>).permissions;
    }
  });

  it('preserves manual anchor, localStorage, and closest sort when Use my location fails with denied or unavailable GPS', async () => {
    const store = installStorage();
    store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'West Village' }));
    store.set('dining_arbitrage_view_state_v1', JSON.stringify({ sortMode: 'closest' }));
    installGeo((_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 }));

    const { container, unmount } = await mountApp();
    try {
      const trigger = container.querySelector<HTMLButtonElement>('header button[aria-label="Choose starting point"]')!;

      // 1. Permission denied while West Village is active
      await act(async () => trigger.click());
      const useMyLocDenied = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Use my location')
      ) as HTMLButtonElement;
      assert.ok(useMyLocDenied, 'Use my location renders inside picker');
      await act(async () => useMyLocDenied.click());

      assert.ok(container.querySelector('[data-sticky-chrome] div[role="status"]'), 'shows GPS denied notice');
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'), 'keeps Near West Village in header');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to West Village/);
      assert.ok(store.get(MANUAL_LOCATION_KEY)?.includes('West Village'), 'keeps manual anchor in localStorage');

      // 2. Geolocation unavailable while West Village is active
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: undefined,
      });
      await act(async () => trigger.click());
      const useMyLocUnavailable = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Use my location')
      ) as HTMLButtonElement;
      await act(async () => useMyLocUnavailable.click());

      assert.ok(container.querySelector('[data-sticky-chrome] div[role="status"]'), 'shows GPS unavailable notice');
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'), 'keeps Near West Village when GPS is unavailable');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to West Village/);
      assert.ok(store.get(MANUAL_LOCATION_KEY)?.includes('West Village'), 'keeps manual anchor in localStorage when GPS is unavailable');
    } finally {
      await unmount();
    }
  });

  it('cancels in-flight GPS from cross-tab view-state sync or handleLocateMe when MANUAL_LOCATION_KEY syncs', async () => {
    const store = installStorage();
    const origPerms = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) },
    });
    let pendingOk: GeoSuccess | null = null;
    installGeo((ok) => {
      pendingOk = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      // 1. Cross-tab race: VIEW_STATE_KEY ('closest') arrives first, starting resumeClosestLocation GPS
      store.set('dining_arbitrage_view_state_v1', JSON.stringify({ sortMode: 'closest' }));
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: 'dining_arbitrage_view_state_v1' }));
      });
      assert.ok(pendingOk, 'resumeClosestLocation started GPS lookup');

      // 2. MANUAL_LOCATION_KEY ('West Village') arrives before GPS finishes
      store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'West Village' }));
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: MANUAL_LOCATION_KEY }));
      });
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'), 'applies synced manual anchor');

      // 3. Stale resumeClosestLocation GPS resolves — must NOT overwrite West Village or clear localStorage
      const staleResumeOk = pendingOk!;
      pendingOk = null;
      await act(async () => staleResumeOk({ coords: { latitude: 40.7831, longitude: -73.9712 } }));
      assert.ok(container.querySelector('header button[aria-label="Near West Village"]'), 'keeps Near West Village after stale resumeClosestLocation GPS');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to West Village/);
      assert.ok(store.get(MANUAL_LOCATION_KEY)?.includes('West Village'), 'preserves manual anchor in localStorage after stale resumeClosestLocation GPS');

      // 4. Cross-tab race during explicit handleLocateMe: start GPS, then another tab writes Williamsburg
      const trigger = container.querySelector<HTMLButtonElement>('header button[aria-label="Choose starting point"]')!;
      await act(async () => trigger.click());
      const useMyLocBtn = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Use my location')
      ) as HTMLButtonElement;
      await act(async () => useMyLocBtn.click());
      assert.ok(pendingOk, 'handleLocateMe started GPS lookup');

      store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'Williamsburg' }));
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: MANUAL_LOCATION_KEY }));
      });
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to Williamsburg/);

      const staleLocateOk = pendingOk!;
      await act(async () => staleLocateOk({ coords: { latitude: 40.7831, longitude: -73.9712 } }));
      assert.ok(container.querySelector('header button[aria-label="Near Williamsburg"]'), 'keeps Near Williamsburg after stale handleLocateMe GPS');
      assert.match(container.querySelector('main span[aria-live="polite"]')!.textContent!, /sorted by proximity to Williamsburg/);
      assert.ok(store.get(MANUAL_LOCATION_KEY)?.includes('Williamsburg'), 'preserves Williamsburg in localStorage after stale handleLocateMe GPS');
    } finally {
      await unmount();
      if (origPerms) Object.defineProperty(navigator, 'permissions', origPerms);
      else delete (navigator as unknown as Record<string, unknown>).permissions;
    }
  });

  it('keeps Near Me and the chosen area text visible on mobile viewports without responsive hidden classes', async () => {
    installStorage();
    const { container, unmount } = await mountApp();
    try {
      const nearMeBtn = container.querySelector<HTMLButtonElement>('header button[aria-label="Near Me"]')!;
      assert.ok(nearMeBtn, 'Near Me button renders');
      const nearMeSpan = nearMeBtn.querySelector('span');
      assert.ok(nearMeSpan, 'Near Me label span renders');
      assert.equal(nearMeSpan.textContent?.trim(), 'Near Me');
      assert.ok(!nearMeSpan.classList.contains('hidden'), 'Near Me label is not hidden on mobile');

      const trigger = container.querySelector<HTMLButtonElement>('header button[aria-label="Choose starting point"]')!;
      await act(async () => trigger.click());
      const wvBtn = Array.from(container.querySelectorAll('[role="dialog"] ul button')).find(
        (b) => b.textContent?.trim() === 'West Village'
      ) as HTMLButtonElement;
      await act(async () => wvBtn.click());

      const nearAreaBtn = container.querySelector<HTMLButtonElement>('header button[aria-label="Near West Village"]')!;
      assert.ok(nearAreaBtn, 'Near West Village button renders');
      const nearAreaSpan = nearAreaBtn.querySelector('span');
      assert.ok(nearAreaSpan, 'Near West Village label span renders');
      assert.equal(nearAreaSpan.textContent?.trim(), 'Near West Village');
      assert.ok(!nearAreaSpan.classList.contains('hidden'), 'chosen area label is not hidden on mobile');
    } finally {
      await unmount();
    }
  });

  it('cancels in-flight GPS and aligns sort when another tab clears MANUAL_LOCATION_KEY', async () => {
    const store = installStorage();
    store.set(MANUAL_LOCATION_KEY, JSON.stringify({ anchorType: 'neighborhood', value: 'West Village' }));
    store.set('dining_arbitrage_view_state_v1', JSON.stringify({ sortMode: 'closest' }));
    let pendingOk: GeoSuccess | null = null;
    installGeo((ok) => {
      pendingOk = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      // 1. Tab A has West Village active and starts an in-flight GPS lookup via "Use my location"
      const trigger = container.querySelector<HTMLButtonElement>('header button[aria-label="Choose starting point"]')!;
      await act(async () => trigger.click());
      const useMyLocBtn = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.textContent?.includes('Use my location')
      ) as HTMLButtonElement;
      await act(async () => useMyLocBtn.click());
      assert.ok(pendingOk, 'handleLocateMe started GPS lookup');

      // 2. Tab B runs "Clear location": removes MANUAL_LOCATION_KEY and sets view state to top-reward
      store.delete(MANUAL_LOCATION_KEY);
      store.set('dining_arbitrage_view_state_v1', JSON.stringify({ sortMode: 'top-reward' }));
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: MANUAL_LOCATION_KEY }));
      });

      const locatingBtnAfterClear = container.querySelector<HTMLButtonElement>('header button[aria-label="Locating nearby venues"]');
      assert.ok(locatingBtnAfterClear, 'location button remains in loading state until in-flight GPS settles');
      assert.equal(locatingBtnAfterClear.getAttribute('title'), 'Near Me', 'title reverts to Near Me after cross-tab manual clear');
      assert.equal(locatingBtnAfterClear.getAttribute('aria-pressed'), 'false');
      assert.doesNotMatch(
        container.querySelector('main span[aria-live="polite"]')!.textContent!,
        /sorted by proximity/,
        'sort aligns with top-reward after cross-tab manual clear'
      );

      // 3. Stale GPS resolves on Tab A — must NOT apply GPS, switch to closest, or cache GPS in sessionStorage
      const staleOk = pendingOk!;
      pendingOk = null;
      await act(async () => staleOk({ coords: { latitude: 40.7831, longitude: -73.9712 } }));

      const nearMeAfterStale = container.querySelector<HTMLButtonElement>('header button[aria-label="Near Me"]');
      assert.ok(nearMeAfterStale, 'header stays Near Me after stale GPS resolves');
      assert.equal(nearMeAfterStale.getAttribute('aria-pressed'), 'false');
      assert.doesNotMatch(
        container.querySelector('main span[aria-live="polite"]')!.textContent!,
        /sorted by proximity/,
        'stale GPS does not re-enable closest sort after cross-tab clear'
      );
      assert.equal(window.sessionStorage.getItem('dining_arbitrage_session_location_v1'), null, 'stale GPS does not cache session location after cross-tab clear');
      assert.equal(store.get(MANUAL_LOCATION_KEY), undefined, 'MANUAL_LOCATION_KEY remains unset');
      assert.match(store.get('dining_arbitrage_view_state_v1') ?? '', /"sortMode":"top-reward"/);

      // 4. Same race when Tab A had no anchor yet and started GPS via Near Me
      await act(async () => nearMeAfterStale.click());
      assert.ok(pendingOk, 'Near Me started a fresh GPS lookup');

      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: MANUAL_LOCATION_KEY }));
      });

      const staleOkNoAnchor = pendingOk!;
      await act(async () => staleOkNoAnchor({ coords: { latitude: 40.7831, longitude: -73.9712 } }));
      assert.equal(
        container.querySelector<HTMLButtonElement>('header button[aria-label="Near Me"]')?.getAttribute('aria-pressed'),
        'false',
        'stale GPS does not activate Near Me after cross-tab MANUAL_LOCATION_KEY removal'
      );
      assert.doesNotMatch(
        container.querySelector('main span[aria-live="polite"]')!.textContent!,
        /sorted by proximity/,
        'stale GPS does not sort by proximity after cross-tab MANUAL_LOCATION_KEY removal'
      );
    } finally {
      await unmount();
    }
  });
});
