import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import type { SortMode, ViewMode } from '../src/types';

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

describe('FilterBar sort button accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('starts aria-label with "Top %" when sortMode is top-reward', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'top-reward');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Top %');
    assert.equal(ariaLabel, 'Top %, sorted by top reward. Switch to Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('starts aria-label with "Closest" when sortMode is closest', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'closest');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.equal(ariaLabel, 'Closest, sorted by distance. Switch to Top %');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps visible text and aria-label aligned for fallback SortMode values', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'price-asc');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders for fallback sortMode');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'fallback aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('toggles sortMode via onSortModeChange and updates aria-label on click', async () => {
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

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest']);
    assert.equal(sortBtn.textContent?.trim(), 'Closest');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Closest, sorted by distance. Switch to Top %');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest', 'top-reward']);
    assert.equal(sortBtn.textContent?.trim(), 'Top %');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('FilterBar List / Map view mode toggle', () => {
  it('renders List and Map toggle buttons with aria-pressed and switches modes while preserving filters', async () => {
    const modeHistory: ViewMode[] = [];
    function Wrapper() {
      const [viewMode, setViewMode] = useState<ViewMode>('list');
      const [searchQuery, setSearchQuery] = useState('Italian');
      const [openNowOnly, setOpenNowOnly] = useState(true);
      return (
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedCuisine="Italian"
          onCuisineChange={() => {}}
          selectedNeighborhood="Nolita"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All', 'Nolita']}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly((prev) => !prev)}
          platformFilter="Seated"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
          viewMode={viewMode}
          onViewModeChange={(next) => {
            modeHistory.push(next);
            setViewMode(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Wrapper />));

    const group = container.querySelector('[role="group"][aria-label="View mode"]');
    assert.ok(group, 'View mode toggle group renders');
    const buttons = Array.from(group.querySelectorAll('button'));
    assert.equal(buttons.length, 2, 'renders List and Map buttons');
    const [listBtn, mapBtn] = buttons;
    assert.equal(listBtn.textContent?.trim(), 'List');
    assert.equal(mapBtn.textContent?.trim(), 'Map');
    assert.equal(listBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'false');

    await act(async () => {
      mapBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(modeHistory, ['map']);
    assert.equal(listBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'true');

    // Filters stay intact after switching to Map
    const searchInput = container.querySelector<HTMLInputElement>('input[type="text"]');
    assert.equal(searchInput?.value, 'Italian');
    const selects = Array.from(container.querySelectorAll('select'));
    assert.equal(selects[0].value, 'Nolita');
    assert.equal(selects[1].value, 'Italian');
    assert.equal(selects[2].value, 'Seated');

    await act(async () => {
      listBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(modeHistory, ['map', 'list']);
    assert.equal(listBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'false');

    await act(async () => root.unmount());
    container.remove();
  });
});
