import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VENUES } from '../src/data/venues';
import { normalizeNeighborhood } from '../src/utils/neighborhoods';
import { VALID_CUISINES, VALID_PLATFORMS, VIEW_STATE_KEY } from '../src/utils/storage';
import type { CuisineType, Neighborhood, SortMode } from '../src/types';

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

    await renderFilterBar(root, 'closest');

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

function setInputVal(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 18 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 2 after All Cuisines', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

      const triggers = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]');
      const cuisinesBtn = triggers[1];
      assert.ok(cuisinesBtn, 'cuisine popover trigger renders');
      assert.equal(cuisinesBtn.textContent?.trim(), 'All Cuisines');

      await act(async () => {
        cuisinesBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const dialog = container.querySelector('[role="dialog"][aria-label="Filter cuisines"]');
      assert.ok(dialog, 'cuisines popover dialog renders');

      const labels = Array.from(dialog.querySelectorAll('label')).map((l) => l.textContent?.trim());
      const expectedCuisines = [...VALID_CUISINES].slice(1);

      assert.equal(labels.length, 18);
      assert.deepEqual(labels, expectedCuisines);
      assert.equal(labels[1], 'Japanese');
      assert.equal(labels[2], 'Cocktails & Bar');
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

describe('FilterBar multi-select popovers and removable active chips', () => {
  it('supports search, Space/Enter checkbox toggling, Escape focus restoration, outside-click dismissal, chip removal, and Reset', async () => {
    function Wrapper() {
      const [areas, setAreas] = useState<Neighborhood[]>([]);
      const [cuisines, setCuisines] = useState<CuisineType[]>([]);
      return (
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedNeighborhoods={areas}
          onNeighborhoodsChange={setAreas}
          selectedCuisines={cuisines}
          onCuisinesChange={setCuisines}
          neighborhoods={['All', 'West Village', 'SoHo', 'East Village']}
          neighborhoodCounts={{ 'West Village': 100, SoHo: 44, 'East Village': 91 }}
          cuisineCounts={{ Italian: 50, Japanese: 30 }}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Wrapper />));

      const triggers = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]');
      const areasBtn = triggers[0];
      const cuisinesBtn = triggers[1];
      assert.equal(areasBtn.textContent?.trim(), 'All Areas');
      assert.equal(cuisinesBtn.textContent?.trim(), 'All Cuisines');

      // Open Areas popover, filter via search, toggle via Enter and Space
      await act(async () => {
        areasBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const areaDialog = container.querySelector('[role="dialog"][aria-label="Filter areas"]');
      assert.ok(areaDialog, 'Areas popover dialog opens');
      assert.ok(areaDialog.textContent?.includes('100'), 'shows live venue count for West Village');

      const areaSearch = areaDialog.querySelector<HTMLInputElement>('input[type="text"]');
      assert.ok(areaSearch, 'Areas popover renders search input');
      await act(async () => setInputVal(areaSearch, 'village'));
      assert.equal(areaDialog.querySelectorAll('input[type="checkbox"]').length, 2, 'filters areas by query');

      const wvCheckbox = areaDialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0];
      await act(async () => {
        wvCheckbox.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(areasBtn.textContent?.trim(), 'West Village');

      await act(async () => setInputVal(areaSearch, 'soho'));
      const sohoCheckbox = areaDialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      await act(async () => {
        sohoCheckbox.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });
      assert.equal(areasBtn.textContent?.trim(), 'West Village +1');

      // Escape closes popover and restores focus to trigger button
      await act(async () => {
        document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(container.querySelector('[role="dialog"]'), null, 'Escape closes open popover');
      assert.equal(document.activeElement, areasBtn, 'Escape restores focus to trigger button');

      // Open Cuisines popover and dismiss by clicking outside without stealing focus
      await act(async () => {
        cuisinesBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('[role="dialog"][aria-label="Filter cuisines"]'));
      const outsideBtn = document.createElement('button');
      document.body.appendChild(outsideBtn);
      outsideBtn.focus();
      await act(async () => {
        outsideBtn.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
      });
      assert.equal(container.querySelector('[role="dialog"]'), null, 'outside click dismisses popover');
      assert.equal(document.activeElement, outsideBtn, 'outside click does not steal focus');
      outsideBtn.remove();

      // Remove a single active chip
      const removeWv = container.querySelector<HTMLButtonElement>('button[aria-label="Remove West Village"]');
      assert.ok(removeWv, 'renders removable chip for West Village');
      await act(async () => {
        removeWv.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(areasBtn.textContent?.trim(), 'SoHo');
      assert.equal(container.querySelector('button[aria-label="Remove West Village"]'), null);

      // Reset clears remaining chips
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset button renders when chips are active');
      await act(async () => {
        resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(areasBtn.textContent?.trim(), 'All Areas');
      assert.equal(container.querySelector('[data-active-filter-chips]'), null);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('filters App venues by OR within facet and AND across facets, and restores legacy localStorage string', async () => {
    localStorage.clear();
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('West Village'));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const triggers = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]');
      const areasBtn = triggers[0];
      const cuisinesBtn = triggers[1];
      assert.equal(areasBtn.textContent?.trim(), 'West Village', 'restores legacy single-string neighborhood');

      // Add SoHo to Areas
      await act(async () => {
        areasBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const sohoLabel = Array.from(container.querySelectorAll('[role="dialog"] label')).find((l) =>
        l.textContent?.includes('SoHo')
      );
      assert.ok(sohoLabel, 'SoHo option renders in Areas popover');
      await act(async () => {
        sohoLabel.querySelector('input')!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(areasBtn.textContent?.trim(), 'West Village +1');
      assert.deepEqual(
        JSON.parse(localStorage.getItem(VIEW_STATE_KEY) ?? '{}').selectedNeighborhoods,
        ['West Village', 'SoHo']
      );

      // Select Italian and Japanese in Cuisines
      await act(async () => {
        cuisinesBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      for (const cuisine of ['Italian', 'Japanese']) {
        const label = Array.from(container.querySelectorAll('[role="dialog"] label')).find((l) =>
          l.textContent?.includes(cuisine)
        );
        assert.ok(label, `${cuisine} option renders in Cuisines popover`);
        await act(async () => {
          label.querySelector('input')!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
      }
      assert.equal(cuisinesBtn.textContent?.trim(), 'Italian +1');

      const expectedCount = VENUES.filter(
        (v) =>
          ['West Village', 'SoHo'].includes(normalizeNeighborhood(v.neighborhood)) &&
          ['Italian', 'Japanese'].includes(v.cuisine)
      ).length;
      const summaryText = container.querySelector('main span[aria-live="polite"]')?.textContent ?? '';
      assert.ok(
        summaryText.includes(`of ${expectedCount} spots`),
        `expected result counter to include "of ${expectedCount} spots", got "${summaryText}"`
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
