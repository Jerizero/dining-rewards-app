import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { buildNeighborhoodOptions } from '../src/utils/neighborhoods';
import { getSavedNeighborhood, saveNeighborhood, saveViewState, VIEW_STATE_KEY } from '../src/utils/storage';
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
    saveNeighborhood(savedArea);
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
});
