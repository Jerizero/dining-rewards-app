import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { MapErrorBoundary } from '../src/components/MapErrorBoundary';
import VenueMapView from '../src/components/VenueMapView';
import { VenueCompareRow, VenueCompareTable, type CompareTableItem } from '../src/components/VenueCompareTable';
import { useFeedKeyboardNav } from '../src/hooks/useFeedKeyboardNav';
import { VENUES } from '../src/data/venues';
import { calculateBestStack, isVerifiedBilt } from '../src/utils/calculator';
import { normalizeNeighborhood } from '../src/utils/neighborhoods';
import type { CardProfile, CuisineType, DisplayMode, FilteredVenueItem, Neighborhood, SortMode, Venue, ViewMode } from '../src/types';
import type { GroupedSearchSuggestions } from '../src/utils/search';
import { KEYBOARD_SHORTCUTS_KEY, RECENT_SEARCHES_KEY, VALID_CUISINES, VALID_PLATFORMS, VIEW_STATE_KEY } from '../src/utils/storage';
import { mountElement } from './testDom';
import { createFilterBarProps } from './testFixtures';

describe('FilterBar sort button accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('starts aria-label with "Top %" when sortMode is top-reward', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Top %');
    assert.equal(ariaLabel, 'Top %, sorted by top reward. Switch to Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('starts aria-label with "Closest" when sortMode is closest', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.equal(ariaLabel, 'Closest, sorted by distance. Switch to Top %');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('keeps visible text and aria-label aligned for fallback SortMode values', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders for fallback sortMode');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'fallback aria-label starts with visible label text');

  });

  it('toggles sortMode via onSortModeChange and updates aria-label on click', async (t) => {
    const received: SortMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<SortMode>('top-reward');
      return (
        <FilterBar
          {...createFilterBarProps({
            sortMode: mode,
            onSortModeChange: (next) => {
              received.push(next);
              setMode(next);
            },
          })}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);
    t.after(unmount);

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

  });
});

