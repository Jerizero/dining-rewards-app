import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { USER_CARDS, VENUES } from '../src/data/venues';
import { calculateBestStack } from '../src/utils/calculator';
import {
  LOCATION_ERROR_NOTICE,
  LOCATION_OFF_NOTICE,
  LOCATION_TIMEOUT_NOTICE,
  LOCATION_UNAVAILABLE_NOTICE,
  hasReliableCoordinates,
  locationOutcome,
  queryGeolocationPermission,
  requestLocation,
  resolveEffectiveSortMode,
} from '../src/utils/location';
import {
  SESSION_LOCATION_KEY,
  VIEW_STATE_KEY,
  saveSessionLocation,
} from '../src/utils/storage';

type GeoSuccess = (pos: { coords: { latitude: number; longitude: number } }) => void;
type GeoError = (e: { code: number; PERMISSION_DENIED: number; TIMEOUT?: number }) => void;

function installLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  });
}

function installGeolocation(
  impl: (ok: GeoSuccess, err: GeoError) => void
) {
  let calls = 0;
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(ok: GeoSuccess, err: GeoError) {
        calls += 1;
        impl(ok, err);
      },
    },
  });
  return () => calls;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function parseDistanceMiles(text: string): number {
  if (text.trim() === 'Steps away') return 0;
  const match = text.match(/([\d.]+)\s*mi/);
  assert.ok(match, `expected formatted distance badge, got: "${text}"`);
  return parseFloat(match[1]);
}

function getSortButton(container: HTMLElement): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>(
    'button[aria-label*="Switch to Closest"], button[aria-label*="Switch to Top %"], button[aria-label="Locating to sort by closest"]'
  );
  assert.ok(btn, 'sort toggle button should exist');
  return btn;
}

function getNearMeButton(container: HTMLElement): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('header button')) as HTMLButtonElement[];
  const btn = buttons.find((b) => b.textContent?.includes('Near Me') || b.getAttribute('aria-busy') === 'true');
  assert.ok(btn, 'Near Me button should exist');
  return btn;
}

function getStatusBannerText(container: HTMLElement): string {
  const main = container.querySelector('main');
  const statusSpan = main?.querySelector('span[aria-live="polite"]');
  assert.ok(statusSpan, 'status banner should exist');
  return statusSpan.textContent ?? '';
}

function getFilterBarResetButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
}

function getClearLocationButton(container: HTMLElement): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
      b.textContent?.includes('Clear location')
    ) ?? null
  );
}

function hasAnyDistanceBadge(container: HTMLElement): boolean {
  return Array.from(container.querySelectorAll('article span.font-mono')).some((el) =>
    /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
  );
}

