import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { UndoToast } from '../src/components/UndoToast';
import { App } from '../src/App';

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

describe('App LIFO undo stack and storage fallback', () => {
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

  it('removes a venue from the undo stack when unhidden via HiddenPlacesModal and clears toast on Unhide All', async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    const firstBtn = getHideButtons()[0];
    const firstName = firstBtn.getAttribute('aria-label')!.replace(/^Hide /, '');
    await act(async () => firstBtn.click());

    const secondBtn = getHideButtons()[0];
    const secondName = secondBtn.getAttribute('aria-label')!.replace(/^Hide /, '');
    await act(async () => secondBtn.click());

    assert.ok(container.textContent?.includes(`Hidden "${secondName}"`), 'toast shows second venue');

    // Open HiddenPlacesModal and unhide the second venue (most recent).
    await act(async () => getHiddenTrigger()!.click());
    const modalItems = Array.from(container.querySelectorAll('[role="dialog"] button')).filter(
      (b) => b.textContent?.trim() === 'Unhide'
    ) as HTMLButtonElement[];
    assert.equal(modalItems.length, 2, 'modal lists both hidden venues');

    // Unhide the second venue individually -> toast should fall back to firstName.
    const secondRowUnhide = modalItems.find((b) =>
      b.parentElement?.textContent?.includes(secondName)
    )!;
    await act(async () => secondRowUnhide.click());
    assert.ok(
      container.textContent?.includes(`Hidden "${firstName}"`),
      'toast falls back to first venue after unhiding second in modal'
    );

    // Click Unhide All Places -> clears undo toast and hidden count.
    const restoreAllBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.includes('Unhide All Places')
    )!;
    await act(async () => restoreAllBtn.click());

    assert.equal(getHiddenTrigger(), null, 'header trigger unmounted');
    assert.equal(getUndoButton(), null, 'undo toast cleared on restore all');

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
});