function setInputVal(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('FilterBar Saved filter pill', () => {
  it('renders Saved toggle with live count, toggles aria-pressed, and shows Reset when active', async (t) => {
    let toggleCalls = 0;
    function Wrapper() {
      const [savedOnly, setSavedOnly] = useState(false);
      return (
        <FilterBar
          {...createFilterBarProps({
            savedOnly,
            savedCount: 2,
            onToggleSavedOnly: () => {
              toggleCalls += 1;
              setSavedOnly((prev) => !prev);
            },
          })}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);
    t.after(unmount);

    const savedBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Saved'))!;
    assert.equal(savedBtn.textContent?.trim(), 'Saved 2');
    assert.equal(savedBtn.getAttribute('aria-pressed'), 'false');

    await act(async () => { savedBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    assert.equal(toggleCalls, 1);
    assert.equal(savedBtn.getAttribute('aria-pressed'), 'true');

    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Reset'))!;
    assert.ok(resetBtn, 'Reset button renders when savedOnly is active');
    await act(async () => { resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    assert.equal(savedBtn.getAttribute('aria-pressed'), 'false');
  });
});

describe('FilterBar List / Map view mode toggle', () => {
  it('renders List and Map toggle buttons with aria-pressed and switches modes while preserving filters', async () => {
    const modeHistory: DisplayMode[] = [];
    function Wrapper() {
      const [displayMode, setDisplayMode] = useState<DisplayMode>('list');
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
          displayMode={displayMode}
          onDisplayModeChange={(next) => {
            modeHistory.push(next);
            setDisplayMode(next);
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
    const triggers = Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]'));
    assert.equal(triggers[0]?.textContent?.trim(), 'Nolita');
    assert.equal(triggers[1]?.textContent?.trim(), 'Italian');
    const platformSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]');
    assert.equal(platformSelect?.value, 'Seated');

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

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 18 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 2 after All Cuisines', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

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
      await unmount();
    }
  });

  it('renders all 6 rewards program options from VALID_PLATFORMS with formatted labels', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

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
      await unmount();
    }
  });
});

describe('FilterBar Include unverified Bilt toggle and keyboard accessibility', () => {
  it('defaults off, toggles via click/Enter/Space, ignores Escape, and resets cleanly', async () => {
    function Wrapper() {
      const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(false);
      return (
        <FilterBar
          {...createFilterBarProps()}
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={() => setIncludeUnverifiedBilt((prev) => !prev)}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);

    try {

      const findToggle = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Include unverified Bilt')
        ) as HTMLButtonElement | undefined;

      const toggleBtn = findToggle();
      assert.ok(toggleBtn, 'Include unverified Bilt toggle renders');
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'defaults to off');
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'Reset stays hidden when toggle is off'
      );

      // Click turns it on and surfaces Reset
      await act(async () => {
        toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset appears when Include unverified Bilt is active');

      // Escape does not inadvertently toggle the button
      toggleBtn.focus();
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Escape leaves toggle state unchanged');

      // Enter / Space activate native <button type="button">
      assert.equal(toggleBtn.tagName, 'BUTTON');
      assert.equal(toggleBtn.type, 'button');
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Enter activation toggles off');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keyup', { key: ' ', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Space activation toggles on');

      // Reset turns Include unverified Bilt back off
      const activeResetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(activeResetBtn, 'Reset button renders while active');
      await act(async () => {
        activeResetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Reset turns toggle off');
      assert.equal(container.querySelector('button[title="Reset filters"]'), null);
    } finally {
      await unmount();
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

  it('keeps focus on a checkbox when toggling options in the searchable Areas popover', async () => {
    function Wrapper() {
      const [areas, setAreas] = useState<Neighborhood[]>([]);
      return (
        <FilterBar
          {...createFilterBarProps({
            selectedNeighborhoods: areas,
            onNeighborhoodsChange: setAreas,
            neighborhoods: ['All', 'West Village', 'SoHo', 'East Village'],
          })}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);

    try {
      const areasBtn = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')[0];
      assert.ok(areasBtn, 'Areas trigger renders');

      // Opening the searchable popover focuses the search input
      await act(async () => {
        areasBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const areaDialog = container.querySelector('[role="dialog"][aria-label="Filter areas"]');
      assert.ok(areaDialog, 'Areas popover opens');
      const areaSearch = areaDialog.querySelector<HTMLInputElement>('input[type="text"]');
      assert.ok(areaSearch, 'Areas search input renders');
      assert.equal(document.activeElement, areaSearch, 'search input is focused when popover opens');

      // Focusing a checkbox and toggling it via Space keeps focus on the checkbox across re-renders
      const wvCheckbox = areaDialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0];
      assert.ok(wvCheckbox, 'West Village checkbox renders');
      wvCheckbox.focus();
      assert.equal(document.activeElement, wvCheckbox);

      await act(async () => {
        wvCheckbox.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });
      assert.equal(wvCheckbox.checked, true, 'first Space checks West Village');
      assert.equal(areasBtn.textContent?.trim(), 'West Village');
      assert.equal(
        document.activeElement,
        wvCheckbox,
        'focus stays on checkbox instead of jumping back to search input'
      );

      // A second Space on the active element toggles the checkbox back off rather than typing in search
      await act(async () => {
        (document.activeElement as HTMLElement).dispatchEvent(
          new window.KeyboardEvent('keydown', { key: ' ', bubbles: true })
        );
      });
      assert.equal(wvCheckbox.checked, false, 'second Space unchecks West Village');
      assert.equal(areasBtn.textContent?.trim(), 'All Areas');
      assert.equal(areaSearch.value, '', 'search input remains empty');
      assert.equal(document.activeElement, wvCheckbox, 'focus remains on checkbox after second toggle');

      // Closing and reopening focuses the search input again
      await act(async () => {
        document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(container.querySelector('[role="dialog"]'), null, 'Escape closes popover');

      await act(async () => {
        areasBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const reopenedSearch = container.querySelector<HTMLInputElement>(
        '[role="dialog"][aria-label="Filter areas"] input[type="text"]'
      );
      assert.ok(reopenedSearch, 'reopened search input renders');
      assert.equal(document.activeElement, reopenedSearch, 'reopening popover focuses search input');
    } finally {
      await unmount();
    }
  });

  it('positions each option label relatively so sr-only checkboxes stay inside their own row', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {
      const cuisinesBtn = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')[1];
      assert.ok(cuisinesBtn, 'Cuisines trigger renders');

      await act(async () => {
        cuisinesBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const dialog = container.querySelector('[role="dialog"][aria-label="Filter cuisines"]');
      assert.ok(dialog, 'Cuisines popover renders');

      const labels = Array.from(dialog.querySelectorAll('label'));
      assert.equal(labels.length, 18, 'all 18 cuisine option labels render');
      for (const label of labels) {
        assert.ok(
          label.classList.contains('relative'),
          `option label "${label.textContent?.trim()}" has relative class for sr-only checkbox positioning`
        );
        const checkbox = label.querySelector<HTMLInputElement>('input[type="checkbox"]');
        assert.ok(checkbox?.classList.contains('sr-only'), 'option label wraps an sr-only checkbox');
      }
    } finally {
      await unmount();
    }
  });
});

const comboboxSampleVenue: Venue = {
  id: 'v-carbone',
  name: 'Carbone',
  neighborhood: 'Greenwich Village',
  address: '181 Thompson St',
  lat: 40.7279,
  lng: -74.0001,
  cuisine: 'Italian',
  priceRange: '$$$$',
  description: 'Classic Italian-American dining room.',
  hours: [],
  tags: ['Pasta'],
};

const comboboxSuggestions: GroupedSearchSuggestions = {
  venues: [
    {
      kind: 'venue',
      id: comboboxSampleVenue.id,
      venue: comboboxSampleVenue,
      neighborhood: 'Greenwich Village',
      cuisine: 'Italian',
      rewardLabel: '~31% back',
      rewardPct: 31,
    },
  ],
  neighborhoods: [{ kind: 'neighborhood', value: 'Carroll Gardens', label: 'Carroll Gardens' }],
  cuisines: [{ kind: 'cuisine', value: 'Italian', label: 'Italian' }],
  tags: [{ kind: 'tag', value: 'Carpaccio', label: 'Carpaccio' }],
};

describe('FilterBar search combobox and recent searches', () => {
  it('displays recent searches on empty focus with remove and Clear all controls', async () => {
    const removed: string[] = [];
    let cleared = 0;
    const selected: string[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <FilterBar
            searchQuery=""
            onSearchChange={() => {}}
            selectedCuisine="All"
            onCuisineChange={() => {}}
            selectedNeighborhood="All"
            onNeighborhoodChange={() => {}}
            neighborhoods={['All', 'West Village']}
            openNowOnly={false}
            onToggleOpenNow={() => {}}
            platformFilter="all"
            onPlatformFilterChange={() => {}}
            sortMode="top-reward"
            onSortModeChange={() => {}}
            recentSearches={['West Village', 'Omakase']}
            onSelectRecentSearch={(term) => selected.push(term)}
            onRemoveRecentSearch={(term) => removed.push(term)}
            onClearRecentSearches={() => {
              cleared += 1;
            }}
          />
        )
      );

      const input = container.querySelector<HTMLInputElement>('input[role="combobox"]');
      assert.ok(input, 'search input has role="combobox"');
      assert.equal(input.getAttribute('aria-expanded'), 'false');
      assert.equal(input.getAttribute('aria-autocomplete'), 'list');

      await act(async () => {
        input.focus();
        input.dispatchEvent(new window.FocusEvent('focus', { bubbles: true }));
      });

      assert.equal(input.getAttribute('aria-expanded'), 'true');
      const listbox = container.querySelector('[role="listbox"]');
      assert.ok(listbox, 'listbox popover opens on empty focus when recent searches exist');
      assert.equal(input.getAttribute('aria-controls'), listbox.id);

      const options = Array.from(listbox.querySelectorAll('[role="option"]'));
      assert.equal(options.length, 2);
      assert.equal(options[0].textContent?.trim(), 'West Village');

      const removeBtn = listbox.querySelector<HTMLButtonElement>(
        'button[aria-label="Remove West Village from recent searches"]'
      );
      assert.ok(removeBtn, 'individual remove button renders');
      await act(async () => {
        removeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.deepEqual(removed, ['West Village']);

      await act(async () => {
        options[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.deepEqual(selected, ['Omakase']);

      await act(async () => {
        input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const clearAllBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Clear all'
      );
      assert.ok(clearAllBtn, 'Clear all button renders');
      await act(async () => {
        clearAllBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(cleared, 1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('supports ArrowDown, ArrowUp, Enter, Escape, and Tab keyboard navigation with aria-activedescendant', async () => {
    const pickedVenues: Venue[] = [];
    const pickedAreas: string[] = [];
    let queryChanges = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <FilterBar
            searchQuery="Car"
            onSearchChange={() => {
              queryChanges += 1;
            }}
            selectedCuisine="All"
            onCuisineChange={() => {}}
            selectedNeighborhood="All"
            onNeighborhoodChange={() => {}}
            neighborhoods={['All', 'Carroll Gardens']}
            openNowOnly={false}
            onToggleOpenNow={() => {}}
            platformFilter="all"
            onPlatformFilterChange={() => {}}
            sortMode="top-reward"
            onSortModeChange={() => {}}
            suggestions={comboboxSuggestions}
            onSelectVenueSuggestion={(v) => pickedVenues.push(v)}
            onSelectNeighborhoodSuggestion={(n) => pickedAreas.push(n)}
          />
        )
      );

      const input = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      await act(async () => {
        input.focus();
        input.dispatchEvent(new window.FocusEvent('focus', { bubbles: true }));
      });

      const options = Array.from(container.querySelectorAll('[role="option"]'));
      assert.equal(options.length, 4, 'renders venue, neighborhood, cuisine, and tag options');

      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-activedescendant'), options[0].id);
      assert.equal(options[0].getAttribute('aria-selected'), 'true');

      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-activedescendant'), options[1].id);

      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-activedescendant'), options[0].id);

      // Escape closes popover without clearing searchQuery and keeps focus on input
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-expanded'), 'false');
      assert.equal(container.querySelector('[role="listbox"]'), null);
      assert.equal(queryChanges, 0);
      assert.equal(document.activeElement, input);

      // ArrowDown reopens and Enter selects highlighted venue
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.deepEqual(pickedVenues.map((v) => v.id), ['v-carbone']);
      assert.equal(input.getAttribute('aria-expanded'), 'false');

      // Tab closes popover naturally
      await act(async () => {
        input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-expanded'), 'true');
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      assert.equal(input.getAttribute('aria-expanded'), 'false');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders an empty-suggestion state inside the popover when nothing matches', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <FilterBar
            searchQuery="zzzz-no-match"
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
            sortMode="top-reward"
            onSortModeChange={() => {}}
          />
        )
      );

      const input = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      await act(async () => {
        input.focus();
        input.dispatchEvent(new window.FocusEvent('focus', { bubbles: true }));
      });

      const listbox = container.querySelector('[role="listbox"]');
      assert.ok(listbox, 'listbox renders for empty-suggestion state');
      assert.ok(listbox.textContent?.includes('No matches for'));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('opens VenueDetailModal on venue selection, applies neighborhood filter, and syncs recent searches across tabs in App', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setInputValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    };

    try {
      await act(async () => root.render(<App />));

      const input = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      await act(async () => {
        input.focus();
        setInputValue(input, 'West');
      });

      const listbox = container.querySelector('[role="listbox"]');
      assert.ok(listbox, 'suggestions listbox opens in App');

      const venueOptions = Array.from(listbox.querySelectorAll<HTMLButtonElement>('[role="option"]'));
      assert.ok(venueOptions.length > 0, 'matching options render in App');

      // Pick the first venue option -> opens VenueDetailModal directly
      await act(async () => {
        venueOptions[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const dialog = container.querySelector('[role="dialog"]');
      assert.ok(dialog, 'VenueDetailModal opens directly on venue suggestion click');

      // Close modal via Escape
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      // Pick a neighborhood suggestion -> sets neighborhood filter and clears search input
      await act(async () => {
        input.focus();
        setInputValue(input, 'West Village');
      });
      const areaOption = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="option"]')).find(
        (btn) => btn.textContent?.includes('Filter area') && btn.textContent?.includes('West Village')
      );
      assert.ok(areaOption, 'West Village neighborhood suggestion renders');
      await act(async () => {
        areaOption.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(input.value, '', 'search query clears after selecting neighborhood suggestion');
      const areasBtn = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')[0];
      assert.equal(areasBtn?.textContent?.trim(), 'West Village');

      // Cross-tab storage sync updates recent searches
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['Synced Ramen', 'SoHo']));
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: RECENT_SEARCHES_KEY,
            storageArea: window.localStorage,
          })
        );
      });
      await act(async () => {
        input.focus();
        input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const syncedListbox = container.querySelector('[role="listbox"]');
      assert.ok(syncedListbox?.textContent?.includes('Synced Ramen'), 'cross-tab recent search appears on focus');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('preserves unpersisted in-memory recent searches across storage events after a failed setItem until a write succeeds', async () => {
    localStorage.clear();
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['Alpha']));

    const storageProto = Object.getPrototypeOf(window.localStorage) as Storage;
    const origSetItem = storageProto.setItem;
    const origConsoleError = console.error;
    let failRecentWrites = false;
    console.error = () => {};
    storageProto.setItem = function (key: string, value: string) {
      if (failRecentWrites && key === RECENT_SEARCHES_KEY) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return origSetItem.call(this, key, value);
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setInputValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    };

    try {
      await act(async () => root.render(<App />));
      const input = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;

      // Fail writes to RECENT_SEARCHES_KEY and submit 'Bravo'
      failRecentWrites = true;
      await act(async () => {
        input.focus();
        setInputValue(input, 'Bravo');
      });
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(
        localStorage.getItem(RECENT_SEARCHES_KEY),
        JSON.stringify(['Alpha']),
        'localStorage still holds only Alpha after quota error'
      );

      // Simulate another tab updating RECENT_SEARCHES_KEY while this tab has unpersisted 'Bravo'
      failRecentWrites = false;
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['Charlie', 'Alpha']));
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: RECENT_SEARCHES_KEY,
            storageArea: window.localStorage,
          })
        );
      });

      // Clear input and focus to inspect recent searches popover
      await act(async () => {
        setInputValue(input, '');
        input.focus();
        input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const listboxDuringDrift = container.querySelector('[role="listbox"]');
      assert.ok(listboxDuringDrift?.textContent?.includes('Bravo'), 'unpersisted Bravo is preserved across storage event');
      assert.ok(listboxDuringDrift?.textContent?.includes('Alpha'), 'Alpha remains in recent searches');

      // Once a subsequent write succeeds, dirty flag clears and cross-tab sync resumes
      await act(async () => {
        setInputValue(input, 'Delta');
      });
      await act(async () => {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(
        localStorage.getItem(RECENT_SEARCHES_KEY),
        JSON.stringify(['Delta', 'Bravo', 'Alpha']),
        'recovered write persists full in-memory recent search list'
      );

      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['Synced After Recovery']));
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: RECENT_SEARCHES_KEY,
            storageArea: window.localStorage,
          })
        );
      });
      await act(async () => {
        setInputValue(input, '');
        input.focus();
        input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const listboxAfterRecovery = container.querySelector('[role="listbox"]');
      assert.ok(
        listboxAfterRecovery?.textContent?.includes('Synced After Recovery'),
        'cross-tab sync resumes once local writes succeed'
      );
    } finally {
      storageProto.setItem = origSetItem;
      console.error = origConsoleError;
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});

describe('App Bilt Dining scope bar and empty-state recovery', () => {
  it('explains verified-only Bilt count beside the list, toggles unverified spots inline, and offers empty-state recovery', async () => {
    window.localStorage.clear();
    const verifiedTotal = VENUES.filter((v) => v.bilt?.available && isVerifiedBilt(v.bilt)).length;
    const unverifiedTotal = VENUES.filter((v) => v.bilt?.available && !isVerifiedBilt(v.bilt)).length;
    assert.ok(verifiedTotal > 0 && unverifiedTotal > 0, 'Catalog contains verified and unverified Bilt spots');

    const { container, unmount } = await mountElement(<App />);
    try {
      // Scope bar is hidden under All Programs
      assert.equal(container.querySelector('[data-bilt-scope-bar]'), null);

      // Select Bilt Dining program filter
      const platformSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]');
      assert.ok(platformSelect, 'Rewards Program select renders');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
        setter?.call(platformSelect, 'Bilt');
        platformSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });

      // Scope bar explains verified-only count and renders the single toggle beside the list
      const scopeBar = container.querySelector('[data-bilt-scope-bar]');
      assert.ok(scopeBar, 'Bilt scope bar renders when Bilt Dining filter is active');
      assert.match(
        scopeBar.textContent ?? '',
        new RegExp(`Showing ${verifiedTotal.toLocaleString()} verified Bilt Dining spots`)
      );
      const inlineToggle = scopeBar.querySelector<HTMLButtonElement>('button[aria-pressed]');
      assert.ok(inlineToggle, 'Inline Include unverified Bilt toggle renders in scope bar');
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'false');
      assert.match(
        inlineToggle.textContent ?? '',
        new RegExp(`Include unverified Bilt \\(\\+${unverifiedTotal.toLocaleString()}\\)`)
      );

      // FilterBar does not render a duplicate Include unverified Bilt toggle while Bilt filter is active
      const allUnverifiedButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
        b.textContent?.includes('Include unverified Bilt')
      );
      assert.equal(allUnverifiedButtons.length, 1, 'Only one Include unverified Bilt toggle renders');

      // Clicking the inline toggle expands to verified + unverified spots
      await act(async () => {
        inlineToggle.click();
      });
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'true');
      assert.match(
        scopeBar.textContent ?? '',
        new RegExp(
          `Showing ${verifiedTotal.toLocaleString()} verified \\+ ${unverifiedTotal.toLocaleString()} unverified Bilt Dining spots`
        )
      );
      const statusText = container.querySelector('main [role="status"]')?.textContent ?? '';
      assert.match(statusText, new RegExp(`of ${verifiedTotal + unverifiedTotal} spots`));

      // Toggle back off and search for an unverified-only Bilt venue to trigger empty-state recovery
      await act(async () => {
        inlineToggle.click();
      });
      const unverifiedSample = VENUES.find((v) => v.bilt?.available && !isVerifiedBilt(v.bilt));
      assert.ok(unverifiedSample, 'Found unverified Bilt venue');
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      );
      assert.ok(searchInput, 'Search input renders');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(searchInput, unverifiedSample.name);
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });

      const recoveryActions = container.querySelector('[data-empty-state-actions]');
      assert.ok(recoveryActions, 'Empty-state recovery renders for unverified-only Bilt search');
      assert.match(container.textContent ?? '', /on verified Bilt Dining/);
      const recoverUnverifiedBtn = Array.from(recoveryActions.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Include unverified Bilt')
      );
      assert.ok(recoverUnverifiedBtn, 'Empty-state recovery offers Include unverified Bilt action');

      await act(async () => {
        recoverUnverifiedBtn.click();
      });
      assert.equal(container.querySelector('[data-empty-state-actions]'), null);
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'true');
      assert.match(container.textContent ?? '', new RegExp(unverifiedSample.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    } finally {
      window.localStorage.clear();
      await unmount();
    }
  });
});

function makeMapVenueItem(id: string, name: string, lat: number, lng: number, pct = 20): FilteredVenueItem {
  const venue: Venue = {
    id,
    name,
    neighborhood: 'Midtown',
    address: '100 Main St, New York, NY',
    lat,
    lng,
    cuisine: 'American',
    priceRange: '$$',
    description: `${name} test venue`,
    hours: [],
  };
  return {
    venue,
    distance: undefined,
    isOpen: true,
    stack: {
      primaryPlatform: 'inKind',
      headline: 'inKind',
      effectiveValue: `${pct}% Back`,
      rawPercentValue: pct,
      directive: 'Pay via inKind',
      recommendedCard: 'Amex Gold',
      details: ['Test'],
      breakdown: [],
      warnings: [],
      conflicts: [],
    },
  };
}

describe('VenueMapView review fixes & MapErrorBoundary', () => {
  it('fits active filtered venues instead of saved userLocation when opening Map', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const uesVenue = makeMapVenueItem('ues-1', 'Upper East Spot', 40.774, -73.956, 25);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[uesVenue]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={{ lat: 40.65, lng: -73.95 }}
            userCards={[]}
            isRentDay={false}
            filterKey="ues"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const pin = container.querySelector('button[aria-label="Upper East Spot, 25% back"]');
      assert.ok(pin, 'filtered venue pin is visible even when saved userLocation is far away');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('reruns initial fit once after first real viewport measurement on narrow screens', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const wideVenues = [
      makeMapVenueItem('west-spot', 'West Side Spot', 40.74, -74.005, 18),
      makeMapVenueItem('east-spot', 'East Side Spot', 40.74, -73.972, 22),
    ];
    const origGetBCR = window.HTMLElement.prototype.getBoundingClientRect;
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.getAttribute('role') === 'region') {
        return { width: 375, height: 500, top: 0, left: 0, right: 375, bottom: 500, x: 0, y: 0, toJSON: () => {} } as DOMRect;
      }
      return origGetBCR.call(this);
    };

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={wideVenues}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="wide"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const westPin = container.querySelector<HTMLButtonElement>('button[aria-label="West Side Spot, 18% back"]');
      const eastPin = container.querySelector<HTMLButtonElement>('button[aria-label="East Side Spot, 22% back"]');
      assert.ok(westPin && eastPin, 'both widely spaced pins render inside the 375px viewport');
      const westLeft = parseFloat(westPin.style.left);
      const eastLeft = parseFloat(eastPin.style.left);
      assert.ok(westLeft >= 0 && westLeft <= 375, `west pin left (${westLeft}) fits within 375px width`);
      assert.ok(eastLeft >= 0 && eastLeft <= 375, `east pin left (${eastLeft}) fits within 375px width`);
    } finally {
      window.HTMLElement.prototype.getBoundingClientRect = origGetBCR;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('opens a venue list when clicking a same-coordinate cluster so every co-located venue is selectable', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const sameBuilding = [
      makeMapVenueItem('bldg-1', 'Floor One Bistro', 40.758, -73.9855, 28),
      makeMapVenueItem('bldg-2', 'Rooftop Lounge', 40.758, -73.9855, 19),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={sameBuilding}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="bldg"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const clusterBtn = container.querySelector('button[aria-label="Cluster of 2 spots"]');
      assert.ok(clusterBtn, 'same-coordinate venues stay clustered');

      await act(async () => {
        clusterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const listRegion = container.querySelector('[aria-label="2 spots at this location"]');
      assert.ok(listRegion, 'clicking same-coordinate cluster opens venue list');
      const items = Array.from(listRegion.querySelectorAll('ul button'));
      assert.equal(items.length, 2, 'lists both co-located venues');

      await act(async () => {
        items[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('article[aria-label="Selected spot: Rooftop Lounge"]'), 'second co-located venue is selectable');

      const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Back to 2 spots here')
      );
      assert.ok(backBtn, 'preview card offers Back to 2 spots here button');
      await act(async () => {
        backBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('[aria-label="2 spots at this location"]'), 'returns to co-located list');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('reports area-filtered spot count up via onAreaCountChange and clears drag when buttons === 0', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const reportedCounts: Array<number | null> = [];
    const venues = [
      makeMapVenueItem('center-spot', 'Center Spot', 40.728, -73.994, 24),
      makeMapVenueItem('far-spot', 'Far Bronx Spot', 40.88, -73.85, 16),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={venues}
            totalCatalogCount={2}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="all"
            onAreaCountChange={(count) => reportedCounts.push(count)}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Simulate pointerdown then pointermove with buttons === 0 (released outside): should NOT pan or show Search this area
      const canvas = container.querySelector('[role="region"]')!;
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 0, clientX: 250, clientY: 250 }));
      });
      const searchAreaAfterReleasedDrag = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.equal(searchAreaAfterReleasedDrag, undefined, 'pointermove with buttons === 0 clears drag without panning');

      // Zoom in to trigger Search this area, then apply and clear
      const zoomInBtn = container.querySelector('button[aria-label="Zoom in"]')!;
      await act(async () => {
        zoomInBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const searchAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.ok(searchAreaBtn, 'Search this area appears after zooming');
      await act(async () => {
        searchAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reportedCounts[reportedCounts.length - 1], 1, 'reports 1 venue in zoomed map area');

      const clearAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('1 in area')
      );
      assert.ok(clearAreaBtn, 'shows 1 in area pill');
      await act(async () => {
        clearAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reportedCounts[reportedCounts.length - 1], null, 'clears reported area count when pill is dismissed');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('MapErrorBoundary contains map chunk load errors and offers Return to List and Reload', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let returnedToList = 0;
    let reloaded = 0;
    const origError = console.error;
    console.error = () => {};

    function BrokenMap(): React.ReactElement {
      throw new Error('Failed to fetch dynamically imported module');
    }

    try {
      await act(async () =>
        root.render(
          <MapErrorBoundary
            onReturnToList={() => { returnedToList += 1; }}
            onReload={() => { reloaded += 1; }}
          >
            <BrokenMap />
          </MapErrorBoundary>
        )
      );

      const alert = container.querySelector('[role="alert"]');
      assert.ok(alert, 'renders contained error alert');
      assert.match(alert.textContent ?? '', /Couldn't load the map/);

      const buttons = Array.from(alert.querySelectorAll('button'));
      const listBtn = buttons.find((b) => b.textContent?.includes('Return to List'));
      const reloadBtn = buttons.find((b) => b.textContent?.includes('Reload'));
      assert.ok(listBtn && reloadBtn, 'offers both Return to List and Reload actions');

      await act(async () => {
        reloadBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reloaded, 1);

      await act(async () => {
        listBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(returnedToList, 1);
    } finally {
      console.error = origError;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('clears areaBounds when recentering to userLocation so venues there render and the in-area pill clears', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const reportedCounts: Array<number | null> = [];
    const midtownVenue = makeMapVenueItem('midtown-1', 'Midtown Spot', 40.758, -73.9855, 24);
    const brooklynVenue = makeMapVenueItem('bk-1', 'Brooklyn Spot', 40.6782, -73.9442, 21);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[midtownVenue, brooklynVenue]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={{ lat: 40.6782, lng: -73.9442 }}
            userCards={[]}
            isRentDay={false}
            filterKey="midtown-bk"
            onAreaCountChange={(count) => reportedCounts.push(count)}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Zoom in and pan north to Midtown so Midtown Spot is in view and Brooklyn Spot is outside
      const zoomInBtn = container.querySelector('button[aria-label="Zoom in"]')!;
      const canvas = container.querySelector('[role="region"]')!;
      await act(async () => {
        zoomInBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      });

      const searchAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.ok(searchAreaBtn, 'Search this area appears after zooming and panning');
      await act(async () => {
        searchAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(
        Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.includes('in area')),
        'in-area pill appears after searching Midtown area'
      );
      assert.equal(reportedCounts[reportedCounts.length - 1], 1, 'area filter clips to Midtown venue');

      // Tap Recenter -> jumps to Brooklyn userLocation and clears Midtown areaBounds
      const recenterBtn = container.querySelector('button[aria-label="Recenter map"]')!;
      assert.ok(recenterBtn, 'Recenter map button exists');
      await act(async () => {
        recenterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(reportedCounts[reportedCounts.length - 1], null, 'recenter clears areaBounds and resets reported area count');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('in area')),
        undefined,
        'in-area pill is dismissed on recenter'
      );
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'Search this area remains hidden on recenter'
      );
      const brooklynPin = container.querySelector('button[aria-label="Brooklyn Spot, 21% back"]');
      assert.ok(brooklynPin, 'Brooklyn venue pin is visible after recentering to Brooklyn');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('composites multi-frame drags with translate3d without re-rendering markers until pointerup and rebases past overscan', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const venues = [
      makeMapVenueItem('drag-spot-1', 'Center Spot', 40.728, -73.994, 24),
      makeMapVenueItem('drag-spot-2', 'East Spot', 40.728, -73.975, 18),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={venues}
            totalCatalogCount={2}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="drag-test"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const canvas = container.querySelector<HTMLDivElement>('[role="region"]')!;
      const panLayer = container.querySelector<HTMLDivElement>('[data-map-pan-layer="true"]')!;
      const pin = container.querySelector<HTMLButtonElement>('button[aria-label="Center Spot, 24% back"]')!;
      const firstTile = container.querySelector<HTMLImageElement>('.dining-map-tiles img')!;
      assert.ok(canvas && panLayer && pin && firstTile, 'map canvas, pan layer, pin, and tiles render');

      const initialPinLeft = parseFloat(pin.style.left);
      const initialPinTop = parseFloat(pin.style.top);
      const initialTileLeft = firstTile.style.left;

      // Multi-frame drag within overscan threshold (800 * 0.18 = 144px)
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: 200, clientY: 200 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 220, clientY: 210 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 240, clientY: 220 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 260, clientY: 230 }));
      });

      assert.equal(panLayer.style.transform, 'translate3d(60px, 30px, 0)', 'applies translate3d during drag');
      assert.equal(parseFloat(pin.style.left), initialPinLeft, 'pin left does not re-render mid-drag');
      assert.equal(parseFloat(pin.style.top), initialPinTop, 'pin top does not re-render mid-drag');
      assert.equal(firstTile.style.left, initialTileLeft, 'tile left does not re-render mid-drag');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'Search this area is not shown before pointerup'
      );

      // Commit on pointerup
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, buttons: 0, clientX: 260, clientY: 230 }));
      });

      assert.equal(panLayer.style.transform, '', 'clears translate3d transform on pointerup');
      const committedPinLeft = parseFloat(pin.style.left);
      const committedPinTop = parseFloat(pin.style.top);
      assert.ok(Math.abs(committedPinLeft - (initialPinLeft + 60)) < 1, `pin left commits +60px (${committedPinLeft} vs ${initialPinLeft + 60})`);
      assert.ok(Math.abs(committedPinTop - (initialPinTop + 30)) < 1, `pin top commits +30px (${committedPinTop} vs ${initialPinTop + 30})`);
      assert.ok(
        Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.includes('Search this area')),
        'Search this area appears after drag commits'
      );

      // Long drag exceeding overscan threshold (>= 144px) rebases mid-drag and resets transform
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: 100, clientY: 100 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 260, clientY: 100 }));
      });

      assert.equal(panLayer.style.transform, '', 'resets transform on mid-drag overscan rebase');
      const rebasedPinLeft = parseFloat(pin.style.left);
      assert.ok(Math.abs(rebasedPinLeft - (committedPinLeft + 160)) < 1, 'commits intermediate pan offset on overscan rebase');

      // Continue dragging 20px after rebase, then release
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 280, clientY: 100 }));
      });
      assert.equal(panLayer.style.transform, 'translate3d(20px, 0px, 0)', 'tracks subsequent offset relative to rebased anchor');

      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, buttons: 0, clientX: 280, clientY: 100 }));
      });
      assert.equal(panLayer.style.transform, '', 'clears transform after post-rebase pointerup');
      assert.ok(Math.abs(parseFloat(pin.style.left) - (rebasedPinLeft + 20)) < 1, 'commits final post-rebase delta');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('dismisses selection on clicks below DRAG_THRESHOLD without showing Search this area', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const spot = makeMapVenueItem('click-spot', 'Click Spot', 40.728, -73.994, 22);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[spot]}
            totalCatalogCount={1}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="click-threshold"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const canvas = container.querySelector<HTMLDivElement>('[role="region"]')!;
      const panLayer = container.querySelector<HTMLDivElement>('[data-map-pan-layer="true"]')!;
      const pin = container.querySelector<HTMLButtonElement>('button[aria-label="Click Spot, 22% back"]')!;

      await act(async () => {
        pin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('article[aria-label="Selected spot: Click Spot"]'), 'pin click opens preview card');

      const beforeLeft = pin.style.left;
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: 200, clientY: 200 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 202, clientY: 202 }));
        canvas.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, buttons: 0, clientX: 202, clientY: 202 }));
      });

      assert.equal(panLayer.style.transform, '', 'click below DRAG_THRESHOLD never leaves transform');
      assert.equal(pin.style.left, beforeLeft, 'click below DRAG_THRESHOLD does not pan map');
      assert.equal(container.querySelector('article[aria-label="Selected spot: Click Spot"]'), null, 'click dismisses selected venue');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'click below DRAG_THRESHOLD does not show Search this area'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('clears translate3d transform on pointercancel and buttons === 0 without committing pan', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const spot = makeMapVenueItem('cancel-spot', 'Cancel Spot', 40.728, -73.994, 20);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[spot]}
            totalCatalogCount={1}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="cancel-test"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const canvas = container.querySelector<HTMLDivElement>('[role="region"]')!;
      const panLayer = container.querySelector<HTMLDivElement>('[data-map-pan-layer="true"]')!;
      const pin = container.querySelector<HTMLButtonElement>('button[aria-label="Cancel Spot, 20% back"]')!;

      await act(async () => {
        pin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const initialLeft = pin.style.left;

      // pointercancel mid-drag
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: 200, clientY: 200 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 240, clientY: 220 }));
      });
      assert.equal(panLayer.style.transform, 'translate3d(40px, 20px, 0)');

      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointercancel', { bubbles: true }));
      });
      assert.equal(panLayer.style.transform, '', 'pointercancel clears pan layer transform');
      assert.equal(pin.style.left, initialLeft, 'pointercancel does not commit pan');
      assert.ok(container.querySelector('article[aria-label="Selected spot: Cancel Spot"]'), 'pointercancel preserves selection');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'pointercancel does not show Search this area'
      );

      // buttons === 0 mid-drag (released outside window)
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: 200, clientY: 200 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 245, clientY: 215 }));
      });
      assert.equal(panLayer.style.transform, 'translate3d(45px, 15px, 0)');

      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 0, clientX: 255, clientY: 225 }));
      });
      assert.equal(panLayer.style.transform, '', 'buttons === 0 clears pan layer transform');
      assert.equal(pin.style.left, initialLeft, 'buttons === 0 does not commit pan');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'buttons === 0 does not show Search this area'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('does not re-cluster or re-render tiles on pin click and renders a standalone selected pin for clustered venues', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const venues = [
      makeMapVenueItem('solo-1', 'Solo Bistro', 40.728, -73.994, 24),
      makeMapVenueItem('solo-2', 'East Kitchen', 40.728, -73.965, 19),
      makeMapVenueItem('coloc-1', 'Tower Lobby Bar', 40.742, -73.988, 22),
      makeMapVenueItem('coloc-2', 'Tower Rooftop', 40.742, -73.988, 28),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={venues}
            totalCatalogCount={4}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="memo-pin-test"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const tileLayer = container.querySelector<HTMLDivElement>('.dining-map-tiles')!;
      const initialTiles = Array.from(tileLayer.querySelectorAll('img'));
      const clusterBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Cluster of 2 spots"]')!;
      const soloPin1 = container.querySelector<HTMLButtonElement>('button[aria-label="Solo Bistro, 24% back"]')!;
      const soloPin2 = container.querySelector<HTMLButtonElement>('button[aria-label="East Kitchen, 19% back"]')!;
      assert.ok(initialTiles.length > 0 && clusterBtn && soloPin1 && soloPin2);

      let tileMutations = 0;
      const observer = new window.MutationObserver((records) => {
        tileMutations += records.length;
      });
      observer.observe(tileLayer, { childList: true, subtree: true, attributes: true });

      try {
        await act(async () => {
          soloPin1.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        assert.equal(soloPin1.getAttribute('aria-pressed'), 'true');
        assert.equal(soloPin2.getAttribute('aria-pressed'), 'false');
        assert.equal(tileMutations, 0, 'pin click produces zero DOM mutations in MapTileLayer');
        const tilesAfterClick = Array.from(tileLayer.querySelectorAll('img'));
        assert.equal(tilesAfterClick.length, initialTiles.length);
        tilesAfterClick.forEach((img, idx) => {
          assert.strictEqual(img, initialTiles[idx], 'tile DOM nodes are preserved across pin click');
        });
        assert.strictEqual(
          container.querySelector('button[aria-label="Cluster of 2 spots"]'),
          clusterBtn,
          'cluster button DOM node is preserved without re-clustering on pin click'
        );
      } finally {
        observer.disconnect();
      }

      // Click the co-located cluster and pick Tower Rooftop: standalone selected pin should appear above the cluster
      await act(async () => {
        clusterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const listRegion = container.querySelector('[aria-label="2 spots at this location"]')!;
      assert.ok(listRegion, 'co-located cluster list opens');
      const rooftopBtn = Array.from(listRegion.querySelectorAll('ul button')).find((b) =>
        b.textContent?.includes('Tower Rooftop')
      )!;
      assert.ok(rooftopBtn);

      await act(async () => {
        rooftopBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('article[aria-label="Selected spot: Tower Rooftop"]'), 'preview card opens for clustered venue');
      const standaloneSelectedPin = container.querySelector<HTMLButtonElement>('button[aria-label="Tower Rooftop, 28% back"]');
      assert.ok(standaloneSelectedPin, 'renders standalone selected pin above the marker layer for clustered venue');
      assert.equal(standaloneSelectedPin.getAttribute('aria-pressed'), 'true');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('FilterBar desktop view toggle, VenueCompareTable, and useFeedKeyboardNav', () => {
  const cards: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const sampleVenues: Venue[] = [
    {
      id: 'v-table-1',
      name: 'Via Carota',
      neighborhood: 'West Village',
      cuisine: 'Italian',
      priceRange: '$$$',
      address: '51 Grove St, New York, NY 10014',
      lat: 40.7331,
      lng: -74.0036,
      description: 'Rustic Italian trattoria',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
      seated: { available: true, rewardPercentage: 20, bookingRequired: false },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    },
    {
      id: 'v-table-2',
      name: 'Cote',
      neighborhood: 'Flatiron',
      cuisine: 'Korean',
      priceRange: '$$$$',
      address: '16 W 22nd St, New York, NY 10010',
      lat: 40.741,
      lng: -73.9914,
      description: 'Korean steakhouse',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 }],
      inKind: { available: true, bonusPercentage: 20 },
    },
  ];

  it('renders desktop-only Cards/Table toggle in FilterBar and invokes onViewModeChange', async () => {
    const changes: ViewMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<ViewMode>('cards');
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
          sortMode="top-reward"
          onSortModeChange={() => {}}
          viewMode={mode}
          onViewModeChange={(next) => {
            changes.push(next);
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
      const group = container.querySelector('[role="group"][aria-label="Feed view"]');
      assert.ok(group, 'Feed view toggle group renders');
      assert.ok(group.className.includes('hidden') && group.className.includes('lg:inline-flex'));

      const buttons = Array.from(group.querySelectorAll('button'));
      assert.equal(buttons.length, 2);
      assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
      assert.equal(buttons[1].getAttribute('aria-pressed'), 'false');

      await act(async () => {
        buttons[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.deepEqual(changes, ['table']);
      assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders VenueCompareTable as a semantic table with stack pills, primary link, All programs, and Hide actions', async () => {
    const shown: string[] = [];
    const hidden: string[] = [];
    const items = sampleVenues.map((venue) => ({
      venue,
      stack: calculateBestStack(venue, cards, false),
      isOpen: true,
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCompareTable
            items={items}
            onShowDetails={(v) => shown.push(v.id)}
            onHideVenue={(id) => hidden.push(id)}
          />
        )
      );

      const table = container.querySelector('table');
      assert.ok(table, 'renders semantic HTML table');

      const scrollWrapper = table.parentElement;
      assert.ok(scrollWrapper, 'renders scroll wrapper around table');
      assert.equal(scrollWrapper.getAttribute('tabindex'), '0', 'scroll wrapper is keyboard focusable');
      assert.equal(scrollWrapper.getAttribute('role'), 'region', 'scroll wrapper has region role');
      assert.equal(
        scrollWrapper.getAttribute('aria-label'),
        'Restaurant rewards comparison table',
        'scroll wrapper has accessible region label'
      );
      assert.ok(
        scrollWrapper.className.includes('focus-visible:ring-2'),
        'scroll wrapper renders visible focus ring class'
      );

      const caption = table.querySelector(':scope > caption');
      assert.ok(caption, 'table renders a caption element');
      assert.ok(caption.className.includes('sr-only'), 'caption is visually hidden for screen readers');
      assert.equal(caption.textContent?.trim(), 'Restaurant rewards comparison');

      const rows = table.querySelectorAll('tbody tr');
      assert.equal(rows.length, 2, 'renders one row per visible venue');
      for (const row of Array.from(rows)) {
        const rowHeader = row.querySelector<HTMLTableCellElement>(':scope > th[scope="row"]');
        assert.ok(rowHeader, 'each tbody row renders a <th scope="row"> for the Spot column');
        assert.ok(
          rowHeader.className.includes('font-normal'),
          'row header preserves font-normal so price range text is not bolded'
        );
        assert.ok(
          rowHeader.className.includes('text-left'),
          'row header explicitly sets text-left to override UA th centering'
        );
        assert.ok(
          rowHeader.querySelector('a[data-venue-primary-link]'),
          'row header contains the primary venue link'
        );
      }
      assert.ok(
        table.querySelector('a[data-venue-primary-link="v-table-1"]'),
        'preserves data-venue-primary-link on each row'
      );
      const firstRowPills = rows[0].querySelector('[data-stack-pills="true"]');
      assert.ok(firstRowPills, 'renders inline stack breakdown pills in table row');
      assert.match(firstRowPills.textContent || '', /Seated 20%.*Bilt 3x.*Amex Gold 4x/);
      assert.doesNotMatch(firstRowPills.textContent || '', /~Bilt 3x/);

      const detailsBtn = table.querySelector<HTMLButtonElement>('button[aria-label="All programs for Via Carota"]');
      const hideBtn = table.querySelector<HTMLButtonElement>('button[aria-label="Hide Cote"]');
      assert.ok(detailsBtn && hideBtn, 'renders All programs and Hide buttons');

      await act(async () => {
        detailsBtn.click();
        hideBtn.click();
      });
      assert.deepEqual(shown, ['v-table-1']);
      assert.deepEqual(hidden, ['v-table-2']);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('fails closed in VenueCompareTable for Bilt venues when verified is undefined or false, and confirms only when verified is true', async () => {
    const baseBiltVenue: Venue = {
      id: 'v-bilt-table',
      name: 'Bilt Table Spot',
      neighborhood: 'SoHo',
      cuisine: 'American',
      priceRange: '$$',
      address: '100 Spring St, New York, NY 10012',
      lat: 40.723,
      lng: -74.0,
      description: 'Neighborhood spot',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    };
    const biltCases: Array<{ verified: boolean | undefined; expectedMechanic: RegExp; expectedPill: RegExp }> = [
      { verified: undefined, expectedMechanic: /Confirm in Bilt App \+ Linked Card/, expectedPill: /~Bilt 3x/ },
      { verified: false, expectedMechanic: /Confirm in Bilt App \+ Linked Card/, expectedPill: /~Bilt 3x/ },
      { verified: true, expectedMechanic: /Swipe Any Linked Card/, expectedPill: /^Bilt 3x/ },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      for (const tc of biltCases) {
        const venue: Venue = { ...baseBiltVenue, bilt: { ...baseBiltVenue.bilt!, verified: tc.verified } };
        const items = [{ venue, stack: calculateBestStack(venue, cards, false, { includeUnverifiedBilt: true }), isOpen: true }];
        await act(async () =>
          root.render(<VenueCompareTable items={items} onShowDetails={() => {}} onHideVenue={() => {}} />)
        );
        const row = container.querySelector('tbody tr')!;
        assert.match(row.textContent || '', tc.expectedMechanic);
        const pills = row.querySelector('[data-stack-pills="true"]')!;
        assert.match(pills.textContent || '', tc.expectedPill);
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('skips re-rendering VenueCompareTable and VenueCompareRow on unrelated parent updates with stable props', async () => {
    assert.equal(VenueCompareTable.displayName, 'VenueCompareTable');
    assert.equal(VenueCompareRow.displayName, 'VenueCompareRow');

    let venueReads = 0;
    let stackReads = 0;
    const stableItems: CompareTableItem[] = sampleVenues.map((venue) => {
      const stack = calculateBestStack(venue, cards, false);
      const item = { isOpen: true } as CompareTableItem;
      Object.defineProperty(item, 'venue', {
        enumerable: true,
        get() {
          venueReads += 1;
          return venue;
        },
      });
      Object.defineProperty(item, 'stack', {
        enumerable: true,
        get() {
          stackReads += 1;
          return stack;
        },
      });
      return item;
    });
    const stableOnShowDetails = () => {};
    const stableOnHideVenue = () => {};
    let bumpTick = () => {};

    function Parent() {
      const [tick, setTick] = useState(0);
      bumpTick = () => setTick((prev) => prev + 1);
      return (
        <div data-tick={tick}>
          <VenueCompareTable
            items={stableItems}
            onShowDetails={stableOnShowDetails}
            onHideVenue={stableOnHideVenue}
          />
        </div>
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Parent />));
      assert.equal(container.querySelectorAll('tbody tr').length, 2);
      const venueReadsAfterMount = venueReads;
      const stackReadsAfterMount = stackReads;
      assert.ok(venueReadsAfterMount >= 2, 'initial mount reads venue for each row');
      assert.equal(stackReadsAfterMount, 2, 'initial mount renders each VenueCompareRow once');

      await act(async () => bumpTick());
      await act(async () => bumpTick());
      assert.equal(container.querySelector('[data-tick]')?.getAttribute('data-tick'), '2');
      assert.equal(
        venueReads,
        venueReadsAfterMount,
        'unrelated parent re-renders with stable props skip VenueCompareTable execution'
      );
      assert.equal(
        stackReads,
        stackReadsAfterMount,
        'unrelated parent re-renders with stable props skip VenueCompareRow execution'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders only the 40 newly appended VenueCompareRow items on pagination and re-renders updated row references', async () => {
    const initialCount = 20;
    const appendCount = 40;
    const totalCount = initialCount + appendCount;
    const rowRenderCounts = new Map<string, number>();

    const allItems: CompareTableItem[] = Array.from({ length: totalCount }, (_, index) => {
      const baseVenue = sampleVenues[index % sampleVenues.length];
      const venue: Venue = {
        ...baseVenue,
        id: `v-page-${index}`,
        name: `${baseVenue.name} #${index + 1}`,
        hours: [{ days: [1, 2, 3, 4, 5], openHour: 12, closeHour: 22 }],
      };
      const stack = calculateBestStack(venue, cards, false);
      const item = { venue, isOpen: true } as CompareTableItem;
      Object.defineProperty(item, 'stack', {
        enumerable: true,
        get() {
          rowRenderCounts.set(venue.id, (rowRenderCounts.get(venue.id) ?? 0) + 1);
          return stack;
        },
      });
      return item;
    });

    const stableOnShowDetails = () => {};
    const stableOnHideVenue = () => {};
    let setItemsExternal: (next: CompareTableItem[]) => void = () => {};

    function PaginationHarness() {
      const [items, setItems] = useState<CompareTableItem[]>(() => allItems.slice(0, initialCount));
      setItemsExternal = setItems;
      return (
        <VenueCompareTable
          items={items}
          onShowDetails={stableOnShowDetails}
          onHideVenue={stableOnHideVenue}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<PaginationHarness />));
      assert.equal(container.querySelectorAll('tbody tr').length, initialCount);
      for (let i = 0; i < initialCount; i++) {
        assert.equal(rowRenderCounts.get(`v-page-${i}`), 1, `initial row ${i} renders once on mount`);
      }
      for (let i = initialCount; i < totalCount; i++) {
        assert.equal(rowRenderCounts.get(`v-page-${i}`) ?? 0, 0, `unmounted row ${i} has not rendered yet`);
      }

      // Append 40 rows preserving existing CompareTableItem references (matching visibleVenues.slice)
      await act(async () => setItemsExternal(allItems.slice(0, totalCount)));
      assert.equal(container.querySelectorAll('tbody tr').length, totalCount);
      for (let i = 0; i < initialCount; i++) {
        assert.equal(
          rowRenderCounts.get(`v-page-${i}`),
          1,
          `existing row ${i} is skipped by VenueCompareRow React.memo when appending 40 rows`
        );
      }
      for (let i = initialCount; i < totalCount; i++) {
        assert.equal(
          rowRenderCounts.get(`v-page-${i}`),
          1,
          `newly appended row ${i} renders once`
        );
      }

      // Replacing a single item reference (e.g. isOpen changes) re-renders only that row
      const firstItem = allItems[0];
      const updatedFirst: CompareTableItem = {
        venue: firstItem.venue,
        stack: calculateBestStack(firstItem.venue, cards, false),
        isOpen: false,
      };
      await act(async () => setItemsExternal([updatedFirst, ...allItems.slice(1, totalCount)]));
      const firstRow = container.querySelector('tr[data-venue-item="v-page-0"]');
      assert.ok(firstRow, 'first row still renders');
      assert.match(firstRow.textContent || '', /Closed/, 'updated item reference re-renders row status');
      for (let i = 1; i < totalCount; i++) {
        assert.equal(
          rowRenderCounts.get(`v-page-${i}`),
          1,
          `unchanged row ${i} is skipped when only row 0 reference updates`
        );
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders Confirm in Bilt App + Linked Card in VenueCompareTable when Bilt has available: false and verified: true', async () => {
    const unavailableVerifiedBiltVenue: Venue = {
      id: 'v-bilt-unavailable',
      name: 'Bilt Unavailable Spot',
      neighborhood: 'SoHo',
      cuisine: 'American',
      priceRange: '$$',
      address: '101 Spring St, New York, NY 10012',
      lat: 40.723,
      lng: -74.0,
      description: 'Neighborhood spot',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
      bilt: { available: false, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    };
    const biltStack = calculateBestStack(
      { ...unavailableVerifiedBiltVenue, bilt: { ...unavailableVerifiedBiltVenue.bilt!, available: true } },
      cards,
      false
    );
    assert.equal(biltStack.primaryPlatform, 'Bilt');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCompareTable
            items={[{ venue: unavailableVerifiedBiltVenue, stack: biltStack, isOpen: true }]}
            onShowDetails={() => {}}
            onHideVenue={() => {}}
          />
        )
      );
      const row = container.querySelector('tbody tr')!;
      assert.match(row.textContent || '', /Confirm in Bilt App \+ Linked Card/);
      assert.doesNotMatch(row.textContent || '', /Swipe Any Linked Card/);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders compact RewardAlertPills in VenueCompareTable and hides them when freshness is hidden', async () => {
    const alertVenue: Venue = {
      id: 'v-alert-table',
      name: 'Alert Table Spot',
      neighborhood: 'West Village',
      cuisine: 'Italian',
      priceRange: '$$$',
      address: '51 Grove St, New York, NY 10014',
      lat: 40.7331,
      lng: -74.0037,
      description: 'Alert test spot',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 25, bookingRequired: true },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    };
    const alertStack = calculateBestStack(alertVenue, cards, true, {
      asOf: '2026-12-06',
      now: new Date('2026-12-11T12:00:00Z'),
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCompareTable
            items={[{ venue: alertVenue, stack: alertStack, isOpen: true }]}
            onShowDetails={() => {}}
            onHideVenue={() => {}}
          />
        )
      );
      const row = container.querySelector('tbody tr')!;
      const howToPayCell = row.querySelectorAll('td')[4];
      const compactContainer = howToPayCell.querySelector('div.mt-1');
      assert.ok(compactContainer, 'renders compact alert container with mt-1');
      assert.ok(compactContainer.className.includes('gap-1'), 'uses compact gap-1 spacing');
      assert.ok(!compactContainer.className.includes('gap-1.5'), 'does not use default gap-1.5 spacing');
      const alertSpans = Array.from(compactContainer.querySelectorAll('span'));
      assert.ok(alertSpans.length >= 2, 'renders cap and conflict alert pills');
      for (const span of alertSpans) {
        assert.ok(span.className.includes('px-1.5'), 'compact alert pill uses px-1.5');
        assert.ok(span.className.includes('text-[10px]'), 'compact alert pill uses text-[10px]');
      }
      assert.match(compactContainer.textContent || '', /1,000 pt cap/);
      assert.match(compactContainer.textContent || '', /Conflict: inKind forfeits Bilt & Seated/);
      assert.match(compactContainer.textContent || '', /Conflict: Seated requires in-app booking/);

      await act(async () =>
        root.render(
          <VenueCompareTable
            items={[{ venue: alertVenue, stack: { ...alertStack, freshness: 'hidden' }, isOpen: true }]}
            onShowDetails={() => {}}
            onHideVenue={() => {}}
          />
        )
      );
      const hiddenRow = container.querySelector('tbody tr')!;
      assert.equal(hiddenRow.querySelectorAll('td')[4].querySelector('div.mt-1'), null, 'withholds alert pills when freshness is hidden');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('handles /, j, k, and Enter in useFeedKeyboardNav and ignores form fields, open modals, and native links/buttons', async () => {
    const opened: string[] = [];
    let setModalOpenExternal: (open: boolean) => void = () => {};

    function Harness() {
      const mainRef = useRef<HTMLElement>(null);
      const searchInputRef = useRef<HTMLInputElement>(null);
      const [modalOpen, setModalOpen] = useState(false);
      setModalOpenExternal = setModalOpen;

      const items = sampleVenues.map((venue) => ({ venue }));
      useFeedKeyboardNav({
        mainRef,
        searchInputRef,
        visibleVenues: items,
        isModalOpen: modalOpen,
        onOpenDetails: (v) => opened.push(v.id),
      });

      return (
        <div>
          <input ref={searchInputRef} type="text" aria-label="Search" />
          <div contentEditable="true" data-editable="true" tabIndex={0}>edit</div>
          <main ref={mainRef}>
            {sampleVenues.map((v) => (
              <article key={v.id} tabIndex={-1} data-venue-item={v.id}>
                <a href="https://example.com" data-venue-primary-link={v.id}>{v.name}</a>
                <button type="button">Action</button>
              </article>
            ))}
          </main>
        </div>
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Harness />));
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search"]')!;
      const items = Array.from(container.querySelectorAll<HTMLElement>('[data-venue-item]'));

      // `/` focuses search input
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, searchInput, '/ focuses search input');

      // `j` inside search input is ignored
      await act(async () => {
        searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, searchInput, 'j ignored inside input');

      // Blur search, step with j/k, open with Enter
      searchInput.blur();
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, items[0], 'first j focuses first venue item');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, items[1], 'second j advances to second venue item');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, items[0], 'k moves back to first venue item');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      assert.deepEqual(opened, ['v-table-1'], 'Enter on focused venue item opens details');

      // Native Enter on focused link or button is NOT intercepted
      const link = items[0].querySelector('a')!;
      link.focus();
      const linkEnter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      await act(async () => {
        link.dispatchEvent(linkEnter);
      });
      assert.equal(linkEnter.defaultPrevented, false, 'does not intercept native Enter on link');
      assert.deepEqual(opened, ['v-table-1']);

      // Contenteditable target ignores shortcuts
      const editable = container.querySelector<HTMLElement>('[data-editable="true"]')!;
      editable.focus();
      await act(async () => {
        editable.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, editable, 'ignores j inside contenteditable');

      // Open modal ignores /, j, k, Enter
      items[0].focus();
      await act(async () => setModalOpenExternal(true));
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      assert.equal(document.activeElement, items[0], '/ ignored when modal is open');
      assert.deepEqual(opened, ['v-table-1'], 'Enter ignored when modal is open');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('skips bare /, j, and k when enableCharacterShortcuts is false while keeping Enter and Ctrl+K/Cmd+K active', async () => {
    const opened: string[] = [];
    let setModalOpenExternal: (open: boolean) => void = () => {};

    function Harness() {
      const mainRef = useRef<HTMLElement>(null);
      const searchInputRef = useRef<HTMLInputElement>(null);
      const [modalOpen, setModalOpen] = useState(false);
      setModalOpenExternal = setModalOpen;

      const items = sampleVenues.map((venue) => ({ venue }));
      useFeedKeyboardNav({
        mainRef,
        searchInputRef,
        visibleVenues: items,
        isModalOpen: modalOpen,
        onOpenDetails: (v) => opened.push(v.id),
        enableCharacterShortcuts: false,
      });

      return (
        <div>
          <input ref={searchInputRef} type="text" aria-label="Search" defaultValue="ramen" />
          <button type="button" data-test-trigger="true">Open</button>
          <main ref={mainRef}>
            {sampleVenues.map((v) => (
              <article key={v.id} tabIndex={-1} data-venue-item={v.id}>
                <a href="https://example.com" data-venue-primary-link={v.id}>{v.name}</a>
              </article>
            ))}
          </main>
        </div>
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Harness />));
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search"]')!;
      const triggerBtn = container.querySelector<HTMLButtonElement>('button[data-test-trigger="true"]')!;
      const items = Array.from(container.querySelectorAll<HTMLElement>('[data-venue-item]'));

      // Bare /, j, k do not move focus or call preventDefault when disabled
      triggerBtn.focus();
      for (const key of ['/', 'j', 'k']) {
        const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        await act(async () => {
          triggerBtn.dispatchEvent(ev);
        });
        assert.equal(ev.defaultPrevented, false, `bare "${key}" does not call preventDefault when disabled`);
        assert.ok(document.activeElement === triggerBtn, `bare "${key}" does not move focus away from button`);
      }

      // Enter on focused venue item still opens details when single-character shortcuts are off
      items[0].focus();
      const enterEv = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      await act(async () => {
        items[0].dispatchEvent(enterEv);
      });
      assert.equal(enterEv.defaultPrevented, true, 'Enter on focused venue item still prevents default');
      assert.deepEqual(opened, ['v-table-1'], 'Enter on focused venue item still opens details');

      // Ctrl+K focuses and selects search input even when single-character shortcuts are off
      let selectCalls = 0;
      const origSelect = searchInput.select.bind(searchInput);
      searchInput.select = () => {
        selectCalls += 1;
        origSelect();
      };

      triggerBtn.focus();
      const ctrlK = new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(ctrlK);
      });
      assert.equal(ctrlK.defaultPrevented, true, 'Ctrl+K prevents default');
      assert.ok(document.activeElement === searchInput, 'Ctrl+K focuses search input when character shortcuts are off');
      assert.equal(selectCalls, 1, 'Ctrl+K selects search input text');

      // Cmd+K (metaKey) focuses and selects search input too
      triggerBtn.focus();
      const cmdK = new window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(cmdK);
      });
      assert.equal(cmdK.defaultPrevented, true, 'Cmd+K prevents default');
      assert.ok(document.activeElement === searchInput, 'Cmd+K focuses search input when character shortcuts are off');
      assert.equal(selectCalls, 2, 'Cmd+K selects search input text');

      // Ctrl+K and Cmd+K are ignored when a modal is open
      triggerBtn.focus();
      await act(async () => setModalOpenExternal(true));
      const modalCtrlK = new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
      const modalCmdK = new window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(modalCtrlK);
        window.dispatchEvent(modalCmdK);
      });
      assert.equal(modalCtrlK.defaultPrevented, false, 'Ctrl+K ignored when modal is open');
      assert.equal(modalCmdK.defaultPrevented, false, 'Cmd+K ignored when modal is open');
      assert.ok(document.activeElement === triggerBtn, 'focus does not jump on Ctrl/Cmd+K while modal is open');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('shows platform-appropriate modifier hint (Ctrl+K on Windows/Linux, ⌘K on Mac) in FilterBar when characterShortcutsEnabled is false', async (t) => {
    const { container: enabledContainer, unmount: unmountEnabled } = await mountElement(
      <FilterBar {...createFilterBarProps({ searchQuery: '' })} />
    );
    t.after(unmountEnabled);
    const enabledKbd = enabledContainer.querySelector('input[aria-label="Search spot, dish, or neighborhood"] + kbd');
    assert.ok(enabledKbd, 'renders decorative kbd hint next to search input by default');
    assert.equal(enabledKbd.textContent?.trim(), '/', 'shows / hint when character shortcuts are enabled');

    const origPlatformDesc = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
    const origUaDataDesc = Object.getOwnPropertyDescriptor(window.navigator, 'userAgentData');
    const setNavigatorPlatform = (platform: string, uaPlatform?: string) => {
      Object.defineProperty(window.navigator, 'platform', {
        value: platform,
        configurable: true,
      });
      Object.defineProperty(window.navigator, 'userAgentData', {
        value: uaPlatform !== undefined ? { platform: uaPlatform } : undefined,
        configurable: true,
      });
    };

    try {
      // Windows / Linux shows Ctrl+K
      setNavigatorPlatform('Win32');
      const { container: winContainer, unmount: unmountWin } = await mountElement(
        <FilterBar {...createFilterBarProps({ searchQuery: '', characterShortcutsEnabled: false })} />
      );
      t.after(unmountWin);
      const winKbd = winContainer.querySelector('input[aria-label="Search spot, dish, or neighborhood"] + kbd');
      assert.ok(winKbd, 'renders modifier kbd hint on Windows');
      assert.equal(winKbd.textContent?.trim(), 'Ctrl+K', 'shows Ctrl+K hint on Windows when character shortcuts are disabled');

      setNavigatorPlatform('Linux x86_64');
      const { container: linuxContainer, unmount: unmountLinux } = await mountElement(
        <FilterBar {...createFilterBarProps({ searchQuery: '', characterShortcutsEnabled: false })} />
      );
      t.after(unmountLinux);
      const linuxKbd = linuxContainer.querySelector('input[aria-label="Search spot, dish, or neighborhood"] + kbd');
      assert.ok(linuxKbd, 'renders modifier kbd hint on Linux');
      assert.equal(linuxKbd.textContent?.trim(), 'Ctrl+K', 'shows Ctrl+K hint on Linux when character shortcuts are disabled');

      // macOS shows ⌘K
      setNavigatorPlatform('MacIntel');
      const { container: macContainer, unmount: unmountMac } = await mountElement(
        <FilterBar {...createFilterBarProps({ searchQuery: '', characterShortcutsEnabled: false })} />
      );
      t.after(unmountMac);
      const macKbd = macContainer.querySelector('input[aria-label="Search spot, dish, or neighborhood"] + kbd');
      assert.ok(macKbd, 'renders modifier kbd hint on macOS');
      assert.equal(macKbd.textContent?.trim(), '⌘K', 'shows ⌘K hint on macOS when character shortcuts are disabled');
    } finally {
      if (origPlatformDesc) {
        Object.defineProperty(window.navigator, 'platform', origPlatformDesc);
      } else {
        delete (window.navigator as unknown as Record<string, unknown>).platform;
      }
      if (origUaDataDesc) {
        Object.defineProperty(window.navigator, 'userAgentData', origUaDataDesc);
      } else {
        delete (window.navigator as unknown as Record<string, unknown>).userAgentData;
      }
    }
  });

  it('toggles single-character shortcuts in App status bar with persistence, cross-tab sync, and blocked-storage resilience', async () => {
    window.localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    let root = createRoot(container);

    const findShortcutsButton = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Shortcuts:')
      );
    const findSearchHintKbd = () =>
      container.querySelector('input[aria-label="Search spot, dish, or neighborhood"] + kbd');

    try {
      await act(async () => root.render(<App />));

      const toggleBtn = findShortcutsButton();
      assert.ok(toggleBtn, 'feed status bar renders keyboard shortcuts toggle button');
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'shortcuts toggle starts pressed/on');
      assert.match(toggleBtn.textContent || '', /Shortcuts:\s*On/);

      const initialKbd = findSearchHintKbd();
      assert.ok(initialKbd, 'FilterBar renders shortcut hint next to search input');
      assert.equal(initialKbd.textContent?.trim(), '/', 'FilterBar displays / before turning shortcuts off');

      // Focus toggle button and click to turn off; focus stays on toggle button
      toggleBtn.focus();
      await act(async () => {
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'clicking toggle turns shortcuts off');
      assert.match(toggleBtn.textContent || '', /Shortcuts:\s*Off/);
      assert.ok(document.activeElement === toggleBtn, 'toggling shortcuts does not jump focus away from toggle button');
      assert.equal(window.localStorage.getItem(KEYBOARD_SHORTCUTS_KEY), 'false', 'persists disabled state to localStorage');

      // FilterBar no longer displays bare / and shows platform modifier hint next to search input
      const kbd = findSearchHintKbd();
      assert.ok(kbd, 'FilterBar keeps shortcut hint element next to search input after turning shortcuts off');
      assert.notEqual(kbd.textContent?.trim(), '/', 'FilterBar hides bare / after turning shortcuts off');
      assert.equal(kbd.textContent?.trim(), 'Ctrl+K', 'FilterBar shows Ctrl+K on non-Mac platforms when shortcuts are off');

      // Bare / and j do not hijack focus while shortcuts are off, but Ctrl+K still focuses search
      const slashEv = new window.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      const jEv = new window.KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true });
      await act(async () => {
        toggleBtn.dispatchEvent(slashEv);
        toggleBtn.dispatchEvent(jEv);
      });
      assert.equal(slashEv.defaultPrevented, false, 'bare / does not preventDefault when toggled off in App');
      assert.equal(jEv.defaultPrevented, false, 'bare j does not preventDefault when toggled off in App');
      assert.ok(document.activeElement === toggleBtn, 'bare / and j keep focus on toggle button when off');

      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      const ctrlK = new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(ctrlK);
      });
      assert.ok(document.activeElement === searchInput, 'Ctrl+K still focuses search input when shortcuts are off');

      // Remount App to simulate page reload: disabled state is preserved
      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () => root.render(<App />));
      const reloadedToggleBtn = findShortcutsButton();
      assert.ok(reloadedToggleBtn, 'shortcuts toggle renders after reload');
      assert.equal(reloadedToggleBtn.getAttribute('aria-pressed'), 'false', 'reload preserves disabled preference');

      // Cross-tab storage event updates state
      window.localStorage.setItem(KEYBOARD_SHORTCUTS_KEY, 'true');
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: KEYBOARD_SHORTCUTS_KEY,
            newValue: 'true',
          })
        );
      });
      assert.equal(reloadedToggleBtn.getAttribute('aria-pressed'), 'true', 'storage event syncs shortcuts preference across tabs');

      // Blocked localStorage still toggles in memory without throwing
      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      const originalConsoleError = console.error;
      console.error = () => {};
      try {
        Object.defineProperty(globalThis, 'localStorage', {
          value: {
            getItem() {
              throw new Error('Blocked');
            },
            setItem() {
              throw new Error('Blocked');
            },
            removeItem() {
              throw new Error('Blocked');
            },
          },
          configurable: true,
          writable: true,
        });
        await act(async () => {
          reloadedToggleBtn.click();
        });
        assert.equal(reloadedToggleBtn.getAttribute('aria-pressed'), 'false', 'toggle works in memory when localStorage throws');
      } finally {
        console.error = originalConsoleError;
        if (originalDescriptor) {
          Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
        }
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.localStorage.clear();
    }
  });
});

describe('VenueMapView display parity with VenueCard', () => {
  const freshAsOf = '2026-12-01';
  const decRentDay = new Date('2026-12-01T17:00:00Z');
  const staleNow = new Date('2027-02-15T17:00:00Z');
  const amexGold: CardProfile = {
    id: 'amex-gold',
    name: 'Amex Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  };
  const biltDefault: CardProfile = {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
    enabled: true,
  };
  const customBilt: CardProfile = {
    id: 'custom-bilt',
    name: 'Custom Bilt Elite',
    diningMultiplier: 4,
    rentDayMultiplier: 8,
    pointType: 'Bilt Points',
    enabled: true,
    isCustom: true,
  };

  function makeParityVenue(overrides: Partial<Venue> & { id: string; name: string }): Venue {
    return {
      neighborhood: 'West Village',
      cuisine: 'Italian',
      priceRange: '$$',
      address: '100 Bleecker St, New York, NY',
      description: 'Neighborhood favorite',
      lat: 40.728,
      lng: -73.994,
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 22 }],
      ...overrides,
    };
  }

  it('withholds 0% on stale catalog (>45d) and expired offers across pins, cluster rows, and preview cards', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const staleVenue = makeParityVenue({
      id: 'v-stale-pin',
      name: 'Stale Catalog Spot',
      lat: 40.728,
      lng: -73.994,
      inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-12-01' },
    });
    const expiredVenue = makeParityVenue({
      id: 'v-expired-pin',
      name: 'Expired Offer Spot',
      lat: 40.728,
      lng: -73.994,
      inKind: { available: true, bonusPercentage: 25, verifiedAt: '2027-02-10', expiresAt: '2027-02-14' },
    });
    const soloStaleVenue = makeParityVenue({
      id: 'v-solo-stale',
      name: 'Solo Stale Spot',
      lat: 40.735,
      lng: -73.991,
      inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-12-01' },
    });

    const items: FilteredVenueItem[] = [staleVenue, expiredVenue, soloStaleVenue].map((venue) => ({
      venue,
      distance: 0.3,
      isOpen: true,
      stack: calculateBestStack(venue, [amexGold], false, { asOf: freshAsOf, now: staleNow }),
    }));

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={items}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[amexGold]}
            isRentDay={false}
            filterKey="stale"
            asOf={freshAsOf}
            now={staleNow}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Solo stale pin shows "?" and announces Re-verify instead of "0% back"
      const soloPin = container.querySelector<HTMLButtonElement>('button[aria-label="Solo Stale Spot, Re-verify reward terms"]');
      assert.ok(soloPin, 'stale pin announces Re-verify reward terms');
      assert.equal(soloPin.textContent?.trim(), '?');
      assert.equal(soloPin.getAttribute('title'), 'Solo Stale Spot (Re-verify)');
      assert.equal(container.querySelector('button[aria-label*="0%"]'), null, 'no pin announces 0%');

      // Clicking stale pin opens preview card that withholds badges and shows JER-788 notice
      await act(async () => {
        soloPin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const preview = container.querySelector('article[aria-label="Selected spot: Solo Stale Spot"]');
      assert.ok(preview, 'stale preview card renders');
      assert.equal(preview.querySelectorAll('[data-program-badge]').length, 0, 'withholds program badges when stale');
      assert.match(preview.textContent ?? '', /Reward terms withheld — re-verify before paying/);
      assert.doesNotMatch(preview.textContent ?? '', /inKind 20%/);

      // Close preview, click co-located cluster of stale + expired venues -> cluster rows show "Re-verify", never "0%"
      const closeBtn = preview.querySelector('button[aria-label="Close venue preview"]')!;
      await act(async () => {
        closeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const clusterBtn = container.querySelector('button[aria-label="Cluster of 2 spots"]');
      assert.ok(clusterBtn, 'same-point stale+expired cluster renders');
      await act(async () => {
        clusterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const clusterList = container.querySelector('[aria-label="2 spots at this location"]');
      assert.ok(clusterList, 'cluster picker opens');
      const clusterText = clusterList.textContent ?? '';
      assert.match(clusterText, /Re-verify/);
      assert.doesNotMatch(clusterText, /0%/);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('matches VenueCard Bilt multiplier rules across Amex Gold winner, proxy listings, custom Bilt card, and Rent Day cutoff', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const verifiedBiltVenue = makeParityVenue({
      id: 'v-bilt-map-1',
      name: 'Verified Bilt Bistro',
      bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, verifiedAt: freshAsOf },
    });
    const proxyBiltVenue = makeParityVenue({
      id: 'v-bilt-map-2',
      name: 'Proxy Bilt Bistro',
      lat: 40.735,
      lng: -73.99,
      bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: false, verifiedAt: freshAsOf },
    });

    const defaultCards = [amexGold, biltDefault];
    const defaultItems: FilteredVenueItem[] = [
      {
        venue: verifiedBiltVenue,
        distance: 0.2,
        isOpen: true,
        stack: calculateBestStack(verifiedBiltVenue, defaultCards, false, { asOf: freshAsOf, now: decRentDay }),
      },
      {
        venue: proxyBiltVenue,
        distance: 0.4,
        isOpen: true,
        stack: calculateBestStack(proxyBiltVenue, defaultCards, false, {
          asOf: freshAsOf,
          now: decRentDay,
          includeUnverifiedBilt: true,
        }),
      },
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={defaultItems}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={defaultCards}
            isRentDay={false}
            filterKey="bilt-default"
            asOf={freshAsOf}
            now={decRentDay}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Amex Gold wins -> verified Bilt shows "Bilt +5x", NOT "Bilt 8x"
      const verifiedPin = container.querySelector('button[aria-label^="Verified Bilt Bistro,"]')!;
      await act(async () => {
        verifiedPin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      let biltBadge = container.querySelector('[data-program-badge="Bilt"]');
      assert.equal(biltBadge?.textContent?.trim(), 'Bilt +5x');

      // Proxy Bilt shows "Bilt ~+5x · Unverified"
      const proxyPin = container.querySelector('button[aria-label^="Proxy Bilt Bistro,"]')!;
      await act(async () => {
        proxyPin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      biltBadge = container.querySelector('[data-program-badge="Bilt"]');
      assert.equal(biltBadge?.textContent?.trim(), 'Bilt ~+5x · Unverified');

      // Custom Bilt Points card with default id === 'bilt' disabled, on Rent Day before cutoff (2026-12-01) -> 5 + 8 = 13x Rent Day
      const customCards = [{ ...biltDefault, enabled: false }, customBilt];
      const customRentDayItem: FilteredVenueItem = {
        venue: verifiedBiltVenue,
        distance: 0.2,
        isOpen: true,
        stack: calculateBestStack(verifiedBiltVenue, customCards, true, { asOf: freshAsOf, now: decRentDay }),
      };
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[customRentDayItem]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={customCards}
            isRentDay={true}
            filterKey="bilt-custom-rent-day"
            asOf={freshAsOf}
            now={decRentDay}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );
      const customPin = container.querySelector('button[aria-label^="Verified Bilt Bistro,"]')!;
      await act(async () => {
        customPin.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      biltBadge = container.querySelector('[data-program-badge="Bilt"]');
      assert.equal(biltBadge?.textContent?.trim(), 'Bilt 13x Rent Day');

      // After 2027-01-01 cutoff (2027-02-01) -> reverts to standard 5 + 4 = 9x
      const postCutoffAsOf = '2027-01-25';
      const postCutoffNow = new Date('2027-02-01T17:00:00Z');
      const postCutoffVenue = makeParityVenue({
        id: 'v-bilt-map-1',
        name: 'Verified Bilt Bistro',
        bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, verifiedAt: postCutoffAsOf },
      });
      const postCutoffItem: FilteredVenueItem = {
        venue: postCutoffVenue,
        distance: 0.2,
        isOpen: true,
        stack: calculateBestStack(postCutoffVenue, customCards, true, { asOf: postCutoffAsOf, now: postCutoffNow }),
      };
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[postCutoffItem]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={customCards}
            isRentDay={true}
            filterKey="bilt-custom-post-cutoff"
            asOf={postCutoffAsOf}
            now={postCutoffNow}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );
      biltBadge = container.querySelector('[data-program-badge="Bilt"]');
      assert.equal(biltBadge?.textContent?.trim(), 'Bilt 9x');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('shows Hours unverified on estimated-hours venues and renders Seated ranges, Resy fallback, RewardAlertPills, and Higher offer', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const estimatedVenue = makeParityVenue({
      id: 'v-est-hours',
      name: 'Estimated Hours Grill',
      lat: 40.758,
      lng: -73.9855,
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
      inKind: { available: true, bonusPercentage: 20, verifiedAt: freshAsOf },
      seated: {
        available: true,
        rewardPercentage: 15,
        baseRewardPercentage: 15,
        maxRewardPercentage: 35,
        bookingRequired: false,
        verifiedAt: freshAsOf,
      },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true, verifiedAt: freshAsOf },
      resyRewards: { available: true, bonusMultiplier: 0, verifiedAt: freshAsOf },
    });
    const verifiedClosedVenue = makeParityVenue({
      id: 'v-verified-closed',
      name: 'Verified Closed Bar',
      lat: 40.758,
      lng: -73.9855,
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 }],
      inKind: { available: true, bonusPercentage: 20, verifiedAt: freshAsOf },
    });

    const estStack = calculateBestStack(estimatedVenue, [amexGold], false, { asOf: freshAsOf, now: decRentDay });
    const higherOverallStack = {
      ...estStack,
      primaryPlatform: 'inKind' as const,
      effectiveValue: '~31.5%',
    };
    const items: FilteredVenueItem[] = [
      {
        venue: estimatedVenue,
        distance: 0.25,
        isOpen: false,
        stack: {
          ...estStack,
          warnings: [{ code: 'offer-cap', label: 'Cap: $50 max', detail: 'Max $50 reward per visit.' }],
          conflicts: [
            {
              code: 'inkind-vs-card-linked',
              programs: ['inKind', 'Bilt'],
              label: 'inKind forfeits Bilt',
              detail: 'Paying inKind forfeits Bilt.',
            },
          ],
        },
        higherOverallStack,
      },
      {
        venue: verifiedClosedVenue,
        distance: 0.25,
        isOpen: false,
        stack: calculateBestStack(verifiedClosedVenue, [amexGold], false, { asOf: freshAsOf, now: decRentDay }),
      },
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={items}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[amexGold]}
            isRentDay={false}
            filterKey="parity-features"
            asOf={freshAsOf}
            now={decRentDay}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const clusterBtn = container.querySelector('button[aria-label="Cluster of 2 spots"]')!;
      await act(async () => {
        clusterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const listButtons = Array.from(container.querySelectorAll('[aria-label="2 spots at this location"] ul button'));
      assert.equal(listButtons.length, 2);
      assert.match(listButtons[0].textContent ?? '', /Hours unverified/);
      assert.doesNotMatch(listButtons[0].textContent ?? '', /Closed/);
      assert.match(listButtons[1].textContent ?? '', /Closed/);

      // Select estimated-hours venue -> preview card shows Hours unverified, Seated range, Resy +4x MR fallback, RewardAlertPills, and Higher offer
      await act(async () => {
        listButtons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const preview = container.querySelector('article[aria-label="Selected spot: Estimated Hours Grill"]')!;
      const previewText = preview.textContent ?? '';
      assert.match(previewText, /Hours unverified/);
      assert.doesNotMatch(previewText, /Open Now|Closed/);
      assert.equal(preview.querySelector('[data-program-badge="Seated"]')?.textContent?.trim(), 'Seated 15% to 35%');
      assert.equal(preview.querySelector('[data-program-badge="Resy Rewards"]')?.textContent?.trim(), 'Resy Rewards +4x MR');
      assert.match(previewText, /Cap: \$50 max/);
      assert.match(previewText, /Conflict: inKind forfeits Bilt/);
      assert.match(previewText, /Higher offer:\s*inKind \(~31\.5%\)/);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
