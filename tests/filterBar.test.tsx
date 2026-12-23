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

describe('FilterBar multi-program popover and Stackable (2+) toggle', () => {
  it('supports multi-select checkboxes, All/Any match mode, conflict note, Escape focus return, and Reset', async () => {
    function Wrapper() {
      const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
      const [matchMode, setMatchMode] = useState<'all' | 'any'>('all');
      const [stackableOnly, setStackableOnly] = useState(false);
      return (
        <FilterBar
          searchQuery="" onSearchChange={() => {}} selectedCuisine="All" onCuisineChange={() => {}}
          selectedNeighborhood="All" onNeighborhoodChange={() => {}} neighborhoods={['All']}
          openNowOnly={false} onToggleOpenNow={() => {}}
          selectedPlatforms={selectedPlatforms} onSelectedPlatformsChange={setSelectedPlatforms}
          platformMatchMode={matchMode} onPlatformMatchModeChange={setMatchMode}
          stackableOnly={stackableOnly} onToggleStackableOnly={() => setStackableOnly((v) => !v)}
          sortMode="top-reward" onSortModeChange={() => {}}
        />
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Wrapper />));
      const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
      const stackableBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Stackable (2+)'))!;
      assert.equal(trigger.textContent?.trim(), 'All Programs');
      assert.equal(stackableBtn.getAttribute('aria-pressed'), 'false');

      await act(async () => stackableBtn.click());
      assert.equal(stackableBtn.getAttribute('aria-pressed'), 'true');
      await act(async () => trigger.click());
      const dialog = container.querySelector('#program-filter-popover')!;
      const checkboxes = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      assert.equal(checkboxes.length, 5);

      await act(async () => { checkboxes[1].click(); });
      await act(async () => { checkboxes[2].click(); });
      assert.equal(trigger.textContent?.trim(), 'Seated + Bilt');
      assert.ok(dialog.querySelector('[role="group"][aria-label="Match mode"]'));
      assert.equal(dialog.querySelector('[role="note"]'), null);

      await act(async () => { checkboxes[0].click(); });
      assert.match(dialog.querySelector('[role="note"]')?.textContent ?? '', /inKind forfeits/);
      const anyBtn = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Any')!;
      await act(async () => anyBtn.click());
      assert.equal(anyBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(dialog.querySelector('[role="note"]'), null);

      await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      assert.equal(container.querySelector('#program-filter-popover'), null);
      assert.equal(document.activeElement, trigger);

      await act(async () => container.querySelector<HTMLButtonElement>('button[title="Reset filters"]')!.click());
      assert.equal(trigger.textContent?.trim(), 'All Programs');
      assert.equal(stackableBtn.getAttribute('aria-pressed'), 'false');
    } finally {
      await act(async () => root.unmount());
      container.remove();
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

  it('renders all rewards program options from VALID_PLATFORMS with formatted labels in popover', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

      const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
      assert.ok(trigger, 'rewards program popover trigger renders');
      assert.equal(trigger.textContent?.trim(), 'All Programs');

      await act(async () => trigger.click());
      const dialog = container.querySelector('#program-filter-popover');
      assert.ok(dialog, 'rewards program popover renders');

      const labels = Array.from(dialog.querySelectorAll('label span')).map((el) => el.textContent?.trim());
      assert.equal(labels.length, VALID_PLATFORMS.length - 1);
      assert.deepEqual(labels, [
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
