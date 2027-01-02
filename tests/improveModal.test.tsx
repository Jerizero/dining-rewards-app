import './domSetup';
import './venueUi.test';
import './filterFocusSuite.test';
import './filterScrollReset.test';
import './semanticStructureSuite.test';
import './stickyChromeOffset.test';
import './stickyLocationNoticeAndBackToTop.test';
import './filterHeaderReflow.test';
import './contrastTokens.test';
import './storage.test';
import './targetSizes.test';
import './dialogFocusAndLiveRegions.test';
import './modalDialog.test';
import './filterBar.test';
import './undoStack.test';
import './undoToast.test';
import './venueCard.test';
import './headerWalletChrome.test';
import './walletOnboardingBanner.test';
import './catalogLoading.test';
import './testHelpers.test';
import './labelInName.test';
import './walletModalFocus.test';
import './quickStackVenue.test';
import './quickStackCheckModal.test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImproveModal, getImproveValidationError } from '../src/components/ImproveModal';
import { WalletModal } from '../src/components/WalletModal';
import { DEFAULT_POINT_VALUATIONS, calculateRankedStacks } from '../src/utils/calculator';
import { MAX_TEXT_LENGTH, MIN_TEXT_LENGTH } from '../src/utils/feedback';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VenueCard } from '../src/components/VenueCard';
import { Header } from '../src/components/Header';
import { USER_CARDS, VENUES } from '../src/data/venues';
import { HIDDEN_KEY, VALUATIONS_KEY, VIEW_STATE_KEY, getHiddenVenueIds, getLocalDateKey, saveViewState } from '../src/utils/storage';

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
        pre.className.includes('wrap-break-word'),
        'fallback <pre> uses canonical Tailwind v4 wrap-break-word utility'
      );
      assert.ok(
        pre.className.includes('focus-visible:outline-hidden'),
        'fallback <pre> uses focus-visible:outline-hidden to preserve forced-colors outline'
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

  it('shows plain diner context without raw telemetry IDs and renders an actionable fallback issue link on error', async () => {
    const originalFetch = globalThis.fetch;
    let submittedBody: Record<string, unknown> | null = null;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        submittedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return makeJsonResponse({ ok: false, error: 'Feedback API unavailable' }, 503);
      }) as typeof fetch;

      await act(async () =>
        root.render(<ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="raw-item-id-99" itemLabel="Swagat" />)
      );
      const dialogText = document.querySelector('[role="dialog"]')?.textContent ?? '';
      assert.match(dialogText, /Feedback for:\s*Swagat/);
      assert.doesNotMatch(dialogText, /dining-rewards-app|venue-card|raw-item-id-99/);

      await act(async () => typeInto(document.querySelector('textarea')!, 'Hours changed to 10pm'));
      await act(async () => (document.querySelector('button[type="submit"]') as HTMLButtonElement).click());

      assert.equal(submittedBody?.app, 'dining-rewards-app');
      assert.equal(submittedBody?.surface, 'venue-card');
      assert.equal(submittedBody?.item_id, 'raw-item-id-99');

      const issueLink = document.querySelector<HTMLAnchorElement>('[role="alert"] a[href*="github.com/Jerizero/dining-rewards-app/issues/new"]');
      assert.ok(issueLink && issueLink.getAttribute('target') === '_blank');
      assert.match(issueLink.textContent ?? '', /Open GitHub issue/);
      assert.ok(issueLink.querySelector('svg'), 'Open GitHub issue link renders ExternalLink icon');

      // Hanging clipboard.writeText should time out and fall back to execCommand('copy')
      const origClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      const origExecCommand = document.execCommand;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => new Promise<void>(() => {}) },
      });
      document.execCommand = (() => true) as typeof document.execCommand;
      try {
        const copyBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alert"] button')).find((b) =>
          /Copy report/i.test(b.textContent ?? '')
        )!;
        await act(async () => {
          copyBtn.click();
          await new Promise((r) => setTimeout(r, 550));
        });
        assert.match(copyBtn.textContent ?? '', /Copied report/i);
      } finally {
        if (origClipboard) Object.defineProperty(navigator, 'clipboard', origClipboard);
        else delete (navigator as unknown as Record<string, unknown>).clipboard;
        document.execCommand = origExecCommand;
      }

      globalThis.fetch = (async () => makeJsonResponse({ ok: true, issue: { identifier: 'JER-555' } })) as typeof fetch;
      await act(async () => (document.querySelector('button[type="submit"]') as HTMLButtonElement).click());

      const successText = document.querySelector('[role="dialog"]')?.textContent ?? '';
      assert.match(successText, /feedback for Swagat has been received/i);
      assert.doesNotMatch(successText, /raw-item-id-99|venue-card/);
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('keeps focus on the submit button across failed Submit and Retry submit and blocks rapid duplicate requests', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const firstRequest = createDeferred<Response>();
      const secondRequest = createDeferred<Response>();
      let fetchCalls = 0;

      globalThis.fetch = (() => {
        fetchCalls += 1;
        return fetchCalls === 1 ? firstRequest.promise : secondRequest.promise;
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="venue-card" itemId="venue-a" itemLabel="Venue A" />
        )
      );

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
      await act(async () => typeInto(textarea, 'Hours are outdated'));

      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      submitBtn.focus();
      assert.equal(document.activeElement, submitBtn, 'submit button starts focused');

      // Initial submit starts pending fetch
      await act(async () => {
        submitBtn.click();
      });

      assert.equal(fetchCalls, 1, 'initial submit triggers one fetch');
      assert.equal(submitBtn.disabled, false, 'submit button does not use native disabled while sending');
      assert.equal(submitBtn.getAttribute('aria-disabled'), 'true', 'submit button sets aria-disabled while sending');
      assert.equal(document.activeElement, submitBtn, 'focus stays on submit button while sending');

      // Rapid repeat clicks and form submits while pending must not trigger duplicate fetches
      await act(async () => {
        submitBtn.click();
        submitBtn.click();
        dialog.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(fetchCalls, 1, 'duplicate submit attempts are ignored while request is pending');

      // First submit fails
      await act(async () => {
        firstRequest.resolve(makeJsonResponse({ ok: false, error: 'Backend offline' }, 503));
        await firstRequest.promise;
      });

      assert.ok(dialog.querySelector('[role="alert"]'), 'fallback alert renders on failure');
      assert.equal(submitBtn.textContent?.trim(), 'Retry submit');
      assert.equal(submitBtn.getAttribute('aria-disabled'), null, 'aria-disabled clears after failure');
      assert.notEqual(document.activeElement, document.body, 'focus does not drop to document.body');
      assert.equal(document.activeElement, submitBtn, 'focus remains on submit button after failed Submit');

      // Retry submit while focused on submit button
      await act(async () => {
        submitBtn.click();
      });
      assert.equal(fetchCalls, 2, 'retry triggers second fetch');
      assert.equal(submitBtn.getAttribute('aria-disabled'), 'true', 'aria-disabled is set during retry');
      assert.equal(document.activeElement, submitBtn, 'focus remains on submit button during retry');

      // Retry also fails with a network error
      await act(async () => {
        secondRequest.reject(new TypeError('Failed to fetch'));
        await secondRequest.promise.catch(() => {});
      });

      assert.equal(submitBtn.textContent?.trim(), 'Retry submit');
      assert.equal(submitBtn.getAttribute('aria-disabled'), null, 'aria-disabled clears after retry failure');
      assert.notEqual(document.activeElement, document.body, 'focus does not drop to document.body after retry failure');
      assert.equal(document.activeElement, submitBtn, 'focus remains on submit button after failed Retry submit');
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('restores focus to Copy report if focus left the dialog when failedState appears, without stealing in-dialog focus', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const firstRequest = createDeferred<Response>();
      const secondRequest = createDeferred<Response>();
      let fetchCalls = 0;

      globalThis.fetch = (() => {
        fetchCalls += 1;
        return fetchCalls === 1 ? firstRequest.promise : secondRequest.promise;
      }) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
        )
      );

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      await act(async () => typeInto(textarea, 'Feedback with external focus drop'));

      // 1. Focus leaves the dialog (blurred to body) while request is pending
      submitBtn.focus();
      await act(async () => {
        submitBtn.click();
      });
      submitBtn.blur();
      assert.equal(document.activeElement, document.body, 'focus moved outside dialog before failure');

      await act(async () => {
        firstRequest.resolve(makeJsonResponse({ ok: false, error: 'Service unavailable' }, 503));
        await firstRequest.promise;
      });

      const copyBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Copy report')
      )!;
      assert.ok(copyBtn, 'Copy report button renders');
      assert.equal(
        document.activeElement,
        copyBtn,
        'fallback restores focus to Copy report when focus was outside the dialog'
      );

      // 2. Focus stays inside the dialog (on Cancel) while retry is pending -> must not jump away
      const cancelBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Cancel'
      )!;
      await act(async () => {
        submitBtn.click();
      });
      cancelBtn.focus();
      assert.equal(document.activeElement, cancelBtn, 'user moved focus to Cancel while pending');

      await act(async () => {
        secondRequest.resolve(makeJsonResponse({ ok: false, error: 'Still unavailable' }, 503));
        await secondRequest.promise;
      });

      assert.equal(
        document.activeElement,
        cancelBtn,
        'focus stays on Cancel and does not jump to Copy report when already inside dialog'
      );
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('keeps focus on textarea when submitting via Cmd/Ctrl+Enter fails and applies muted styling while sending', async () => {
    const originalFetch = globalThis.fetch;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const deferred = createDeferred<Response>();
      globalThis.fetch = (() => deferred.promise) as typeof fetch;

      await act(async () =>
        root.render(
          <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
        )
      );

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('#improve-note-input')!;
      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;

      await act(async () => typeInto(textarea, 'Submitting via keyboard shortcut'));
      textarea.focus();
      assert.equal(document.activeElement, textarea);
      assert.ok(submitBtn.className.includes('bg-emerald-500'), 'enabled submit uses emerald background');

      await act(async () => {
        textarea.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
        );
      });

      assert.equal(submitBtn.getAttribute('aria-disabled'), 'true', 'submit sets aria-disabled while sending');
      assert.ok(submitBtn.className.includes('bg-slate-800'), 'sending submit uses muted background');
      assert.ok(submitBtn.className.includes('cursor-not-allowed'), 'sending submit uses not-allowed cursor');
      assert.ok(!submitBtn.className.includes('bg-emerald-500'), 'sending submit removes conflicting emerald class');

      await act(async () => {
        deferred.resolve(makeJsonResponse({ ok: false, error: 'Unavailable' }, 503));
        await deferred.promise;
      });

      assert.equal(submitBtn.getAttribute('aria-disabled'), null, 'aria-disabled clears after failure');
      assert.ok(submitBtn.className.includes('bg-emerald-500'), 'enabled styling returns after failure');
      assert.equal(
        document.activeElement,
        textarea,
        'focus stays on textarea after Cmd/Ctrl+Enter failure instead of jumping'
      );
    } finally {
      globalThis.fetch = originalFetch;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('preserves typed note and selected chips on inside-to-backdrop drag while direct backdrop click closes and resets on reopen', async () => {
    function Harness() {
      const [isOpen, setIsOpen] = useState(true);
      return (
        <div>
          <button type="button" data-reopen onClick={() => setIsOpen(true)}>
            Reopen
          </button>
          <ImproveModal isOpen={isOpen} onClose={() => setIsOpen(false)} surface="header" itemId="global" />
        </div>
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Harness />));

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.ok(dialog, 'ImproveModal renders open');

      const chipBtn = dialog.querySelector<HTMLButtonElement>('fieldset button[aria-pressed]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('#improve-note-input')!;
      await act(async () => {
        chipBtn.click();
        typeInto(textarea, 'Keep this unsaved draft note');
      });
      assert.equal(chipBtn.getAttribute('aria-pressed'), 'true', 'quick chip is selected');
      assert.equal(textarea.value, 'Keep this unsaved draft note', 'note text is entered');

      // Drag from inside textarea onto the backdrop overlay
      await act(async () => {
        textarea.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });

      assert.ok(document.querySelector('[role="dialog"]'), 'ImproveModal remains open after backdrop drag');
      assert.equal(
        document.querySelector<HTMLTextAreaElement>('#improve-note-input')?.value,
        'Keep this unsaved draft note',
        'typed note is preserved after inside-to-backdrop drag'
      );
      assert.equal(
        document.querySelectorAll('[role="dialog"] fieldset button[aria-pressed="true"]').length,
        1,
        'selected quick chip is preserved after inside-to-backdrop drag'
      );

      // Direct primary click on the backdrop overlay closes the modal
      await act(async () => {
        dialog.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });
      assert.equal(document.querySelector('[role="dialog"]'), null, 'direct backdrop click closes ImproveModal');

      // Intentional reopen starts with a clean form
      const reopenBtn = container.querySelector<HTMLButtonElement>('button[data-reopen]')!;
      await act(async () => {
        reopenBtn.click();
      });
      assert.equal(
        document.querySelector<HTMLTextAreaElement>('#improve-note-input')?.value,
        '',
        'reopening after intentional close resets the note'
      );
      assert.equal(
        document.querySelectorAll('[role="dialog"] fieldset button[aria-pressed="true"]').length,
        0,
        'reopening after intentional close clears selected chips'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders venue-scoped title, metadata, placeholder, and detail chips for surface="venue-detail"', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <ImproveModal
            isOpen
            onClose={() => {}}
            surface="venue-detail"
            itemId="swagat"
            itemLabel="Swagat"
            itemMeta="Upper West Side · Indian"
          />
        )
      );

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      assert.ok(dialog, 'ImproveModal dialog renders');
      assert.equal(dialog.querySelector('#improve-modal-title')?.textContent?.trim(), 'Flag Swagat');
      assert.ok(dialog.textContent?.includes('Upper West Side · Indian'), 'displays venue metadata subtitle');
      assert.ok(dialog.textContent?.includes('Feedback for: Swagat'), 'displays plain venue context instead of raw telemetry');
      assert.ok(!dialog.textContent?.includes('venue-detail · swagat'), 'hides raw telemetry surface/id in modal footer');

      const chipLabels = Array.from(dialog.querySelectorAll<HTMLButtonElement>('fieldset button[aria-pressed]')).map(
        (b) => b.textContent?.trim()
      );
      assert.deepEqual(chipLabels, ['Stale rate', 'Broken link', 'Wrong cuisine', 'Wrong area', 'Closed']);

      const textarea = dialog.querySelector<HTMLTextAreaElement>('#improve-note-input')!;
      assert.match(textarea.placeholder, /Bilt dropped to 3x/i, 'uses venue-scoped placeholder');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('hands off cleanly from VenueDetailModal footer to ImproveModal with single-dialog a11y, overflow lock, and focus restoration', async () => {
    localStorage.clear();
    document.body.style.overflow = '';

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // Expand the first venue card and open VenueDetailModal via its "All programs" button
      const firstCard = container.querySelector<HTMLElement>('main article')!;
      const venueName = firstCard.querySelector('h2 [data-venue-primary-link]')!.textContent!.trim();
      const expandBtn = firstCard.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
      assert.ok(expandBtn, 'first card expand button renders');
      await act(async () => {
        expandBtn.click();
      });

      const detailsTrigger = firstCard.querySelector<HTMLButtonElement>(
        `button[aria-label="All programs for ${venueName}"]`
      )!;
      assert.ok(detailsTrigger, 'All programs trigger button renders');
      detailsTrigger.focus();
      assert.equal(document.activeElement, detailsTrigger);

      await act(async () => {
        detailsTrigger.click();
      });

      assert.equal(document.querySelectorAll('[role="dialog"]').length, 1, 'only VenueDetailModal is open');
      assert.equal(document.body.style.overflow, 'hidden', 'body scroll locked while VenueDetailModal is open');

      const flagIssueBtn = document.querySelector<HTMLButtonElement>(
        `[role="dialog"] button[aria-label="Flag ${venueName}"]`
      )!;
      assert.ok(flagIssueBtn, 'Flag issue button renders in VenueDetailModal footer');
      flagIssueBtn.focus();

      // Click Flag issue to hand off from VenueDetailModal to ImproveModal in one transition
      await act(async () => {
        flagIssueBtn.click();
      });

      const dialogsAfterHandoff = document.querySelectorAll('[role="dialog"]');
      assert.equal(dialogsAfterHandoff.length, 1, 'only ImproveModal dialog is mounted after handoff');
      const improveDialog = dialogsAfterHandoff[0] as HTMLElement;
      assert.equal(improveDialog.getAttribute('aria-labelledby'), 'improve-modal-title');
      assert.equal(
        improveDialog.querySelector('#improve-modal-title')?.textContent?.trim(),
        `Flag ${venueName}`
      );
      assert.ok(improveDialog.textContent?.includes(`Feedback for: ${venueName}`), 'ImproveModal shows plain venue context');
      assert.ok(improveDialog.textContent?.includes('Broken link'), 'ImproveModal shows venue-detail quick chips');
      assert.equal(document.body.style.overflow, 'hidden', 'body scroll remains locked while ImproveModal is open');

      // Verify Tab focus trapping inside ImproveModal
      const submitBtn = improveDialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      submitBtn.focus();
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
      });
      assert.ok(
        improveDialog.contains(document.activeElement),
        'Tab keeps focus trapped within ImproveModal'
      );

      // Press Escape to close ImproveModal -> overflow resets and focus returns to connected feed trigger
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      });

      assert.equal(document.querySelectorAll('[role="dialog"]').length, 0, 'Escape closes ImproveModal');
      assert.equal(document.body.style.overflow, '', 'body scroll unlocks after ImproveModal closes');
      assert.equal(
        document.activeElement,
        detailsTrigger,
        'closing ImproveModal restores focus to the connected feed trigger button'
      );
    } finally {
      document.body.style.overflow = '';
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
    assert.ok(
      firstChild.className.includes('focus:outline-hidden'),
      'skip link uses focus:outline-hidden to preserve forced-colors outline'
    );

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

      // Toggle Open filter so rendered venues have verified hours
      const openToggle = Array.from(container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'Open'
      );
      assert.ok(openToggle, 'Open filter toggle renders');
      await act(async () => {
        openToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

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

      const notice = container.querySelector('[data-sticky-chrome] div[role="status"]');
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

      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'banner is dismissed on click');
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

      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'banner stays hidden after granted lookup');
      assert.ok(
        container.querySelector('main')?.textContent?.includes('sorted by proximity'),
        'granted lookup after dismiss switches to proximity sort'
      );
    } finally {
      restoreGeo();
      localStorage.clear();
      window.sessionStorage.clear();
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
        Array.from(container.querySelectorAll('[data-sticky-chrome] div[role="status"] button')).find(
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

      assert.equal(container.querySelector('[data-sticky-chrome] div[role="status"]'), null, 'stale error does not reopen location notice');
      assert.ok(
        container.querySelector('main')?.textContent?.includes('sorted by proximity'),
        'proximity sort stays active after granted retry'
      );

      // 4. Clear active proximity sort, start a new pending lookup, and unmount before it settles
      const nearMeReady = container.querySelector('button[aria-label="Near Me"]') as HTMLButtonElement;
      assert.equal(nearMeReady.disabled, false, 'Near Me re-enables after active lookup completes');
      await act(async () => {
        nearMeReady.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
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

describe('WalletModal & VenueCard Rent Day / cpp edge cases', () => {
  it('allows typing intermediate decimal strings like 1.5 and commits/clamps on blur or Enter', async () => {
    const updates: Array<Record<string, number>> = [];
    const noop = () => {};
    function Harness() {
      const [valuations, setValuations] = useState({ ...DEFAULT_POINT_VALUATIONS });
      return (
        <WalletModal isOpen onClose={noop} cards={USER_CARDS} valuations={valuations}
          onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop}
          onUpdateValuations={(next) => { updates.push({ ...next }); setValuations(next); }} />
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Harness />));
    assert.ok(container.textContent?.includes('6x Rent Day'), 'shows Rent Day badge at default 3x dining');
    await act(async () => (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click());
    const amexInput = document.getElementById('cpp-amex-mr') as HTMLInputElement;
    assert.equal(amexInput.value, '2');
    const setVal = (val: string) => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(amexInput, val);
      amexInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    for (const draft of ['1', '1.', '1.5']) {
      await act(async () => setVal(draft));
      assert.equal(amexInput.value, draft);
      assert.equal(updates.length, 0);
    }
    await act(async () => { amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    assert.equal(updates.length, 1);
    assert.equal(updates[0]['Amex MR'], 1.5);
    assert.equal(amexInput.value, '1.5');
    await act(async () => setVal('9.5'));
    await act(async () => { amexInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); });
    assert.equal(updates.length, 2);
    assert.equal(updates[1]['Amex MR'], 5);
    assert.equal(amexInput.value, '5');
    await act(async () => root.unmount());
    container.remove();
  });

  it('commits, reverts on Escape without closing, and resets inKind Credit Discount (%) in WalletModal', async () => {
    const discountUpdates: number[] = [];
    let closeCalls = 0;
    const noop = () => {};
    function Harness() {
      const [valuations, setValuations] = useState({ ...DEFAULT_POINT_VALUATIONS });
      const [discount, setDiscount] = useState(0);
      return (
        <WalletModal isOpen onClose={() => { closeCalls += 1; }} cards={USER_CARDS} valuations={valuations}
          inKindCreditDiscountPct={discount} onToggleCard={noop} onUpdateCardMultiplier={noop}
          onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={setValuations}
          onUpdateInKindCreditDiscount={(next) => { discountUpdates.push(next); setDiscount(next); }} />
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Harness />));
      await act(async () => (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click());
      const input = document.getElementById('inkind-credit-discount') as HTMLInputElement;
      assert.equal(input.value, '0');
      const setVal = (val: string) => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, val);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      };
      await act(async () => setVal('10'));
      await act(async () => { input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      assert.deepEqual(discountUpdates, [10]);
      assert.equal(input.value, '10');
      input.focus();
      await act(async () => setVal('25'));
      await act(async () => { input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      assert.equal(input.value, '10');
      assert.equal(closeCalls, 0);
      assert.equal(document.activeElement, input);
      const resetPointValuesBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Reset point values')) as HTMLButtonElement;
      assert.ok(resetPointValuesBtn, 'Reset point values button renders');
      await act(async () => resetPointValuesBtn.click());
      assert.equal(input.value, '10', 'Reset point values leaves inKind credit discount unchanged');
      const resetInKindBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Reset to 0%')) as HTMLButtonElement;
      assert.ok(resetInKindBtn, 'dedicated Reset to 0% button renders for inKind credit discount');
      await act(async () => resetInKindBtn.click());
      assert.equal(discountUpdates[discountUpdates.length - 1], 0);
      assert.equal(input.value, '0');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('omits Rent Day badge in VenueCard and WalletModal when diningMultiplier >= rentDayMultiplier', async () => {
    const biltVenue = VENUES.find((v) => v.bilt?.available && v.bilt.verified !== false)!;
    const editedCards = USER_CARDS.map((c) => (c.id === 'bilt' ? { ...c, diningMultiplier: 8 } : c));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<VenueCard venue={biltVenue} userCards={USER_CARDS} isRentDay={true} onHideVenue={() => {}} />));
    assert.ok(container.textContent?.includes(`Bilt ${biltVenue.bilt!.baseMultiplier + 6}x Rent Day`), 'shows Rent Day badge at default 3x dining');
    await act(async () => root.render(<VenueCard venue={biltVenue} userCards={editedCards} isRentDay={true} onHideVenue={() => {}} />));
    assert.ok(container.textContent?.includes(`Bilt ${biltVenue.bilt!.baseMultiplier + 8}x`), 'shows edited dining total');
    assert.ok(!container.textContent?.includes('Rent Day'), 'omits Rent Day suffix when diningMultiplier > rentDayMultiplier');
    const noop = () => {};
    await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={editedCards} valuations={DEFAULT_POINT_VALUATIONS} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
    assert.ok(!container.textContent?.includes('6x Rent Day'), 'hides stale 6x Rent Day badge when diningMultiplier is 8x');
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows accurate 0% card earn and None card copy in WalletModal when all cards are disabled, matching calculateRankedStacks', async () => {
    const allDisabled = USER_CARDS.map((c) => ({ ...c, enabled: false }));
    const seatedVenue = VENUES.find((v) => v.seated?.available && !v.inKind?.available)!;
    const [topStack] = calculateRankedStacks(seatedVenue, allDisabled, false);
    assert.equal(topStack.recommendedCard, 'None', 'calculator recommends None when all cards are disabled');
    assert.ok(topStack.rawPercentValue > 0, 'program-only bonus still appears when all cards are disabled');

    const noop = () => {};
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <WalletModal
            isOpen
            onClose={noop}
            cards={allDisabled}
            valuations={DEFAULT_POINT_VALUATIONS}
            onToggleCard={noop}
            onUpdateCardMultiplier={noop}
            onAddCustomCard={noop}
            onDeleteCustomCard={noop}
            onUpdateValuations={noop}
          />
        )
      );
      const statusBanner = container.querySelector('[role="status"]');
      assert.ok(statusBanner, 'renders role="status" banner when activeCount === 0');
      const bannerText = statusBanner.textContent || '';
      assert.match(bannerText, /All cards are off/i);
      assert.match(bannerText, /0%/);
      assert.match(bannerText, /None/);
      assert.match(bannerText, /program-only bonuses/i);
      assert.doesNotMatch(bannerText, /fall back to all configured cards/i);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders custom card and valuation point ecosystems in DEFAULT_POINT_VALUATIONS order', async () => {
    const expectedPointTypes = ['Amex MR', 'Bilt Points', 'Chase UR', 'CapOne Miles', 'Cash Back'];
    assert.deepEqual(Object.keys(DEFAULT_POINT_VALUATIONS), expectedPointTypes);

    const noop = () => {};
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <WalletModal
            isOpen
            onClose={noop}
            cards={USER_CARDS}
            valuations={DEFAULT_POINT_VALUATIONS}
            onToggleCard={noop}
            onUpdateCardMultiplier={noop}
            onAddCustomCard={noop}
            onDeleteCustomCard={noop}
            onUpdateValuations={noop}
          />
        )
      );

      const addButton = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Add Custom Card')
      );
      assert.ok(addButton, 'Add Custom Card button renders');
      await act(async () => addButton.click());

      const pointSelect = container.querySelector('#custom-card-type');
      assert.ok(pointSelect, 'custom card point ecosystem select renders');
      const selectOptions = Array.from(pointSelect.querySelectorAll('option'));
      assert.deepEqual(
        selectOptions.map((opt) => opt.value),
        expectedPointTypes
      );
      assert.deepEqual(
        selectOptions.map((opt) => opt.textContent?.trim()),
        expectedPointTypes
      );

      const valuationsTab = container.querySelector('#wallet-tab-valuations') as HTMLButtonElement | null;
      assert.ok(valuationsTab, 'Point Values tab renders');
      await act(async () => valuationsTab.click());

      const valuationPanel = container.querySelector('#wallet-panel-valuations');
      assert.ok(valuationPanel, 'Point Values panel renders');
      const valuationRows = Array.from(valuationPanel.querySelectorAll('[data-point-type]')).map((el) =>
        el.getAttribute('data-point-type')
      );
      assert.deepEqual(valuationRows, expectedPointTypes);
      const valuationLabels = Array.from(valuationPanel.querySelectorAll('label')).map((el) =>
        el.textContent?.trim()
      );
      assert.deepEqual(valuationLabels, ['Amex MR', 'Bilt Points', 'Chase UR', 'CapOne Miles']);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders Cash Back as read-only 1.0 cpp in Point Values while keeping transferable inputs and custom Cash Back card creation', async () => {
    const addedCards: Array<{ name: string; pointType: string; diningMultiplier: number }> = [];
    const valuationUpdates: Array<Record<string, number>> = [];
    let closeCount = 0;
    const noop = () => {};

    function Harness() {
      const [valuations, setValuations] = useState({
        ...DEFAULT_POINT_VALUATIONS,
        'Cash Back': 3.0,
      });
      return (
        <WalletModal
          isOpen
          onClose={() => {
            closeCount += 1;
          }}
          cards={USER_CARDS}
          valuations={valuations}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={(card) => {
            addedCards.push({
              name: card.name,
              pointType: card.pointType,
              diningMultiplier: card.diningMultiplier,
            });
          }}
          onDeleteCustomCard={noop}
          onUpdateValuations={(next) => {
            valuationUpdates.push({ ...next });
            setValuations(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Harness />));

      // Verify Cash Back remains selectable and submittable in Add Custom Card form
      const addButton = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Add Custom Card')
      )!;
      await act(async () => addButton.click());
      const nameInput = container.querySelector<HTMLInputElement>('#custom-card-name')!;
      const typeSelect = container.querySelector<HTMLSelectElement>('#custom-card-type')!;
      assert.equal(typeSelect.value, 'Cash Back');
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(
          nameInput,
          'Custom 4% Cash'
        );
        nameInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      const form = container.querySelector('form')!;
      await act(async () => {
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(addedCards.length, 1);
      assert.deepEqual(addedCards[0], {
        name: 'Custom 4% Cash',
        pointType: 'Cash Back',
        diningMultiplier: 3,
      });

      // Switch to Point Values tab
      const valuationsTab = container.querySelector('#wallet-tab-valuations') as HTMLButtonElement;
      await act(async () => valuationsTab.click());

      const panel = container.querySelector('#wallet-panel-valuations')!;
      assert.equal(panel.querySelector('#cpp-cash-back'), null, 'renders no input for Cash Back');
      const cppInputs = Array.from(panel.querySelectorAll('[data-point-type] input'));
      assert.deepEqual(
        cppInputs.map((i) => i.id),
        ['cpp-amex-mr', 'cpp-bilt-points', 'cpp-chase-ur', 'cpp-capone-miles']
      );

      const cashBackRow = panel.querySelector('[data-point-type="Cash Back"]')!;
      assert.ok(cashBackRow, 'renders Cash Back row');
      assert.equal(cashBackRow.querySelector('label'), null, 'uses plain text instead of orphaned label');
      assert.equal(cashBackRow.querySelector('input'), null, 'renders no input inside Cash Back row');
      assert.match(cashBackRow.textContent ?? '', /Fixed at face value/);
      assert.match(cashBackRow.textContent ?? '', /1\.0/);
      assert.doesNotMatch(cashBackRow.textContent ?? '', /3\.0/);

      // Escape reverts active draft without closing the dialog or committing; a second Escape with no draft closes the dialog
      const chaseInput = panel.querySelector<HTMLInputElement>('#cpp-chase-ur')!;
      const setInputVal = (input: HTMLInputElement, val: string) => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, val);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      };
      await act(async () => setInputVal(chaseInput, '4.5'));
      assert.equal(chaseInput.value, '4.5');
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(chaseInput.value, '2');
      assert.equal(valuationUpdates.length, 0);
      assert.equal(closeCount, 0, 'Escape while editing a cpp draft does not close WalletModal');

      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(closeCount, 1, 'Escape with no active cpp draft closes WalletModal');

      await act(async () => setInputVal(chaseInput, '2.5'));
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(valuationUpdates.length, 1);
      assert.equal(valuationUpdates[0]['Chase UR'], 2.5);
      assert.equal(valuationUpdates[0]['Cash Back'], 1.0);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('sanitizes non-1.0 Cash Back valuation on cross-tab VALUATIONS_KEY storage event', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // Simulate another tab writing a legacy/tampered non-1.0 Cash Back valuation alongside a custom Amex MR value
      localStorage.setItem(
        VALUATIONS_KEY,
        JSON.stringify({
          ...DEFAULT_POINT_VALUATIONS,
          'Amex MR': 2.5,
          'Cash Back': 3.0,
        })
      );
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: VALUATIONS_KEY }));
      });

      const walletBtn = container.querySelector<HTMLButtonElement>('header button[aria-label*="Wallet"], header button[aria-label*="cards"]')
        ?? Array.from(container.querySelectorAll<HTMLButtonElement>('header button')).find((b) =>
          /wallet|cards/i.test(b.textContent ?? '')
        );
      assert.ok(walletBtn, 'header wallet button renders');
      await act(async () => walletBtn.click());

      const valuationsTab = document.getElementById('wallet-tab-valuations') as HTMLButtonElement;
      assert.ok(valuationsTab, 'Point Values tab renders');
      await act(async () => valuationsTab.click());

      const amexInput = document.getElementById('cpp-amex-mr') as HTMLInputElement;
      assert.equal(amexInput.value, '2.5', 'preserves custom transferable valuation from cross-tab sync');
      assert.equal(document.getElementById('cpp-cash-back'), null, 'Cash Back remains read-only');
      const cashBackRow = document.querySelector('[data-point-type="Cash Back"]')!;
      assert.match(cashBackRow.textContent ?? '', /1\.0/);

      // Committing a transferable point edit after cross-tab sync persists sanitized Cash Back: 1.0 to localStorage
      const chaseInput = document.getElementById('cpp-chase-ur') as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(chaseInput, '2.2');
        chaseInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const persisted = JSON.parse(localStorage.getItem(VALUATIONS_KEY) || '{}') as Record<string, number>;
      assert.equal(persisted['Amex MR'], 2.5);
      assert.equal(persisted['Chase UR'], 2.2);
      assert.equal(persisted['Cash Back'], 1.0, 'rewrites persisted Cash Back to 1.0 after cross-tab sync');
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('applies control-field and emerald focus-visible rings to all editable WalletModal form controls while preserving Enter and Escape behavior', async () => {
    const updates: Array<Record<string, number>> = [];
    const addedCards: Array<{ name: string; diningMultiplier: number; pointType: string }> = [];
    let closeCalls = 0;
    const noop = () => {};

    function Harness() {
      const [valuations, setValuations] = useState({ ...DEFAULT_POINT_VALUATIONS });
      return (
        <WalletModal
          isOpen
          onClose={() => {
            closeCalls += 1;
          }}
          cards={USER_CARDS}
          valuations={valuations}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={(card) => {
            addedCards.push({
              name: card.name,
              diningMultiplier: card.diningMultiplier,
              pointType: card.pointType,
            });
          }}
          onDeleteCustomCard={noop}
          onUpdateValuations={(next) => {
            updates.push({ ...next });
            setValuations(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const assertControlFieldClasses = (el: Element | null, label: string) => {
      assert.ok(el, `${label} renders`);
      const classes = el.className.split(/\s+/);
      assert.ok(classes.includes('control-field'), `${label} includes control-field`);
      assert.ok(
        classes.includes('focus-visible:outline-hidden'),
        `${label} includes focus-visible:outline-hidden`
      );
      assert.ok(
        classes.includes('focus-visible:ring-2'),
        `${label} includes focus-visible:ring-2`
      );
      assert.ok(
        classes.includes('focus-visible:ring-emerald-400'),
        `${label} includes focus-visible:ring-emerald-400`
      );
      assert.ok(!classes.includes('border-zinc-700'), `${label} omits border-zinc-700`);
      assert.ok(!classes.includes('border'), `${label} omits standalone border utility`);
      assert.ok(!classes.includes('focus:ring-blue-500'), `${label} omits focus:ring-blue-500`);
    };

    try {
      await act(async () => root.render(<Harness />));

      const addButton = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Add Custom Card')
      );
      assert.ok(addButton, 'Add Custom Card button renders');
      await act(async () => addButton.click());

      const nameInput = container.querySelector('#custom-card-name') as HTMLInputElement | null;
      const multInput = container.querySelector('#custom-card-mult') as HTMLInputElement | null;
      const typeSelect = container.querySelector('#custom-card-type') as HTMLSelectElement | null;

      assertControlFieldClasses(nameInput, '#custom-card-name');
      assertControlFieldClasses(multInput, '#custom-card-mult');
      assertControlFieldClasses(typeSelect, '#custom-card-type');

      // Verify Add Custom Card form submission still works
      const inputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        inputSetter.call(nameInput!, 'Citi Custom Cash');
        nameInput!.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        nameInput!.form!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.equal(addedCards.length, 1, 'Add Custom Card submits normally');
      assert.equal(addedCards[0].name, 'Citi Custom Cash');

      // Switch to Point Values tab and verify all 4 editable transferable cpp-* inputs (Cash Back is read-only)
      const valuationsTab = container.querySelector('#wallet-tab-valuations') as HTMLButtonElement;
      await act(async () => valuationsTab.click());

      const expectedCppIds = [
        'cpp-amex-mr',
        'cpp-bilt-points',
        'cpp-chase-ur',
        'cpp-capone-miles',
      ];
      for (const id of expectedCppIds) {
        const input = container.querySelector(`#${id}`) as HTMLInputElement | null;
        assertControlFieldClasses(input, `#${id}`);
      }
      assert.equal(container.querySelector('#cpp-cash-back'), null, 'Cash Back renders read-only without input');

      // Verify Enter commits, first Escape reverts active draft without closing, and second Escape closes modal
      const chaseInput = container.querySelector('#cpp-chase-ur') as HTMLInputElement;
      await act(async () => {
        inputSetter.call(chaseInput, '1.8');
        chaseInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(updates.length, 1, 'Enter commits cpp draft');
      assert.equal(updates[0]['Chase UR'], 1.8);
      assert.equal(chaseInput.value, '1.8');

      await act(async () => {
        inputSetter.call(chaseInput, '4.2');
        chaseInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.equal(chaseInput.value, '4.2');
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(updates.length, 1, 'Escape does not commit draft');
      assert.equal(chaseInput.value, '1.8', 'Escape reverts uncommitted cpp draft');
      assert.equal(closeCalls, 0, 'First Escape reverts uncommitted cpp draft without closing WalletModal');
      await act(async () => {
        chaseInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(closeCalls, 1, 'Escape with no active cpp draft closes WalletModal via dialog handler');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('Header omits Rent Day pill when Bilt is disabled and shows active Rent Day 2x pill when enabled', async () => {
    const noop = () => {};
    let walletModalOpens = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <Header
            isNearMeActive={false}
            locationLoading={false}
            onLocateMe={noop}
            isRentDay={true}
            isBiltEnabled={false}
            hiddenCount={0}
            onOpenHiddenModal={noop}
            onOpenWalletModal={() => {
              walletModalOpens += 1;
            }}
            activeCardCount={1}
          />
        )
      );
      const rentDayBtn = container.querySelector('button[aria-label*="Rent Day"]');
      assert.equal(rentDayBtn, null, 'Rent Day button is omitted when isBiltEnabled=false');
      assert.ok(!container.textContent?.includes('Rent Day 2x'), 'Header does not show active "Rent Day 2x" when Bilt is disabled');
      assert.equal(container.querySelector('svg.text-amber-300'), null, 'sparkle icon is not highlighted when Bilt is disabled');
      assert.ok(container.querySelector('button[aria-label="Wallet 1 active card"]'), 'Wallet button renders with active card count');
      assert.equal(container.querySelector('button[aria-label="Near Me"]')?.getAttribute('aria-pressed'), 'false', 'Near Me button is inactive');

      await act(async () =>
        root.render(
          <Header
            isNearMeActive={false}
            locationLoading={false}
            onLocateMe={noop}
            isRentDay={true}
            isBiltEnabled={true}
            hiddenCount={0}
            onOpenHiddenModal={noop}
            onOpenWalletModal={() => {
              walletModalOpens += 1;
            }}
            activeCardCount={1}
          />
        )
      );
      const activeRentDayPill = container.querySelector('button[aria-label="Rent Day 2x, Bilt bonus active"]') as HTMLButtonElement | null;
      assert.ok(activeRentDayPill, 'Rent Day 2x pill renders when isRentDay=true and isBiltEnabled=true');
      assert.equal(activeRentDayPill.textContent?.trim(), 'Rent Day 2x', 'Rent Day pill shows "Rent Day 2x" when active');
      assert.ok(activeRentDayPill.querySelector('svg')?.getAttribute('class')?.includes('text-amber-300'), 'sparkle icon is highlighted when Rent Day is active');
      await act(async () => activeRentDayPill.click());
      assert.equal(walletModalOpens, 1, 'clicking active Rent Day 2x pill opens WalletModal');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

import './appErrorBoundary.test';
import './closestSortReset.test';

describe('Cross-tab hidden venues sync', () => {
  it('syncs hiddenIds on storage events so a stale tab does not re-hide restored venues', async () => {
    localStorage.clear();
    const venueA = VENUES[0];
    const venueB = VENUES[1];
    localStorage.setItem(HIDDEN_KEY, JSON.stringify([venueA.id, venueB.id]));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // Verify initial hidden count reflects A and B
      const hiddenBtnBefore = Array.from(container.querySelectorAll('header button')).find((b) =>
        b.getAttribute('aria-label')?.includes('Hidden') || b.textContent?.includes('2')
      );
      assert.ok(hiddenBtnBefore, 'header shows hidden count when venues are hidden');

      // Another tab clicks "restore all" (removes HIDDEN_KEY) and fires storage event
      localStorage.removeItem(HIDDEN_KEY);
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: HIDDEN_KEY }));
      });

      // Now hide a visible venue in this tab; A and B must NOT be re-hidden
      const hideBtn = container.querySelector<HTMLButtonElement>(
        'main article button[aria-label*="Hide"], main article button[title*="Hide"]'
      );
      assert.ok(hideBtn, 'rendered venue card has a Hide button');
      await act(async () => {
        hideBtn.click();
      });

      const storedAfterHide = getHiddenVenueIds();
      assert.equal(storedAfterHide.length, 1, 'only the newly hidden venue is stored');

      // Another tab calls localStorage.clear() (fires storage event with key: null)
      localStorage.clear();
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: null }));
      });

      assert.deepEqual(getHiddenVenueIds(), []);
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('Cross-tab view state sync', () => {
  it('syncs view state on storage events so another tab toggling Open Now preserves neighborhood and Rent Day', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // Tab 1 selects West Village and enables same-day Rent Day override
      const today = getLocalDateKey();
      saveViewState({
        searchQuery: '',
        selectedCuisine: 'All',
        selectedNeighborhood: 'West Village',
        openNowOnly: false,
        platformFilter: 'all',
        sortMode: 'top-reward',
        isRentDay: true,
        rentDayDate: today,
      });

      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY }));
      });

      const neighborhoodSelect = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Neighborhood"]'
      );
      assert.equal(neighborhoodSelect?.value, 'West Village');

      // Tab 2 now toggles Open Now; West Village and Rent Day override must be preserved
      const openNowBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Open'
      );
      assert.ok(openNowBtn, 'FilterBar renders Open button');
      await act(async () => {
        openNowBtn.click();
      });

      const savedAfterToggle = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
      assert.equal(savedAfterToggle.openNowOnly, true);
      assert.equal(savedAfterToggle.selectedNeighborhood, 'West Village');
      assert.equal(savedAfterToggle.isRentDay, true);
      assert.equal(savedAfterToggle.rentDayDate, today);

      // Tab 1 clears localStorage (key: null) -> Tab 2 resets to defaults without re-writing cleared key
      localStorage.clear();
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: null }));
      });

      assert.equal(neighborhoodSelect?.value, 'All');
      assert.equal(localStorage.getItem(VIEW_STATE_KEY), null);
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('preserves another tab filters when a stale tab toggles Open Now before storage event fires', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      saveViewState({ selectedNeighborhood: 'West Village' });
      const openNowBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Open');
      assert.ok(openNowBtn, 'FilterBar renders Open button');
      await act(async () => { openNowBtn.click(); });
      const saved = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
      assert.equal(saved.openNowOnly, true);
      assert.equal(saved.selectedNeighborhood, 'West Village');
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('does not resurrect cleared hidden venues when a stale tab hides a venue before storage event fires', async () => {
    localStorage.clear();
    const [venueA, venueB] = VENUES;
    localStorage.setItem(HIDDEN_KEY, JSON.stringify([venueA.id, venueB.id]));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      localStorage.removeItem(HIDDEN_KEY);
      const hideBtn = container.querySelector<HTMLButtonElement>('main article button[aria-label*="Hide"], main article button[title*="Hide"]');
      assert.ok(hideBtn, 'rendered venue card has a Hide button');
      await act(async () => { hideBtn.click(); });
      const storedAfterHide = getHiddenVenueIds();
      assert.equal(storedAfterHide.length, 1);
      assert.equal(storedAfterHide.includes(venueA.id), false);
      assert.equal(storedAfterHide.includes(venueB.id), false);
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('hydrates stale React filters from storage before persisting a local toggle so UI matches storage', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      saveViewState({ selectedNeighborhood: 'West Village' });
      const neighborhoodSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]');
      assert.equal(neighborhoodSelect?.value, 'All');
      const openNowBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Open');
      assert.ok(openNowBtn, 'FilterBar renders Open button');
      await act(async () => { openNowBtn.click(); });
      assert.equal(neighborhoodSelect?.value, 'West Village');
      const saved = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
      assert.equal(saved.selectedNeighborhood, 'West Village');
      assert.equal(saved.openNowOnly, true);
    } finally {
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('syncs edited fields from another tab after successful persist, and preserves unsaved fields on write failure', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const origStorage = globalThis.localStorage;
    const origErr = console.error;
    const setLS = (value: unknown) =>
      Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
    try {
      await act(async () => root.render(<App />));
      const searchInput = container.querySelector<HTMLInputElement>('search input')!;
      const neighborhoodSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const setInput = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      const setSelect = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;

      await act(async () => {
        setSelect?.call(neighborhoodSelect, 'SoHo');
        neighborhoodSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
        setInput?.call(searchInput, 'ramen');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.equal(neighborhoodSelect.value, 'SoHo');
      assert.equal(searchInput.value, 'ramen');

      saveViewState({ selectedNeighborhood: 'West Village', searchQuery: '' });
      await act(async () => window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY })));
      assert.equal(neighborhoodSelect.value, 'West Village');
      assert.equal(searchInput.value, '');

      console.error = () => {};
      setLS({
        getItem: (k: string) => origStorage.getItem(k),
        setItem: () => { throw new Error('QuotaExceededError'); },
        removeItem: (k: string) => origStorage.removeItem(k),
        clear: () => origStorage.clear(),
      });
      await act(async () => {
        setInput?.call(searchInput, 'sushi');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      setLS(origStorage);
      saveViewState({ searchQuery: 'pizza', selectedNeighborhood: 'SoHo' });
      await act(async () => window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY })));
      assert.equal(searchInput.value, 'sushi');
      assert.equal(neighborhoodSelect.value, 'SoHo');
    } finally {
      setLS(origStorage);
      console.error = origErr;
      localStorage.clear();
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('persists Open Now and Rent Day toggles once per click under React.StrictMode', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const orig = globalThis.localStorage;
    let writes = 0;
    const setLS = (v: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: v, configurable: true, writable: true });
    setLS({ getItem: (k: string) => orig.getItem(k), setItem: (k: string, v: string) => { if (k === VIEW_STATE_KEY) writes += 1; orig.setItem(k, v); }, removeItem: (k: string) => orig.removeItem(k), clear: () => orig.clear() });
    try {
      await act(async () => root.render(<React.StrictMode><App /></React.StrictMode>));
      const openBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Open')!;
      const walletBtn = container.querySelector<HTMLButtonElement>('header button[aria-label^="Wallet "]')!;
      await act(async () => { openBtn.click(); });
      assert.deepEqual([writes, openBtn.getAttribute('aria-pressed'), JSON.parse(orig.getItem(VIEW_STATE_KEY) || '{}').openNowOnly], [1, 'true', true]);
      await act(async () => { walletBtn.click(); });
      const rentBtn = container.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label*="Rent Day"]')!;
      const initialRent = rentBtn.getAttribute('aria-checked') === 'true';
      await act(async () => { rentBtn.click(); });
      assert.deepEqual([writes, rentBtn.getAttribute('aria-checked'), JSON.parse(orig.getItem(VIEW_STATE_KEY) || '{}').isRentDay], [2, String(!initialRent), !initialRent]);
    } finally { setLS(orig); localStorage.clear(); await act(async () => root.unmount()); container.remove(); }
  });

  it('WalletModal tip presets and numeric input commit on Enter/blur, revert on Escape, and trigger live recalculation and cross-tab sync in App', async () => {
    localStorage.clear();
    const updates: number[] = [];
    let closedCount = 0;
    const noop = () => {};
    function TipHarness() {
      const [tip, setTip] = useState(20);
      return (
        <WalletModal
          isOpen
          onClose={() => { closedCount += 1; }}
          cards={USER_CARDS}
          valuations={DEFAULT_POINT_VALUATIONS}
          tipPercent={tip}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={noop}
          onDeleteCustomCard={noop}
          onUpdateValuations={noop}
          onUpdateTipPercent={(next) => { updates.push(next); setTip(next); }}
        />
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<TipHarness />));
      await act(async () => (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click());

      const tipInput = document.getElementById('tip-percent-input') as HTMLInputElement;
      assert.ok(tipInput, 'tip percent input renders under Point Values tab');
      assert.equal(tipInput.value, '20');
      assert.match(container.textContent || '', /8\.875% NYC sales tax \+ 20% tip/);

      // Preset button click updates tip immediately
      const preset15 = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === '15%') as HTMLButtonElement;
      assert.ok(preset15, '15% preset button renders');
      await act(async () => preset15.click());
      assert.equal(updates[0], 15);
      assert.equal(tipInput.value, '15');
      assert.equal(preset15.getAttribute('aria-pressed'), 'true');

      const setTipVal = (val: string) => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(tipInput, val);
        tipInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      };

      // Typing a draft and pressing Escape reverts draft without closing the modal
      await act(async () => setTipVal('33'));
      assert.equal(tipInput.value, '33');
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(tipInput.value, '15');
      assert.equal(closedCount, 0, 'Escape while reverting tip draft must not close WalletModal');

      // Typing a valid value and pressing Enter commits
      await act(async () => setTipVal('22.5'));
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(updates[1], 22.5);
      assert.equal(tipInput.value, '22.5');

      // Typing an out-of-range value and blurring clamps to 50
      await act(async () => setTipVal('90'));
      await act(async () => {
        tipInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(updates[2], 50);
      assert.equal(tipInput.value, '50');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }

    // Integration check in App: changing tip preset in WalletModal recalculates live and persists/syncs via TIP_PERCENT_KEY
    const appContainer = document.createElement('div');
    document.body.appendChild(appContainer);
    const appRoot = createRoot(appContainer);
    try {
      await act(async () => appRoot.render(<App />));
      const walletBtn = Array.from(appContainer.querySelectorAll('header button')).find((b) =>
        /Wallet/i.test(b.textContent || b.getAttribute('aria-label') || '')
      ) as HTMLButtonElement;
      assert.ok(walletBtn, 'header Wallet button renders');
      await act(async () => walletBtn.click());
      await act(async () => (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click());

      const preset25 = Array.from(appContainer.querySelectorAll('button')).find((b) => b.textContent?.trim() === '25%') as HTMLButtonElement;
      assert.ok(preset25, '25% tip preset renders in App WalletModal');
      await act(async () => preset25.click());
      assert.equal(localStorage.getItem('dining_arbitrage_tip_percent_v1'), '25');

      // Simulate another tab changing tip to 15%
      localStorage.setItem('dining_arbitrage_tip_percent_v1', '15');
      await act(async () => {
        window.dispatchEvent(new window.StorageEvent('storage', { key: 'dining_arbitrage_tip_percent_v1' }));
      });
      const syncedInput = document.getElementById('tip-percent-input') as HTMLInputElement;
      assert.equal(syncedInput.value, '15');
    } finally {
      localStorage.clear();
      await act(async () => appRoot.unmount());
      appContainer.remove();
    }
  });

  it('isolates Reset point values from Assumed Tip Rate Reset to 20% and renders neutral disabled Rent Day styling after 2027-01-01', async () => {
    const noop = () => {};
    function IsolatedResetHarness() {
      const [valuations, setValuations] = useState<PointValuations>({ ...DEFAULT_POINT_VALUATIONS, 'Amex MR': 1.2 });
      const [tip, setTip] = useState(18);
      return (
        <WalletModal
          isOpen
          onDismiss={noop}
          onConfirm={noop}
          cards={USER_CARDS}
          valuations={valuations}
          tipPercent={tip}
          isRentDay={true}
          onToggleRentDay={noop}
          now={new Date('2027-01-02T12:00:00Z')}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={noop}
          onDeleteCustomCard={noop}
          onUpdateValuations={setValuations}
          onUpdateTipPercent={setTip}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<IsolatedResetHarness />));

      // 1. Post-sunset Rent Day switch must be disabled with neutral classes, muted icon, and "Rent Day" label
      const rentDaySwitch = container.querySelector<HTMLButtonElement>('button[role="switch"]')!;
      assert.ok(rentDaySwitch, 'Rent Day switch renders');
      assert.equal(rentDaySwitch.disabled, true, 'Rent Day switch is disabled on/after 2027-01-01');
      assert.equal(rentDaySwitch.getAttribute('aria-checked'), 'false', 'aria-checked is false after sunset');
      assert.equal(rentDaySwitch.textContent?.trim(), 'Rent Day', 'post-sunset switch text is Rent Day, not Rent Day 2x');
      assert.equal(rentDaySwitch.className.includes('amber'), false, 'post-sunset switch omits amber classes');
      assert.ok(rentDaySwitch.className.includes('bg-slate-800/80'), 'post-sunset switch uses neutral background class');
      const sparklesIcon = rentDaySwitch.querySelector('svg');
      assert.ok(sparklesIcon, 'Sparkles icon renders');
      assert.equal(sparklesIcon.getAttribute('class')?.includes('amber') ?? false, false, 'post-sunset Sparkles icon omits amber color');
      assert.ok(sparklesIcon.getAttribute('class')?.includes('text-slate-400'), 'post-sunset Sparkles icon uses muted text-slate-400');

      // 2. Reset point values resets valuations while keeping custom 18% tip rate unchanged
      await act(async () => (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click());
      const amexInput = document.getElementById('cpp-amex-mr') as HTMLInputElement;
      const tipInput = document.getElementById('tip-percent-input') as HTMLInputElement;
      assert.equal(amexInput.value, '1.2');
      assert.equal(tipInput.value, '18');

      const resetPointValuesBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Reset point values')
      ) as HTMLButtonElement;
      assert.ok(resetPointValuesBtn, 'Reset point values button renders');
      await act(async () => resetPointValuesBtn.click());
      assert.equal(amexInput.value, String(DEFAULT_POINT_VALUATIONS['Amex MR']), 'point values restored to defaults');
      assert.equal(tipInput.value, '18', 'custom tipPercent preserved when resetting point values');
      const liveRegion = container.querySelector('[role="status"][aria-live="polite"]')!;
      assert.match(liveRegion.textContent ?? '', /Point values reset to defaults/i, 'live region announces point values reset');

      // 3. Dedicated Reset to 20% button resets only tipPercent and announces in live region
      const resetTipBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Reset to 20%')
      ) as HTMLButtonElement;
      assert.ok(resetTipBtn, 'Reset to 20% button renders inside Assumed Tip Rate');
      await act(async () => resetTipBtn.click());
      assert.equal(tipInput.value, '20', 'Reset to 20% resets tipPercent to DEFAULT_TIP_PERCENT');
      assert.match(liveRegion.textContent ?? '', /Assumed tip rate reset to 20%/i, 'live region announces tip reset');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('Rent Day WalletModal preview & App persistence sync', () => {
  it('shows Rent Day multiplier and effective % in WalletModal when isRentDay is true and base % when false', async () => {
    const noop = () => {};
    const bilt6x = USER_CARDS.map((c) => (c.id === 'bilt' ? { ...c, diningMultiplier: 6, rentDayMultiplier: 12 } : c));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={USER_CARDS} valuations={DEFAULT_POINT_VALUATIONS} isRentDay={false} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
      assert.ok(container.textContent?.includes('3x Bilt Points · ~5.4% at 1.8¢'), 'base preview at 3x');

      await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={USER_CARDS} valuations={DEFAULT_POINT_VALUATIONS} isRentDay={true} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
      assert.ok(container.textContent?.includes('6x Bilt Points · ~10.8% at 1.8¢'), 'Rent Day preview at 3x -> 6x');

      await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={bilt6x} valuations={DEFAULT_POINT_VALUATIONS} isRentDay={true} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
      assert.ok(container.textContent?.includes('12x Bilt Points · ~21.6% at 1.8¢'), 'Rent Day preview at 6x -> 12x');

      const disabledBilt = USER_CARDS.map((c) => (c.id === 'bilt' ? { ...c, enabled: false } : c));
      await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={disabledBilt} valuations={DEFAULT_POINT_VALUATIONS} isRentDay={true} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
      assert.ok(container.textContent?.includes('3x Bilt Points · ~5.4% at 1.8¢'), 'disabled Bilt shows base 3x even when isRentDay is true');

      const clampedBilt = USER_CARDS.map((c) => (c.id === 'bilt' ? { ...c, diningMultiplier: 15, rentDayMultiplier: 20 } : c));
      await act(async () => root.render(<WalletModal isOpen onClose={noop} cards={clampedBilt} valuations={DEFAULT_POINT_VALUATIONS} isRentDay={true} onToggleRentDay={noop} onToggleCard={noop} onUpdateCardMultiplier={noop} onAddCustomCard={noop} onDeleteCustomCard={noop} onUpdateValuations={noop} />));
      assert.ok(container.textContent?.includes('Rent Day 20x'), 'clamped 15x -> 20x switch shows Rent Day 20x');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('persists isRentDay: false on Bilt disable across reload, derives 2x on multiplier edit, and handles blocked localStorage', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T17:00:00Z') });
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    const orig = globalThis.localStorage;
    const origErr = console.error;
    const setLS = (v: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: v, configurable: true, writable: true });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let rootMounted = false;
    try {
      saveViewState({ isRentDay: true, rentDayDate: getLocalDateKey() });
      await act(async () => root.render(<App />));
      rootMounted = true;
      const headerRentPill = () => container.querySelector<HTMLButtonElement>('header button[aria-label*="Rent Day"]');
      const walletRentSwitch = () => container.querySelector<HTMLButtonElement>('[role="dialog"] button[role="switch"][aria-label*="Rent Day"]')!;
      assert.ok(headerRentPill(), 'header shows active Rent Day 2x pill');

      // Open WalletModal, edit Bilt to 6x -> derives 12x Rent Day and ~21.6%
      await act(async () => { container.querySelector<HTMLButtonElement>('header button[aria-label^="Wallet "]')!.click(); });
      assert.equal(walletRentSwitch().getAttribute('aria-checked'), 'true');
      await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label*="edit Bilt Mastercard dining multiplier"]')!.click(); });
      const multInput = container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Bilt Mastercard"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(multInput, '6');
        multInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => { multInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      assert.ok(container.textContent?.includes('12x Rent Day'), 'derived 12x Rent Day badge');
      assert.ok(container.textContent?.includes('12x Bilt Points · ~21.6% at 1.8¢'), 'WalletModal reflects 12x Rent Day');

      // Disable Bilt while Rent Day is active -> turns off Rent Day and persists isRentDay: false
      await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Disable Bilt Mastercard"]')!.click(); });
      assert.equal(walletRentSwitch().disabled, true);
      assert.equal(walletRentSwitch().getAttribute('aria-checked'), 'false');
      assert.equal(headerRentPill(), null, 'header Rent Day pill hides when Bilt is disabled');
      assert.equal(JSON.parse(orig.getItem(VIEW_STATE_KEY) || '{}').isRentDay, false);

      // Reload App -> Rent Day stays false
      await act(async () => root.unmount());
      rootMounted = false;
      const root2 = createRoot(container);
      try {
        await act(async () => root2.render(<App />));
        assert.equal(headerRentPill(), null, 'header Rent Day pill remains hidden after reload');

        // Re-enable Bilt, turn Rent Day on in WalletModal, then block localStorage writes and edit Bilt to 20x -> disables without throwing
        await act(async () => { container.querySelector<HTMLButtonElement>('header button[aria-label^="Wallet "]')!.click(); });
        assert.equal(walletRentSwitch().getAttribute('aria-checked'), 'false');
        assert.equal(walletRentSwitch().disabled, true);
        await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Enable Bilt Mastercard"]')!.click(); });
        await act(async () => { walletRentSwitch().click(); });
        assert.equal(walletRentSwitch().getAttribute('aria-checked'), 'true');
        assert.ok(headerRentPill(), 'header Rent Day pill reappears when enabled');
        console.error = () => {};
        setLS({ getItem: (k: string) => orig.getItem(k), setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: (k: string) => orig.removeItem(k), clear: () => orig.clear() });
        await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label*="edit Bilt Mastercard dining multiplier"]')!.click(); });
        const maxInput = container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Bilt Mastercard"]')!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(maxInput, '20');
          maxInput.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        await act(async () => { maxInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        assert.equal(walletRentSwitch().disabled, true, '20x disables WalletModal Rent Day switch even when localStorage throws');
        assert.equal(walletRentSwitch().getAttribute('aria-checked'), 'false');
        assert.equal(headerRentPill(), null, '20x hides header Rent Day pill');
      } finally {
        await act(async () => root2.unmount());
      }
    } finally {
      if (rootMounted) await act(async () => root.unmount());
      t.mock.timers.reset();
      setLS(orig);
      console.error = origErr;
      localStorage.clear();
      window.history.replaceState(null, '', '/');
      container.remove();
    }
  });
});

