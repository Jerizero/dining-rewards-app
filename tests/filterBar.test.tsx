import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import type { SortMode } from '../src/types';

function renderFilterBar(
  root: ReturnType<typeof createRoot>,
  sortMode: SortMode,
  onSortModeChange: (m: SortMode) => void = () => {},
  options?: { locationLoading?: boolean }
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
        locationLoading={options?.locationLoading ?? false}
      />
    );
  });
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

describe('FilterBar sort selector accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('renders Sort: Top % and all five sort options with accessible Sort order label when sortMode is top-reward', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
      assert.ok(sortSelect, 'sort selector renders with Sort order aria-label');
      assert.equal(sortSelect.getAttribute('aria-label'), 'Sort order');
      assert.equal(sortSelect.getAttribute('title'), 'Sort order');
      assert.equal(sortSelect.value, 'top-reward');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Top %');
      assert.ok(
        (sortSelect.selectedOptions[0]?.textContent?.trim() ?? '').startsWith('Sort:'),
        'visible selected option starts with Sort: matching the Sort order accessible name'
      );

      const optionValues = Array.from(sortSelect.options).map((o) => o.value);
      assert.deepEqual(optionValues, ['top-reward', 'rating-desc', 'closest', 'price-asc', 'name']);

      const optionLabels = Array.from(sortSelect.options).map((o) => o.textContent?.trim());
      assert.deepEqual(optionLabels, [
        'Sort: Top %',
        'Sort: Highest Rated',
        'Sort: Closest',
        'Sort: Price ($–$$$$)',
        'Sort: Name (A–Z)',
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders Sort: Closest when sortMode is closest and exposes locating state while locationLoading is true', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'closest');

      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
      assert.ok(sortSelect, 'sort selector renders with Sort order aria-label');
      assert.equal(sortSelect.value, 'closest');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Closest');
      assert.equal(sortSelect.disabled, false);
      assert.equal(sortSelect.getAttribute('aria-busy'), 'false');

      await renderFilterBar(root, 'closest', () => {}, { locationLoading: true });
      assert.equal(sortSelect.disabled, true);
      assert.equal(sortSelect.getAttribute('aria-busy'), 'true');
      assert.equal(sortSelect.getAttribute('title'), 'Locating...');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('keeps value and visible option label aligned for price-asc, rating-desc, and name SortMode values', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'price-asc');
      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
      assert.ok(sortSelect, 'sort selector renders for price-asc sortMode');
      assert.equal(sortSelect.value, 'price-asc');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Price ($–$$$$)');

      await renderFilterBar(root, 'rating-desc');
      assert.equal(sortSelect.value, 'rating-desc');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Highest Rated');

      await renderFilterBar(root, 'name');
      assert.equal(sortSelect.value, 'name');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Name (A–Z)');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('updates sortMode via onSortModeChange and keeps selected option label aligned on change', async () => {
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

    try {
      await act(async () => root.render(<Wrapper />));

      const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
      assert.ok(sortSelect, 'sort selector renders');
      assert.equal(sortSelect.value, 'top-reward');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Top %');

      await act(async () => {
        setSelectValue(sortSelect, 'rating-desc');
      });
      assert.deepEqual(received, ['rating-desc']);
      assert.equal(sortSelect.value, 'rating-desc');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Highest Rated');

      await act(async () => {
        setSelectValue(sortSelect, 'closest');
      });
      assert.deepEqual(received, ['rating-desc', 'closest']);
      assert.equal(sortSelect.value, 'closest');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Closest');

      await act(async () => {
        setSelectValue(sortSelect, 'top-reward');
      });
      assert.deepEqual(received, ['rating-desc', 'closest', 'top-reward']);
      assert.equal(sortSelect.value, 'top-reward');
      assert.equal(sortSelect.selectedOptions[0]?.textContent?.trim(), 'Sort: Top %');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('resets inline filters and sortMode via fallback Reset handler when onResetFilters is omitted', async () => {
    const toggledPrices: string[] = [];
    let highRatedToggled = 0;
    let savedToggled = 0;
    let resetSortMode: SortMode | null = null;
    let clearedSearch: string | null = null;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <FilterBar
            searchQuery="ramen"
            onSearchChange={(q) => {
              clearedSearch = q;
            }}
            selectedCuisine="Japanese"
            onCuisineChange={() => {}}
            selectedNeighborhood="SoHo"
            onNeighborhoodChange={() => {}}
            neighborhoods={['All', 'SoHo']}
            openNowOnly={false}
            onToggleOpenNow={() => {}}
            platformFilter="inKind"
            onPlatformFilterChange={() => {}}
            selectedPrices={['$$', '$$$']}
            onTogglePrice={(p) => toggledPrices.push(p)}
            highRatedOnly={true}
            onToggleHighRated={() => {
              highRatedToggled += 1;
            }}
            savedOnly={true}
            onToggleSavedOnly={() => {
              savedToggled += 1;
            }}
            savedCount={2}
            sortMode="rating-desc"
            onSortModeChange={(m) => {
              resetSortMode = m;
            }}
          />
        );
      });

      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset button renders when inline filters and sortMode are active');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(clearedSearch, '');
      assert.deepEqual(toggledPrices, ['$$', '$$$']);
      assert.equal(highRatedToggled, 1);
      assert.equal(savedToggled, 1);
      assert.equal(resetSortMode, 'top-reward');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
