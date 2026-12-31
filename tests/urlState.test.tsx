import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { buildNeighborhoodOptions } from '../src/utils/neighborhoods';
import { getSavedNeighborhood, saveViewState, VIEW_STATE_KEY } from '../src/utils/storage';
import {
  buildShareUrl,
  parseUrlState,
  serializeUrlState,
  shareOrCopyUrl,
} from '../src/utils/urlState';

const NEIGHBORHOOD_OPTIONS = buildNeighborhoodOptions(VENUES);

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('urlState helpers', () => {
  it('parses valid query parameters and validates area and venue against allowlists', () => {
    const sampleVenue = VENUES[0];
    const parsed = parseUrlState(
      `?q=pasta&area=Gramercy&cuisine=italian&program=seated&open=1&sort=closest&venue=${encodeURIComponent(sampleVenue.id)}`,
      NEIGHBORHOOD_OPTIONS,
      VENUES
    );

    assert.equal(parsed.searchQuery, 'pasta');
    assert.equal(parsed.selectedNeighborhood, 'Gramercy & Murray Hill');
    assert.equal(parsed.hasValidUrlArea, true);
    assert.equal(parsed.selectedCuisine, 'Italian');
    assert.equal(parsed.platformFilter, 'Seated');
    assert.equal(parsed.openNowOnly, true);
    assert.equal(parsed.sortMode, 'closest');
    assert.equal(parsed.venueId, sampleVenue.id);
  });

  it('ignores unknown or malformed query values and falls back to defaults', () => {
    const parsed = parseUrlState(
      '?q=%20%20&area=Atlantis&cuisine=Martian&program=FakeApp&open=maybe&sort=alphabetical&venue=nonexistent-id',
      NEIGHBORHOOD_OPTIONS,
      VENUES
    );

    assert.equal(parsed.searchQuery, '');
    assert.equal(parsed.selectedNeighborhood, 'All');
    assert.equal(parsed.hasValidUrlArea, false);
    assert.equal(parsed.selectedCuisine, 'All');
    assert.equal(parsed.platformFilter, 'all');
    assert.equal(parsed.openNowOnly, false);
    assert.equal(parsed.sortMode, 'top-reward');
    assert.equal(parsed.venueId, null);
  });

  it('serializes active state while omitting defaults and preserving unmanaged query parameters', () => {
    const search = serializeUrlState(
      {
        searchQuery: ' ramen ',
        selectedNeighborhood: 'All',
        selectedCuisine: 'Japanese',
        platformFilter: 'all',
        openNowOnly: true,
        sortMode: 'top-reward',
        venueId: null,
      },
      '?utm_source=newsletter&area=SoHo&venue=old-id'
    );

    const params = new URLSearchParams(search);
    assert.equal(params.get('utm_source'), 'newsletter');
    assert.equal(params.get('q'), 'ramen');
    assert.equal(params.get('cuisine'), 'Japanese');
    assert.equal(params.get('open'), '1');
    assert.equal(params.has('area'), false);
    assert.equal(params.has('program'), false);
    assert.equal(params.has('sort'), false);
    assert.equal(params.has('venue'), false);

    const defaultSearch = serializeUrlState(
      {
        searchQuery: '',
        selectedNeighborhood: 'All',
        selectedCuisine: 'All',
        platformFilter: 'all',
        openNowOnly: false,
        sortMode: 'top-reward',
        venueId: null,
      },
      '?q=ramen&cuisine=Japanese'
    );
    assert.equal(defaultSearch, '');
  });

  it('buildShareUrl writes explicit defaults and parseUrlState treats empty q= as explicit', () => {
    const sharedItalian = buildShareUrl('http://localhost/?utm_source=friend', {
      searchQuery: '',
      selectedNeighborhood: 'All',
      selectedCuisine: 'Italian',
      platformFilter: 'all',
      openNowOnly: false,
      sortMode: 'top-reward',
      venueId: null,
    });
    const italianParams = new URL(sharedItalian).searchParams;
    assert.equal(italianParams.get('utm_source'), 'friend');
    assert.equal(italianParams.get('q'), '');
    assert.equal(italianParams.get('area'), 'All');
    assert.equal(italianParams.get('cuisine'), 'Italian');
    assert.equal(italianParams.get('program'), 'all');
    assert.equal(italianParams.get('open'), '0');
    assert.equal(italianParams.get('sort'), 'top-reward');
    assert.equal(italianParams.has('venue'), false);

    const parsedShared = parseUrlState(new URL(sharedItalian).search, NEIGHBORHOOD_OPTIONS, VENUES);
    assert.equal(parsedShared.hasValidUrlQuery, true);
    assert.equal(parsedShared.searchQuery, '');
    assert.equal(parsedShared.hasValidUrlArea, true);
    assert.equal(parsedShared.selectedNeighborhood, 'All');
    assert.equal(parsedShared.hasValidUrlCuisine, true);
    assert.equal(parsedShared.selectedCuisine, 'Italian');
    assert.equal(parsedShared.hasValidUrlProgram, true);
    assert.equal(parsedShared.platformFilter, 'all');
    assert.equal(parsedShared.hasValidUrlOpen, true);
    assert.equal(parsedShared.openNowOnly, false);
    assert.equal(parsedShared.hasValidUrlSort, true);
    assert.equal(parsedShared.sortMode, 'top-reward');

    const parsedWithoutQ = parseUrlState('?cuisine=Italian', NEIGHBORHOOD_OPTIONS, VENUES);
    assert.equal(parsedWithoutQ.hasValidUrlQuery, false);
  });

  it('uses navigator.share when available, ignores AbortError, and falls back to clipboard', async () => {
    const origShareDesc = Object.getOwnPropertyDescriptor(navigator, 'share');
    const origClipboardDesc = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

    try {
      const shareCalls: unknown[] = [];
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        writable: true,
        value: async (data: unknown) => {
          shareCalls.push(data);
        },
      });
      const sharedRes = await shareOrCopyUrl({
        url: 'http://localhost/?cuisine=Italian',
        title: 'Dining Arbitrage NYC',
      });
      assert.deepEqual(sharedRes, { status: 'shared' });
      assert.equal(shareCalls.length, 1);

      let copiedText = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: {
          writeText: async (text: string) => {
            copiedText = text;
          },
        },
      });

      // AbortError cancels cleanly without falling back to clipboard
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        writable: true,
        value: async () => {
          throw Object.assign(new Error('Share cancelled'), { name: 'AbortError' });
        },
      });
      const cancelledRes = await shareOrCopyUrl({
        url: 'http://localhost/?cuisine=Italian',
        title: 'Dining Arbitrage NYC',
      });
      assert.deepEqual(cancelledRes, { status: 'cancelled' });
      assert.equal(copiedText, '');

      // Without navigator.share, falls back to clipboard
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        writable: true,
        value: undefined,
      });
      const copiedRes = await shareOrCopyUrl({
        url: 'http://localhost/?venue=abc',
        title: 'Spot',
      });
      assert.deepEqual(copiedRes, { status: 'copied' });
      assert.equal(copiedText, 'http://localhost/?venue=abc');

      // Clipboard failure returns error
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: {
          writeText: async () => {
            throw new Error('Permission denied');
          },
        },
      });
      const errRes = await shareOrCopyUrl({
        url: 'http://localhost/?venue=abc',
        title: 'Spot',
      });
      assert.deepEqual(errRes, { status: 'error' });
    } finally {
      if (origShareDesc) {
        Object.defineProperty(navigator, 'share', origShareDesc);
      } else {
        delete (navigator as unknown as Record<string, unknown>).share;
      }
      if (origClipboardDesc) {
        Object.defineProperty(navigator, 'clipboard', origClipboardDesc);
      } else {
        delete (navigator as unknown as Record<string, unknown>).clipboard;
      }
    }
  });
});

