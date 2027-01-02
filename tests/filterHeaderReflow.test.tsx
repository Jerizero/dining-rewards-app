import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from '../src/components/Header';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';

function getClassTokens(el: Element): string[] {
  return (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean);
}

describe('Header mobile reflow', () => {
  it('renders Dining Arbitrage without fixed h-14 height or truncate on narrow viewports', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <Header
          isNearMeActive={false}
          locationLoading={false}
          onLocateMe={() => {}}
          isRentDay={false}
          isBiltEnabled={true}
          hiddenCount={0}
          onOpenHiddenModal={() => {}}
          onOpenWalletModal={() => {}}
          activeCardCount={0}
        />
      )
    );

    const header = container.querySelector('header');
    assert.ok(header, 'header element renders');
    const headerClasses = getClassTokens(header);
    assert.ok(!headerClasses.includes('sticky'), 'header does not use bare sticky on mobile');
    assert.ok(headerClasses.includes('min-h-14'), 'header uses min-h-14');
    assert.ok(headerClasses.includes('sm:h-14'), 'header preserves sm:h-14 on desktop');
    assert.ok(!headerClasses.includes('h-14'), 'header does not fix h-14 on mobile');
    assert.ok(headerClasses.includes('flex-wrap'), 'header wraps on narrow viewports');
    assert.ok(headerClasses.includes('sm:flex-nowrap'), 'header prevents wrapping at sm: where sm:h-14 is fixed');

    const heading = container.querySelector('h1');
    assert.ok(heading, 'h1 renders');
    assert.equal(heading.textContent?.trim(), 'Dining Arbitrage');
    assert.ok(!getClassTokens(heading).includes('truncate'), 'h1 is not truncated on mobile');
    assert.equal(container.querySelector('button[aria-label*="Rent Day"]'), null, 'omits Rent Day 2x pill when isRentDay is false');
    assert.ok(container.querySelector('button[aria-label="Wallet 0 active cards"]'), 'renders Wallet button with active card count');
    assert.ok(!Array.from(container.querySelectorAll('header button')).some((b) => /Improve/i.test(b.textContent ?? '')), 'omits Improve button from header');
    assert.equal(container.querySelector('button[aria-label="Near Me"]')?.getAttribute('aria-pressed'), 'false');

    await act(async () => root.unmount());
    container.remove();
  });

  it('wraps action buttons cleanly when hiddenCount > 0 and Rent Day 2x add up to four header buttons', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <Header
          isNearMeActive={true}
          locationLoading={false}
          onLocateMe={() => {}}
          isRentDay={true}
          isBiltEnabled={true}
          hiddenCount={3}
          onOpenHiddenModal={() => {}}
          onOpenWalletModal={() => {}}
        />
      )
    );

    const buttons = container.querySelectorAll('header button');
    assert.equal(buttons.length, 4, 'renders at most four header action buttons when Rent Day 2x and hiddenCount > 0');
    assert.ok(Array.from(buttons).some((b) => /Rent Day 2x/i.test(b.textContent ?? '')), 'shows Rent Day 2x status pill');
    assert.ok(!Array.from(buttons).some((b) => /Improve/i.test(b.textContent ?? '')), 'omits Improve button from header');
    const actionRow = buttons[0].parentElement!;
    const actionRowClasses = getClassTokens(actionRow);
    assert.ok(actionRowClasses.includes('flex-wrap'), 'action button row allows wrapping on mobile');
    assert.ok(actionRowClasses.includes('sm:flex-nowrap'), 'action button row prevents wrapping at sm: where sm:h-14 is fixed');
    assert.equal(container.querySelector('button[aria-label="Near Me"]')?.getAttribute('aria-pressed'), 'true');

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('FilterBar mobile reflow', () => {
  it('renders full-width search, action row with Filters toggle/badge and Reset, and collapsible mobile filter drawer without overflow-x-auto or no-scrollbar', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="Italian"
          onCuisineChange={() => {}}
          selectedNeighborhood="Park Slope & Boerum Hill"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All', 'Park Slope & Boerum Hill']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
        />
      )
    );

    const outerWrapper = container.firstElementChild;
    assert.ok(outerWrapper, 'outer wrapper renders');
    const outerClasses = getClassTokens(outerWrapper);
    assert.ok(!outerClasses.includes('sticky'), 'FilterBar does not use bare sticky on mobile');

    const searchInput = container.querySelector('input[type="text"]');
    assert.ok(searchInput, 'search input renders');
    const searchWrapper = searchInput.parentElement!;
    assert.ok(getClassTokens(searchWrapper).includes('min-w-[140px]'), 'search input wrapper enforces min-w-[140px]');
    assert.ok(getClassTokens(searchWrapper).includes('basis-full'), 'search input spans full row on mobile');
    const row1 = searchWrapper.parentElement!;
    assert.ok(getClassTokens(row1).includes('flex-wrap'), 'Row 1 uses flex-wrap');

    const filtersButton = container.querySelector<HTMLButtonElement>('button[aria-controls]');
    assert.ok(filtersButton, 'mobile Filters drawer toggle button renders');
    assert.equal(filtersButton.getAttribute('aria-expanded'), 'false', 'drawer starts closed on mobile');
    assert.ok(filtersButton.textContent?.includes('Filters'), 'Filters toggle shows Filters label');
    assert.ok(filtersButton.textContent?.includes('2'), 'Filters toggle shows active count badge for 2 active drawer filters');

    const selects = Array.from(container.querySelectorAll('select'));
    assert.equal(selects.length, 3, 'renders Neighborhood, Cuisine, and Rewards Program selects');
    for (const select of selects) {
      const classes = getClassTokens(select);
      assert.ok(classes.includes('w-full'), 'select uses w-full inside mobile drawer');
      assert.ok(classes.includes('sm:w-auto'), 'select restores sm:w-auto on desktop');
      assert.ok(classes.includes('min-w-0'), 'select uses min-w-0 to prevent long option overflow');
    }

    const drawer = selects[0].parentElement!;
    assert.equal(drawer.id, filtersButton.getAttribute('aria-controls'), 'Filters button aria-controls matches drawer id');
    const closedDrawerClasses = getClassTokens(drawer);
    assert.ok(closedDrawerClasses.includes('hidden'), 'drawer is hidden on mobile when closed');
    assert.ok(closedDrawerClasses.includes('sm:flex'), 'selects remain inline flex at sm:');
    assert.ok(closedDrawerClasses.includes('sm:flex-wrap'), 'selects allow wrapping at sm:');
    assert.ok(!closedDrawerClasses.includes('overflow-x-auto'), 'drawer does not use overflow-x-auto');
    assert.ok(!closedDrawerClasses.includes('no-scrollbar'), 'drawer does not use no-scrollbar');

    // Open drawer and verify single-column mobile grid without empty fourth slot
    await act(async () => {
      filtersButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(filtersButton.getAttribute('aria-expanded'), 'true', 'drawer opens when Filters is clicked');
    const openDrawerClasses = getClassTokens(drawer);
    assert.ok(openDrawerClasses.includes('grid'), 'open drawer uses CSS grid on mobile');
    assert.ok(openDrawerClasses.includes('grid-cols-1'), 'open drawer uses single column without empty fourth grid slot');
    assert.ok(!openDrawerClasses.includes('grid-cols-2'), 'open drawer no longer uses 2-column grid');

    // Pressing Escape while focused on a drawer <select> leaves the drawer open and preserves focus
    selects[0].focus();
    await act(async () => {
      selects[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    assert.equal(filtersButton.getAttribute('aria-expanded'), 'true', 'Escape on focused select keeps mobile filter drawer open');
    assert.equal(document.activeElement, selects[0], 'Escape on focused select preserves focus on select');

    // Pressing Escape on a non-input/select target closes drawer and restores focus to Filters toggle
    await act(async () => {
      drawer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    assert.equal(filtersButton.getAttribute('aria-expanded'), 'false', 'Escape closes mobile filter drawer');
    assert.equal(document.activeElement, filtersButton, 'Escape restores focus to Filters toggle button');

    const resetButton = container.querySelector('button[title="Reset filters"]');
    assert.ok(resetButton, 'Reset button renders in action row when filters are active');

    await act(async () => root.unmount());
    container.remove();
  });

  it('scopes the App header sticky wrapper to sm:sticky sm:top-0 and keeps FilterBar sticky at top-0 on mobile', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => root.render(<App />));

    const header = container.querySelector('header');
    assert.ok(header, 'header renders in App');
    const headerStickyWrapper = header.parentElement;
    assert.ok(headerStickyWrapper, 'sticky wrapper renders around header');
    const headerWrapperClasses = getClassTokens(headerStickyWrapper);
    assert.ok(headerWrapperClasses.includes('sm:sticky'), 'header wrapper uses sm:sticky');
    assert.ok(headerWrapperClasses.includes('sm:top-0'), 'header wrapper uses sm:top-0');
    assert.ok(!headerWrapperClasses.includes('sticky'), 'header wrapper does not use bare sticky on mobile');

    const search = container.querySelector('search');
    assert.ok(search, 'FilterBar search landmark renders in App');
    const filterStickyWrapper = search.parentElement;
    assert.ok(filterStickyWrapper, 'sticky wrapper renders around FilterBar');
    const filterWrapperClasses = getClassTokens(filterStickyWrapper);
    assert.ok(filterWrapperClasses.includes('sticky'), 'FilterBar wrapper is sticky on mobile');
    assert.ok(filterWrapperClasses.includes('top-0'), 'FilterBar wrapper pins to top-0 on mobile');
    assert.ok(filterWrapperClasses.includes('sm:top-14'), 'FilterBar wrapper offsets below Header on sm:');

    await act(async () => root.unmount());
    container.remove();
  });

  it('ignores Escape from search input or drawer selects without preventDefault, clears mobile clear button hit target, and wraps Row 2 on narrow viewports', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <FilterBar
            searchQuery="williamsburg pasta"
            onSearchChange={() => {}}
            selectedCuisine="Italian"
            onCuisineChange={() => {}}
            selectedNeighborhood="All"
            onNeighborhoodChange={() => {}}
            neighborhoods={['All', 'Williamsburg']}
            openNowOnly={false}
            onToggleOpenNow={() => {}}
            platformFilter="all"
            onPlatformFilterChange={() => {}}
            sortMode="top-reward"
            onSortModeChange={() => {}}
          />
        )
      );

      const searchInput = container.querySelector<HTMLInputElement>('input[type="text"]')!;
      assert.ok(searchInput, 'search input renders');
      const inputClasses = getClassTokens(searchInput);
      assert.ok(inputClasses.includes('pr-9'), 'search input preserves pr-9 on desktop');
      assert.ok(
        inputClasses.includes('max-sm:pr-14'),
        'search input adds max-sm:pr-14 on mobile so long queries clear the 44px clear button'
      );

      const filtersButton = container.querySelector<HTMLButtonElement>('button[aria-controls]')!;
      assert.ok(filtersButton, 'Filters button renders');
      const actionRow = filtersButton.parentElement!;
      const actionRowClasses = getClassTokens(actionRow);
      assert.ok(actionRowClasses.includes('flex-wrap'), 'mobile action row allows wrapping at 320px');
      assert.ok(actionRowClasses.includes('sm:flex-nowrap'), 'action row stays nowrap at sm: and wider');

      // Open drawer
      await act(async () => {
        filtersButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(filtersButton.getAttribute('aria-expanded'), 'true', 'drawer opens');

      // Pressing Escape inside search input blurs search (per keyboard nav) without closing drawer, calling preventDefault, or stealing focus to Filters
      searchInput.focus();
      const inputEscEvent = new window.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        searchInput.dispatchEvent(inputEscEvent);
      });
      assert.equal(inputEscEvent.defaultPrevented, false, 'Escape on search input does not call preventDefault');
      assert.equal(filtersButton.getAttribute('aria-expanded'), 'true', 'Escape on search input keeps drawer open');
      assert.ok(
        document.activeElement !== filtersButton,
        'Escape on search input does not steal focus to Filters button'
      );

      // Pressing Escape inside a drawer <select> should NOT close drawer, preventDefault, or steal focus
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      cuisineSelect.focus();
      const selectEscEvent = new window.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        cuisineSelect.dispatchEvent(selectEscEvent);
      });
      assert.equal(selectEscEvent.defaultPrevented, false, 'Escape on select does not call preventDefault');
      assert.equal(filtersButton.getAttribute('aria-expanded'), 'true', 'Escape on select keeps drawer open');
      assert.equal(document.activeElement, cuisineSelect, 'Escape on select preserves focus on select');

      // Pressing Escape on a non-input/select target closes drawer, prevents default, and focuses Filters button
      const bodyEscEvent = new window.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        document.body.dispatchEvent(bodyEscEvent);
      });
      assert.equal(bodyEscEvent.defaultPrevented, true, 'Escape closing drawer calls preventDefault');
      assert.equal(filtersButton.getAttribute('aria-expanded'), 'false', 'Escape on body closes drawer');
      assert.equal(document.activeElement, filtersButton, 'Escape closing drawer restores focus to Filters button');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
