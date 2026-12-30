import './domSetup';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import {
  compareVenueEntries,
  getSortBannerLabel,
  matchesMinRating,
  matchesPriceFilter,
  type SortableVenueEntry,
} from '../src/utils/venueFilters';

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

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function getStatusBannerText(container: HTMLElement): string {
  const main = container.querySelector('main');
  const statusSpan = main?.querySelector('span[aria-live="polite"]');
  assert.ok(statusSpan, 'status banner should exist');
  return statusSpan.textContent ?? '';
}

function getPriceButton(container: HTMLElement, tier: '$' | '$$' | '$$$' | '$$$$'): HTMLButtonElement {
  const group = container.querySelector('[role="group"][aria-label="Price tier"]');
  assert.ok(group, 'price tier group should exist');
  const btn = Array.from(group.querySelectorAll('button')).find((b) => b.textContent?.trim() === tier);
  assert.ok(btn, `price button ${tier} should exist`);
  return btn;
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

describe('venueFilters pure helpers', () => {
  it('matchesPriceFilter matches all tiers when empty and only selected tiers when non-empty', () => {
    assert.equal(matchesPriceFilter('$', []), true);
    assert.equal(matchesPriceFilter('$$$$', []), true);
    assert.equal(matchesPriceFilter('$', ['$', '$$']), true);
    assert.equal(matchesPriceFilter('$$', ['$', '$$']), true);
    assert.equal(matchesPriceFilter('$$$', ['$', '$$']), false);
    assert.equal(matchesPriceFilter('$$$$', ['$', '$$']), false);
  });

  it('matchesMinRating excludes unrated venues when a threshold is active', () => {
    assert.equal(matchesMinRating(undefined, null), true);
    assert.equal(matchesMinRating(3.5, null), true);
    assert.equal(matchesMinRating(undefined, 4), false);
    assert.equal(matchesMinRating(Number.NaN, 4), false);
    assert.equal(matchesMinRating(3.9, 4), false);
    assert.equal(matchesMinRating(4.0, 4), true);
    assert.equal(matchesMinRating(4.4, 4.5), false);
    assert.equal(matchesMinRating(4.5, 4.5), true);
  });

  it('compareVenueEntries sorts deterministically across all five sort modes', () => {
    const entries: SortableVenueEntry[] = [
      {
        venue: { name: 'Zebra Bistro', priceRange: '$$$', rating: 4.5, reviewCount: 100 },
        distance: 1.5,
        stack: { rawPercentValue: 35 },
      },
      {
        venue: { name: 'Alpha Cafe', priceRange: '$', rating: 4.5, reviewCount: 500 },
        distance: undefined,
        stack: { rawPercentValue: 20 },
      },
      {
        venue: { name: 'Midtown Grill', priceRange: '$', rating: 4.5, reviewCount: 500 },
        distance: 0.4,
        stack: { rawPercentValue: 30 },
      },
      {
        venue: { name: 'Unrated Spot', priceRange: '$$', rating: undefined, reviewCount: undefined },
        distance: 0.8,
        stack: { rawPercentValue: 50 },
      },
      {
        venue: { name: 'Beta Sushi', priceRange: '$$$$', rating: 4.8, reviewCount: 50 },
        distance: undefined,
        stack: { rawPercentValue: 15 },
      },
    ];

    const byTopReward = [...entries].sort((a, b) => compareVenueEntries(a, b, 'top-reward')).map((e) => e.venue.name);
    assert.deepEqual(byTopReward, ['Unrated Spot', 'Zebra Bistro', 'Midtown Grill', 'Alpha Cafe', 'Beta Sushi']);

    const byClosest = [...entries].sort((a, b) => compareVenueEntries(a, b, 'closest')).map((e) => e.venue.name);
    assert.deepEqual(byClosest, ['Midtown Grill', 'Unrated Spot', 'Zebra Bistro', 'Alpha Cafe', 'Beta Sushi']);

    const byRating = [...entries].sort((a, b) => compareVenueEntries(a, b, 'rating-desc')).map((e) => e.venue.name);
    assert.deepEqual(byRating, ['Beta Sushi', 'Midtown Grill', 'Alpha Cafe', 'Zebra Bistro', 'Unrated Spot']);

    const byPrice = [...entries].sort((a, b) => compareVenueEntries(a, b, 'price-asc')).map((e) => e.venue.name);
    assert.deepEqual(byPrice, ['Midtown Grill', 'Alpha Cafe', 'Unrated Spot', 'Zebra Bistro', 'Beta Sushi']);

    const byName = [...entries].sort((a, b) => compareVenueEntries(a, b, 'name')).map((e) => e.venue.name);
    assert.deepEqual(byName, ['Alpha Cafe', 'Beta Sushi', 'Midtown Grill', 'Unrated Spot', 'Zebra Bistro']);
  });

  it('getSortBannerLabel describes all five sort modes accurately', () => {
    assert.equal(getSortBannerLabel('top-reward', 'all'), ' sorted by highest reward');
    assert.equal(getSortBannerLabel('top-reward', 'Seated'), ' sorted by highest Seated reward');
    assert.equal(getSortBannerLabel('closest', 'all'), ' sorted by proximity');
    assert.equal(getSortBannerLabel('rating-desc', 'all'), ' sorted by highest rating');
    assert.equal(getSortBannerLabel('price-asc', 'all'), ' sorted by price (low to high)');
    assert.equal(getSortBannerLabel('name', 'all'), ' sorted by name');
  });
});

describe('App price, rating, sort, and reset integration', () => {
  beforeEach(() => {
    installLocalStorage();
  });

  it('filters by price tiers and restores all venues when toggled off', async () => {
    const { container, unmount } = await mountApp();
    try {
      const expectedTier1 = VENUES.filter((v) => v.priceRange === '$').length;
      const expectedTier1And2 = VENUES.filter((v) => v.priceRange === '$' || v.priceRange === '$$').length;

      assert.ok(getStatusBannerText(container).includes(`of ${VENUES.length} spots`));

      const btn1 = getPriceButton(container, '$');
      const btn2 = getPriceButton(container, '$$');

      await act(async () => {
        btn1.click();
      });
      assert.equal(btn1.getAttribute('aria-pressed'), 'true');
      assert.ok(getStatusBannerText(container).includes(`of ${expectedTier1} spots`));

      await act(async () => {
        btn2.click();
      });
      assert.equal(btn2.getAttribute('aria-pressed'), 'true');
      assert.ok(getStatusBannerText(container).includes(`of ${expectedTier1And2} spots`));

      // Toggling both off restores all venues
      await act(async () => {
        btn1.click();
        btn2.click();
      });
      assert.equal(btn1.getAttribute('aria-pressed'), 'false');
      assert.equal(btn2.getAttribute('aria-pressed'), 'false');
      assert.ok(getStatusBannerText(container).includes(`of ${VENUES.length} spots`));
    } finally {
      await unmount();
    }
  });

  it('filters by minimum rating and excludes unrated venues', async () => {
    const { container, unmount } = await mountApp();
    try {
      const expected40 = VENUES.filter((v) => typeof v.rating === 'number' && v.rating >= 4).length;
      const expected45 = VENUES.filter((v) => typeof v.rating === 'number' && v.rating >= 4.5).length;

      const ratingSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]')!;
      assert.ok(ratingSelect, 'Minimum rating select exists');

      await act(async () => {
        setSelectValue(ratingSelect, '4');
      });
      assert.ok(getStatusBannerText(container).includes(`of ${expected40} spots`));

      await act(async () => {
        setSelectValue(ratingSelect, '4.5');
      });
      assert.ok(getStatusBannerText(container).includes(`of ${expected45} spots`));

      await act(async () => {
        setSelectValue(ratingSelect, '');
      });
      assert.ok(getStatusBannerText(container).includes(`of ${VENUES.length} spots`));
    } finally {
      await unmount();
    }
  });

  it('switches sort modes deterministically, updates banner copy, and resets pagination & filters', async () => {
    const { container, unmount } = await mountApp();
    try {
      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
      const ratingSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]')!;
      const btn1 = getPriceButton(container, '$');

      // Load more to test pagination reset
      const loadMoreBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Load 40 More Spots')
      );
      assert.ok(loadMoreBtn, 'Load 40 More Spots button renders');
      await act(async () => {
        loadMoreBtn.click();
      });
      assert.ok(getStatusBannerText(container).includes('Showing 80 of'), 'pagination expanded to 80');

      // Changing price resets visibleCount back to 40
      await act(async () => {
        btn1.click();
      });
      assert.ok(getStatusBannerText(container).includes('Showing 40 of'), 'pagination resets to 40 on price filter');

      // Switch sort modes and verify banner & ordering
      await act(async () => {
        setSelectValue(sortSelect, 'rating-desc');
      });
      assert.match(getStatusBannerText(container), /sorted by highest rating/);

      await act(async () => {
        setSelectValue(sortSelect, 'price-asc');
      });
      assert.match(getStatusBannerText(container), /sorted by price \(low to high\)/);

      await act(async () => {
        setSelectValue(sortSelect, 'name');
      });
      assert.match(getStatusBannerText(container), /sorted by name/);
      const names = Array.from(container.querySelectorAll('article a.font-display')).map((a) => a.textContent ?? '');
      for (let i = 1; i < names.length; i++) {
        assert.ok(
          names[i - 1].localeCompare(names[i]) <= 0,
          `expected alphabetical order: "${names[i - 1]}" <= "${names[i]}"`
        );
      }

      // Apply rating + price and verify FilterBar Reset clears both
      await act(async () => {
        setSelectValue(ratingSelect, '4.5');
      });
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]')!;
      assert.ok(resetBtn, 'FilterBar Reset appears when price/rating/sort active');
      await act(async () => {
        resetBtn.click();
      });
      assert.equal(btn1.getAttribute('aria-pressed'), 'false');
      assert.equal(ratingSelect.value, '');
      assert.equal(sortSelect.value, 'top-reward');
      assert.ok(getStatusBannerText(container).includes(`of ${VENUES.length} spots sorted by highest reward`));

      // Empty-state Reset All Filters also clears price and rating
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        btn1.click();
        setSelectValue(ratingSelect, '4.5');
        setter.call(searchInput, 'zzzz-no-venue-matches');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });

      const emptyResetBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Reset All Filters')
      )!;
      assert.ok(emptyResetBtn, 'empty state Reset All Filters renders');
      await act(async () => {
        emptyResetBtn.click();
      });
      assert.equal(btn1.getAttribute('aria-pressed'), 'false');
      assert.equal(ratingSelect.value, '');
      assert.equal(sortSelect.value, 'top-reward');
    } finally {
      await unmount();
    }
  });

  it('persists selectedPrices and minRating across reload and syncs across tabs', async () => {
    const first = await mountApp();
    try {
      const btn2 = getPriceButton(first.container, '$$');
      const ratingSelect = first.container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]')!;
      await act(async () => {
        btn2.click();
        setSelectValue(ratingSelect, '4.5');
      });
      assert.equal(btn2.getAttribute('aria-pressed'), 'true');
      assert.equal(ratingSelect.value, '4.5');
    } finally {
      await first.unmount();
    }

    // Remount restores persisted price tier and minimum rating
    const second = await mountApp();
    try {
      const btn2 = getPriceButton(second.container, '$$');
      const btn3 = getPriceButton(second.container, '$$$');
      const ratingSelect = second.container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]')!;
      assert.equal(btn2.getAttribute('aria-pressed'), 'true');
      assert.equal(btn3.getAttribute('aria-pressed'), 'false');
      assert.equal(ratingSelect.value, '4.5');

      // Cross-tab update syncs selectedPrices and minRating
      localStorage.setItem(
        'dining_arbitrage_view_state_v1',
        JSON.stringify({ selectedPrices: ['$$$'], minRating: 4 })
      );
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: 'dining_arbitrage_view_state_v1',
            storageArea: window.localStorage,
          })
        );
      });
      assert.equal(btn2.getAttribute('aria-pressed'), 'false');
      assert.equal(btn3.getAttribute('aria-pressed'), 'true');
      assert.equal(ratingSelect.value, '4');

      // Cross-tab clear resets selectedPrices and minRating
      localStorage.clear();
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: null,
            storageArea: window.localStorage,
          })
        );
      });
      assert.equal(btn3.getAttribute('aria-pressed'), 'false');
      assert.equal(ratingSelect.value, '');
    } finally {
      await second.unmount();
    }
  });

  it('preserves non-closest sort modes when clicking Clear location', async () => {
    const prevGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: (pos: { coords: { latitude: number; longitude: number } }) => void) => {
          ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
        },
      },
    });

    const { container, unmount } = await mountApp();
    try {
      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
      await act(async () => {
        setSelectValue(sortSelect, 'closest');
      });
      assert.equal(sortSelect.value, 'closest');

      await act(async () => {
        setSelectValue(sortSelect, 'rating-desc');
      });
      assert.equal(sortSelect.value, 'rating-desc');

      const clearBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Clear location')
      );
      assert.ok(clearBtn, 'Clear location button renders while coordinates are cached');
      await act(async () => {
        clearBtn.click();
      });

      assert.equal(sortSelect.value, 'rating-desc', 'Clear location must not overwrite Rating sort');
      assert.match(getStatusBannerText(container), /sorted by highest rating/);
    } finally {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: prevGeo,
      });
      await unmount();
    }
  });
});
