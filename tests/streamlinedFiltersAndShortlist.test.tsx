import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { Header } from '../src/components/Header';
import { VenueCard } from '../src/components/VenueCard';
import { VENUES } from '../src/data/venues';
import type { CardProfile, Venue } from '../src/types';

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

async function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Streamlined header, inline diner filters, and saved shortlist', () => {
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;

  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });
  });

  afterEach(() => {
    if (originalLocalStorage !== undefined) {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        writable: true,
        value: originalLocalStorage,
      });
    }
  });

  it('hides Rent Day in Header when Bilt is disabled, moves Improve to footer, and toggles Rent Day in WalletModal', async () => {
    const view = await mount(<App />);
    try {
      // Header has no Improve button; footer has Improve button
      const header = view.container.querySelector('header')!;
      assert.equal(header.querySelector('button[aria-label="Improve"]'), null, 'Improve is removed from Header');
      const footerImprove = view.container.querySelector('footer button[aria-label="Improve"]');
      assert.ok(footerImprove, 'Improve button renders in page footer');

      // Open WalletModal and toggle Rent Day on
      const walletBtn = header.querySelector<HTMLButtonElement>('button[aria-label="Open card wallet"]')!;
      await act(async () => walletBtn.click());

      const dialog = view.container.querySelector('[role="dialog"]')!;
      const rentDayBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label*="Bilt Rent Day"]')!;
      assert.ok(rentDayBtn, 'Rent Day toggle renders in WalletModal beside Bilt card');

      const initiallyPressed = rentDayBtn.getAttribute('aria-pressed') === 'true';
      if (!initiallyPressed) {
        await act(async () => rentDayBtn.click());
      }
      assert.equal(rentDayBtn.getAttribute('aria-pressed'), 'true');
      assert.ok(
        header.querySelector('button[aria-label="Bilt Rent Day 2x active"]'),
        'Header shows Rent Day 2x status pill when Bilt is enabled and Rent Day is active'
      );

      // Disable Bilt card -> Header hides Rent Day 2x pill and WalletModal disables Rent Day toggle
      const biltCardToggle = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find((b) =>
        b.textContent?.includes('Bilt') && !b.getAttribute('aria-label')?.includes('Rent Day')
      )!;
      assert.ok(biltCardToggle, 'Bilt card toggle renders in WalletModal');
      await act(async () => biltCardToggle.click());

      assert.equal(
        header.querySelector('button[aria-label="Bilt Rent Day 2x active"]'),
        null,
        'Header hides Rent Day 2x pill when Bilt card is disabled'
      );
      assert.equal(rentDayBtn.disabled, true, 'Rent Day toggle disables when Bilt card is disabled');
    } finally {
      await view.unmount();
    }
  });

  it('keeps at most four controls in Header and shows Rent Day 2x only when Bilt is enabled and active', async () => {
    const disabledBilt = await mount(
      <Header
        userLocation={null}
        locationLoading={false}
        onLocateMe={() => {}}
        isRentDay={true}
        isBiltEnabled={false}
        hiddenCount={2}
        onOpenHiddenModal={() => {}}
        onOpenWalletModal={() => {}}
      />
    );
    try {
      const buttons = disabledBilt.container.querySelectorAll('header button');
      assert.equal(buttons.length, 3, 'Wallet + Hidden + Near Me when Bilt is disabled');
      assert.equal(disabledBilt.container.querySelector('button[aria-label="Bilt Rent Day 2x active"]'), null);
    } finally {
      await disabledBilt.unmount();
    }
  });

  it('replaces top-right Flag with Bookmark on VenueCard and moves Flag into expanded breakdown row', async () => {
    const sampleVenue: Venue = VENUES[0];
    const sampleCards: CardProfile[] = [
      { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    ];
    let savedToggledId: string | null = null;
    let flaggedVenueId: string | null = null;

    const view = await mount(
      <VenueCard
        venue={sampleVenue}
        userCards={sampleCards}
        isRentDay={false}
        isSaved={false}
        onToggleSave={(id) => {
          savedToggledId = id;
        }}
        onHideVenue={() => {}}
        onFlagVenue={(v) => {
          flaggedVenueId = v.id;
        }}
      />
    );
    try {
      // Collapsed state: Bookmark renders, Flag does not
      const bookmarkBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Save ${sampleVenue.name} to shortlist"]`
      );
      assert.ok(bookmarkBtn, 'Bookmark button renders in card header');
      assert.equal(bookmarkBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(
        view.container.querySelector(`button[aria-label="Flag ${sampleVenue.name}"]`),
        null,
        'Flag button is not rendered in collapsed card header'
      );

      await act(async () => bookmarkBtn.click());
      assert.equal(savedToggledId, sampleVenue.id);

      // Expand card -> Flag renders in expanded breakdown row
      const expandBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Expand details for ${sampleVenue.name}"]`
      )!;
      await act(async () => expandBtn.click());

      const flagBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Flag ${sampleVenue.name}"]`
      );
      assert.ok(flagBtn, 'Flag button renders inside expanded breakdown row');
      await act(async () => flagBtn.click());
      assert.equal(flaggedVenueId, sampleVenue.id);
    } finally {
      await view.unmount();
    }
  });

  it('filters by multi-select price tiers, 4.5+ rating, and Saved shortlist with localStorage persistence and live dropdown counts', async () => {
    const view = await mount(<App />);
    try {
      // Dropdowns display live counts
      const areaSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const cuisineSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const programSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      assert.match(areaSelect.options[0].textContent ?? '', /^All Areas \([\d,]+\)$/);
      assert.match(cuisineSelect.options[0].textContent ?? '', /^All Cuisines \([\d,]+\)$/);
      assert.match(programSelect.options[0].textContent ?? '', /^All Programs \([\d,]+\)$/);

      const initialAllAreasText = areaSelect.options[0].textContent ?? '';

      // Filter by $$ price tier
      const priceGroup = view.container.querySelector('[role="group"][aria-label="Price tier"]')!;
      const twoDollarBtn = Array.from(priceGroup.querySelectorAll('button')).find((b) => b.textContent?.trim() === '$$')!;
      const threeDollarBtn = Array.from(priceGroup.querySelectorAll('button')).find((b) => b.textContent?.trim() === '$$$')!;

      await act(async () => twoDollarBtn.click());
      assert.equal(twoDollarBtn.getAttribute('aria-pressed'), 'true');
      assert.notEqual(areaSelect.options[0].textContent, initialAllAreasText, 'dropdown counts update when price filter changes');

      const priceAfterTwo = Array.from(view.container.querySelectorAll('main article')).map(
        (a) => a.querySelector('span.font-mono.font-medium')?.textContent?.trim()
      );
      assert.ok(priceAfterTwo.length > 0 && priceAfterTwo.every((p) => p === '$$'), 'only $$ venues match');

      // Multi-select $$$ as well
      await act(async () => threeDollarBtn.click());
      assert.equal(threeDollarBtn.getAttribute('aria-pressed'), 'true');

      // Toggle 4.5+ rating filter
      const ratingBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('search button')).find((b) =>
        b.textContent?.includes('4.5+')
      )!;
      await act(async () => ratingBtn.click());
      assert.equal(ratingBtn.getAttribute('aria-pressed'), 'true');

      const ratings = Array.from(view.container.querySelectorAll('main article')).map((a) => {
        const match = a.textContent?.match(/★\s*([\d.]+)/);
        return match ? parseFloat(match[1]) : 0;
      });
      assert.ok(ratings.length > 0 && ratings.every((r) => r >= 4.5), 'all matching venues are rated 4.5+');

      // Sort by rating-desc, price-asc, and name
      const sortSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
      await act(async () => setSelectValue(sortSelect, 'rating-desc'));
      assert.match(view.container.querySelector('main span[aria-live="polite"]')?.textContent ?? '', /sorted by highest rated/);

      await act(async () => setSelectValue(sortSelect, 'price-asc'));
      assert.match(view.container.querySelector('main span[aria-live="polite"]')?.textContent ?? '', /sorted by price/);

      await act(async () => setSelectValue(sortSelect, 'name'));
      assert.match(view.container.querySelector('main span[aria-live="polite"]')?.textContent ?? '', /sorted alphabetically/);
      const alphaNames = Array.from(view.container.querySelectorAll('main article h2 a')).map((a) => a.textContent?.trim() ?? '');
      for (let i = 1; i < alphaNames.length; i++) {
        assert.ok(alphaNames[i - 1].localeCompare(alphaNames[i]) <= 0, 'venues sorted alphabetically');
      }

      // Bookmark first venue and filter by Saved
      const firstCardLink = view.container.querySelector<HTMLAnchorElement>('main article a[data-venue-primary-link]')!;
      const savedVenueId = firstCardLink.getAttribute('data-venue-primary-link')!;
      const firstBookmarkBtn = view.container.querySelector<HTMLButtonElement>('main article button[aria-label^="Save "]')!;
      await act(async () => firstBookmarkBtn.click());

      const savedBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('search button')).find((b) =>
        b.textContent?.includes('Saved')
      )!;
      assert.equal(savedBtn.textContent?.trim(), 'Saved (1)');
      await act(async () => savedBtn.click());
      assert.equal(savedBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(view.container.querySelectorAll('main article').length, 1, 'Saved filter shows only bookmarked venue');

      // Reset clears all filters including price, rating, saved, and sortMode
      const resetBtn = view.container.querySelector<HTMLButtonElement>('button[title="Reset filters"]')!;
      await act(async () => resetBtn.click());
      assert.equal(twoDollarBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(threeDollarBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(ratingBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(savedBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(sortSelect.value, 'top-reward');

      // Reload persistence: unmount and remount App and verify saved ID persists
      await view.unmount();
      const reloaded = await mount(<App />);
      try {
        const reloadedSavedBtn = Array.from(reloaded.container.querySelectorAll<HTMLButtonElement>('search button')).find((b) =>
          b.textContent?.includes('Saved')
        )!;
        assert.equal(reloadedSavedBtn.textContent?.trim(), 'Saved (1)', 'saved shortlist persists across reload');
        await act(async () => reloadedSavedBtn.click());
        const remainingIds = Array.from(reloaded.container.querySelectorAll('main article a[data-venue-primary-link]')).map((a) =>
          a.getAttribute('data-venue-primary-link')
        );
        assert.deepEqual(remainingIds, [savedVenueId]);
      } finally {
        await reloaded.unmount();
      }
    } finally {
      if (view.container.isConnected) {
        await view.unmount();
      }
    }
  });

  it('omits duplicate Open Now badge below FilterBar and offers Manage hidden places in empty state when venues are hidden', async () => {
    const view = await mount(<App />);
    try {
      // Toggle Open filter on -> no duplicate "Open Now" status span in main status header
      const openBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('search button')).find(
        (b) => b.textContent?.trim() === 'Open'
      )!;
      await act(async () => openBtn.click());
      const statusBar = view.container.querySelector('main > div')!;
      assert.ok(
        !statusBar.textContent?.includes('Open Now'),
        'no duplicate Open Now badge rendered below FilterBar'
      );

      // Hide one venue, then filter to zero matches -> empty state shows Manage hidden places
      const hideBtn = view.container.querySelector<HTMLButtonElement>('main article button[aria-label^="Hide "]')!;
      await act(async () => hideBtn.click());

      const searchInput = view.container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(searchInput, 'zzzz-no-venue-matches-xyz');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });

      const manageHiddenBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
        b.textContent?.includes('Manage hidden places')
      );
      assert.ok(manageHiddenBtn, 'Manage hidden places button renders in empty state when hiddenIds.length > 0');

      await act(async () => manageHiddenBtn.click());
      assert.ok(view.container.querySelector('[role="dialog"]'), 'clicking Manage hidden places opens HiddenPlacesModal');
    } finally {
      await view.unmount();
    }
  });
});
