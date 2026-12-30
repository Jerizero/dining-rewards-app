import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { VenueCompareTable } from '../src/components/VenueCompareTable';
import { useFeedKeyboardNav } from '../src/hooks/useFeedKeyboardNav';
import { calculateBestStack } from '../src/utils/calculator';
import type { CardProfile, SortMode, Venue, ViewMode } from '../src/types';
import type { GroupedSearchSuggestions } from '../src/utils/search';
import { RECENT_SEARCHES_KEY, VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';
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
      const rows = table.querySelectorAll('tbody tr');
      assert.equal(rows.length, 2, 'renders one row per visible venue');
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
});
