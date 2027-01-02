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
  it('renders filter selects, sort select, price chips, and Reset in responsive wrapping rows without overflow-x-auto or no-scrollbar', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="All"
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
    const row1 = searchWrapper.parentElement!;
    assert.ok(getClassTokens(row1).includes('flex-wrap'), 'Row 1 uses flex-wrap');

    const sortSelect = row1.querySelector('select[aria-label="Sort order"]');
    assert.ok(sortSelect, 'Sort order select renders in Row 1');
    assert.ok(getClassTokens(sortSelect).includes('min-w-0'), 'Sort order select uses min-w-0');

    const neighborhoodSelect = container.querySelector('select[aria-label="Neighborhood"]')!;
    const row2 = neighborhoodSelect.parentElement!;
    const row2Selects = Array.from(row2.querySelectorAll('select'));
    assert.equal(row2Selects.length, 4, 'renders Neighborhood, Cuisine, Rewards Program, and Minimum rating selects');
    for (const select of row2Selects) {
      const classes = getClassTokens(select);
      assert.ok(classes.includes('w-full'), 'select uses w-full inside mobile grid');
      assert.ok(classes.includes('sm:w-auto'), 'select restores sm:w-auto on desktop');
      assert.ok(classes.includes('min-w-0'), 'select uses min-w-0 to prevent long option overflow');
    }

    const row2Classes = getClassTokens(row2);
    assert.ok(row2Classes.includes('grid'), 'Row 2 uses CSS grid on mobile');
    assert.ok(row2Classes.includes('grid-cols-2'), 'Row 2 uses two columns on mobile');
    assert.ok(row2Classes.includes('sm:flex'), 'Row 2 restores flex layout at sm:');
    assert.ok(row2Classes.includes('sm:flex-wrap'), 'Row 2 allows wrapping at sm:');
    assert.ok(!row2Classes.includes('overflow-x-auto'), 'Row 2 does not use overflow-x-auto');
    assert.ok(!row2Classes.includes('no-scrollbar'), 'Row 2 does not use no-scrollbar');

    const priceGroup = container.querySelector('[role="group"][aria-label="Price tier"]')!;
    assert.ok(priceGroup, 'Price tier group renders');
    assert.ok(getClassTokens(priceGroup).includes('flex-wrap'), 'Price tier group wraps cleanly');
    const row3 = priceGroup.parentElement!;
    assert.ok(getClassTokens(row3).includes('flex-wrap'), 'Row 3 uses flex-wrap');

    const resetButton = Array.from(row3.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset')
    );
    assert.ok(resetButton, 'Reset button renders inside Row 3 when filters are active');

    await act(async () => root.unmount());
    container.remove();
  });

  it('scopes the App sticky chrome container to sm:sticky sm:top-0', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => root.render(<App />));

    const header = container.querySelector('header');
    assert.ok(header, 'header renders in App');
    const stickyChrome = header.parentElement;
    assert.ok(stickyChrome, 'sticky chrome wrapper renders around header and filter bar');
    const wrapperClasses = getClassTokens(stickyChrome);
    assert.ok(wrapperClasses.includes('sm:sticky'), 'sticky chrome wrapper uses sm:sticky');
    assert.ok(wrapperClasses.includes('sm:top-0'), 'sticky chrome wrapper uses sm:top-0');
    assert.ok(!wrapperClasses.includes('sticky'), 'sticky chrome wrapper does not use bare sticky on mobile');

    await act(async () => root.unmount());
    container.remove();
  });
});
