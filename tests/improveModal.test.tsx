import './domSetup';
import './stickyChromeOffset.test';
import './filterHeaderReflow.test';
import './contrastTokens.test';
import './targetSizes.test';
import './filterBar.test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImproveModal, getImproveValidationError } from '../src/components/ImproveModal';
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

  function createDeferred<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function makeJsonResponse(body: unknown, status = 200): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
      },
      json: async () => body,
    } as unknown as Response;
  }

  it('submits feedback normally and shows confirmation or non-abort network errors', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const firstCall = createDeferred<Response>();
      const capturedSignals: (AbortSignal | undefined)[] = [];
      let callCount = 0;

      globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
        capturedSignals.push(init?.signal ?? undefined);
        callCount += 1;
        if (callCount === 1) return firstCall.promise;
        return Promise.reject(new TypeError('Failed to fetch'));
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );

      const textarea = document.querySelector('textarea')!;
      await act(async () => typeInto(textarea, 'Bilt rate changed to 3x'));

      const submitBtn = document.querySelector('button[type="submit"]') as HTMLButtonElement;
      assert.equal(submitBtn.disabled, false);

      await act(async () => {
        submitBtn.click();
      });

      assert.equal(capturedSignals.length, 1);
      assert.ok(capturedSignals[0] instanceof AbortSignal, 'fetch receives an AbortSignal');
      assert.equal(capturedSignals[0]?.aborted, false);
      assert.ok(document.body.textContent?.includes('Sending...'), 'shows submitting state');

      await act(async () => {
        firstCall.resolve(
          makeJsonResponse({
            ok: true,
            issue: { identifier: 'JER-401', url: 'https://linear.app/jer/issue/JER-401' },
          })
        );
        await firstCall.promise;
      });

      assert.ok(document.body.textContent?.includes('Submitted as'), 'shows confirmation banner');
      assert.ok(document.body.textContent?.includes('JER-401'), 'displays returned issue identifier');

      // Switch to another venue and verify a real network error shows the fallback alert.
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-b" itemLabel="Venue B" />
        )
      );

      await act(async () => typeInto(document.querySelector('textarea')!, 'Hours are wrong'));
      await act(async () => {
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      });

      const alert = document.querySelector('[role="alert"]');
      assert.ok(alert, 'renders fallback alert on non-abort network error');
      assert.ok(alert.textContent?.includes('Network error while sending report.'));
      assert.ok(
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).textContent?.includes('Retry submit')
      );
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('aborts pending request on close and ignores late response after reopening for another venue', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const deferred = createDeferred<Response>();
      let capturedSignal: AbortSignal | undefined;

      globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return deferred.promise;
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );

      await act(async () => typeInto(document.querySelector('textarea')!, 'Venue A is closed'));
      await act(async () => {
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      });

      assert.ok(capturedSignal, 'request received an AbortSignal');
      assert.equal(capturedSignal.aborted, false);

      // Close modal while Venue A request is still pending.
      await act(async () =>
        root.render(
          <ImproveModal isOpen={false} onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );
      assert.equal(capturedSignal.aborted, true, 'closing the modal aborts the in-flight request');

      // Reopen for Venue B and start typing a draft.
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-b" itemLabel="Venue B" />
        )
      );

      const submitBtn = document.querySelector('button[type="submit"]') as HTMLButtonElement;
      assert.ok(!submitBtn.textContent?.includes('Sending...'), 'submitting state was reset');

      await act(async () => typeInto(document.querySelector('textarea')!, 'Venue B draft note'));

      // Simulate a non-standard/late-resolving fetch that resolves despite abort().
      await act(async () => {
        deferred.resolve(
          makeJsonResponse({
            ok: true,
            issue: { identifier: 'JER-999' },
          })
        );
        await deferred.promise;
      });

      assert.equal(
        document.querySelector('textarea')?.value,
        'Venue B draft note',
        'late response from closed modal does not overwrite Venue B draft'
      );
      assert.ok(!document.body.textContent?.includes('JER-999'), 'no stale confirmation banner appears');
      assert.equal(document.querySelector('[role="alert"]'), null, 'no error banner appears');
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('aborts pending request and ignores late response when switching targets while open', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const deferred = createDeferred<Response>();
      let capturedSignal: AbortSignal | undefined;

      globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return deferred.promise;
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );

      await act(async () => typeInto(document.querySelector('textarea')!, 'Venue A issue'));
      await act(async () => {
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      });

      assert.ok(capturedSignal && !capturedSignal.aborted);

      // Switch directly to a different venue while keeping isOpen=true.
      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-b" itemLabel="Venue B" />
        )
      );

      assert.equal(capturedSignal.aborted, true, 'target switch aborts the previous request');
      assert.equal(document.querySelector('textarea')?.value, '', 'note resets for new target');

      await act(async () => typeInto(document.querySelector('textarea')!, 'Venue B draft'));

      // Late error response from Venue A must be ignored.
      await act(async () => {
        deferred.resolve(makeJsonResponse({ ok: false, error: 'Stale 502 error' }, 502));
        await deferred.promise;
      });

      assert.equal(document.querySelector('textarea')?.value, 'Venue B draft', 'active draft is preserved');
      assert.equal(document.querySelector('[role="alert"]'), null, 'stale failure does not show alert');
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('aborts pending request on unmount and ignores late settlement', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const deferred = createDeferred<Response>();
      let capturedSignal: AbortSignal | undefined;

      globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return deferred.promise;
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
        )
      );

      await act(async () => typeInto(document.querySelector('textarea')!, 'Feedback before unmount'));
      await act(async () => {
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      });

      assert.ok(capturedSignal && !capturedSignal.aborted);

      await act(async () => root.unmount());
      assert.equal(capturedSignal.aborted, true, 'unmounting aborts the in-flight request');

      // Settling after unmount should not throw or leave DOM artifacts.
      await act(async () => {
        deferred.resolve(makeJsonResponse({ ok: true, issue: { identifier: 'JER-777' } }));
        await deferred.promise;
      });

      assert.equal(document.querySelector('[role="dialog"]'), null);
    } finally {
      globalThis.fetch = originalFetch;
      container.remove();
    }
  });

  it('ignores AbortError rejections without flashing an error alert', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      globalThis.fetch = (() => {
        const abortErr = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
        return Promise.reject(abortErr);
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );

      await act(async () => typeInto(document.querySelector('textarea')!, 'Check abort error handling'));
      await act(async () => {
        (document.querySelector('button[type="submit"]') as HTMLButtonElement).click();
      });

      assert.equal(document.querySelector('[role="alert"]'), null, 'AbortError does not show an error alert');
      const submitBtn = document.querySelector('button[type="submit"]') as HTMLButtonElement;
      assert.equal(submitBtn.disabled, false, 'submitting state resets to false after AbortError');
      assert.equal(submitBtn.textContent?.trim(), 'Submit');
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
