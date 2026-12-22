import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';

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

describe('App LIFO undo stack and storage fallback', () => {
  const originalConsoleError = console.error;
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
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
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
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

  it('mounts in a single React commit when hidden storage is empty', async () => {
    const phases: string[] = [];
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <React.Profiler id="App" onRender={(_id, phase) => { phases.push(phase); }}>
          <App />
        </React.Profiler>
      )
    );

    assert.deepEqual(phases, ['mount'], 'App should mount in a single commit with empty storage');
    assert.equal(getHiddenTrigger(), null, 'no hidden trigger when storage is empty');
    assert.ok(getHideButtons().length > 0, 'venue cards render on mount');

    await act(async () => root.unmount());
  });

  it('mounts in a single commit with pre-populated hidden IDs and never renders them in Commit #1', async () => {
    // Identify two venues that appear in the initial visible list when nothing is hidden.
    const probeRoot = createRoot(container);
    await act(async () => probeRoot.render(<App />));
    const initialNames = getHideButtons()
      .slice(0, 2)
      .map((btn) => btn.getAttribute('aria-label')!.replace(/^Hide /, ''));
    const hiddenIds = initialNames.map((name) => {
      const venue = VENUES.find((v) => v.name === name);
      assert.ok(venue, `expected venue "${name}" in catalog`);
      return venue.id;
    });
    await act(async () => probeRoot.unmount());

    globalThis.localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify(hiddenIds));

    const phases: string[] = [];
    const hiddenPresentInCommit1: string[] = [];
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <React.Profiler
          id="App"
          onRender={(_id, phase) => {
            phases.push(phase);
            if (phases.length === 1) {
              const renderedLabels = new Set(
                getHideButtons().map((btn) => btn.getAttribute('aria-label')!.replace(/^Hide /, ''))
              );
              for (const name of initialNames) {
                if (renderedLabels.has(name)) {
                  hiddenPresentInCommit1.push(name);
                }
              }
            }
          }}
        >
          <App />
        </React.Profiler>
      )
    );

    assert.deepEqual(phases, ['mount'], 'App should mount in a single commit with pre-populated hidden IDs');
    assert.deepEqual(hiddenPresentInCommit1, [], 'pre-populated hidden venues must not appear in Commit #1 DOM');
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 2 hidden places');

    await act(async () => root.unmount());
  });

  it('mounts safely in a single commit when localStorage.getItem throws', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem() {
          throw new Error('SecurityError: storage access denied');
        },
        setItem() {
          throw new Error('SecurityError: storage access denied');
        },
        removeItem() {
          throw new Error('SecurityError: storage access denied');
        },
        clear() {},
      },
      configurable: true,
      writable: true,
    });

    const phases: string[] = [];
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <React.Profiler id="App" onRender={(_id, phase) => { phases.push(phase); }}>
          <App />
        </React.Profiler>
      )
    );

    assert.deepEqual(phases, ['mount'], 'App should mount in a single commit when localStorage.getItem throws');
    assert.equal(getHiddenTrigger(), null, 'blocked storage falls back to 0 hidden venues');
    assert.ok(getHideButtons().length > 0, 'venue cards still render when localStorage is blocked');

    await act(async () => root.unmount());
  });

  it('mounts safely in a single commit when hidden storage contains malformed JSON', async () => {
    globalThis.localStorage.setItem('dining_arbitrage_hidden_venues_v1', '{malformed-json');

    const phases: string[] = [];
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <React.Profiler id="App" onRender={(_id, phase) => { phases.push(phase); }}>
          <App />
        </React.Profiler>
      )
    );

    assert.deepEqual(phases, ['mount'], 'App should mount in a single commit with malformed JSON');
    assert.equal(getHiddenTrigger(), null, 'malformed JSON falls back to 0 hidden venues');
    assert.ok(getHideButtons().length > 0, 'venue cards render normally with malformed JSON');

    await act(async () => root.unmount());
  });

  it('hides the header badge and prunes localStorage when stored hidden IDs are all orphaned', async () => {
    globalThis.localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify(['removed-venue-1', 'removed-venue-2'])
    );

    const phases: string[] = [];
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <React.Profiler id="App" onRender={(_id, phase) => { phases.push(phase); }}>
          <App />
        </React.Profiler>
      )
    );

    assert.deepEqual(phases, ['mount'], 'App should mount in a single commit when pruning orphaned IDs');
    assert.equal(getHiddenTrigger(), null, 'header badge should be hidden when all stored IDs are orphaned');
    assert.equal(
      globalThis.localStorage.getItem('dining_arbitrage_hidden_venues_v1'),
      JSON.stringify([]),
      'orphaned IDs should be pruned from localStorage'
    );

    await act(async () => root.unmount());
  });

  it('reconciles duplicate and orphaned stored hidden IDs and clears cleanly after unhiding', async () => {
    const validVenue = VENUES[0];
    globalThis.localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify([validVenue.id, 'removed-venue-1', validVenue.id])
    );

    const root = createRoot(container);
    await act(async () => root.render(<App />));

    // Header badge reflects only the single unique valid hidden venue.
    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');
    assert.equal(
      globalThis.localStorage.getItem('dining_arbitrage_hidden_venues_v1'),
      JSON.stringify([validVenue.id])
    );

    // Open HiddenPlacesModal and verify modal count matches header badge.
    await act(async () => getHiddenTrigger()!.click());
    const unhideButtons = Array.from(container.querySelectorAll('[role="dialog"] button')).filter(
      (b) => b.textContent?.trim() === 'Unhide'
    ) as HTMLButtonElement[];
    assert.equal(unhideButtons.length, 1, 'modal lists the single valid hidden venue');

    // Unhide the valid venue -> header badge disappears cleanly.
    await act(async () => unhideButtons[0].click());
    assert.equal(getHiddenTrigger(), null, 'header badge disappears after unhiding the only valid venue');
    assert.equal(
      globalThis.localStorage.getItem('dining_arbitrage_hidden_venues_v1'),
      JSON.stringify([])
    );

    await act(async () => root.unmount());
  });

  it('keeps header badge aligned with modal list on cross-tab storage event with orphaned and duplicate IDs', async () => {
    const validVenue = VENUES[0];
    const root = createRoot(container);
    await act(async () => root.render(<App />));

    assert.equal(getHiddenTrigger(), null);

    globalThis.localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify(['stale-tab-orphan', validVenue.id, validVenue.id])
    );
    await act(async () => {
      window.dispatchEvent(
        new window.StorageEvent('storage', { key: 'dining_arbitrage_hidden_venues_v1' })
      );
    });

    assert.equal(getHiddenTrigger()?.getAttribute('aria-label'), 'Manage 1 hidden place');
    assert.equal(
      globalThis.localStorage.getItem('dining_arbitrage_hidden_venues_v1'),
      JSON.stringify([validVenue.id])
    );

    await act(async () => root.unmount());
  });
});
