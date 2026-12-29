import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import type { SortMode, Venue } from '../src/types';
import type { GroupedSearchSuggestions } from '../src/utils/search';
import { RECENT_SEARCHES_KEY, VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';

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
});

describe('FilterBar Include unverified Bilt toggle and keyboard accessibility', () => {
  it('defaults off, toggles via click/Enter/Space, ignores Escape, and resets cleanly', async () => {
    function Wrapper() {
      const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(false);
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
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={() => setIncludeUnverifiedBilt((prev) => !prev)}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Wrapper />));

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
      await act(async () => root.unmount());
      container.remove();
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
});