describe('App URL sync and share controls', () => {
  const origShareDesc = Object.getOwnPropertyDescriptor(navigator, 'share');
  const origClipboardDesc = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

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
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    if (origLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', origLocalStorageDesc);
    }
    if (origShareDesc) {
      Object.defineProperty(navigator, 'share', origShareDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>).share;
    }
    if (origClipboardDesc) {
      Object.defineProperty(navigator, 'clipboard', origClipboardDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
  });

  it('gives URL area precedence over localStorage without overwriting localStorage', async () => {
    const savedArea = NEIGHBORHOOD_OPTIONS.find((n) => n !== 'All')!;
    const urlArea = NEIGHBORHOOD_OPTIONS.find((n) => n !== 'All' && n !== savedArea)!;
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify(savedArea));
    window.history.replaceState(null, '', `/?area=${encodeURIComponent(urlArea)}&cuisine=Italian`);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const areaSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      assert.equal(areaSelect.value, urlArea, 'URL area supersedes saved localStorage neighborhood');
      assert.equal(cuisineSelect.value, 'Italian', 'URL cuisine hydrates filter dropdown');
      assert.equal(getSavedNeighborhood(), savedArea, 'URL hydration does not overwrite localStorage');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('merges valid URL params over unified persisted view state without overwriting unspecified localStorage fields', async () => {
    const savedArea = NEIGHBORHOOD_OPTIONS.find((n) => n !== 'All')!;
    const urlArea = NEIGHBORHOOD_OPTIONS.find((n) => n !== 'All' && n !== savedArea)!;
    saveViewState({
      searchQuery: 'ramen',
      selectedNeighborhood: savedArea,
      selectedCuisine: 'Japanese',
      openNowOnly: true,
      platformFilter: 'Seated',
      sortMode: 'top-reward',
    });
    window.history.replaceState(null, '', `/?area=${encodeURIComponent(urlArea)}&cuisine=Italian`);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const searchInput = container.querySelector<HTMLInputElement>('search input[type="text"]')!;
      const areaSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      assert.equal(areaSelect.value, urlArea, 'URL area overrides persisted neighborhood');
      assert.equal(cuisineSelect.value, 'Italian', 'URL cuisine overrides persisted cuisine');
      assert.equal(searchInput.value, 'ramen', 'unspecified search query hydrates from unified view state');

      const stored = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
      assert.equal(stored.selectedNeighborhood, savedArea, 'URL hydration does not overwrite persisted neighborhood');
      assert.equal(stored.selectedCuisine, 'Japanese', 'URL hydration does not overwrite persisted cuisine');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('hydrates VenueDetailModal from ?venue=<id> and syncs state changes via history.replaceState', async () => {
    const sampleVenue = VENUES[0];
    window.history.replaceState(null, '', `/?utm_source=test&venue=${encodeURIComponent(sampleVenue.id)}`);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const dialog = container.querySelector('[role="dialog"]');
      assert.ok(dialog, 'VenueDetailModal opens automatically from ?venue=<id>');
      assert.equal(
        dialog.querySelector('#venue-detail-title')?.textContent?.trim(),
        sampleVenue.name
      );

      // Close modal -> removes venue param while preserving unmanaged utm_source
      const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close details"]')!;
      await act(async () => closeBtn.click());
      assert.equal(container.querySelector('[role="dialog"]'), null, 'modal closes');
      const paramsAfterClose = new URLSearchParams(window.location.search);
      assert.equal(paramsAfterClose.get('utm_source'), 'test', 'preserves unmanaged query parameter');
      assert.equal(paramsAfterClose.has('venue'), false, 'clears venue query parameter on close');

      // Update search and cuisine -> reflected in window.location.search
      const searchInput = container.querySelector<HTMLInputElement>('search input[type="text"]')!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
        setSelectValue(cuisineSelect, 'Japanese');
      });

      const paramsAfterFilter = new URLSearchParams(window.location.search);
      assert.equal(paramsAfterFilter.get('q'), 'sushi');
      assert.equal(paramsAfterFilter.get('cuisine'), 'Japanese');
      assert.equal(paramsAfterFilter.get('utm_source'), 'test');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('copies links from FilterBar, VenueCard, and VenueDetailModal, shows error on failure, and cleans up toast timers', async () => {
    const copiedUrls: string[] = [];
    let shouldFailClipboard = false;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: {
        writeText: async (text: string) => {
          if (shouldFailClipboard) throw new Error('Clipboard blocked');
          copiedUrls.push(text);
        },
      },
    });

    const sampleVenue = VENUES[0];
    window.history.replaceState(null, '', `/?venue=${encodeURIComponent(sampleVenue.id)}`);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // 1. Copy link from VenueDetailModal
      const modalCopyBtn = container.querySelector<HTMLButtonElement>(
        `[role="dialog"] button[aria-label="Copy link for ${sampleVenue.name}"]`
      )!;
      assert.ok(modalCopyBtn, 'Copy link button renders in VenueDetailModal');
      await act(async () => modalCopyBtn.click());

      assert.equal(
        copiedUrls[copiedUrls.length - 1],
        buildShareUrl(window.location.href, {
          searchQuery: '',
          selectedNeighborhood: 'All',
          selectedCuisine: 'All',
          platformFilter: 'all',
          openNowOnly: false,
          sortMode: 'top-reward',
          venueId: sampleVenue.id,
        })
      );
      assert.ok(
        container.textContent?.includes(`Link copied for ${sampleVenue.name}`),
        'shows venue copied confirmation toast'
      );
      const modalToast = Array.from(container.querySelectorAll('[role="status"]')).find((el) =>
        el.textContent?.includes(`Link copied for ${sampleVenue.name}`)
      );
      assert.ok(modalToast?.className.includes('z-[60]'), 'share toast stacks above z-50 venue modal backdrop');

      // Close modal so we can click FilterBar Share and VenueCard Share
      const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Close details"]')!;
      await act(async () => closeBtn.click());

      // 2. Click FilterBar Share button
      const filterShareBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Share search link"]')!;
      assert.ok(filterShareBtn, 'Share button renders in FilterBar');
      await act(async () => filterShareBtn.click());
      assert.ok(
        container.textContent?.includes('Search link copied'),
        'shows search link copied toast'
      );

      // 3. Click first VenueCard Share button
      const firstCard = container.querySelector<HTMLElement>('main article')!;
      const firstVenueName = firstCard.querySelector('h2 a')!.textContent!.trim();
      const cardShareBtn = firstCard.querySelector<HTMLButtonElement>(
        `button[aria-label="Share ${firstVenueName}"]`
      )!;
      assert.ok(cardShareBtn, 'Share button renders on VenueCard');
      await act(async () => cardShareBtn.click());
      assert.ok(
        container.textContent?.includes(`Link copied for ${firstVenueName}`),
        'replaces toast cleanly on rapid repeat clicks'
      );

      // 4. Clipboard failure shows error status
      shouldFailClipboard = true;
      await act(async () => filterShareBtn.click());
      assert.ok(
        container.textContent?.includes('Could not copy link'),
        'shows error toast when clipboard write fails'
      );

      // 5. Dismiss button clears toast immediately
      const dismissBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notification"]')!;
      await act(async () => dismissBtn.click());
      assert.equal(
        container.textContent?.includes('Could not copy link'),
        false,
        'dismiss button removes share toast'
      );

      // 6. Trigger another toast and unmount immediately to confirm timer cleanup does not throw
      shouldFailClipboard = false;
      await act(async () => filterShareBtn.click());
      assert.ok(container.textContent?.includes('Search link copied'));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('shared search links override all recipient localStorage filters without overwriting localStorage', async () => {
    const savedArea = NEIGHBORHOOD_OPTIONS.find((n) => n !== 'All')!;
    saveViewState({
      searchQuery: 'ramen',
      selectedNeighborhood: savedArea,
      selectedCuisine: 'Japanese',
      openNowOnly: true,
      platformFilter: 'Seated',
      sortMode: 'top-reward',
    });

    // Shared link for Italian across all neighborhoods/programs/hours with empty search
    const sharedItalianUrl = buildShareUrl('http://localhost/', {
      searchQuery: '',
      selectedNeighborhood: 'All',
      selectedCuisine: 'Italian',
      platformFilter: 'all',
      openNowOnly: false,
      sortMode: 'top-reward',
      venueId: null,
    });
    window.history.replaceState(null, '', new URL(sharedItalianUrl).search);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const searchInput = container.querySelector<HTMLInputElement>('search input[type="text"]')!;
      const areaSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      const openNowBtn = container.querySelector<HTMLButtonElement>('search button[aria-pressed]')!;

      assert.equal(searchInput.value, '', 'explicit empty q= overrides recipient saved search query');
      assert.equal(areaSelect.value, 'All', 'explicit area=All overrides recipient saved neighborhood');
      assert.equal(cuisineSelect.value, 'Italian', 'cuisine=Italian hydrates as shared');
      assert.equal(programSelect.value, 'all', 'explicit program=all overrides recipient saved program');
      assert.equal(openNowBtn.getAttribute('aria-pressed'), 'false', 'explicit open=0 overrides recipient saved Open Now');

      // Address-bar sync preserves explicit defaults so refreshing or bookmarking keeps the shared filters
      const syncedItalianParams = new URLSearchParams(window.location.search);
      assert.equal(syncedItalianParams.get('q'), '');
      assert.equal(syncedItalianParams.get('area'), 'All');
      assert.equal(syncedItalianParams.get('cuisine'), 'Italian');
      assert.equal(syncedItalianParams.get('program'), 'all');
      assert.equal(syncedItalianParams.get('open'), '0');
      assert.equal(syncedItalianParams.get('sort'), 'top-reward');

      // Recipient's saved localStorage view state remains untouched
      const stored = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
      assert.equal(stored.searchQuery, 'ramen');
      assert.equal(stored.selectedNeighborhood, savedArea);
      assert.equal(stored.selectedCuisine, 'Japanese');
      assert.equal(stored.openNowOnly, true);
      assert.equal(stored.platformFilter, 'Seated');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }

    // Simulating a page refresh on the synced address-bar URL preserves the shared filters
    const refreshContainer = document.createElement('div');
    document.body.appendChild(refreshContainer);
    const refreshRoot = createRoot(refreshContainer);

    try {
      await act(async () => refreshRoot.render(<App />));
      assert.equal(refreshContainer.querySelector<HTMLInputElement>('search input[type="text"]')!.value, '');
      assert.equal(refreshContainer.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'All');
      assert.equal(refreshContainer.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!.value, 'Italian');
      assert.equal(refreshContainer.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!.value, 'all');
      assert.equal(
        refreshContainer.querySelector<HTMLButtonElement>('search button[aria-pressed]')!.getAttribute('aria-pressed'),
        'false'
      );
    } finally {
      await act(async () => refreshRoot.unmount());
      refreshContainer.remove();
    }

    // Also verify sharing an unfiltered view (all defaults) overrides all recipient saved filters and survives refresh
    const sharedDefaultUrl = buildShareUrl('http://localhost/', {
      searchQuery: '',
      selectedNeighborhood: 'All',
      selectedCuisine: 'All',
      platformFilter: 'all',
      openNowOnly: false,
      sortMode: 'top-reward',
      venueId: null,
    });
    window.history.replaceState(null, '', new URL(sharedDefaultUrl).search);

    const container2 = document.createElement('div');
    document.body.appendChild(container2);
    const root2 = createRoot(container2);

    try {
      await act(async () => root2.render(<App />));
      assert.equal(container2.querySelector<HTMLInputElement>('search input[type="text"]')!.value, '');
      assert.equal(container2.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'All');
      assert.equal(container2.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!.value, 'All');
      assert.equal(container2.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!.value, 'all');
      assert.equal(
        container2.querySelector<HTMLButtonElement>('search button[aria-pressed]')!.getAttribute('aria-pressed'),
        'false'
      );
      const syncedDefaultParams = new URLSearchParams(window.location.search);
      assert.equal(syncedDefaultParams.get('q'), '');
      assert.equal(syncedDefaultParams.get('area'), 'All');
      assert.equal(syncedDefaultParams.get('cuisine'), 'All');
      assert.equal(syncedDefaultParams.get('program'), 'all');
      assert.equal(syncedDefaultParams.get('open'), '0');
      assert.equal(syncedDefaultParams.get('sort'), 'top-reward');
    } finally {
      await act(async () => root2.unmount());
      container2.remove();
    }

    // Simulating a page refresh on the unfiltered share URL still overrides recipient localStorage
    const refreshDefaultContainer = document.createElement('div');
    document.body.appendChild(refreshDefaultContainer);
    const refreshDefaultRoot = createRoot(refreshDefaultContainer);

    try {
      await act(async () => refreshDefaultRoot.render(<App />));
      assert.equal(refreshDefaultContainer.querySelector<HTMLInputElement>('search input[type="text"]')!.value, '');
      assert.equal(refreshDefaultContainer.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'All');
      assert.equal(refreshDefaultContainer.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!.value, 'All');
      assert.equal(refreshDefaultContainer.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!.value, 'all');
      assert.equal(
        refreshDefaultContainer.querySelector<HTMLButtonElement>('search button[aria-pressed]')!.getAttribute('aria-pressed'),
        'false'
      );
    } finally {
      await act(async () => refreshDefaultRoot.unmount());
      refreshDefaultContainer.remove();
    }
  });

  it('VenueDetailModal Copy link writes directly to clipboard even when navigator.share is available', async () => {
    const shareCalls: unknown[] = [];
    const copiedUrls: string[] = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async (data: unknown) => {
        shareCalls.push(data);
      },
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: {
        writeText: async (text: string) => {
          copiedUrls.push(text);
        },
      },
    });

    const sampleVenue = VENUES[0];
    window.history.replaceState(null, '', `/?venue=${encodeURIComponent(sampleVenue.id)}`);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const modalCopyBtn = container.querySelector<HTMLButtonElement>(
        `[role="dialog"] button[aria-label="Copy link for ${sampleVenue.name}"]`
      )!;
      assert.ok(modalCopyBtn, 'Copy link button renders in VenueDetailModal');
      await act(async () => modalCopyBtn.click());

      assert.equal(shareCalls.length, 0, 'Copy link button does not invoke navigator.share');
      assert.equal(copiedUrls.length, 1, 'Copy link button writes directly to clipboard');
      assert.ok(copiedUrls[0].includes(`venue=${encodeURIComponent(sampleVenue.id)}`));
      assert.ok(
        container.textContent?.includes(`Link copied for ${sampleVenue.name}`),
        'shows Link copied confirmation toast'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
