import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { VIEW_STATE_KEY, getLocalDateKey } from '../src/utils/storage';

type GeoSuccess = (pos: { coords: { latitude: number; longitude: number } }) => void;
type GeoError = (e: { code: number; PERMISSION_DENIED: number; TIMEOUT?: number }) => void;

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    writable: true,
    value,
  });
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function installGeolocation(impl: (ok: GeoSuccess, err: GeoError) => void) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(ok: GeoSuccess, err: GeoError) {
        impl(ok, err);
      },
    },
  });
}

async function mountApp(options?: { strictMode?: boolean }): Promise<{
  container: HTMLDivElement;
  root: Root;
  unmount: () => Promise<void>;
}> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const tree = options?.strictMode ? (
    <React.StrictMode>
      <App />
    </React.StrictMode>
  ) : (
    <App />
  );
  await act(async () => {
    root.render(tree);
  });
  return {
    container,
    root,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function getSearchInput(container: HTMLElement): HTMLInputElement {
  const el = container.querySelector<HTMLInputElement>(
    'input[aria-label="Search spot, dish, or neighborhood"]'
  );
  assert.ok(el, 'search input should exist');
  return el;
}

function getSortButton(container: HTMLElement): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>(
    'button[aria-label*="Switch to Closest"], button[aria-label*="Switch to Top %"], button[aria-label="Locating to sort by closest"]'
  );
  assert.ok(btn, 'sort toggle button should exist');
  return btn;
}

function getOpenNowButton(container: HTMLElement): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll<HTMLButtonElement>('search button')).find(
    (b) => b.textContent?.trim() === 'Open'
  );
  assert.ok(btn, 'Open Now toggle should exist');
  return btn;
}

function getWalletButton(container: HTMLElement): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>('header button[aria-label^="Wallet "]');
  assert.ok(btn, 'Wallet button should exist');
  return btn;
}

function getRentDaySwitch(dialog: Element): HTMLButtonElement {
  const btn = dialog.querySelector<HTMLButtonElement>('button[role="switch"][aria-label*="Rent Day"]');
  assert.ok(btn, 'Rent Day switch should exist in WalletModal');
  return btn;
}

function getUnverifiedBiltButton(container: HTMLElement): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll<HTMLButtonElement>('search button')).find(
    (b) => b.textContent?.includes('Include unverified Bilt')
  );
  assert.ok(btn, 'Include unverified Bilt button should exist');
  return btn;
}

