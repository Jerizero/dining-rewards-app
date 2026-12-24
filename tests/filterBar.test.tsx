import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import type { DiningProgram, SortMode } from '../src/types';
import { ALL_DINING_PROGRAMS, VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';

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

  it('toggles dining programs via Programs (M/5) popover without resetting filters and keeps Reset scoped to feed filters', async () => {
    let openedModal = 0;
    function Wrapper() {
      const [search, setSearch] = useState('pasta');
      const [programs, setPrograms] = useState<DiningProgram[]>([...ALL_DINING_PROGRAMS]);
      return (
        <FilterBar
          searchQuery={search}
          onSearchChange={setSearch}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
          enabledPrograms={new Set<DiningProgram>(programs)}
          onToggleProgram={(program) =>
            setPrograms((prev) =>
              prev.includes(program) ? prev.filter((p) => p !== program) : [...prev, program]
            )
          }
          onOpenProgramsModal={() => {
            openedModal += 1;
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Wrapper />));

      const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Programs (5/5)')
      );
      assert.ok(trigger, 'Programs (5/5) quick-toggle trigger renders');
      assert.equal(trigger.getAttribute('aria-expanded'), 'false');

      await act(async () => trigger.click());
      assert.equal(trigger.getAttribute('aria-expanded'), 'true');
      const popover = container.querySelector('#filterbar-programs-popover');
      assert.ok(popover, 'programs popover renders');

      const toggles = Array.from(popover.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
      assert.equal(toggles.length, 5);
      await act(async () => toggles[0].click());
      assert.equal(toggles[0].getAttribute('aria-pressed'), 'false');
      assert.ok(trigger.textContent?.includes('Programs (4/5)'), 'count updates live to 4/5');
      assert.equal(
        container.querySelector<HTMLInputElement>('input[type="text"]')?.value,
        'pasta',
        'toggling a program preserves active search query'
      );

      // Escape closes popover and restores focus to trigger
      await act(async () => {
        document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(container.querySelector('#filterbar-programs-popover'), null);
      assert.equal(document.activeElement, trigger);

      // Reset clears search filter without wiping saved dining programs
      const resetBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Reset')
      );
      assert.ok(resetBtn, 'Reset button renders when search is active');
      await act(async () => resetBtn.click());
      assert.equal(container.querySelector<HTMLInputElement>('input[type="text"]')?.value, '');
      assert.ok(trigger.textContent?.includes('Programs (4/5)'), 'Reset never wipes saved program memberships');

      // Reopen popover and jump to Wallet Programs tab
      await act(async () => trigger.click());
      const manageBtn = Array.from(
        container.querySelectorAll<HTMLButtonElement>('#filterbar-programs-popover button')
      ).find((b) => b.textContent?.includes('Manage in Wallet'));
      assert.ok(manageBtn, 'Manage in Wallet link renders');
      await act(async () => manageBtn.click());
      assert.equal(openedModal, 1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