async function mountApp(): Promise<{ container: HTMLDivElement; root: Root; unmount: () => Promise<void> }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  return {
    container,
    root,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('resolveEffectiveSortMode', () => {
  it('only allows closest when userLocation is present', () => {
    assert.equal(resolveEffectiveSortMode('closest', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('top-reward', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('top-reward', { lat: 40.73, lng: -74.0 }), 'top-reward');
    assert.equal(resolveEffectiveSortMode('closest', { lat: 40.73, lng: -74.0 }), 'closest');
  });
});

describe('Closest toggle geolocation & unified reset', () => {
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalGeolocationDescriptor = Object.getOwnPropertyDescriptor(navigator, 'geolocation');

  beforeEach(() => {
    installLocalStorage();
  });

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
    if (originalGeolocationDescriptor) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocationDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>).geolocation;
    }
  });

  it('requests geolocation on Closest toggle, locks duplicate clicks while pending, and keeps top-reward order until resolved', async () => {
    let pendingResolve: GeoSuccess | null = null;
    const getCalls = installGeolocation((ok) => {
      pendingResolve = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      const initialCardNames = Array.from(container.querySelectorAll('article a.font-display')).map((a) => a.textContent);
      assert.ok(initialCardNames.length > 0, 'renders initial venue cards');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);

      const sortBtn = getSortButton(container);
      assert.equal(sortBtn.textContent?.trim(), 'Top %');

      await act(async () => {
        sortBtn.click();
      });

      assert.equal(getCalls(), 1, 'invokes getCurrentPosition once');
      assert.equal(sortBtn.disabled, true, 'sort toggle disabled while loading');
      assert.equal(sortBtn.getAttribute('aria-busy'), 'true', 'sort toggle sets aria-busy');
      const nearMeBtn = getNearMeButton(container);
      assert.equal(nearMeBtn.disabled, true, 'Near Me disabled while loading');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'true', 'Near Me sets aria-busy');

      // Duplicate clicks while pending do not fire overlapping geolocation requests
      await act(async () => {
        sortBtn.click();
        nearMeBtn.click();
      });
      assert.equal(getCalls(), 1, 'no overlapping geolocation calls while loading');

      // Feed remains in top-reward order and status never falsely claims proximity
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.doesNotMatch(getStatusBannerText(container), /sorted by proximity/);
      const pendingCardNames = Array.from(container.querySelectorAll('article a.font-display')).map((a) => a.textContent);
      assert.deepEqual(pendingCardNames, initialCardNames, 'order stays top-reward while pending');

      // Resolve with West Village coordinates
      assert.ok(pendingResolve, 'geolocation callback captured');
      await act(async () => {
        pendingResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });

      assert.equal(getSortButton(container).disabled, false);
      assert.equal(getSortButton(container).getAttribute('aria-busy'), 'false');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);

      // Every rendered VenueCard has a distance badge and distances increase monotonically
      const cards = Array.from(container.querySelectorAll('article'));
      assert.equal(cards.length, 40, 'renders first 40 cards');
      const distances = cards.map((card) => {
        const badge = Array.from(card.querySelectorAll('span.font-mono')).find((el) =>
          /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
        );
        assert.ok(badge, 'every visible VenueCard should display a formatted distance badge');
        return parseDistanceMiles(badge.textContent ?? '');
      });
      for (let i = 1; i < distances.length; i++) {
        assert.ok(
          distances[i] >= distances[i - 1],
          `distances must be monotonic: card ${i - 1} (${distances[i - 1]}) <= card ${i} (${distances[i]})`
        );
      }
    } finally {
      await unmount();
    }
  });

  it('keeps top-reward order and shows amber notice with working Try again when geolocation is denied', async () => {
    let shouldGrant = false;
    const getCalls = installGeolocation((ok, err) => {
      if (shouldGrant) {
        ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      } else {
        err({ code: 1, PERMISSION_DENIED: 1 });
      }
    });

    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getSortButton(container).click();
      });

      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.doesNotMatch(getStatusBannerText(container), /sorted by proximity/);

      const notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
      assert.ok(notice, 'amber locationNotice renders');
      assert.ok(notice.textContent?.includes(LOCATION_OFF_NOTICE));

      const tryAgainBtn = Array.from(notice.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try again')
      );
      assert.ok(tryAgainBtn, 'Try again button renders in notice');

      // Grant on retry
      shouldGrant = true;
      await act(async () => {
        tryAgainBtn.click();
      });

      assert.equal(getCalls(), 2);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);
      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'locationNotice cleared after grant');
    } finally {
      await unmount();
    }
  });

  it('unifies FilterBar Reset and empty-state Reset All Filters while preserving granted userLocation', async () => {
    const getCalls = installGeolocation((ok) => {
      ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
    });

    const { container, unmount } = await mountApp();
    try {
      assert.equal(getFilterBarResetButton(container), null, 'Reset hidden when no filters or proximity sort active');

      // Switch to Closest with no other filters active
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');

      // Reset button should appear in FilterBar purely because sortMode !== 'top-reward'
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset appears when sorted by Closest');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(getFilterBarResetButton(container), null, 'Reset hides after restoring defaults');

      // Toggling Closest again reuses preserved userLocation with no second browser prompt
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1, 'preserved userLocation avoids second geolocation prompt');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');

      // Apply filters to reach empty state, then use empty-state Reset All Filters
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      const [areasTrigger, cuisinesTrigger] = Array.from(
        container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      );
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;

      await act(async () => {
        areasTrigger.click();
      });
      const sohoCheckbox = Array.from(container.querySelectorAll('[role="dialog"] label'))
        .find((l) => l.textContent?.includes('SoHo'))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(sohoCheckbox, 'SoHo option renders in Areas popover');
      await act(async () => {
        sohoCheckbox.click();
      });
      await act(async () => {
        cuisinesTrigger.click();
      });
      const italianCheckbox = Array.from(container.querySelectorAll('[role="dialog"] label'))
        .find((l) => l.textContent?.includes('Italian'))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(italianCheckbox, 'Italian option renders in Cuisines popover');
      await act(async () => {
        italianCheckbox.click();
      });

      await act(async () => {
        setSelectValue(programSelect, 'inKind');
        setInputValue(searchInput, 'zzzz-no-venue-matches-this-query');
      });

      const emptyResetBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Reset All Filters')
      );
      assert.ok(emptyResetBtn, 'empty state Reset All Filters renders');

      await act(async () => {
        emptyResetBtn.click();
      });

      assert.equal(searchInput.value, '');
      assert.equal(cuisinesTrigger.textContent?.trim(), 'All Cuisines');
      assert.equal(areasTrigger.textContent?.trim(), 'All Areas');
      assert.equal(programSelect.value, 'all');
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(getFilterBarResetButton(container), null);
    } finally {
      await unmount();
    }
  });

  it('clears stale locationNotice when clicking FilterBar Reset', async () => {
    installGeolocation((_ok, err) => {
      err({ code: 1, PERMISSION_DENIED: 1 });
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });
      await act(async () => {
        getSortButton(container).click();
      });

      assert.ok(container.querySelector('[data-sticky-chrome] div[role="status"]'), 'locationNotice visible after denial');
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible when search is active');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(searchInput.value, '');
      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'locationNotice cleared by FilterBar Reset');
    } finally {
      await unmount();
    }
  });

  it('does not switch to Closest if Reset is clicked while geolocation is pending, but still caches granted coordinates', async () => {
    let pendingResolve: GeoSuccess | null = null;
    const getCalls = installGeolocation((ok) => {
      pendingResolve = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });

      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.ok(pendingResolve, 'geolocation request is pending');

      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible while search is active');
      await act(async () => {
        resetBtn.click();
      });

      assert.equal(searchInput.value, '');

      // Grant after Reset was clicked
      await act(async () => {
        pendingResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %', 'stays in Top % after Reset');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'no location notice shown');

      // Toggling Closest later reuses the cached coordinates without re-prompting
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1, 'cached userLocation avoids a second geolocation prompt');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);
    } finally {
      await unmount();
    }
  });

  it('does not show stale locationNotice if Reset is clicked while geolocation is pending and then denied', async () => {
    let pendingReject: GeoError | null = null;
    const getCalls = installGeolocation((_ok, err) => {
      pendingReject = err;
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });

      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.ok(pendingReject, 'geolocation request is pending');

      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible while search is active');
      await act(async () => {
        resetBtn.click();
      });

      // Deny after Reset was clicked
      await act(async () => {
        pendingReject!({ code: 1, PERMISSION_DENIED: 1 });
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'suppressed stale locationNotice after Reset');
    } finally {
      await unmount();
    }
  });

  it('maps all four geolocation failure branches in requestLocation and locationOutcome', async () => {
    assert.deepEqual(
      await requestLocation({
        getCurrentPosition: (_ok, err) => err({ code: 1, PERMISSION_DENIED: 1 }),
      }),
      { kind: 'denied' }
    );
    assert.deepEqual(await requestLocation(undefined), { kind: 'unavailable' });
    assert.deepEqual(
      await requestLocation({
        getCurrentPosition: (_ok, err) => err({ code: 3, PERMISSION_DENIED: 1, TIMEOUT: 3 }),
      }),
      { kind: 'timeout' }
    );
    assert.deepEqual(
      await requestLocation({
        getCurrentPosition: (_ok, err) => err({ code: 3, PERMISSION_DENIED: 1 }),
      }),
      { kind: 'timeout' }
    );
    assert.deepEqual(
      await requestLocation({
        getCurrentPosition: (_ok, err) => err({ code: 2, PERMISSION_DENIED: 1 }),
      }),
      { kind: 'error' }
    );

    assert.deepEqual(locationOutcome({ kind: 'denied' }), {
      userLocation: null,
      notice: LOCATION_OFF_NOTICE,
      canRetry: true,
    });
    assert.deepEqual(locationOutcome({ kind: 'unavailable' }), {
      userLocation: null,
      notice: LOCATION_UNAVAILABLE_NOTICE,
      canRetry: false,
    });
    assert.deepEqual(locationOutcome({ kind: 'timeout' }), {
      userLocation: null,
      notice: LOCATION_TIMEOUT_NOTICE,
      canRetry: true,
    });
    assert.deepEqual(locationOutcome({ kind: 'error' }), {
      userLocation: null,
      notice: LOCATION_ERROR_NOTICE,
      canRetry: true,
    });
    assert.equal(
      new Set([
        LOCATION_OFF_NOTICE,
        LOCATION_UNAVAILABLE_NOTICE,
        LOCATION_TIMEOUT_NOTICE,
        LOCATION_ERROR_NOTICE,
      ]).size,
      4,
      'all four geolocation error notices are distinct'
    );
  });

  it('syncs Near Me highlight with Closest, reuses cached coordinates, and clears location via active Near Me or Clear location', async () => {
    const getCalls = installGeolocation((ok) => {
      ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
    });

    const { container, unmount } = await mountApp();
    try {
      const nearMeBtn = getNearMeButton(container);
      assert.equal(nearMeBtn.getAttribute('aria-pressed'), 'false');
      assert.ok(!nearMeBtn.className.includes('bg-sky-500/20'));
      assert.equal(getClearLocationButton(container), null);

      // 1. Click Near Me -> grants location, activates both Near Me and Closest
      await act(async () => {
        nearMeBtn.click();
      });
      assert.equal(getCalls(), 1);
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'true');
      assert.ok(getNearMeButton(container).className.includes('bg-sky-500/20'));
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.ok(getClearLocationButton(container), 'Clear location button renders when userLocation is set');
      assert.ok(hasAnyDistanceBadge(container), 'venue distance badges render');

      // 2. Switch to Top % -> Near Me loses active highlight, cached coordinates stay available
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'false');
      assert.ok(!getNearMeButton(container).className.includes('bg-sky-500/20'));
      assert.ok(getClearLocationButton(container), 'Clear location stays available while coordinates are cached');

      // 3. Click Near Me while coordinates are cached -> switches back to Closest without a second GPS call
      await act(async () => {
        getNearMeButton(container).click();
      });
      assert.equal(getCalls(), 1, 'cached Near Me click does not re-query geolocation');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'true');
      assert.ok(getNearMeButton(container).className.includes('bg-sky-500/20'));

      // 4. FilterBar Reset drops Near Me active highlight while keeping coordinates cached
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn);
      await act(async () => {
        resetBtn.click();
      });
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'false');
      assert.ok(!getNearMeButton(container).className.includes('bg-sky-500/20'));

      // Switch back via Near Me (still cached)
      await act(async () => {
        getNearMeButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'true');

      // 5. Clicking active Near Me clears location, removes distances and Clear location button
      await act(async () => {
        getNearMeButton(container).click();
      });
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'false');
      assert.ok(!getNearMeButton(container).className.includes('bg-sky-500/20'));
      assert.equal(getClearLocationButton(container), null, 'Clear location hidden after active Near Me click');
      assert.equal(hasAnyDistanceBadge(container), false, 'venue distances removed after clearing location');

      // 6. Re-acquire location and clear via the inline Clear location button
      await act(async () => {
        getNearMeButton(container).click();
      });
      assert.equal(getCalls(), 2, 're-queries geolocation after location was cleared');
      assert.ok(hasAnyDistanceBadge(container));
      const clearBtn = getClearLocationButton(container);
      assert.ok(clearBtn);

      await act(async () => {
        clearBtn.click();
      });
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'false');
      assert.equal(getClearLocationButton(container), null);
      assert.equal(hasAnyDistanceBadge(container), false);
    } finally {
      await unmount();
    }
  });

  it('shows distinct timeout and error notices with Try again, and hides Try again when geolocation is unavailable', async () => {
    let mode: 'timeout' | 'error' = 'timeout';
    installGeolocation((_ok, err) => {
      if (mode === 'timeout') {
        err({ code: 3, PERMISSION_DENIED: 1, TIMEOUT: 3 });
      } else {
        err({ code: 2, PERMISSION_DENIED: 1 });
      }
    });

    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getNearMeButton(container).click();
      });
      let notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
      assert.ok(notice?.textContent?.includes(LOCATION_TIMEOUT_NOTICE));
      let tryAgainBtn = Array.from(notice!.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try again')
      );
      assert.ok(tryAgainBtn, 'Try again renders on timeout');

      mode = 'error';
      await act(async () => {
        tryAgainBtn!.click();
      });
      notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
      assert.ok(notice?.textContent?.includes(LOCATION_ERROR_NOTICE));
      tryAgainBtn = Array.from(notice!.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try again')
      );
      assert.ok(tryAgainBtn, 'Try again renders on generic error');

      // Simulate browser without geolocation support
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: undefined,
      });
      await act(async () => {
        tryAgainBtn!.click();
      });
      notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
      assert.ok(notice?.textContent?.includes(LOCATION_UNAVAILABLE_NOTICE));
      const unavailableRetry = Array.from(notice!.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try again')
      );
      assert.equal(unavailableRetry, undefined, 'Try again is hidden when geolocation is unavailable');
    } finally {
      await unmount();
    }
  });

  it('never renders distances or Clear location beside Location is off after clearing and retrying into denied', async () => {
    let mode: 'grant' | 'timeout' | 'denied' = 'grant';
    installGeolocation((ok, err) => {
      if (mode === 'grant') {
        ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      } else if (mode === 'timeout') {
        err({ code: 3, PERMISSION_DENIED: 1, TIMEOUT: 3 });
      } else {
        err({ code: 1, PERMISSION_DENIED: 1 });
      }
    });

    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getSortButton(container).click();
      });
      assert.ok(hasAnyDistanceBadge(container));
      assert.ok(getClearLocationButton(container));

      await act(async () => {
        getClearLocationButton(container)!.click();
      });
      assert.equal(hasAnyDistanceBadge(container), false);

      mode = 'timeout';
      await act(async () => {
        getNearMeButton(container).click();
      });
      const tryAgainBtn = Array.from(container.querySelectorAll('[data-sticky-chrome] div[role="status"] button')).find((b) =>
        b.textContent?.includes('Try again')
      ) as HTMLButtonElement;
      assert.ok(tryAgainBtn);

      mode = 'denied';
      await act(async () => {
        tryAgainBtn.click();
      });
      const notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
      assert.ok(notice?.textContent?.includes(LOCATION_OFF_NOTICE));
      assert.equal(hasAnyDistanceBadge(container), false, 'no venue distances rendered beside Location is off');
      assert.equal(getClearLocationButton(container), null, 'Clear location not shown when location is off');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'false');
    } finally {
      await unmount();
    }
  });

  it('excludes placeholder Times Square coordinates from Midtown Near Me top results and Steps away badges', async () => {
    installGeolocation((ok) => {
      ok({ coords: { latitude: 40.758, longitude: -73.9855 } });
    });

    const venueById = new Map(VENUES.map((v) => [v.id, v]));
    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getNearMeButton(container).click();
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);

      const cards = Array.from(container.querySelectorAll('article'));
      assert.equal(cards.length, 40, 'renders first 40 Midtown Near Me cards');

      const cardIds = cards.map((card) => {
        const link = card.querySelector<HTMLAnchorElement>('a[data-venue-primary-link]');
        assert.ok(link, 'card has primary venue link');
        return link.getAttribute('data-venue-primary-link')!;
      });

      const placeholderCards = cardIds.filter((id) => {
        const venue = venueById.get(id);
        return venue !== undefined && !hasReliableCoordinates(venue);
      });
      assert.equal(
        placeholderCards.length,
        0,
        `expected zero placeholder Blackbird venues on Midtown Near Me page 1, found: ${placeholderCards.join(', ')}`
      );

      // Genuine Midtown venues near Times Square rank at the top
      const topNames = cards.slice(0, 10).map((card) => card.querySelector('a.font-display')?.textContent?.trim());
      assert.ok(
        topNames.some((name) => name?.includes("Junior's")),
        `expected Junior's near Times Square in top 10, got: ${topNames.join(', ')}`
      );

      // Every visible geocoded card has a distance badge in non-decreasing order
      const distances = cards.map((card) => {
        const badge = Array.from(card.querySelectorAll('span.font-mono')).find((el) =>
          /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
        );
        assert.ok(badge, 'geocoded Midtown card displays a formatted distance badge');
        return parseDistanceMiles(badge.textContent ?? '');
      });
      for (let i = 1; i < distances.length; i++) {
        assert.ok(
          distances[i] >= distances[i - 1],
          `distances must be monotonic: card ${i - 1} (${distances[i - 1]}) <= card ${i} (${distances[i]})`
        );
      }
    } finally {
      await unmount();
    }
  });

  it('orders geocoded Long Island City venues ahead of ungeocoded Blackbird venues without fake 2.1 mi badges', async () => {
    installGeolocation((ok) => {
      ok({ coords: { latitude: 40.7447, longitude: -73.9485 } });
    });

    const venueById = new Map(VENUES.map((v) => [v.id, v]));
    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getNearMeButton(container).click();
      });

      const [areasTrigger] = Array.from(
        container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      );
      assert.ok(areasTrigger, 'areas filter popover trigger should exist');
      await act(async () => {
        areasTrigger.click();
      });
      const licCheckbox = Array.from(container.querySelectorAll('[role="dialog"] label'))
        .find((l) => l.textContent?.includes('Long Island City'))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(licCheckbox, 'Long Island City option renders in Areas popover');
      await act(async () => {
        licCheckbox.click();
      });

      // Load remaining spots so all Long Island City venues are rendered
      const loadMoreBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
        b.textContent?.includes('Load 40 More Spots')
      );
      if (loadMoreBtn) {
        await act(async () => {
          loadMoreBtn.click();
        });
      }

      const cards = Array.from(container.querySelectorAll('article'));
      const expectedLicVenues = VENUES.filter((v) => v.neighborhood === 'Long Island City');
      const expectedGeocodedCount = expectedLicVenues.filter((v) => hasReliableCoordinates(v)).length;
      const expectedPlaceholderCount = expectedLicVenues.length - expectedGeocodedCount;
      assert.equal(cards.length, expectedLicVenues.length, 'renders all Long Island City venues');
      assert.ok(expectedGeocodedCount > 0 && expectedPlaceholderCount > 0, 'LIC has both geocoded and placeholder venues');

      const cardMeta = cards.map((card) => {
        const id = card.querySelector<HTMLAnchorElement>('a[data-venue-primary-link]')!.getAttribute('data-venue-primary-link')!;
        const venue = venueById.get(id)!;
        const badge = Array.from(card.querySelectorAll('span.font-mono')).find((el) =>
          /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
        );
        return {
          id,
          venue,
          reliable: hasReliableCoordinates(venue),
          badgeText: badge?.textContent?.trim() ?? null,
          rawPercentValue: calculateBestStack(venue, USER_CARDS, false).rawPercentValue,
        };
      });

      // All geocoded LIC venues come first with monotonically non-decreasing distance badges
      const geocodedSlice = cardMeta.slice(0, expectedGeocodedCount);
      for (const item of geocodedSlice) {
        assert.equal(item.reliable, true, `expected geocoded venue ahead of placeholders, got ${item.venue.name}`);
        assert.ok(item.badgeText, `expected distance badge on geocoded venue ${item.venue.name}`);
      }
      const geocodedDistances = geocodedSlice.map((item) => parseDistanceMiles(item.badgeText!));
      for (let i = 1; i < geocodedDistances.length; i++) {
        assert.ok(
          geocodedDistances[i] >= geocodedDistances[i - 1],
          `geocoded LIC distances must be monotonic: ${geocodedDistances[i - 1]} <= ${geocodedDistances[i]}`
        );
      }

      // All ungeocoded Blackbird LIC venues come after, with no fake distance badge, sorted by descending rawPercentValue
      const placeholderSlice = cardMeta.slice(expectedGeocodedCount);
      assert.equal(placeholderSlice.length, expectedPlaceholderCount);
      for (let i = 0; i < placeholderSlice.length; i++) {
        const item = placeholderSlice[i];
        assert.equal(item.reliable, false, `expected placeholder venue in trailing block, got ${item.venue.name}`);
        assert.equal(item.badgeText, null, `expected no distance badge (e.g. 2.1 mi) on ${item.venue.name}, got ${item.badgeText}`);
        if (i > 0) {
          assert.ok(
            item.rawPercentValue <= placeholderSlice[i - 1].rawPercentValue,
            `placeholder LIC venues must sort by descending reward yield: ${placeholderSlice[i - 1].rawPercentValue} >= ${item.rawPercentValue}`
          );
        }
      }
    } finally {
      await unmount();
    }
  });
});

