import './domSetup';
import './stickyChromeOffset.test';
import './contrastTokens.test';
import './targetSizes.test';
import './filterBar.test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImproveModal } from '../src/components/ImproveModal';
import { WalletModal } from '../src/components/WalletModal';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VenueCard } from '../src/components/VenueCard';
import { USER_CARDS, VENUES } from '../src/data/venues';
import { toggleWalletCard } from '../src/utils/calculator';

function typeInto(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('ImproveModal', () => {
  it('keeps typed feedback when the parent re-renders with a new inline onClose', async () => {
    let rerenderParent = () => {};
    let closeCalls = 0;
    function Parent() {
      const [tick, setTick] = useState(0);
      rerenderParent = () => setTick((t) => t + 1);
      // Inline handler: a new function on every render, like App.tsx passes.
      return <ImproveModal isOpen onClose={() => { closeCalls += tick + 1; }} surface="header" itemId="global" />;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Parent />));

    const textarea = document.querySelector('textarea')!;
    assert.ok(textarea, 'modal textarea renders');
    await act(async () => typeInto(textarea, 'wrong price listed'));
    assert.equal(document.querySelector('textarea')!.value, 'wrong price listed');

    await act(async () => rerenderParent());
    await act(async () => rerenderParent());
    assert.equal(document.querySelector('textarea')!.value, 'wrong price listed', 'note survives parent re-renders');

    await act(async () => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
    assert.equal(closeCalls, 3, 'Escape calls the latest onClose exactly once');

    await act(async () => root.unmount());
    container.remove();
  });

  it('groups quick-option toggle buttons inside a fieldset with a Quick options legend', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
      )
    );

    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog, 'feedback dialog renders');

    const fieldset = dialog.querySelector('fieldset');
    assert.ok(fieldset, 'quick options are wrapped in a fieldset');

    const legend = fieldset.querySelector('legend');
    assert.ok(legend, 'fieldset has a legend');
    assert.equal(legend.textContent?.trim(), 'Quick options');

    const toggleButtons = Array.from(fieldset.querySelectorAll('button[aria-pressed]'));
    assert.ok(toggleButtons.length > 0, 'fieldset encloses quick-option toggle buttons');
    assert.equal(
      dialog.querySelectorAll('button[aria-pressed]').length,
      toggleButtons.length,
      'all quick-option toggle buttons live inside the fieldset'
    );

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('Landmarks, headings, and skip link', () => {
  it('renders a skip link targeting #main-content and semantic landmarks in App', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    const appRoot = container.firstElementChild;
    assert.ok(appRoot, 'App renders a root container');

    const firstChild = appRoot.firstElementChild as HTMLAnchorElement | null;
    assert.ok(firstChild, 'root container has a first child');
    assert.equal(firstChild.tagName, 'A', 'first child is an anchor skip link');
    assert.equal(firstChild.getAttribute('href'), '#main-content');
    assert.equal(firstChild.textContent?.trim(), 'Skip to main content');
    assert.ok(firstChild.className.includes('sr-only'), 'skip link is visually hidden until focused');
    assert.ok(firstChild.className.includes('focus:not-sr-only'), 'skip link becomes visible on focus');
    assert.ok(firstChild.className.includes('focus:z-50'), 'skip link sits above sticky header z-40');

    const main = container.querySelector('main#main-content');
    assert.ok(main, 'main landmark has id="main-content"');
    assert.equal(main.getAttribute('tabindex'), '-1', 'main landmark is programmatically focusable');

    const header = container.querySelector('header');
    assert.ok(header, 'banner header landmark renders');

    const search = container.querySelector('search[aria-label="Search and filter spots"]');
    assert.ok(search, 'FilterBar renders a labeled native <search> landmark');

    const headings = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'));
    const levels = headings.map((el) => Number(el.tagName.slice(1)));
    assert.equal(levels[0], 1, 'first heading is h1');
    for (let i = 1; i < levels.length; i++) {
      assert.ok(
        levels[i] - levels[i - 1] <= 1,
        `heading level should not skip from h${levels[i - 1]} to h${levels[i]}`
      );
    }

    const articleHeadings = container.querySelectorAll('main article h2');
    assert.equal(articleHeadings.length, 40, 'renders 40 h2 headings for the 40 default venue cards');

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders FilterBar inside a labeled native search landmark', async () => {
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

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders VenueCard with an h2 heading linked to the enclosing article via aria-labelledby', async () => {
    const sampleVenue = VENUES[0];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <VenueCard
          venue={sampleVenue}
          userCards={USER_CARDS}
          isRentDay={false}
          onHideVenue={() => {}}
        />
      )
    );

    const article = container.querySelector('article');
    assert.ok(article, 'VenueCard renders an article');

    const labelledBy = article.getAttribute('aria-labelledby');
    assert.ok(labelledBy, 'article has aria-labelledby');

    const h2 = article.querySelector('h2');
    assert.ok(h2, 'VenueCard renders an h2 heading');
    assert.equal(h2.getAttribute('id'), labelledBy, 'h2 id matches article aria-labelledby');

    const link = h2.querySelector('a');
    assert.ok(link, 'h2 wraps the venue name anchor');
    assert.equal(link.textContent?.trim(), sampleVenue.name);

    await act(async () => root.unmount());
    container.remove();
  });

  it('refreshes card open/closed status when returning to the tab after closing time', async () => {
    const RealDate = globalThis.Date;
    let fakeTime = new RealDate('2026-06-01T19:00:00-04:00').getTime(); // Mon Jun 1, 2026 7:00 PM EDT
    class MockDate extends RealDate {
      constructor(...args: ConstructorParameters<typeof Date>) {
        if (args.length === 0) {
          super(fakeTime);
        } else {
          super(...args);
        }
      }
      static now() {
        return fakeTime;
      }
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    globalThis.Date = MockDate as DateConstructor;

    try {
      await act(async () => root.render(<App />));

      const countOpen = () =>
        Array.from(container.querySelectorAll('main article')).filter((article) =>
          article.textContent?.includes('Open Now')
        ).length;

      const openAtDinner = countOpen();
      assert.ok(openAtDinner > 0, 'at least one rendered venue is open at 7:00 PM');

      // Advance clock to 4:00 AM EDT and simulate returning to the tab
      fakeTime = new RealDate('2026-06-02T04:00:00-04:00').getTime();
      await act(async () => {
        document.dispatchEvent(new window.Event('visibilitychange'));
      });

      const openAt4am = countOpen();
      assert.ok(
        openAt4am < openAtDinner,
        `expected fewer open venues at 4:00 AM (${openAt4am}) than at 7:00 PM (${openAtDinner})`
      );
    } finally {
      globalThis.Date = RealDate;
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('WalletModal one-card minimum guard & VenueCard Bilt badge', () => {
  it('keeps the last active card enabled and shows the inline notice and Min 1 badge', async () => {
    const csrOnly = USER_CARDS.map((c) => ({ ...c, enabled: c.id === 'csr' }));

    function Harness() {
      const [cards, setCards] = useState(csrOnly);
      return (
        <WalletModal
          isOpen
          onClose={() => {}}
          cards={cards}
          onToggleCard={(id) =>
            setCards((prev) => toggleWalletCard(prev, id).cards)
          }
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Harness />));

    const notice = container.querySelector('[role="status"]');
    assert.ok(notice, 'inline status notice renders when only one card is active');
    assert.match(notice.textContent ?? '', /At least one card must remain active/i);

    const csrButton = Array.from(container.querySelectorAll('button[aria-pressed]')).find((b) =>
      b.textContent?.includes('Chase Sapphire Reserve')
    ) as HTMLButtonElement | undefined;
    assert.ok(csrButton, 'CSR button renders');
    assert.equal(csrButton.getAttribute('aria-pressed'), 'true');
    assert.match(csrButton.textContent ?? '', /Min 1/);

    // Clicking the last active card keeps it enabled
    await act(async () => csrButton.click());
    assert.equal(csrButton.getAttribute('aria-pressed'), 'true');
    assert.ok(container.querySelector('[role="status"]'), 'notice stays visible');

    // Enabling another card clears the notice and Min 1 badge
    const biltButton = Array.from(container.querySelectorAll('button[aria-pressed]')).find((b) =>
      b.textContent?.includes('Bilt Mastercard')
    ) as HTMLButtonElement | undefined;
    assert.ok(biltButton, 'Bilt button renders');
    await act(async () => biltButton.click());
    assert.equal(biltButton.getAttribute('aria-pressed'), 'true');
    assert.equal(container.querySelector('[role="status"]'), null, 'notice hides once 2+ cards active');
    assert.doesNotMatch(csrButton.textContent ?? '', /Min 1/);

    await act(async () => root.unmount());
    container.remove();
  });

  it('VenueCard Bilt badge reflects active wallet and suppresses Rent Day boost when Bilt Mastercard is disabled', async () => {
    const viaCarota = VENUES.find((v) => v.id === 'via-carota')!;
    const csrOnly = USER_CARDS.map((c) => ({ ...c, enabled: c.id === 'csr' }));
    const biltOnly = USER_CARDS.map((c) => ({ ...c, enabled: c.id === 'bilt' }));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    // CSR-only on Rent Day: should show Bilt 8x, NOT 11x Rent Day
    await act(async () =>
      root.render(
        <VenueCard
          venue={viaCarota}
          userCards={csrOnly}
          isRentDay={true}
          onHideVenue={() => {}}
        />
      )
    );
    assert.match(container.textContent ?? '', /Bilt 8x/);
    assert.doesNotMatch(container.textContent ?? '', /Rent Day/);

    // Bilt enabled on Rent Day: should show Bilt 11x Rent Day
    await act(async () =>
      root.render(
        <VenueCard
          venue={viaCarota}
          userCards={biltOnly}
          isRentDay={true}
          onHideVenue={() => {}}
        />
      )
    );
    assert.match(container.textContent ?? '', /Bilt 11x Rent Day/);

    await act(async () => root.unmount());
    container.remove();
  });
});
