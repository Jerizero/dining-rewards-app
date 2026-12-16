import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from '../src/components/Header';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';

function getClassTokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

describe('Header wrapping and unified sticky chrome (WCAG 2.2 SC 1.4.10 & 1.4.12)', () => {
  it('allows Header title and action buttons to wrap without fixed height or truncation', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <Header
          userLocation={null}
          locationLoading={false}
          onLocateMe={() => {}}
          isRentDay={false}
          onToggleRentDay={() => {}}
          hiddenCount={2}
          onOpenHiddenModal={() => {}}
          onOpenWalletModal={() => {}}
          onOpenImprove={() => {}}
        />
      )
    );

    const header = container.querySelector('header');
    assert.ok(header, 'Header renders a <header> element');

    const headerClasses = getClassTokens(header);
    assert.ok(headerClasses.includes('min-h-14'), 'header uses min-h-14 instead of fixed h-14');
    assert.ok(headerClasses.includes('py-2'), 'header adds vertical padding for wrapped rows');
    assert.ok(headerClasses.includes('flex-wrap'), 'header allows flex wrapping');
    assert.ok(headerClasses.includes('gap-x-2'), 'header sets horizontal gap');
    assert.ok(headerClasses.includes('gap-y-1.5'), 'header sets vertical row gap');
    assert.ok(!headerClasses.includes('h-14'), 'header omits fixed h-14');
    assert.ok(!headerClasses.includes('sticky'), 'header omits standalone sticky positioning');
    assert.ok(!headerClasses.includes('top-0'), 'header omits standalone top-0');
    assert.ok(!headerClasses.includes('z-40'), 'header omits standalone z-40');

    const heading = header.querySelector('h1');
    assert.ok(heading, 'Header renders an <h1> heading');
    const headingClasses = getClassTokens(heading);
    assert.ok(!headingClasses.includes('truncate'), 'h1 omits truncate so title text is never clipped');
    assert.ok(!headingClasses.includes('whitespace-nowrap'), 'h1 omits whitespace-nowrap');

    const buttons = Array.from(header.querySelectorAll('button'));
    assert.equal(buttons.length, 5, 'all 5 action buttons render when hiddenCount > 0');

    const actionsContainer = buttons[0].parentElement;
    assert.ok(actionsContainer, 'action buttons have a parent container');
    const actionsClasses = getClassTokens(actionsContainer);
    assert.ok(actionsClasses.includes('flex-wrap'), 'action button bar allows flex wrapping');
    assert.ok(!actionsClasses.includes('shrink-0'), 'action button bar omits shrink-0');

    await act(async () => root.unmount());
    container.remove();
  });

  it('omits hardcoded sticky top-14 positioning from standalone FilterBar while preserving search landmark', async () => {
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

    const search = container.firstElementChild;
    assert.ok(search, 'FilterBar renders root element');
    assert.equal(search.tagName, 'SEARCH');
    assert.equal(search.getAttribute('aria-label'), 'Search and filter spots');

    const searchClasses = getClassTokens(search);
    assert.ok(!searchClasses.includes('sticky'), 'FilterBar omits standalone sticky positioning');
    assert.ok(!searchClasses.includes('top-14'), 'FilterBar omits hardcoded top-14 offset');
    assert.ok(!searchClasses.includes('z-30'), 'FilterBar omits standalone z-30');

    await act(async () => root.unmount());
    container.remove();
  });

  it('wraps Header and FilterBar in one sm:sticky sm:top-0 z-40 container below the focus:z-50 skip link', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => root.render(<App />));

    const appRoot = container.firstElementChild;
    assert.ok(appRoot, 'App renders root container');

    const skipLink = appRoot.firstElementChild;
    assert.ok(skipLink, 'skip link is the first child');
    assert.equal(skipLink.tagName, 'A');
    assert.ok(getClassTokens(skipLink).includes('focus:z-50'), 'skip link stays above z-40 sticky chrome');

    const header = container.querySelector('header');
    const search = container.querySelector('search[aria-label="Search and filter spots"]');
    assert.ok(header, 'App renders header landmark');
    assert.ok(search, 'App renders search landmark');

    const stickyWrapper = header.parentElement;
    assert.ok(stickyWrapper, 'header has a parent wrapper');
    assert.equal(stickyWrapper.tagName, 'DIV', 'wrapper is a plain div preserving banner landmark semantics');
    assert.equal(search.parentElement, stickyWrapper, 'Header and FilterBar share the same sticky wrapper');

    const wrapperClasses = getClassTokens(stickyWrapper);
    assert.ok(wrapperClasses.includes('sm:sticky'), 'shared wrapper is sticky from sm: breakpoint');
    assert.ok(wrapperClasses.includes('sm:top-0'), 'shared wrapper pins to sm:top-0');
    assert.ok(wrapperClasses.includes('z-40'), 'shared wrapper uses z-40 below skip link and modals');

    const main = container.querySelector('main#main-content');
    assert.ok(main, 'main landmark renders');
    const mainClasses = getClassTokens(main);
    assert.ok(
      !mainClasses.some((cls) => cls.startsWith('scroll-mt-')),
      'main delegates scroll-margin-top to dynamic --sticky-chrome-offset without hardcoded scroll-mt-* overrides'
    );

    await act(async () => root.unmount());
    container.remove();
  });
});
