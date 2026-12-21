import './domSetup';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { LOCATION_OFF_NOTICE, resolveEffectiveSortMode } from '../src/utils/location';

type GeoSuccess = (pos: { coords: { latitude: number; longitude: number } }) => void;
type GeoError = (e: { code: number; PERMISSION_DENIED: number }) => void;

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

function getSortSelect(container: HTMLElement): HTMLSelectElement {
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
  assert.ok(select, 'sort order select should exist');
  return select;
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
  it('only allows closest when userLocation is present and preserves other sort modes', () => {
    assert.equal(resolveEffectiveSortMode('closest', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('top-reward', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('rating-desc', null), 'rating-desc');
    assert.equal(resolveEffectiveSortMode('price-asc', null), 'price-asc');
    assert.equal(resolveEffectiveSortMode('name', null), 'name');
    assert.equal(resolveEffectiveSortMode('top-reward', { lat: 40.73, lng: -74.0 }), 'top-reward');
    assert.equal(resolveEffectiveSortMode('closest', { lat: 40.73, lng: -74.0 }), 'closest');
    assert.equal(resolveEffectiveSortMode('rating-desc', { lat: 40.73, lng: -74.0 }), 'rating-desc');
  });
});

describe('Closest toggle geolocation & unified reset', () => {
  beforeEach(() => {
    installLocalStorage();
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

      const sortSelect = getSortSelect(container);
      assert.equal(sortSelect.value, 'top-reward');

      await act(async () => {
        setSelectValue(sortSelect, 'closest');
      });

      assert.equal(getCalls(), 1, 'invokes getCurrentPosition once');
      assert.equal(sortSelect.disabled, true, 'sort select disabled while loading');
      assert.equal(sortSelect.getAttribute('aria-busy'), 'true', 'sort select sets aria-busy');
      const nearMeBtn = getNearMeButton(container);
      assert.equal(nearMeBtn.disabled, true, 'Near Me disabled while loading');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'true', 'Near Me sets aria-busy');

      // Duplicate selections/clicks while pending do not fire overlapping geolocation requests
      await act(async () => {
        setSelectValue(sortSelect, 'closest');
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

      assert.equal(getSortSelect(container).disabled, false);
      assert.equal(getSortSelect(container).getAttribute('aria-busy'), 'false');
      assert.equal(getSortSelect(container).value, 'closest');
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
        setSelectValue(getSortSelect(container), 'closest');
      });

      assert.equal(getCalls(), 1);
      assert.equal(getSortSelect(container).value, 'top-reward');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.doesNotMatch(getStatusBannerText(container), /sorted by proximity/);

      const notice = container.querySelector('main div[role="status"]');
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
      assert.equal(getSortSelect(container).value, 'closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'locationNotice cleared after grant');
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
        setSelectValue(getSortSelect(container), 'closest');
      });
      assert.equal(getCalls(), 1);
      assert.equal(getSortSelect(container).value, 'closest');

      // Reset button should appear in FilterBar purely because sortMode !== 'top-reward'
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset appears when sorted by Closest');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(getSortSelect(container).value, 'top-reward');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(getFilterBarResetButton(container), null, 'Reset hides after restoring defaults');

      // Selecting Closest again reuses preserved userLocation with no second browser prompt
      await act(async () => {
        setSelectValue(getSortSelect(container), 'closest');
      });
      assert.equal(getCalls(), 1, 'preserved userLocation avoids second geolocation prompt');
      assert.equal(getSortSelect(container).value, 'closest');

      // Apply filters to reach empty state, then use empty-state Reset All Filters
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const neighborhoodSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;

      await act(async () => {
        setSelectValue(cuisineSelect, 'Italian');
        setSelectValue(neighborhoodSelect, 'SoHo');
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
      assert.equal(cuisineSelect.value, 'All');
      assert.equal(neighborhoodSelect.value, 'All');
      assert.equal(programSelect.value, 'all');
      assert.equal(getSortSelect(container).value, 'top-reward');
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
        setSelectValue(getSortSelect(container), 'closest');
      });

      assert.ok(container.querySelector('main div[role="status"]'), 'locationNotice visible after denial');
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible when search is active');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(searchInput.value, '');
      assert.equal(container.querySelector('main div[role="status"]'), null, 'locationNotice cleared by FilterBar Reset');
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
        setSelectValue(getSortSelect(container), 'closest');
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

      assert.equal(getSortSelect(container).value, 'top-reward', 'stays in Top % after Reset');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'no location notice shown');

      // Selecting Closest later reuses the cached coordinates without re-prompting
      await act(async () => {
        setSelectValue(getSortSelect(container), 'closest');
      });
      assert.equal(getCalls(), 1, 'cached userLocation avoids a second geolocation prompt');
      assert.equal(getSortSelect(container).value, 'closest');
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
        setSelectValue(getSortSelect(container), 'closest');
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

      assert.equal(getSortSelect(container).value, 'top-reward');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'suppressed stale locationNotice after Reset');
    } finally {
      await unmount();
    }
  });
});
