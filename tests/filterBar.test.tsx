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

describe('FilterBar sort selector and accessible labels', () => {
  it('renders all five sort options with accessible Sort order label', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'top-reward');

    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
    assert.ok(sortSelect, 'sort selector renders with Sort order aria-label');
    assert.equal(sortSelect.value, 'top-reward');

    const optionValues = Array.from(sortSelect.options).map((o) => o.value);
    assert.deepEqual(optionValues, ['top-reward', 'rating-desc', 'closest', 'price-asc', 'name']);

    await act(async () => root.unmount());
    container.remove();
  });

  it('reflects closest and price-asc sortMode values in the sort selector', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'closest');
    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
    assert.ok(sortSelect, 'sort selector renders');
    assert.equal(sortSelect.value, 'closest');

    await renderFilterBar(root, 'price-asc');
    assert.equal(sortSelect.value, 'price-asc');

    await renderFilterBar(root, 'rating-desc');
    assert.equal(sortSelect.value, 'rating-desc');

    await act(async () => root.unmount());
    container.remove();
  });

  it('updates sortMode via onSortModeChange when selecting a new sort option', async () => {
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
    assert.ok(sortSelect, 'sort selector renders');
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

    await act(async () => root.unmount());
    container.remove();
  });
});
