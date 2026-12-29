import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App, formatLoadMoreLabel } from '../src/App';

describe('Pagination remaining-count formatting', () => {
  it('formats exact remaining batch sizes for partial, full, and single-spot final pages', () => {
    assert.equal(formatLoadMoreLabel(40, 71), 'Load 31 More Spots (40 of 71)');
    assert.equal(formatLoadMoreLabel(40, 100), 'Load 40 More Spots (40 of 100)');
    assert.equal(formatLoadMoreLabel(80, 100), 'Load 20 More Spots (80 of 100)');
    assert.equal(formatLoadMoreLabel(40, 41), 'Load 1 More Spot (40 of 41)');
  });

  it('renders the exact remaining spot count in App Load More button when filtering', async () => {
    localStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      assert.ok(cuisineSelect, 'Cuisine select renders');

      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
        setter.call(cuisineSelect, 'Mediterranean');
        cuisineSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });

      const summary = container.querySelector('main span[aria-live="polite"]')?.textContent ?? '';
      const match = summary.match(/Showing\s+(\d+)\s+of\s+(\d+)\s+spots/);
      assert.ok(match, `expected summary text, got: ${summary}`);
      const shown = Number(match[1]);
      const total = Number(match[2]);

      if (total > shown) {
        const loadMoreBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
          b.textContent?.includes('Load ')
        );
        assert.ok(loadMoreBtn, 'Load More button renders when total > shown');
        assert.equal(
          loadMoreBtn.textContent?.trim(),
          formatLoadMoreLabel(shown, total),
          'Load More button displays exact remaining batch size'
        );
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});

describe('Scroll-to-top on filter change', () => {
  it('does not scroll on initial mount, scrolls to feed top when scrolled down on filter change, and respects prefers-reduced-motion', async () => {
    localStorage.clear();
    const scrollCalls: Array<{ top?: number; behavior?: ScrollBehavior }> = [];
    const origScrollTo = window.scrollTo;
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    const origMatchMedia = window.matchMedia;

    let currentScrollY = 0;
    let reducedMotion = false;

    window.scrollTo = ((arg: ScrollToOptions | number) => {
      if (typeof arg === 'object' && arg !== null) {
        scrollCalls.push({ top: arg.top, behavior: arg.behavior });
      }
    }) as typeof window.scrollTo;

    Object.defineProperty(window, 'scrollY', {
      get: () => currentScrollY,
      configurable: true,
    });

    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));
      assert.equal(scrollCalls.length, 0, 'does not scroll on initial mount');

      const main = container.querySelector<HTMLElement>('main#main-content')!;
      assert.ok(main, 'main renders');

      // Simulate scrolling down 600px so main top is above the sticky bar
      currentScrollY = 600;
      document.documentElement.style.setProperty('--sticky-chrome-offset', '104px');
      main.getBoundingClientRect = () => ({ top: -400 } as DOMRect);

      const openBtn = Array.from(container.querySelectorAll('search button')).find(
        (b) => b.textContent?.trim() === 'Open'
      );
      assert.ok(openBtn, 'Open filter button renders');

      await act(async () => {
        openBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(scrollCalls.length, 1, 'scrolls feed top into view when filter changes while scrolled down');
      assert.equal(scrollCalls[0].top, 96, 'scroll target aligns main top right below sticky offset (600 + -400 - 104)');
      assert.equal(scrollCalls[0].behavior, 'smooth', 'uses smooth scrolling by default');

      // Verify prefers-reduced-motion uses auto behavior
      reducedMotion = true;
      await act(async () => {
        openBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(scrollCalls.length, 2, 'scrolls again on subsequent filter change while scrolled down');
      assert.equal(scrollCalls[1].behavior, 'auto', 'uses auto scroll behavior when prefers-reduced-motion is enabled');
    } finally {
      window.scrollTo = origScrollTo;
      if (origScrollY) {
        Object.defineProperty(window, 'scrollY', origScrollY);
      }
      window.matchMedia = origMatchMedia;
      document.documentElement.style.removeProperty('--sticky-chrome-offset');
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('resets pagination on search input changes without scrolling when scrolled down', async () => {
    localStorage.clear();
    const scrollCalls: Array<{ top?: number; behavior?: ScrollBehavior }> = [];
    const origScrollTo = window.scrollTo;
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');

    let currentScrollY = 0;

    window.scrollTo = ((arg: ScrollToOptions | number) => {
      if (typeof arg === 'object' && arg !== null) {
        scrollCalls.push({ top: arg.top, behavior: arg.behavior });
      }
    }) as typeof window.scrollTo;

    Object.defineProperty(window, 'scrollY', {
      get: () => currentScrollY,
      configurable: true,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      // Expand pagination beyond 40 first
      const loadMoreBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Load ')
      );
      assert.ok(loadMoreBtn, 'Load More button renders on initial feed');
      await act(async () => {
        loadMoreBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const expandedSummary = container.querySelector('main span[aria-live="polite"]')?.textContent ?? '';
      assert.ok(expandedSummary.includes('Showing 80 of '), `expected expanded page size, got: ${expandedSummary}`);

      const main = container.querySelector<HTMLElement>('main#main-content')!;
      currentScrollY = 600;
      document.documentElement.style.setProperty('--sticky-chrome-offset', '104px');
      main.getBoundingClientRect = () => ({ top: -400 } as DOMRect);

      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      assert.ok(searchInput, 'search input renders');
      searchInput.focus();

      // Simulate typing "pizza" character by character
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      for (const partial of ['p', 'pi', 'piz', 'pizz', 'pizza']) {
        await act(async () => {
          setter.call(searchInput, partial);
          searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
      }

      assert.equal(scrollCalls.length, 0, 'typing in search input does not call window.scrollTo while scrolled down');

      // Clearing search should still have reset visibleCount back to 40
      await act(async () => {
        setter.call(searchInput, '');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      const resetSummary = container.querySelector('main span[aria-live="polite"]')?.textContent ?? '';
      assert.ok(resetSummary.includes('Showing 40 of '), `expected visibleCount reset to 40, got: ${resetSummary}`);
      assert.equal(scrollCalls.length, 0, 'clearing search does not call window.scrollTo');
    } finally {
      window.scrollTo = origScrollTo;
      if (origScrollY) {
        Object.defineProperty(window, 'scrollY', origScrollY);
      }
      document.documentElement.style.removeProperty('--sticky-chrome-offset');
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
