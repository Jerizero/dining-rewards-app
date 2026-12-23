import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VENUES } from '../src/data/venues';
import { classifyOutsideNycRegion, normalizeNeighborhood } from '../src/utils/neighborhoods';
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

describe('NYC-only default scope, grouped areas, and regional recovery', () => {
  const fire = (el: HTMLSelectElement | HTMLInputElement, value: string, event: 'change' | 'input') => {
    const proto = el instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new window.Event(event, { bubbles: true }));
  };

  it('defaults to All NYC, renders borough optgroups, filters sub-regions, and recovers suburban searches', async () => {
    localStorage.clear();
    const nycCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) !== 'Outside NYC').length;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const area = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(area.value, 'All');
      assert.equal(area.options[0].textContent, 'All NYC');
      assert.deepEqual(Array.from(area.querySelectorAll('optgroup')).map((g) => g.label), ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island', 'Outside NYC']);
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${nycCount} NYC spots`));

      const cuisine = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const program = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      await act(async () => { fire(cuisine, 'Steakhouse', 'change'); fire(program, 'Bilt', 'change'); });
      assert.ok(!Array.from(container.querySelectorAll('article')).some((a) => a.textContent?.includes('Outside NYC')));

      const search = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => { fire(cuisine, 'All', 'change'); fire(program, 'all', 'change'); fire(search, 'The Stamford Diner', 'input'); });
      const recover = Array.from(container.querySelectorAll('main button')).find((b) => b.textContent?.includes('Include Outside NYC'))!;
      assert.ok(recover && recover.textContent?.includes('(1)'));
      await act(async () => recover.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      assert.ok(container.querySelector('main')!.textContent!.includes('The Stamford Diner'));

      await act(async () => fire(search, '', 'input'));
      assert.deepEqual([area.options[0].textContent, area.options[1].textContent], ['All Areas', 'All NYC']);
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${VENUES.length} spots`));

      await act(async () => toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      await act(async () => fire(area, 'New Jersey', 'change'));
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      const njCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) === 'Outside NYC' && classifyOutsideNycRegion(v.address) === 'New Jersey').length;
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${njCount} spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('honors legacy saved Outside NYC neighborhood on reload', async () => {
    localStorage.clear();
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('Outside NYC'));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      assert.equal(container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'Outside NYC');
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      const outsideCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) === 'Outside NYC').length;
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${outsideCount} spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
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
