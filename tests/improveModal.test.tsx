import './domSetup';
import './filterFocusSuite';
import './stickyChromeOffset.test';
import './filterHeaderReflow.test';
import './contrastTokens.test';
import './targetSizes.test';
import './filterBar.test';
import './venueCard.test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImproveModal, getImproveValidationError } from '../src/components/ImproveModal';
import { UndoToast } from '../src/components/UndoToast';
import { MAX_TEXT_LENGTH, MIN_TEXT_LENGTH } from '../src/utils/feedback';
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

  it('renders the fallback feedback report <pre> as a keyboard-focusable labeled region', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('Network unavailable');
    }) as typeof fetch;

    let closeCalls = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <ImproveModal
            isOpen
            onClose={() => {
              closeCalls += 1;
            }}
            surface="header"
            itemId="global"
          />
        )
      );

      const textarea = document.querySelector('textarea')!;
      assert.ok(textarea, 'modal textarea renders');
      await act(async () => typeInto(textarea, 'fallback report test note'));

      const submitBtn = document.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      assert.ok(submitBtn, 'submit button renders');
      assert.equal(submitBtn.disabled, false, 'submit button is enabled after typing a note');

      await act(async () => {
        submitBtn.click();
      });

      const alert = document.querySelector('[role="alert"]');
      assert.ok(alert, 'fallback alert renders after failed fetch');

      const pre = alert.querySelector('pre');
      assert.ok(pre, 'fallback report <pre> renders inside alert');
      assert.equal(pre.getAttribute('tabindex'), '0', 'fallback <pre> is keyboard focusable');
      assert.equal(pre.getAttribute('role'), 'region', 'fallback <pre> has region role');
      assert.equal(
        pre.getAttribute('aria-label'),
        'Fallback feedback report',
        'fallback <pre> has accessible label'
      );
      assert.ok(pre.className.includes('select-all'), 'fallback <pre> preserves select-all');
      assert.ok(
        pre.className.includes('focus-visible:outline-none'),
        'fallback <pre> removes default outline on focus-visible'
      );
      assert.ok(
        pre.className.includes('focus-visible:ring-2'),
        'fallback <pre> applies focus-visible ring width'
      );
      assert.ok(
        pre.className.includes('focus-visible:ring-emerald-400'),
        'fallback <pre> applies emerald focus-visible ring color'
      );

      pre.focus();
      assert.equal(document.activeElement, pre, 'fallback <pre> receives focus');

      await act(async () =>
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
      );
      assert.equal(closeCalls, 1, 'Escape still closes the modal while fallback <pre> is focused');
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('shows persistent instructions, validates insufficient submits inline without calling fetch, and clears on valid input', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ ok: true, issue: { identifier: 'JER-1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
        )
      );

      const textarea = document.querySelector<HTMLTextAreaElement>('#improve-note-input')!;
      const hint = document.querySelector<HTMLParagraphElement>('#improve-note-hint')!;
      const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;

      assert.ok(textarea, 'note textarea renders');
      assert.ok(hint, 'persistent helper instructions render');
      assert.match(hint.textContent ?? '', /quick option/i);
      assert.match(hint.textContent ?? '', /2 characters/i);
      assert.equal(textarea.getAttribute('aria-describedby'), 'improve-note-hint');
      assert.equal(textarea.getAttribute('aria-invalid'), null);
      assert.equal(textarea.getAttribute('aria-required'), 'true');
      assert.equal(submitBtn.disabled, false, 'Submit remains activatable when input is empty');
      assert.equal(document.querySelector('#improve-note-error'), null);

      // Submit empty form via button click
      await act(async () => {
        submitBtn.click();
      });

      assert.equal(fetchCalls, 0, 'empty submit must not call fetch');
      assert.equal(textarea.getAttribute('aria-invalid'), 'true');
      assert.equal(textarea.getAttribute('aria-describedby'), 'improve-note-error improve-note-hint');
      const errorEl = document.querySelector<HTMLParagraphElement>('#improve-note-error');
      assert.ok(errorEl, 'inline validation error renders');
      assert.equal(errorEl.getAttribute('role'), 'alert');
      assert.match(errorEl.textContent ?? '', /at least 2 characters/i);
      assert.equal(document.activeElement, textarea, 'invalid submit focuses the note textarea');

      // Whitespace-only and padded 1-character notes keep the validation error
      await act(async () => typeInto(textarea, '   '));
      assert.equal(textarea.getAttribute('aria-invalid'), 'true');
      assert.ok(document.querySelector('#improve-note-error'));

      await act(async () => typeInto(textarea, ' a '));
      assert.equal(textarea.getAttribute('aria-invalid'), 'true');
      assert.ok(document.querySelector('#improve-note-error'));

      // Typing a second character clears the error immediately
      await act(async () => typeInto(textarea, 'ab'));
      assert.equal(textarea.getAttribute('aria-invalid'), null);
      assert.equal(textarea.getAttribute('aria-describedby'), 'improve-note-hint');
      assert.equal(document.querySelector('#improve-note-error'), null);

      // Clearing back to 1 character and triggering Cmd/Ctrl+Enter shows validation error without fetch
      await act(async () => typeInto(textarea, 'x'));
      await act(async () => {
        textarea.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
        );
      });
      assert.equal(fetchCalls, 0, 'Ctrl+Enter with 1-char note must not call fetch');
      assert.equal(textarea.getAttribute('aria-invalid'), 'true');
      assert.ok(document.querySelector('#improve-note-error'));

      // Selecting a quick option chip clears the error and aria-required
      const chipBtn = document.querySelector<HTMLButtonElement>('fieldset button[aria-pressed]')!;
      await act(async () => {
        chipBtn.click();
      });
      assert.equal(textarea.getAttribute('aria-invalid'), null);
      assert.equal(textarea.getAttribute('aria-required'), null);
      assert.equal(textarea.getAttribute('aria-describedby'), 'improve-note-hint');
      assert.equal(document.querySelector('#improve-note-error'), null);
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('clears validation error when reopened for a different target', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-1" itemLabel="Spot One" />
        )
      );

      const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      await act(async () => {
        submitBtn.click();
      });
      assert.ok(document.querySelector('#improve-note-error'), 'validation error shows on invalid submit');

      // Switch to a different venue
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-2" itemLabel="Spot Two" />
        )
      );

      const textarea = document.querySelector<HTMLTextAreaElement>('#improve-note-input')!;
      assert.equal(document.querySelector('#improve-note-error'), null, 'stale validation error clears for new target');
      assert.equal(textarea.getAttribute('aria-invalid'), null);
      assert.equal(textarea.getAttribute('aria-describedby'), 'improve-note-hint');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('returns appropriate validation messages for under-min, valid, and over-max lengths', () => {
    assert.match(
      getImproveValidationError(MIN_TEXT_LENGTH - 1) ?? '',
      new RegExp(`at least ${MIN_TEXT_LENGTH} characters`, 'i')
    );
    assert.equal(getImproveValidationError(MIN_TEXT_LENGTH), null);
    assert.equal(getImproveValidationError(MAX_TEXT_LENGTH), null);
    assert.match(
      getImproveValidationError(MAX_TEXT_LENGTH + 1) ?? '',
      new RegExp(`${MAX_TEXT_LENGTH} characters or fewer`, 'i')
    );
  });

  it('allows ImproveModal heading, subtitle, and target metadata to wrap without truncate or whitespace-nowrap', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const getClasses = (el: Element) => (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean);

    try {
      for (const props of [
        {
          surface: 'venue-card' as const,
          itemId: 'beyond-sushi-56th-street',
          itemLabel: 'Beyond Sushi - 56th Street',
          itemMeta: 'Midtown · Seafood',
        },
        {
          surface: 'header' as const,
          itemId: 'global',
        },
      ]) {
        await act(async () =>
          root.render(<ImproveModal isOpen onClose={() => {}} {...props} />)
        );

        const dialog = document.querySelector('[role="dialog"]');
        assert.ok(dialog, `dialog renders for ${props.surface}`);

        const heading = dialog.querySelector('#improve-modal-title');
        assert.ok(heading, 'heading #improve-modal-title renders');
        const headingClasses = getClasses(heading);
        assert.ok(!headingClasses.includes('truncate'), 'heading does not apply truncate');
        assert.ok(!headingClasses.includes('whitespace-nowrap'), 'heading does not apply whitespace-nowrap');
        assert.ok(headingClasses.includes('items-start'), 'heading aligns icon to the top line of wrapped text');

        const titleSpan = heading.querySelector('span');
        assert.ok(titleSpan, 'inner title span renders');
        const titleSpanClasses = getClasses(titleSpan);
        assert.ok(!titleSpanClasses.includes('truncate'), 'inner title span does not apply truncate');
        assert.ok(!titleSpanClasses.includes('whitespace-nowrap'), 'inner title span does not apply whitespace-nowrap');
        assert.ok(titleSpanClasses.includes('break-words'), 'inner title span allows long words to wrap');

        const subtitle = heading.nextElementSibling;
        assert.ok(subtitle && subtitle.tagName === 'P', 'subtitle paragraph renders');
        const subtitleClasses = getClasses(subtitle);
        assert.ok(!subtitleClasses.includes('truncate'), 'subtitle does not apply truncate');
        assert.ok(!subtitleClasses.includes('whitespace-nowrap'), 'subtitle does not apply whitespace-nowrap');

        const closeBtn = dialog.querySelector('button[aria-label="Close feedback modal"]');
        assert.ok(closeBtn, 'close button renders');
        assert.ok(getClasses(closeBtn).includes('shrink-0'), 'close button retains shrink-0');

        const metadataSpan = Array.from(dialog.querySelectorAll('span')).find((el) =>
          el.textContent?.includes(props.itemId) && el.textContent?.includes(props.surface)
        );
        assert.ok(metadataSpan, `target metadata span renders for ${props.itemId}`);
        const metadataClasses = getClasses(metadataSpan);
        assert.ok(!metadataClasses.includes('truncate'), 'metadata span does not apply truncate');
        assert.ok(!metadataClasses.includes('whitespace-nowrap'), 'metadata span does not apply whitespace-nowrap');
        assert.ok(metadataClasses.includes('break-words'), 'metadata span wraps long hyphenated identifiers with break-words');
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('UndoToast', () => {
  it('wraps long messages without truncate or whitespace-nowrap and keeps Undo button non-shrinking', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const getClasses = (el: Element) => (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean);

    try {
      let undoCalls = 0;
      await act(async () =>
        root.render(
          <UndoToast
            message='Hidden "Beyond Sushi - 56th Street"'
            onUndo={() => {
              undoCalls += 1;
            }}
            onDismiss={() => {}}
          />
        )
      );

      const status = container.querySelector('[role="status"]');
      assert.ok(status, 'UndoToast renders with role="status"');
      assert.equal(status.getAttribute('aria-live'), 'polite', 'UndoToast preserves aria-live="polite"');

      const toastCard = status.firstElementChild;
      assert.ok(toastCard, 'toast card container renders');
      const cardClasses = getClasses(toastCard);
      assert.ok(cardClasses.includes('flex-wrap'), 'toast card uses flex-wrap for narrow viewports');

      const messageSpan = Array.from(status.querySelectorAll('span')).find((el) =>
        el.textContent?.includes('Beyond Sushi - 56th Street')
      );
      assert.ok(messageSpan, 'toast message span renders full venue name');
      const messageSpanClasses = getClasses(messageSpan);
      assert.ok(!messageSpanClasses.includes('truncate'), 'message span does not apply truncate');
      assert.ok(!messageSpanClasses.includes('whitespace-nowrap'), 'message span does not apply whitespace-nowrap');
      assert.ok(messageSpanClasses.includes('break-words'), 'message span allows wrapping with break-words');

      const messageWrapper = messageSpan.parentElement;
      assert.ok(messageWrapper, 'message wrapper renders');
      const wrapperClasses = getClasses(messageWrapper);
      assert.ok(!wrapperClasses.includes('truncate'), 'message wrapper does not apply truncate');
      assert.ok(!wrapperClasses.includes('whitespace-nowrap'), 'message wrapper does not apply whitespace-nowrap');
      assert.ok(wrapperClasses.includes('min-w-0'), 'message wrapper uses min-w-0 for flex wrapping');

      const undoBtn = status.querySelector('button[type="button"]') as HTMLButtonElement | null;
      assert.ok(undoBtn, 'Undo button renders');
      assert.ok(getClasses(undoBtn).includes('shrink-0'), 'Undo button retains shrink-0');

      await act(async () => {
        undoBtn.click();
      });
      assert.equal(undoCalls, 1, 'Undo button remains clickable');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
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
