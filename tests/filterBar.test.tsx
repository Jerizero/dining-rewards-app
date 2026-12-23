import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import type { SortMode } from '../src/types';
import { VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';

function renderFilterBar(
  root: ReturnType<typeof createRoot>,
  sortMode: SortMode,
  onSortModeChange: (m: SortMode) => void = () => {}
) {
  return act(async () => {
    root.render(
      <FilterBar
        searchQuery=""
        onSearchChange={() => {}}
        selectedCuisine="All"
        onCuisineChange={() => {}}
        selectedNeighborhood="All"
        onNeighborhoodChange={() => {}}
        neighborhoods={['All']}
        openNowOnly={false}
        onToggleOpenNow={() => {}}
        platformFilter="all"
        onPlatformFilterChange={() => {}}
        sortMode={sortMode}
        onSortModeChange={onSortModeChange}
      />
    );
  });
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

describe('FilterBar sort, rating, and price controls', () => {
  it('renders a native Sort order select with all five sort options and reflects sortMode', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'top-reward');

    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
    assert.ok(sortSelect, 'sort select renders with Sort order aria-label');
    assert.equal(sortSelect.value, 'top-reward');

    const options = Array.from(sortSelect.options).map((o) => ({ value: o.value, label: o.textContent?.trim() }));
    assert.deepEqual(options, [
      { value: 'top-reward', label: 'Top %' },
      { value: 'closest', label: 'Closest' },
      { value: 'rating-desc', label: 'Rating' },
      { value: 'price-asc', label: 'Price: Low-High' },
      { value: 'name', label: 'Name' },
    ]);

    await renderFilterBar(root, 'closest');
    assert.equal(sortSelect.value, 'closest');

    await renderFilterBar(root, 'rating-desc');
    assert.equal(sortSelect.value, 'rating-desc');

    await renderFilterBar(root, 'price-asc');
    assert.equal(sortSelect.value, 'price-asc');

    await renderFilterBar(root, 'name');
    assert.equal(sortSelect.value, 'name');

    await act(async () => root.unmount());
    container.remove();
  });

  it('calls onSortModeChange when selecting new sort modes', async () => {
    const received: SortMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<SortMode>('top-reward');
      return (
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode={mode}
          onSortModeChange={(next) => {
            received.push(next);
            setMode(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Wrapper />));

    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
    assert.ok(sortSelect, 'sort select renders');
    assert.equal(sortSelect.value, 'top-reward');

    await act(async () => {
      setSelectValue(sortSelect, 'rating-desc');
    });
    assert.deepEqual(received, ['rating-desc']);
    assert.equal(sortSelect.value, 'rating-desc');

    await act(async () => {
      setSelectValue(sortSelect, 'closest');
    });
    assert.deepEqual(received, ['rating-desc', 'closest']);
    assert.equal(sortSelect.value, 'closest');

    await act(async () => {
      setSelectValue(sortSelect, 'top-reward');
    });
    assert.deepEqual(received, ['rating-desc', 'closest', 'top-reward']);
    assert.equal(sortSelect.value, 'top-reward');

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders Minimum rating select and inline price tier toggle buttons with aria-pressed', async () => {
    const toggled: string[] = [];
    const ratings: Array<number | null> = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          selectedPrices={['$', '$$']}
          onTogglePrice={(p) => toggled.push(p)}
          minRating={4}
          onMinRatingChange={(r) => ratings.push(r)}
          sortMode="top-reward"
          onSortModeChange={() => {}}
        />
      );
    });

    const ratingSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]');
    assert.ok(ratingSelect, 'Minimum rating select renders');
    assert.equal(ratingSelect.value, '4');
    assert.deepEqual(
      Array.from(ratingSelect.options).map((o) => o.value),
      ['', '4', '4.5']
    );

    await act(async () => {
      setSelectValue(ratingSelect, '4.5');
    });
    assert.deepEqual(ratings, [4.5]);

    const priceGroup = container.querySelector('[role="group"][aria-label="Price tier"]');
    assert.ok(priceGroup, 'price tier group renders');
    const priceButtons = Array.from(priceGroup.querySelectorAll('button'));
    assert.deepEqual(
      priceButtons.map((b) => ({ text: b.textContent?.trim(), pressed: b.getAttribute('aria-pressed') })),
      [
        { text: '$', pressed: 'true' },
        { text: '$$', pressed: 'true' },
        { text: '$$$', pressed: 'false' },
        { text: '$$$$', pressed: 'false' },
      ]
    );

    await act(async () => {
      priceButtons[2].click();
    });
    assert.deepEqual(toggled, ['$$$']);

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 19 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 3', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

      const cuisineSelect = container.querySelector('select[aria-label="Cuisine"]');
      assert.ok(cuisineSelect, 'cuisine select renders');

      const options = Array.from(cuisineSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 19);
      assert.deepEqual(values, [...VALID_CUISINES]);
      assert.equal(values[2], 'Japanese');
      assert.equal(values[3], 'Cocktails & Bar');
      assert.equal(labels[0], 'All Cuisines');
      assert.deepEqual(labels.slice(1), [...VALID_CUISINES].slice(1));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders all 6 rewards program options from VALID_PLATFORMS with formatted labels', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

      const platformSelect = container.querySelector('select[aria-label="Rewards Program"]');
      assert.ok(platformSelect, 'rewards program select renders');

      const options = Array.from(platformSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 6);
      assert.deepEqual(values, [...VALID_PLATFORMS]);
      assert.deepEqual(labels, [
        'All Programs',
        'inKind',
        'Seated',
        'Bilt Dining',
        'Blackbird',
        'Resy Rewards',
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