describe('Geolocation auto-resume, session cache, and reconciliation', () => {
  const origLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const origSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const origGeo = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const origPerms = Object.getOwnPropertyDescriptor(navigator, 'permissions');
  const restore = (obj: object, key: string, desc: PropertyDescriptor | undefined) => {
    if (desc) Object.defineProperty(obj, key, desc);
    else delete (obj as Record<string, unknown>)[key];
  };

  function installSessionStorage() {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true, writable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k), clear: () => store.clear(),
      },
    });
  }

  function installPermissions(state: 'granted' | 'prompt' | 'denied' | 'throw' | 'missing') {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: state === 'missing' ? undefined : { query: async () => { if (state === 'throw') throw new Error('unsupported'); return { state }; } },
    });
  }

  beforeEach(() => { installLocalStorage(); installSessionStorage(); });
  afterEach(() => {
    restore(globalThis, 'localStorage', origLocal);
    restore(globalThis, 'sessionStorage', origSession);
    restore(navigator, 'geolocation', origGeo);
    restore(navigator, 'permissions', origPerms);
  });

  it('queryGeolocationPermission returns granted, prompt, denied, or unsupported safely', async () => {
    assert.equal(await queryGeolocationPermission({ query: async () => ({ state: 'granted' }) }), 'granted');
    assert.equal(await queryGeolocationPermission({ query: async () => ({ state: 'prompt' }) }), 'prompt');
    assert.equal(await queryGeolocationPermission({ query: async () => ({ state: 'denied' }) }), 'denied');
    assert.equal(await queryGeolocationPermission({ query: async () => { throw new Error('fail'); } }), 'unsupported');
    installPermissions('missing');
    assert.equal(await queryGeolocationPermission(), 'unsupported');
  });

  it('hydrates Closest immediately from sessionStorage on reload and refreshes granted coordinates in background', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
    saveSessionLocation({ lat: 40.7336, lng: -74.0027 });
    installPermissions('granted');
    let pendingOk: GeoSuccess | null = null;
    const getCalls = installGeolocation((ok) => { pendingOk = ok; });

    const { container, unmount } = await mountApp();
    try {
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'true');
      assert.ok(getClearLocationButton(container) && hasAnyDistanceBadge(container));
      assert.equal(getCalls(), 1, 'triggers background GPS refresh');

      await act(async () => { pendingOk!({ coords: { latitude: 40.758, longitude: -73.9855 } }); });
      const cached = JSON.parse(sessionStorage.getItem(SESSION_LOCATION_KEY) || 'null');
      assert.deepEqual({ lat: cached.lat, lng: cached.lng }, { lat: 40.758, lng: -73.9855 });
    } finally { await unmount(); }
  });

  it('auto-resumes Closest in a fresh tab without sessionStorage when permission is granted', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
    installPermissions('granted');
    const getCalls = installGeolocation((ok) => ok({ coords: { latitude: 40.7336, longitude: -74.0027 } }));

    const { container, unmount } = await mountApp();
    try {
      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.equal(getNearMeButton(container).getAttribute('aria-pressed'), 'true');
      assert.ok(hasAnyDistanceBadge(container) && sessionStorage.getItem(SESSION_LOCATION_KEY));
    } finally { await unmount(); }
  });

  it('reconciles persisted closest to top-reward without prompting when permission is denied or prompt', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest', openNowOnly: true }));
    saveSessionLocation({ lat: 40.7336, lng: -74.0027 });
    installPermissions('denied');
    const deniedCalls = installGeolocation(() => {});
    const deniedMount = await mountApp();
    try {
      assert.equal(deniedCalls(), 0);
      assert.equal(getSortButton(deniedMount.container).textContent?.trim(), 'Top %');
      assert.equal(sessionStorage.getItem(SESSION_LOCATION_KEY), null);
      assert.deepEqual(JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}'), { sortMode: 'top-reward', openNowOnly: true });
    } finally { await deniedMount.unmount(); }

    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
    installPermissions('prompt');
    const promptCalls = installGeolocation(() => {});
    const promptMount = await mountApp();
    try {
      assert.equal(promptCalls(), 0);
      assert.equal(getSortButton(promptMount.container).textContent?.trim(), 'Top %');
      assert.equal(JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}').sortMode, 'top-reward');
    } finally { await promptMount.unmount(); }
  });

  it('discards pending mount GPS callback after Top %, Clear location, Reset, or unmount', async () => {
    for (const action of ['top', 'clear', 'reset', 'unmount'] as const) {
      localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
      saveSessionLocation({ lat: 40.7336, lng: -74.0027 });
      installPermissions('granted');
      let pendingOk: GeoSuccess | null = null;
      installGeolocation((ok) => { pendingOk = ok; });
      const { container, unmount } = await mountApp();
      try {
        assert.ok(pendingOk, `mount GPS pending for ${action}`);
        if (action === 'top') await act(async () => { getSortButton(container).click(); });
        else if (action === 'clear') await act(async () => { getClearLocationButton(container)!.click(); });
        else if (action === 'reset') await act(async () => { getFilterBarResetButton(container)!.click(); });
        else await unmount();

        const beforeSession = sessionStorage.getItem(SESSION_LOCATION_KEY);
        await act(async () => { pendingOk!({ coords: { latitude: 40.758, longitude: -73.9855 } }); });
        assert.equal(sessionStorage.getItem(SESSION_LOCATION_KEY), beforeSession, `late callback ignored after ${action}`);
        if (action !== 'unmount') assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      } finally { if (action !== 'unmount') await unmount(); }
    }
  });

  it('auto-resumes or reconciles when another tab writes sortMode closest via storage event', async () => {
    installPermissions('granted');
    const getCalls = installGeolocation((ok) => ok({ coords: { latitude: 40.7336, longitude: -74.0027 } }));
    const { container, unmount } = await mountApp();
    try {
      localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
      await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY, storageArea: window.localStorage })); });
      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');

      await act(async () => { getClearLocationButton(container)!.click(); });
      installPermissions('prompt');
      localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ sortMode: 'closest' }));
      await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY, storageArea: window.localStorage })); });
      assert.equal(getCalls(), 1, 'no prompt triggered on cross-tab sync when permission is prompt');
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.equal(JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}').sortMode, 'top-reward');
    } finally { await unmount(); }
  });
});
