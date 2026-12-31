import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { MapErrorBoundary } from '../src/components/MapErrorBoundary';
import VenueMapView from '../src/components/VenueMapView';
import { VenueCompareTable } from '../src/components/VenueCompareTable';
import { useFeedKeyboardNav } from '../src/hooks/useFeedKeyboardNav';
import { calculateBestStack } from '../src/utils/calculator';
import type { CardProfile, DisplayMode, FilteredVenueItem, SortMode, Venue, ViewMode } from '../src/types';
import type { GroupedSearchSuggestions } from '../src/utils/search';
import { KEYBOARD_SHORTCUTS_KEY, RECENT_SEARCHES_KEY, VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';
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

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 19 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 3', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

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
      const neighborhoodSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      assert.equal(neighborhoodSelect.value, 'West Village');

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