describe('Reset feed scroll to top on user-driven filter changes', () => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
  const originalScrollTo = window.scrollTo;

  let scrollCalls: unknown[];

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    });
    setScrollY(0);
    scrollCalls = [];
    window.scrollTo = ((arg: unknown) => {
      scrollCalls.push(arg);
      if (typeof arg === 'object' && arg !== null && 'top' in arg && typeof (arg as ScrollToOptions).top === 'number') {
        setScrollY((arg as ScrollToOptions).top!);
      } else if (typeof arg === 'number') {
        setScrollY(arg);
      }
    }) as typeof window.scrollTo;
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
    if (originalGeolocation) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocation);
    } else {
      delete (navigator as unknown as Record<string, unknown>).geolocation;
    }
    if (originalScrollY) {
      Object.defineProperty(window, 'scrollY', originalScrollY);
    } else {
      setScrollY(0);
    }
    window.scrollTo = originalScrollTo;
  });

  it('calls window.scrollTo({ top: 0, behavior: "auto" }) for every user-driven filter, sort, Rent Day, and Reset change when scrolled down', async () => {
    installGeolocation((ok) => {
      ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = getSearchInput(container);
      const cuisinesTrigger = container.querySelector<HTMLButtonElement>('button[aria-label$=", filter cuisines"]')!;
      const areasTrigger = container.querySelector<HTMLButtonElement>('button[aria-label$=", filter areas"]')!;
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      assert.ok(cuisinesTrigger, 'Cuisines popover trigger should exist');
      assert.ok(areasTrigger, 'Areas popover trigger should exist');

      const togglePopoverOption = async (
        trigger: HTMLButtonElement,
        dialogLabel: string,
        optionLabel: string,
        stepLabel: string
      ) => {
        await act(async () => {
          trigger.click();
        });
        const dialog = container.querySelector(`[role="dialog"][aria-label="${dialogLabel}"]`);
        assert.ok(dialog, `${dialogLabel} popover should open`);
        const checkbox = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
          (input) => input.closest('label')?.textContent?.includes(optionLabel)
        );
        assert.ok(checkbox, `${optionLabel} checkbox should exist in ${dialogLabel}`);
        await expectScrollReset(stepLabel, () => checkbox.click());
        await act(async () => {
          trigger.click();
        });
      };

      const expectScrollReset = async (label: string, action: () => void) => {
        setScrollY(640);
        const before = scrollCalls.length;
        await act(async () => {
          action();
        });
        assert.equal(scrollCalls.length, before + 1, `${label} should trigger window.scrollTo once`);
        assert.deepEqual(scrollCalls[scrollCalls.length - 1], { top: 0, behavior: 'auto' }, `${label} should scroll instantly to top`);
        assert.equal(window.scrollY, 0, `${label} should leave scrollY at 0`);
      };

      await expectScrollReset('search input', () => setInputValue(searchInput, 'ramen'));
      await togglePopoverOption(cuisinesTrigger, 'Filter cuisines', 'Japanese', 'cuisine popover');
      await togglePopoverOption(areasTrigger, 'Filter areas', 'SoHo', 'neighborhood popover');
      await expectScrollReset('Open Now toggle', () => getOpenNowButton(container).click());
      await expectScrollReset('rewards program dropdown', () => setSelectValue(programSelect, 'inKind'));
      await expectScrollReset('Include unverified Bilt toggle', () => getUnverifiedBiltButton(container).click());
      await expectScrollReset('Closest sort toggle', () => getSortButton(container).click());
      await expectScrollReset('Top % sort toggle', () => getSortButton(container).click());

      // Rent Day toggle now lives inside WalletModal
      await act(async () => {
        getWalletButton(container).click();
      });
      const walletDialog = container.querySelector('[role="dialog"]');
      assert.ok(walletDialog, 'WalletModal opens');
      await expectScrollReset('Rent Day toggle', () => getRentDaySwitch(walletDialog).click());
      const closeWalletBtn = walletDialog.querySelector<HTMLButtonElement>('button[aria-label^="Close"]');
      assert.ok(closeWalletBtn, 'WalletModal close button should exist');
      await act(async () => {
        closeWalletBtn.click();
      });

      // FilterBar Reset scrolls to top and keeps focus on search input
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'FilterBar Reset button should be visible');
      resetBtn.focus();
      await expectScrollReset('FilterBar Reset', () => resetBtn.click());
      assert.equal(document.activeElement, searchInput, 'FilterBar Reset keeps focus on search input');
    } finally {
      await unmount();
    }
  });

  it('scrolls once on rapid repeat typing when scrolled down and skips scrollTo while already at 0, keeping focus on search input', async () => {
    const { container, unmount } = await mountApp();
    try {
      const searchInput = getSearchInput(container);
      searchInput.focus();
      setScrollY(900);

      await act(async () => {
        setInputValue(searchInput, 'p');
      });
      assert.equal(scrollCalls.length, 1, 'first keystroke while scrolled down triggers scrollTo');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(window.scrollY, 0);
      assert.equal(document.activeElement, searchInput, 'focus remains on search input after first keystroke');

      await act(async () => {
        setInputValue(searchInput, 'pi');
      });
      await act(async () => {
        setInputValue(searchInput, 'piz');
      });
      await act(async () => {
        setInputValue(searchInput, 'pizza');
      });

      assert.equal(scrollCalls.length, 1, 'subsequent keystrokes at scrollY === 0 do not call scrollTo again');
      assert.equal(document.activeElement, searchInput, 'focus remains on search input across rapid typing');
    } finally {
      await unmount();
    }
  });

  it('does not call window.scrollTo on initial mount with persisted filters in localStorage (including under React.StrictMode)', async () => {
    localStorage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        searchQuery: 'sushi',
        selectedCuisine: 'Japanese',
        selectedNeighborhood: 'SoHo',
        openNowOnly: true,
        platformFilter: 'inKind',
        sortMode: 'top-reward',
        isRentDay: true,
        rentDayDate: getLocalDateKey(),
        includeUnverifiedBilt: true,
      })
    );
    setScrollY(750);

    const { unmount } = await mountApp({ strictMode: true });
    try {
      assert.equal(scrollCalls.length, 0, 'initial hydration with persisted filters must not scroll');
      assert.equal(window.scrollY, 750, 'scroll position stays untouched on initial mount');
    } finally {
      await unmount();
    }
  });

  it('does not call window.scrollTo when cross-tab storage events update or clear VIEW_STATE_KEY', async () => {
    const { container, unmount } = await mountApp();
    try {
      setScrollY(820);

      localStorage.setItem(
        VIEW_STATE_KEY,
        JSON.stringify({
          searchQuery: 'pasta',
          selectedCuisine: 'Italian',
          selectedNeighborhood: 'West Village',
          openNowOnly: false,
          platformFilter: 'all',
          sortMode: 'top-reward',
          isRentDay: false,
          rentDayDate: getLocalDateKey(),
          includeUnverifiedBilt: false,
        })
      );

      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: VIEW_STATE_KEY,
          })
        );
      });

      assert.equal(getSearchInput(container).value, 'pasta', 'cross-tab storage event updates searchQuery');
      assert.equal(scrollCalls.length, 0, 'cross-tab VIEW_STATE_KEY sync must not scroll');
      assert.equal(window.scrollY, 820);

      // Simulate storage.clear() from another tab (key === null)
      localStorage.clear();
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: null,
          })
        );
      });

      assert.equal(getSearchInput(container).value, '', 'cross-tab clear resets searchQuery');
      assert.equal(scrollCalls.length, 0, 'cross-tab storage clear must not scroll');
      assert.equal(window.scrollY, 820);
    } finally {
      await unmount();
    }
  });

  it('does not call window.scrollTo when disabling the Bilt card in WalletModal turns off isRentDay', async () => {
    localStorage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        isRentDay: true,
        rentDayDate: getLocalDateKey(),
      })
    );
    const { container, unmount } = await mountApp();
    try {
      assert.ok(
        container.querySelector('header button[aria-label="Rent Day 2x, Bilt bonus active"]'),
        'Header shows active Rent Day 2x badge initially'
      );

      setScrollY(680);

      await act(async () => {
        getWalletButton(container).click();
      });

      const dialog = container.querySelector('[role="dialog"]');
      assert.ok(dialog, 'WalletModal opens');
      assert.equal(getRentDaySwitch(dialog).getAttribute('aria-checked'), 'true', 'Rent Day starts active');
      const biltToggle = dialog.querySelector<HTMLButtonElement>(
        'button[aria-label^="Disable "][aria-label*="Bilt"]'
      );
      assert.ok(biltToggle, 'Bilt card toggle should exist in WalletModal');
      assert.equal(biltToggle.getAttribute('aria-pressed'), 'true', 'Bilt card starts enabled');

      await act(async () => {
        biltToggle.click();
      });

      assert.equal(getRentDaySwitch(dialog).getAttribute('aria-checked'), 'false', 'Rent Day disables when Bilt card is disabled');
      assert.equal(
        container.querySelector('header button[aria-label="Rent Day 2x, Bilt bonus active"]'),
        null,
        'Header clears active Rent Day 2x badge when Bilt card is disabled'
      );
      assert.equal(scrollCalls.length, 0, 'wallet-driven isRentDay disablement must not scroll');
      assert.equal(window.scrollY, 680);
    } finally {
      await unmount();
    }
  });

  it('preserves scroll position and pendingFeedFocus during Load 40 More Spots, hide, and undo hide', async () => {
    const { container, unmount } = await mountApp();
    try {
      setScrollY(1100);

      // Load 40 More Spots
      const loadMoreBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
        b.textContent?.includes('Load 40 More Spots')
      );
      assert.ok(loadMoreBtn, 'Load 40 More Spots button should exist');
      await act(async () => {
        loadMoreBtn.click();
      });
      assert.equal(container.querySelectorAll('article').length, 80, 'loads 40 more spots');
      assert.equal(scrollCalls.length, 0, 'Load 40 More Spots must not scroll');
      assert.equal(window.scrollY, 1100);

      // Hide first venue -> focus moves to next venue link without scrolling
      const primaryLinksBefore = Array.from(
        container.querySelectorAll<HTMLElement>('[data-venue-primary-link]')
      );
      const firstId = primaryLinksBefore[0].getAttribute('data-venue-primary-link');
      const secondId = primaryLinksBefore[1].getAttribute('data-venue-primary-link');
      assert.ok(firstId && secondId);

      const firstHideBtn = container.querySelector<HTMLButtonElement>('article button[aria-label^="Hide "]')!;
      await act(async () => {
        firstHideBtn.click();
      });

      assert.equal(scrollCalls.length, 0, 'hiding a venue must not scroll');
      assert.equal(window.scrollY, 1100);
      assert.equal(
        (document.activeElement as HTMLElement | null)?.getAttribute('data-venue-primary-link'),
        secondId,
        'pendingFeedFocus moves focus to the next venue primary link after hide'
      );

      // Undo hide -> focus returns to restored venue link without scrolling
      const undoBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Undo'
      );
      assert.ok(undoBtn, 'Undo button should render in UndoToast');
      await act(async () => {
        undoBtn.click();
      });

      assert.equal(scrollCalls.length, 0, 'undoing a hide must not scroll');
      assert.equal(window.scrollY, 1100);
      assert.equal(
        (document.activeElement as HTMLElement | null)?.getAttribute('data-venue-primary-link'),
        firstId,
        'pendingFeedFocus restores focus to the unhidden venue primary link'
      );
    } finally {
      await unmount();
    }
  });

  it('scrolls to top and focuses main#main-content on empty-state Reset All Filters and filter relaxation', async () => {
    const { container, unmount } = await mountApp();
    try {
      const searchInput = getSearchInput(container);
      const main = container.querySelector<HTMLElement>('main#main-content')!;

      // Enter empty state via search query
      await act(async () => {
        setInputValue(searchInput, 'zzzz-no-venue-matches-this-query');
      });

      // Empty-state one-tap search relaxation
      const relaxSearchBtn = Array.from(main.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.trim().startsWith('Clear "')
      );
      assert.ok(relaxSearchBtn, 'one-tap Clear search relaxation button renders');

      setScrollY(520);
      scrollCalls.length = 0;
      relaxSearchBtn.focus();

      await act(async () => {
        relaxSearchBtn.click();
      });

      assert.equal(scrollCalls.length, 1, 'empty-state filter relaxation scrolls to top');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(document.activeElement, main, 'empty-state filter relaxation focuses main#main-content');

      // Enter empty state again and click Reset All Filters
      await act(async () => {
        setInputValue(searchInput, 'zzzz-no-venue-matches-this-query');
      });
      const resetAllBtn = Array.from(main.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Reset All Filters'
      );
      assert.ok(resetAllBtn, 'Reset All Filters button renders in empty state');

      setScrollY(480);
      scrollCalls.length = 0;
      resetAllBtn.focus();

      await act(async () => {
        resetAllBtn.click();
      });

      assert.equal(scrollCalls.length, 1, 'empty-state Reset All Filters scrolls to top');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(document.activeElement, main, 'empty-state Reset All Filters focuses main#main-content');
    } finally {
      await unmount();
    }
  });

  it('does not throw or trigger late scroll calls when unmounting during pending geolocation or when window.scrollTo is unavailable', async () => {
    let pendingResolve: GeoSuccess | null = null;
    installGeolocation((ok) => {
      pendingResolve = ok;
    });

    const { container, unmount } = await mountApp();
    setScrollY(600);

    await act(async () => {
      getSortButton(container).click();
    });
    assert.ok(pendingResolve, 'geolocation request is pending');

    await unmount();

    // Resolving geolocation after unmount must not throw or scroll
    await act(async () => {
      pendingResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
    });
    assert.equal(scrollCalls.length, 0, 'no late scrollTo call after unmount');

    // Minimal DOM environment without window.scrollTo does not throw
    (window as unknown as Record<string, unknown>).scrollTo = undefined;
    const second = await mountApp();
    try {
      setScrollY(500);
      await act(async () => {
        setInputValue(getSearchInput(second.container), 'tacos');
      });
      assert.equal(getSearchInput(second.container).value, 'tacos');
    } finally {
      await second.unmount();
    }
  });

  it('does not leave pendingFilterScrollResetRef set when a filter is set to its current value', async () => {
    const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    let pendingResumeResolve: GeoSuccess | null = null;
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async () => ({ state: 'granted' }),
      },
    });
    installGeolocation((ok) => {
      pendingResumeResolve = ok;
    });
    localStorage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        sortMode: 'closest',
      })
    );

    const { container, unmount } = await mountApp();
    try {
      // Wait for resumeClosestLocation to pass permissions.query and await geolocation
      await act(async () => {
        await Promise.resolve();
      });
      assert.ok(pendingResumeResolve, 'resumeClosestLocation should be awaiting geolocation');

      const searchInput = getSearchInput(container);
      const cuisinesTrigger = container.querySelector<HTMLButtonElement>('button[aria-label$=", filter cuisines"]')!;
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;

      setScrollY(640);
      scrollCalls.length = 0;

      // Re-setting filters to the exact values they already have must not arm scroll reset
      await act(async () => {
        setInputValue(searchInput, '');
        setSelectValue(programSelect, 'all');
      });
      assert.equal(scrollCalls.length, 0, 'no-op filter updates must not scroll');

      // Later unrelated effectiveSortMode update (auto-resumed geolocation) must not scroll either
      await act(async () => {
        pendingResumeResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });
      assert.equal(
        scrollCalls.length,
        0,
        'later unrelated filter-effect run must not scroll after no-op filter updates'
      );
      assert.equal(window.scrollY, 640, 'scroll position stays untouched');

      // A genuine user filter change afterwards still scrolls to top as expected
      await act(async () => {
        cuisinesTrigger.click();
      });
      const cuisinesDialog = container.querySelector('[role="dialog"][aria-label="Filter cuisines"]')!;
      const japaneseCheckbox = Array.from(cuisinesDialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
        (input) => input.closest('label')?.textContent?.includes('Japanese')
      )!;
      await act(async () => {
        japaneseCheckbox.click();
      });
      assert.equal(scrollCalls.length, 1, 'real user filter change still scrolls to top');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(window.scrollY, 0);
    } finally {
      await unmount();
      if (originalPermissions) {
        Object.defineProperty(navigator, 'permissions', originalPermissions);
      } else {
        delete (navigator as unknown as Record<string, unknown>).permissions;
      }
    }
  });

  it('resets scroll to top when clicking Closest while scrolled down and geolocation resolves asynchronously, and skips scroll when geolocation is denied', async () => {
    let pendingOk: GeoSuccess | null = null;
    let pendingErr: GeoError | null = null;
    installGeolocation((ok, err) => {
      pendingOk = ok;
      pendingErr = err;
    });

    const { container, unmount } = await mountApp();
    try {
      setScrollY(1400);
      scrollCalls.length = 0;

      // Click Closest while scrolled down; geolocation stays pending
      await act(async () => {
        getSortButton(container).click();
      });
      assert.ok(pendingOk && pendingErr, 'geolocation request should be pending');
      assert.equal(scrollCalls.length, 0, 'must not scroll before geolocation resolves');
      assert.equal(window.scrollY, 1400);

      // Geolocation succeeds asynchronously -> effectiveSortMode flips to closest and scrolls to top
      const resolveSuccess = pendingOk!;
      pendingOk = null;
      pendingErr = null;
      await act(async () => {
        resolveSuccess({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });

      assert.equal(scrollCalls.length, 1, 'async geolocation success after clicking Closest must scroll to top');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(window.scrollY, 0);
      assert.match(container.textContent ?? '', /sorted by proximity/);

      // Clear location back to top-reward, then test failed async geolocation while scrolled down
      const clearLocBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find(
        (b) => b.textContent?.includes('Clear location')
      );
      assert.ok(clearLocBtn, 'Clear location button should be visible');
      await act(async () => {
        clearLocBtn.click();
      });

      setScrollY(1400);
      scrollCalls.length = 0;

      await act(async () => {
        getSortButton(container).click();
      });
      assert.ok(pendingErr, 'second geolocation request should be pending');

      const resolveDenied = pendingErr!;
      pendingOk = null;
      pendingErr = null;
      await act(async () => {
        resolveDenied({ code: 1, PERMISSION_DENIED: 1 });
      });

      assert.equal(scrollCalls.length, 0, 'denied geolocation must not scroll');
      assert.equal(window.scrollY, 1400);
    } finally {
      await unmount();
    }
  });

  it('keeps Rent Day active across FilterBar Reset and only renders Reset when a resettable filter is active', async () => {
    localStorage.setItem(
      VIEW_STATE_KEY,
      JSON.stringify({
        isRentDay: true,
        rentDayDate: getLocalDateKey(),
      })
    );

    const { container, unmount } = await mountApp();
    try {
      assert.ok(
        container.querySelector('header button[aria-label="Rent Day 2x, Bilt bonus active"]'),
        'Rent Day 2x badge starts active'
      );
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'FilterBar Reset button is not shown when only Rent Day is active and all resettable filters are at defaults'
      );

      // Activate a resettable filter, scroll down, then click Reset
      const cuisinesTrigger = container.querySelector<HTMLButtonElement>('button[aria-label$=", filter cuisines"]')!;
      await act(async () => {
        cuisinesTrigger.click();
      });
      const cuisinesDialog = container.querySelector('[role="dialog"][aria-label="Filter cuisines"]')!;
      const japaneseCheckbox = Array.from(cuisinesDialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
        (input) => input.closest('label')?.textContent?.includes('Japanese')
      )!;
      await act(async () => {
        japaneseCheckbox.click();
      });

      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'FilterBar Reset button appears once a resettable filter is active');

      setScrollY(640);
      scrollCalls.length = 0;
      await act(async () => {
        resetBtn.click();
      });

      assert.equal(scrollCalls.length, 1, 'Reset scrolls to top when a resettable filter changes');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(window.scrollY, 0);
      assert.equal(cuisinesTrigger.textContent?.trim(), 'All Cuisines', 'resettable filter resets to default');
      assert.ok(
        container.querySelector('header button[aria-label="Rent Day 2x, Bilt bonus active"]'),
        'Reset preserves Rent Day state (isRentDay is not in RESETTABLE_VIEW_FIELDS)'
      );
    } finally {
      await unmount();
    }
  });
});
