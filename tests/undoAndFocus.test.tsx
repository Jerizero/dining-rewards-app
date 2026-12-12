import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { UndoToast } from '../src/components/UndoToast';
import { App } from '../src/App';
import { HIDDEN_KEY, getHiddenVenueIds } from '../src/utils/storage';

function createMemoryStorage(options?: { throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options?.throwOnSet) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

describe('UndoToast timer stability', () => {
  it('does not reset the 4000ms timer on parent re-renders with a new inline onDismiss', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });

    let rerenderParent = () => {};
    const dismissCalls: number[] = [];

    function Parent() {
      const [tick, setTick] = useState(0);
      rerenderParent = () => setTick((n) => n + 1);
      return (
        <UndoToast
          message={`Hidden "Venue" (${tick})`}
          onUndo={() => {}}
          onDismiss={() => {
            dismissCalls.push(tick);
          }}
          resetKey={1}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Parent />));

    // Advance 2500ms and trigger unrelated parent re-renders with fresh inline callbacks.
    await act(async () => {
      t.mock.timers.tick(2500);
    });
    await act(async () => rerenderParent());
    await act(async () => {
      t.mock.timers.tick(1000);
    });
    await act(async () => rerenderParent());

    assert.equal(dismissCalls.length, 0, 'should not dismiss before 4000ms');

    // Advancing the remaining 500ms should trigger onDismiss with the latest closure (tick === 2).
    await act(async () => {
      t.mock.timers.tick(500);
    });
    assert.deepEqual(dismissCalls, [2], 'dismisses at 4000ms using latest callback');

    await act(async () => root.unmount());
    container.remove();
  });

  it('resets the 4000ms timer when resetKey changes', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });

    let setKey: (k: number) => void = () => {};
    let dismissCount = 0;

    function Parent() {
      const [resetKey, setResetKey] = useState(1);
      setKey = setResetKey;
      return (
        <UndoToast
          message={`Hidden "Item ${resetKey}"`}
          onUndo={() => {}}
          onDismiss={() => {
            dismissCount += 1;
          }}
          resetKey={resetKey}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Parent />));

    await act(async () => {
      t.mock.timers.tick(3000);
    });
    await act(async () => setKey(2));

    // 1000ms after resetKey changed (4000ms total since mount) must NOT dismiss yet.
    await act(async () => {
      t.mock.timers.tick(1000);
    });
    assert.equal(dismissCount, 0, 'timer restarted on resetKey change');

    // 3000ms later (4000ms after resetKey change) must dismiss once.
    await act(async () => {
      t.mock.timers.tick(3000);
    });
    assert.equal(dismissCount, 1, 'dismisses 4000ms after resetKey change');

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('App LIFO undo stack, storage fallback, and focus return', () => {
  const originalConsoleError = console.error;
  let container: HTMLDivElement;

  beforeEach(() => {
    console.error = () => {};
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    console.error = originalConsoleError;
    container.remove();
  });

  function getHideButtons(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Hide "]'));
  }

  function getUndoButton(): HTMLButtonElement | null {
    return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Undo'
    ) ?? null;
  }

  function getHiddenTrigger(): HTMLButtonElement | null {
    return container.querySelector<HTMLButtonElement>('button[aria-label^="Manage "]');
  }

  function getNearMeButton(): HTMLButtonElement | null {
    return Array.from(container.querySelectorAll<HTMLButtonElement>('header button')).find(
      (b) => b.textContent?.includes('Near Me')
    ) ?? null;
  }

  it('restores multiple hidden venues in LIFO order', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    const firstBtn = getHideButtons()[0];
    const firstName = firstBtn.getAttribute('aria-label')!.replace(/^Hide /, '');
    await act(async () => firstBtn.click());

    const secondBtn = getHideButtons()[0];
    const secondName = secondBtn.getAttribute('aria-label')!.replace(/^Hide /, '');
    assert.notEqual(firstName, secondName);
    await act(async () => secondBtn.click());

    // Toast shows the most recently hidden venue (secondName).
    assert.ok(container.textContent?.includes(`Hidden "${secondName}"`), 'toast shows second venue');
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 2 hidden places');

    // First Undo restores secondName and reveals firstName in the toast.
    await act(async () => getUndoButton()!.click());
    assert.ok(container.textContent?.includes(`Hidden "${firstName}"`), 'toast falls back to first venue');
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');

    // Second Undo restores firstName and dismisses the toast.
    await act(async () => getUndoButton()!.click());
    assert.equal(getUndoButton(), null, 'toast dismissed after stack empties');
    assert.equal(getHiddenTrigger(), null, 'hidden trigger unmounts when count reaches 0');

    await act(async () => root.unmount());
  });

  it('keeps both hidden venues in React state when localStorage.setItem throws QuotaExceededError', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    const root = createRoot(container);
    await act(async () => root.render(<App />));

    await act(async () => getHideButtons()[0].click());
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');

    await act(async () => getHideButtons()[0].click());
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 2 hidden places');

    // Undo one still leaves 1 hidden venue in state.
    await act(async () => getUndoButton()!.click());
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');

    await act(async () => root.unmount());
  });

  it('moves focus to Near Me button when HiddenPlacesModal closes after unhiding the last venue', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    // Hide one venue.
    await act(async () => getHideButtons()[0].click());

    // Focus and click the hidden-places trigger button in the header.
    const trigger = getHiddenTrigger()!;
    trigger.focus();
    assert.equal(document.activeElement, trigger);
    await act(async () => trigger.click());

    // Unhide the only venue inside the modal -> header trigger unmounts.
    const unhideBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === 'Unhide'
    )!;
    await act(async () => unhideBtn.click());
    assert.equal(getHiddenTrigger(), null, 'header trigger unmounted when hidden count hit 0');

    // Close the modal -> focus should land on Near Me button instead of document.body.
    const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Close hidden places dialog"]')!;
    await act(async () => closeBtn.click());

    const nearMeBtn = getNearMeButton()!;
    assert.equal(document.activeElement, nearMeBtn, 'focus falls back to Near Me button');

    await act(async () => root.unmount());
  });

  it('moves focus to Near Me button and clears undo toast on Unhide All Places', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    // Hide two venues.
    await act(async () => getHideButtons()[0].click());
    await act(async () => getHideButtons()[0].click());
    assert.ok(getUndoButton(), 'undo toast is visible');

    // Open HiddenPlacesModal from the header trigger.
    const trigger = getHiddenTrigger()!;
    trigger.focus();
    await act(async () => trigger.click());

    // Click "Unhide All Places".
    const restoreAllBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.includes('Unhide All Places')
    )!;
    await act(async () => restoreAllBtn.click());

    assert.equal(getHiddenTrigger(), null, 'header trigger unmounted');
    assert.equal(getUndoButton(), null, 'undo toast cleared on restore all');
    assert.equal(document.activeElement, getNearMeButton(), 'focus falls back to Near Me button');

    await act(async () => root.unmount());
  });

  it('returns focus to the hidden-places trigger when still connected after closing modal', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    // Hide two venues.
    await act(async () => getHideButtons()[0].click());
    await act(async () => getHideButtons()[0].click());

    const trigger = getHiddenTrigger()!;
    trigger.focus();
    await act(async () => trigger.click());

    // Unhide only one venue so the header trigger stays mounted.
    const unhideBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === 'Unhide'
    )!;
    await act(async () => unhideBtn.click());
    assert.ok(getHiddenTrigger(), 'header trigger remains mounted');

    const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Close hidden places dialog"]')!;
    await act(async () => closeBtn.click());

    assert.equal(document.activeElement, trigger, 'focus returns to connected hidden-places trigger');

    await act(async () => root.unmount());
  });

  it('syncs hidden venues from cross-tab storage events so hiding in another tab is not overwritten', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    // Simulate Tab A hiding venue 'v1' in localStorage and firing a cross-tab storage event.
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(['v1']));
    const syncEvent = new window.StorageEvent('storage', { key: HIDDEN_KEY });
    await act(async () => {
      window.dispatchEvent(syncEvent);
    });

    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');

    // Now Tab B hides another venue; both 'v1' and the newly hidden venue must be saved.
    await act(async () => getHideButtons()[0].click());

    const persisted = getHiddenVenueIds();
    assert.equal(persisted.length, 2, 'preserves venue hidden by Tab A alongside Tab B hide');
    assert.ok(persisted.includes('v1'), 'Tab A hidden venue remains persisted');
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 2 hidden places');

    // Simulate another tab calling localStorage.clear() (storage event with key === null).
    localStorage.clear();
    const clearEvent = new window.StorageEvent('storage', { key: null });
    await act(async () => {
      window.dispatchEvent(clearEvent);
    });

    assert.equal(getHiddenTrigger(), null, 'clears hidden state on storage clear event');
    assert.equal(getUndoButton(), null, 'clears stale undo toast when hidden state is cleared');

    await act(async () => root.unmount());
  });

  it('falls back to an enabled header button when Near Me is disabled during location lookup', async () => {
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    let resolvePosition: ((pos: GeolocationPosition) => void) | null = null;
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition(success: (pos: GeolocationPosition) => void) {
          resolvePosition = success;
        },
      },
      configurable: true,
    });

    try {
      const root = createRoot(container);
      await act(async () => root.render(<App />));

      // Hide one venue.
      await act(async () => getHideButtons()[0].click());

      // Start a pending geolocation lookup so the Near Me button becomes disabled.
      const nearMeBtn = getNearMeButton()!;
      await act(async () => nearMeBtn.click());
      assert.equal(nearMeBtn.disabled, true, 'Near Me button is disabled while locating');

      // Open HiddenPlacesModal from the header trigger.
      const trigger = getHiddenTrigger()!;
      trigger.focus();
      await act(async () => trigger.click());

      // Unhide the only venue so the header trigger unmounts.
      const unhideBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
        (b) => b.textContent?.trim() === 'Unhide'
      )!;
      await act(async () => unhideBtn.click());
      assert.equal(getHiddenTrigger(), null, 'header trigger unmounted');

      // Close the modal while Near Me is still disabled -> focus should land on an enabled header button (Improve), not body or disabled Near Me.
      const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Close hidden places dialog"]')!;
      await act(async () => closeBtn.click());

      const improveBtn = container.querySelector<HTMLButtonElement>('header button[aria-label="Improve"]')!;
      assert.equal(document.activeElement, improveBtn, 'focus falls back to enabled Improve button while Near Me is disabled');

      // Clean up pending callback before unmount.
      resolvePosition?.({
        coords: { latitude: 40.7128, longitude: -74.006 } as GeolocationCoordinates,
        timestamp: Date.now(),
      } as GeolocationPosition);
      await act(async () => root.unmount());
    } finally {
      if (originalGeolocation) {
        Object.defineProperty(navigator, 'geolocation', originalGeolocation);
      } else {
        delete (navigator as unknown as Record<string, unknown>).geolocation;
      }
    }
  });
});
