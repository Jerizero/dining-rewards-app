import './domSetup';
import './contrastTokens.test';
import './targetSizes.test';
import './filterBar.test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImproveModal } from '../src/components/ImproveModal';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VenueCard } from '../src/components/VenueCard';
import { USER_CARDS, VENUES } from '../src/data/venues';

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

describe('Location notice dismiss control and retry guard', () => {
  function setMockGeolocation(mockGeo: unknown) {
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    Object.defineProperty(navigator, 'geolocation', {
      value: mockGeo,
      configurable: true,
      writable: true,
    });
    return () => {
      if (originalDescriptor) {
        Object.defineProperty(navigator, 'geolocation', originalDescriptor);
      } else {
        delete (navigator as unknown as Record<string, unknown>).geolocation;
      }
    };
  }

  it('dismisses locationNotice with a 24x24px accessible button without altering sort order and allows subsequent Near Me lookups', async () => {
    let mode: 'deny' | 'grant' = 'deny';
    const restoreGeo = setMockGeolocation({
      getCurrentPosition(
        ok: (pos: { coords: { latitude: number; longitude: number } }) => void,
        err: (e: { code: number; PERMISSION_DENIED: number }) => void
      ) {
        if (mode === 'deny') {
          err({ code: 1, PERMISSION_DENIED: 1 });
        } else {
          ok({ coords: { latitude: 40.7282, longitude: -74.0006 } });
        }
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const nearMeBtn = container.querySelector('button[aria-label="Near Me"]') as HTMLButtonElement | null;
      assert.ok(nearMeBtn, 'Near Me button renders');

      await act(async () => {
        nearMeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const notice = container.querySelector('main [role="status"]');
      assert.ok(notice, 'location notice banner renders after denied geolocation');
      assert.ok(notice.textContent?.includes('Location is off'), 'notice shows location-off copy');

      const dismissBtn = notice.querySelector('button[aria-label="Dismiss location notice"]') as HTMLButtonElement | null;
      assert.ok(dismissBtn, 'dismiss button renders inside location notice');
      assert.equal(dismissBtn.getAttribute('type'), 'button');
      const dismissClasses = dismissBtn.className.split(/\s+/);
      for (const token of ['min-w-6', 'min-h-6', 'inline-flex', 'items-center', 'justify-center', 'focus-visible:ring-2']) {
        assert.ok(dismissClasses.includes(token), `dismiss button includes ${token}`);
      }

      await act(async () => {
        dismissBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(container.querySelector('main [role="status"]'), null, 'banner is dismissed on click');
      assert.ok(
        container.querySelector('main')?.textContent?.includes('sorted by highest reward'),
        'sort order remains intact after dismissing banner'
      );

      // Subsequent Near Me click still works normally
      mode = 'grant';
      const nearMeAfterDismiss = container.querySelector('button[aria-label="Near Me"]') as HTMLButtonElement;
      await act(async () => {
        nearMeAfterDismiss.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(container.querySelector('main [role="status"]'), null, 'banner stays hidden after granted lookup');
      assert.ok(
        container.querySelector('main')?.textContent?.includes('sorted by proximity'),
        'granted lookup after dismiss switches to proximity sort'
      );
    } finally {
      restoreGeo();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('disables Try again while loading, gates concurrent retries to a single in-flight call, and ignores stale/post-unmount completions', async () => {
    let callCount = 0;
    const pending: Array<{
      ok: (pos: { coords: { latitude: number; longitude: number } }) => void;
      err: (e: { code: number; PERMISSION_DENIED: number }) => void;
    }> = [];

    const restoreGeo = setMockGeolocation({
      getCurrentPosition(
        ok: (pos: { coords: { latitude: number; longitude: number } }) => void,
        err: (e: { code: number; PERMISSION_DENIED: number }) => void
      ) {
        callCount += 1;
        if (callCount === 1) {
          err({ code: 1, PERMISSION_DENIED: 1 });
        } else {
          pending.push({ ok, err });
        }
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // 1. Trigger initial denied lookup so the banner renders
      const nearMeBtn = container.querySelector('button[aria-label="Near Me"]') as HTMLButtonElement;
      await act(async () => {
        nearMeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(callCount, 1);

      const getTryAgain = () =>
        Array.from(container.querySelectorAll('main [role="status"] button')).find(
          (btn) => btn.textContent?.trim() === 'Try again'
        ) as HTMLButtonElement | undefined;

      const tryAgainBtn = getTryAgain();
      assert.ok(tryAgainBtn, 'Try again button renders');
      assert.equal(tryAgainBtn.disabled, false);
      assert.equal(tryAgainBtn.getAttribute('aria-busy'), 'false');

      // 2. Click Try again twice rapidly and also click Near Me while in flight
      await act(async () => {
        tryAgainBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        tryAgainBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        nearMeBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(callCount, 2, 'only a single geolocation lookup is issued while one is in flight');
      assert.equal(pending.length, 1);

      const busyTryAgain = getTryAgain();
      assert.ok(busyTryAgain, 'Try again button remains mounted while loading');
      assert.equal(busyTryAgain.disabled, true, 'Try again button is disabled while loading');
      assert.equal(busyTryAgain.getAttribute('aria-busy'), 'true', 'Try again button sets aria-busy=true while loading');
      assert.ok(
        busyTryAgain.className.includes('disabled:opacity-50'),
        'Try again button includes disabled opacity styling'
      );

      // 3. Resolve the in-flight retry with granted coordinates, then fire a stale error callback
      await act(async () => {
        pending[0].ok({ coords: { latitude: 40.7282, longitude: -74.0006 } });
        pending[0].err({ code: 3, PERMISSION_DENIED: 1 });
      });

      assert.equal(container.querySelector('main [role="status"]'), null, 'stale error does not reopen location notice');
      assert.ok(
        container.querySelector('main')?.textContent?.includes('sorted by proximity'),
        'proximity sort stays active after granted retry'
      );

      // 4. Start a new pending lookup and unmount before it settles
      const nearMeReady = container.querySelector('button[aria-label="Near Me"]') as HTMLButtonElement;
      assert.equal(nearMeReady.disabled, false, 'Near Me re-enables after active lookup completes');
      await act(async () => {
        nearMeReady.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(callCount, 3);
      assert.equal(pending.length, 2);

      await act(async () => root.unmount());

      // Settling after unmount must not throw or attempt state updates
      await act(async () => {
        pending[1].err({ code: 1, PERMISSION_DENIED: 1 });
      });
    } finally {
      restoreGeo();
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
