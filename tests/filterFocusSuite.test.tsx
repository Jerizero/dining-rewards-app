import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VENUES } from '../src/data/venues';
import { VIEW_STATE_KEY } from '../src/utils/storage';
import type { CuisineType, Neighborhood, SortMode } from '../src/types';

function typeIntoInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function findResetAllButton(root: ParentNode): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Reset All Filters'
    ) ?? null
  );
}

describe('Filter button unmount focus restoration (WCAG 2.2 SC 2.4.3)', () => {
  it('focuses the search input when Clear search unmounts', async () => {
    function Wrapper() {
      const [searchQuery, setSearchQuery] = useState('ramen');
      return (
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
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
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Wrapper />));

      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, street, or neighborhood"]'
      );
      const clearBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]');
      assert.ok(searchInput, 'search input renders');
      assert.ok(clearBtn, 'Clear search button renders when searchQuery is non-empty');

      clearBtn.focus();
      assert.equal(document.activeElement, clearBtn, 'Clear search button has focus before click');

      await act(async () => {
        clearBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(searchInput.value, '', 'search query is cleared');
      assert.equal(
        container.querySelector('button[aria-label="Clear search"]'),
        null,
        'Clear search button unmounts after clearing'
      );
      assert.equal(
        document.activeElement,
        searchInput,
        'focus moves to the search input instead of dropping to document.body'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('focuses the search input when Reset unmounts', async () => {
    function Wrapper() {
      const [searchQuery, setSearchQuery] = useState('sushi');
      const [selectedCuisine, setSelectedCuisine] = useState<CuisineType>('Japanese');
      const [selectedNeighborhood, setSelectedNeighborhood] = useState<Neighborhood>('SoHo');
      const [openNowOnly, setOpenNowOnly] = useState(true);
      const [platformFilter, setPlatformFilter] = useState('inKind');
      const [sortMode, setSortMode] = useState<SortMode>('top-reward');

      return (
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedCuisine={selectedCuisine}
          onCuisineChange={setSelectedCuisine}
          selectedNeighborhood={selectedNeighborhood}
          onNeighborhoodChange={setSelectedNeighborhood}
          neighborhoods={['All', 'SoHo']}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly((prev) => !prev)}
          platformFilter={platformFilter}
          onPlatformFilterChange={setPlatformFilter}
          sortMode={sortMode}
          onSortModeChange={setSortMode}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Wrapper />));

      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, street, or neighborhood"]'
      );
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(searchInput, 'search input renders');
      assert.ok(resetBtn, 'Reset button renders when filters are active');

      resetBtn.focus();
      assert.equal(document.activeElement, resetBtn, 'Reset button has focus before click');

      await act(async () => {
        resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(searchInput.value, '', 'search query is reset');
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'Reset button unmounts after resetting filters'
      );
      assert.equal(
        document.activeElement,
        searchInput,
        'focus moves to the search input instead of dropping to document.body'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('focuses main#main-content when empty-state Reset All Filters unmounts', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, street, or neighborhood"]'
      );
      const main = container.querySelector<HTMLElement>('main#main-content');
      assert.ok(searchInput, 'search input renders in App');
      assert.ok(main, 'main#main-content renders in App');

      await act(async () => {
        typeIntoInput(searchInput, 'zzzz-no-such-venue-xyz');
      });

      const resetAllBtn = findResetAllButton(main);
      assert.ok(resetAllBtn, 'Reset All Filters button renders in the empty state');

      resetAllBtn.focus();
      assert.equal(document.activeElement, resetAllBtn, 'Reset All Filters button has focus before click');

      await act(async () => {
        resetAllBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(findResetAllButton(main), null, 'Reset All Filters button unmounts after reset');
      assert.ok(
        main.querySelectorAll('article').length > 0,
        'venue cards are restored after resetting filters'
      );
      assert.equal(
        document.activeElement,
        main,
        'focus moves to main#main-content instead of dropping to document.body'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('omits Reset All Filters when all venues are hidden with no active filters and focuses main#main-content when Reset All Filters is activated with an active filter', async () => {
    localStorage.clear();
    localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify(VENUES.map((v) => v.id))
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const main = container.querySelector<HTMLElement>('main#main-content');
      assert.ok(main, 'main#main-content renders in App');
      assert.equal(
        findResetAllButton(main),
        null,
        'Reset All Filters button is omitted when no filters are active'
      );

      // Apply a search filter while all venues are hidden -> Reset All Filters renders and focuses main on click.
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, street, or neighborhood"]'
      )!;
      await act(async () => {
        typeIntoInput(searchInput, 'pizza');
      });

      const resetAllBtn = findResetAllButton(main);
      assert.ok(resetAllBtn, 'Reset All Filters button renders when a filter constraint is active');

      resetAllBtn.focus();
      assert.equal(document.activeElement, resetAllBtn, 'Reset All Filters button has focus before click');

      await act(async () => {
        resetAllBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(
        document.activeElement,
        main,
        'focus moves to main#main-content even when empty state remains mounted'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('focuses main#main-content when a one-tap empty-state relaxation button unmounts', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, street, or neighborhood"]'
      );
      const main = container.querySelector<HTMLElement>('main#main-content');
      assert.ok(searchInput, 'search input renders in App');
      assert.ok(main, 'main#main-content renders in App');

      await act(async () => {
        typeIntoInput(searchInput, 'zzzz-no-such-venue-xyz');
      });

      const relaxSearchBtn = Array.from(main.querySelectorAll('button')).find((btn) =>
        btn.textContent?.trim().startsWith('Clear "')
      );
      assert.ok(relaxSearchBtn, 'one-tap Clear search relaxation button renders');

      relaxSearchBtn.focus();
      assert.equal(document.activeElement, relaxSearchBtn, 'relaxation button has focus before click');

      await act(async () => {
        relaxSearchBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(searchInput.value, '', 'search query is cleared by one-tap relaxation');
      assert.equal(
        JSON.parse(localStorage.getItem(VIEW_STATE_KEY) ?? '{}').searchQuery,
        '',
        'relaxed filter state is persisted to unified view state storage'
      );
      assert.ok(
        main.querySelectorAll('article').length > 0,
        'venue cards are restored after relaxing the search filter'
      );
      assert.equal(
        document.activeElement,
        main,
        'focus moves to main#main-content instead of dropping to document.body'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('opens HiddenPlacesModal when Review in Hidden Places is clicked in the empty state', async () => {
    localStorage.clear();
    localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify(VENUES.map((v) => v.id))
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const main = container.querySelector<HTMLElement>('main#main-content');
      assert.ok(main, 'main#main-content renders in App');

      const unhideBtn = Array.from(main.querySelectorAll('button')).find((btn) =>
        /^Unhide \d+ matching spot/.test(btn.textContent?.trim() ?? '')
      );
      const reviewBtn = Array.from(main.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'Review in Hidden Places'
      );
      assert.ok(unhideBtn, 'Unhide N matching spots button renders when all venues are hidden');
      assert.ok(reviewBtn, 'Review in Hidden Places button renders when all venues are hidden');
      assert.equal(findResetAllButton(main), null, 'Reset All Filters is omitted when no filters are active');

      await act(async () => {
        reviewBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const dialog = container.querySelector('[role="dialog"][aria-labelledby="hidden-places-title"]');
      assert.ok(dialog, 'HiddenPlacesModal opens when Review in Hidden Places is clicked');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
