import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef, useState } from 'react';
import { UndoToast } from '../src/components/UndoToast';
import { mountElement } from './testDom';

describe('UndoToast', () => {
  it('stays mounted past 4000ms by default and preserves status live region attributes', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {}}
        onDismiss={() => {
          dismissCalls += 1;
        }}
      />
    );
    t.after(() => view.unmount());

    const status = view.container.querySelector('[role="status"]');
    assert.ok(status, 'renders a status region');
    assert.equal(status.getAttribute('aria-live'), 'polite');

    await act(async () => {
      t.mock.timers.tick(10000);
    });

    assert.equal(dismissCalls, 0, 'does not auto-dismiss after 10000ms by default');
    assert.ok(view.container.querySelector('[role="status"]'), 'toast remains mounted');

    await view.unmount();
  });

  it('dismisses on Dismiss button click and triggers onUndo on Undo click', async (t) => {
    let undoCalls = 0;
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {
          undoCalls += 1;
        }}
        onDismiss={() => {
          dismissCalls += 1;
        }}
      />
    );
    t.after(() => view.unmount());

    const undoButton = Array.from(view.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Undo')
    );
    const dismissButton = view.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss notification"]'
    );

    assert.ok(undoButton, 'renders Undo button');
    assert.ok(dismissButton, 'renders accessible Dismiss button');
    assert.equal(dismissButton.getAttribute('type'), 'button');

    await act(async () => {
      undoButton.click();
    });
    assert.equal(undoCalls, 1, 'calls onUndo when Undo is clicked');
    assert.equal(dismissCalls, 0);

    await act(async () => {
      dismissButton.click();
    });
    assert.equal(dismissCalls, 1, 'calls onDismiss when Dismiss is clicked');

    await view.unmount();
  });

  it('dismisses on Escape only when no modal dialog is open', async (t) => {
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {}}
        onDismiss={() => {
          dismissCalls += 1;
        }}
      />
    );
    t.after(() => view.unmount());

    const fakeDialog = document.createElement('div');
    fakeDialog.setAttribute('role', 'dialog');
    document.body.appendChild(fakeDialog);

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    assert.equal(dismissCalls, 0, 'ignores Escape while a modal dialog is open');

    fakeDialog.remove();

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    assert.equal(dismissCalls, 1, 'dismisses on Escape once no modal dialog is open');

    await view.unmount();
  });

  it('pauses on hover and resumes from remaining time on mouse leave', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {}}
        onDismiss={() => {
          dismissCalls += 1;
        }}
        autoDismissMs={1000}
      />
    );
    t.after(() => view.unmount());

    const status = view.container.querySelector<HTMLElement>('[role="status"]')!;
    assert.ok(status);

    await act(async () => {
      t.mock.timers.tick(600);
    });
    assert.equal(dismissCalls, 0);

    // Hover pauses the remaining 400ms
    await act(async () => {
      status.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    });

    await act(async () => {
      t.mock.timers.tick(2000);
    });
    assert.equal(dismissCalls, 0, 'stays paused while hovered');

    // Leaving resumes from the remaining 400ms
    await act(async () => {
      status.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    });

    await act(async () => {
      t.mock.timers.tick(350);
    });
    assert.equal(dismissCalls, 0, 'does not dismiss before remaining time elapses');

    await act(async () => {
      t.mock.timers.tick(100);
    });
    assert.equal(dismissCalls, 1, 'dismisses once remaining time elapses');

    await view.unmount();
  });

  it('pauses on focus, keeps paused when tabbing between Undo and Dismiss, and resumes on blur outside', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {}}
        onDismiss={() => {
          dismissCalls += 1;
        }}
        autoDismissMs={1000}
      />
    );
    t.after(() => view.unmount());

    const undoButton = Array.from(view.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Undo')
    )!;
    const dismissButton = view.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss notification"]'
    )!;

    await act(async () => {
      t.mock.timers.tick(400);
    });
    assert.equal(dismissCalls, 0);

    // Focus Undo button -> pauses with 600ms remaining
    await act(async () => {
      undoButton.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
    });

    await act(async () => {
      t.mock.timers.tick(1500);
    });
    assert.equal(dismissCalls, 0, 'stays paused while Undo is focused');

    // Move focus from Undo to Dismiss -> relatedTarget is inside toast, so stays paused
    await act(async () => {
      undoButton.dispatchEvent(
        new window.FocusEvent('focusout', { bubbles: true, relatedTarget: dismissButton })
      );
      dismissButton.dispatchEvent(
        new window.FocusEvent('focusin', { bubbles: true, relatedTarget: undoButton })
      );
    });

    await act(async () => {
      t.mock.timers.tick(1500);
    });
    assert.equal(dismissCalls, 0, 'stays paused when moving focus between Undo and Dismiss');

    // Blur outside toast -> resumes with 600ms remaining
    await act(async () => {
      dismissButton.dispatchEvent(
        new window.FocusEvent('focusout', { bubbles: true, relatedTarget: document.body })
      );
    });

    await act(async () => {
      t.mock.timers.tick(550);
    });
    assert.equal(dismissCalls, 0, 'does not dismiss before remaining 600ms elapses');

    await act(async () => {
      t.mock.timers.tick(100);
    });
    assert.equal(dismissCalls, 1, 'dismisses after remaining time elapses');

    await view.unmount();
  });

  it('does not reset optional timer on parent re-renders with new inline onDismiss', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let rerenderParent = () => {};
    let dismissValue = 0;

    function Parent() {
      const [tick, setTick] = useState(0);
      rerenderParent = () => setTick((v) => v + 1);
      return (
        <UndoToast
          message='Hidden "Swagat"'
          onUndo={() => {}}
          onDismiss={() => {
            dismissValue = tick + 1;
          }}
          autoDismissMs={1000}
        />
      );
    }

    const view = await mountElement(<Parent />);
    t.after(() => view.unmount());

    await act(async () => {
      t.mock.timers.tick(600);
    });
    await act(async () => rerenderParent());
    await act(async () => rerenderParent());

    await act(async () => {
      t.mock.timers.tick(450);
    });
    assert.equal(dismissValue, 3, 'fires on original schedule and calls the latest onDismiss');

    await view.unmount();
  });

  it('resets optional timer when resetKey changes while remaining persistent when autoDismissMs is omitted', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let setKey: (next: number) => void = () => {};
    let dismissCalls = 0;

    function TimedParent() {
      const [resetKey, setResetKey] = useState(1);
      setKey = setResetKey;
      return (
        <UndoToast
          message={`Hidden "Spot ${resetKey}"`}
          onUndo={() => {}}
          onDismiss={() => {
            dismissCalls += 1;
          }}
          autoDismissMs={1000}
          resetKey={resetKey}
        />
      );
    }

    const timedView = await mountElement(<TimedParent />);
    t.after(() => timedView.unmount());

    await act(async () => {
      t.mock.timers.tick(700);
    });
    await act(async () => setKey(2));

    await act(async () => {
      t.mock.timers.tick(500);
    });
    assert.equal(dismissCalls, 0, 'timer resets on resetKey change');

    await act(async () => {
      t.mock.timers.tick(550);
    });
    assert.equal(dismissCalls, 1, 'dismisses after full duration following resetKey change');

    await timedView.unmount();

    // Without autoDismissMs, changing resetKey still keeps the toast persistent
    let persistentDismissCalls = 0;
    let setPersistentKey: (next: number) => void = () => {};
    function PersistentParent() {
      const [resetKey, setResetKey] = useState(1);
      setPersistentKey = setResetKey;
      return (
        <UndoToast
          message={`Hidden "Spot ${resetKey}"`}
          onUndo={() => {}}
          onDismiss={() => {
            persistentDismissCalls += 1;
          }}
          resetKey={resetKey}
        />
      );
    }

    const persistentView = await mountElement(<PersistentParent />);
    t.after(() => persistentView.unmount());
    await act(async () => setPersistentKey(2));
    await act(async () => {
      t.mock.timers.tick(10000);
    });
    assert.equal(persistentDismissCalls, 0, 'remains persistent across resetKey updates when autoDismissMs is omitted');

    await persistentView.unmount();
  });

  it('omits role="status" and aria-live when announce={false} so an external persistent live region can own announcements', async (t) => {
    let dismissCalls = 0;

    const view = await mountElement(
      <UndoToast
        message='Hidden "Swagat"'
        onUndo={() => {}}
        onDismiss={() => {
          dismissCalls += 1;
        }}
        announce={false}
      />
    );
    t.after(() => view.unmount());

    assert.equal(view.container.querySelector('[role="status"]'), null, 'omits role="status" when announce={false}');
    assert.equal(view.container.querySelector('[aria-live]'), null, 'omits aria-live when announce={false}');

    const dismissButton = view.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss notification"]'
    );
    assert.ok(dismissButton, 'still renders accessible Dismiss button');
    await act(async () => {
      dismissButton.click();
    });
    assert.equal(dismissCalls, 1, 'still dismisses on button click');

    await view.unmount();
  });

  it('restores focus to the previous outside element on Dismiss click, Escape on Undo, and Escape on Dismiss', async (t) => {
    function Harness() {
      const [open, setOpen] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);
      return (
        <div>
          <button type="button" id="outside-trigger">
            Outside
          </button>
          <button type="button" ref={fallbackRef} id="fallback-target">
            Fallback
          </button>
          <button type="button" id="reopen-toast" onClick={() => setOpen(true)}>
            Reopen
          </button>
          {open && (
            <UndoToast
              message='Hidden "Swagat"'
              onUndo={() => {}}
              onDismiss={() => setOpen(false)}
              fallbackFocusRef={fallbackRef}
            />
          )}
        </div>
      );
    }

    const view = await mountElement(<Harness />);
    t.after(() => view.unmount());
    try {
      const outside = view.container.querySelector<HTMLButtonElement>('#outside-trigger')!;
      const reopen = view.container.querySelector<HTMLButtonElement>('#reopen-toast')!;
      const getUndo = () =>
        Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find(
          (b) => b.textContent?.trim() === 'Undo'
        )!;
      const getDismiss = () =>
        view.container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notification"]')!;

      // Dismiss button click
      outside.focus();
      await act(async () => {
        getDismiss().focus();
        getDismiss().click();
      });
      assert.equal(document.activeElement, outside, 'Dismiss click restores prior outside element');

      // Escape while focused on Undo
      await act(async () => reopen.click());
      outside.focus();
      await act(async () => {
        getUndo().focus();
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(document.activeElement, outside, 'Escape on Undo restores prior outside element');

      // Escape while focused on Dismiss after tabbing from Undo
      await act(async () => reopen.click());
      outside.focus();
      await act(async () => {
        getUndo().focus();
        getDismiss().focus();
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(document.activeElement, outside, 'Escape on Dismiss restores prior outside element');
    } finally {
      await view.unmount();
    }
  });

  it('falls back to fallbackFocusRef or main#main-content when prior element is missing or unfocusable, and leaves outside focus unchanged on Escape', async (t) => {
    function Harness({
      withFallback = true,
      withMain = true,
    }: {
      withFallback?: boolean;
      withMain?: boolean;
    }) {
      const [open, setOpen] = useState(true);
      const [showPrior, setShowPrior] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);
      return (
        <div>
          {withMain && (
            <main id="main-content" tabIndex={-1}>
              Main
            </main>
          )}
          {showPrior && (
            <button type="button" id="prior-btn">
              Prior
            </button>
          )}
          {withFallback && (
            <button type="button" ref={fallbackRef} id="fallback-btn">
              Fallback
            </button>
          )}
          <button type="button" id="drop-prior" onClick={() => setShowPrior(false)}>
            Drop prior
          </button>
          <button type="button" id="reopen-btn" onClick={() => setOpen(true)}>
            Reopen
          </button>
          {open && (
            <UndoToast
              message='Hidden "Swagat"'
              onUndo={() => {}}
              onDismiss={() => setOpen(false)}
              fallbackFocusRef={withFallback ? fallbackRef : undefined}
            />
          )}
        </div>
      );
    }

    // 1. Missing relatedTarget, disabled, hidden, aria-hidden, and disconnected prior -> fallbackFocusRef
    const view1 = await mountElement(<Harness withFallback withMain />);
    t.after(() => view1.unmount());
    try {
      const fallback = view1.container.querySelector<HTMLButtonElement>('#fallback-btn')!;
      const reopen = view1.container.querySelector<HTMLButtonElement>('#reopen-btn')!;
      const getDismiss = () =>
        view1.container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notification"]')!;

      // Direct focus with no outside relatedTarget
      (document.activeElement as HTMLElement)?.blur();
      await act(async () => {
        getDismiss().focus();
        getDismiss().click();
      });
      assert.equal(document.activeElement, fallback, 'falls back to fallbackFocusRef when no prior focus');

      // Prior element becomes disabled before dismiss
      await act(async () => reopen.click());
      const prior = view1.container.querySelector<HTMLButtonElement>('#prior-btn')!;
      prior.focus();
      await act(async () => {
        getDismiss().focus();
        prior.disabled = true;
        getDismiss().click();
      });
      assert.equal(document.activeElement, fallback, 'skips disabled prior element');
      prior.disabled = false;

      // Prior element becomes hidden or aria-hidden before dismiss
      await act(async () => reopen.click());
      prior.focus();
      await act(async () => {
        getDismiss().focus();
        prior.hidden = true;
        getDismiss().click();
      });
      assert.equal(document.activeElement, fallback, 'skips hidden prior element');
      prior.hidden = false;

      await act(async () => reopen.click());
      prior.focus();
      await act(async () => {
        getDismiss().focus();
        prior.setAttribute('aria-hidden', 'true');
        getDismiss().click();
      });
      assert.equal(document.activeElement, fallback, 'skips aria-hidden prior element');
      prior.removeAttribute('aria-hidden');

      // Prior element disconnects before dismiss
      await act(async () => reopen.click());
      prior.focus();
      await act(async () => {
        getDismiss().focus();
        view1.container.querySelector<HTMLButtonElement>('#drop-prior')!.click();
      });
      await act(async () => {
        getDismiss().click();
      });
      assert.equal(document.activeElement, fallback, 'falls back when prior element is disconnected');

      // Escape while focused on an outside element keeps focus unchanged
      await act(async () => reopen.click());
      fallback.focus();
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(document.activeElement, fallback, 'outside Escape leaves focus unchanged');
    } finally {
      await view1.unmount();
    }

    // 2. Without fallbackFocusRef -> falls back to main#main-content
    const view2 = await mountElement(<Harness withFallback={false} withMain />);
    t.after(() => view2.unmount());
    try {
      const dismissBtn = view2.container.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss notification"]'
      )!;
      (document.activeElement as HTMLElement)?.blur();
      await act(async () => {
        dismissBtn.focus();
        dismissBtn.click();
      });
      assert.equal(
        document.activeElement?.id,
        'main-content',
        'falls back to main#main-content when fallbackFocusRef is omitted'
      );
    } finally {
      await view2.unmount();
    }
  });
});
