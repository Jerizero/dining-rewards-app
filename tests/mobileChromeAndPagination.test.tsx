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

describe('Scroll-to-top and pagination reset on filter change', () => {
  it('does not scroll on initial mount and scrolls instantly to top when scrolled down on filter change', async () => {
    localStorage.clear();
    const scrollCalls: Array<{ top?: number; behavior?: ScrollBehavior }> = [];
    const origScrollTo = window.scrollTo;
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');

    let currentScrollY = 0;

    window.scrollTo = ((arg: ScrollToOptions | number) => {
      if (typeof arg === 'object' && arg !== null) {
        scrollCalls.push({ top: arg.top, behavior: arg.behavior });
        if (typeof arg.top === 'number') {
          currentScrollY = arg.top;
        }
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
      assert.equal(scrollCalls.length, 0, 'does not scroll on initial mount');

      // Simulate scrolling down 600px
      currentScrollY = 600;

      const openBtn = Array.from(container.querySelectorAll('search button')).find(
        (b) => b.textContent?.trim() === 'Open'
      );
      assert.ok(openBtn, 'Open filter button renders');

      await act(async () => {
        openBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(scrollCalls.length, 1, 'scrolls to top when filter changes while scrolled down');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' }, 'uses instant top-0 scroll reset');
      assert.equal(window.scrollY, 0, 'leaves scrollY at 0');

      // Subsequent filter toggle while already at top does not call scrollTo again
      await act(async () => {
        openBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(scrollCalls.length, 1, 'does not call window.scrollTo when already at scrollY === 0');
    } finally {
      window.scrollTo = origScrollTo;
      if (origScrollY) {
        Object.defineProperty(window, 'scrollY', origScrollY);
      }
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('resets pagination to 40 on search input changes and scrolls once to top without losing focus', async () => {
    localStorage.clear();
    const scrollCalls: Array<{ top?: number; behavior?: ScrollBehavior }> = [];
    const origScrollTo = window.scrollTo;
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');

    let currentScrollY = 0;

    window.scrollTo = ((arg: ScrollToOptions | number) => {
      if (typeof arg === 'object' && arg !== null) {
        scrollCalls.push({ top: arg.top, behavior: arg.behavior });
        if (typeof arg.top === 'number') {
          currentScrollY = arg.top;
        }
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

      currentScrollY = 600;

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

      assert.equal(scrollCalls.length, 1, 'first keystroke while scrolled down resets scroll to top once');
      assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'auto' });
      assert.equal(document.activeElement, searchInput, 'focus remains on search input across typing');

      // Clearing search should still have reset visibleCount back to 40
      await act(async () => {
        setter.call(searchInput, '');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      const resetSummary = container.querySelector('main span[aria-live="polite"]')?.textContent ?? '';
      assert.ok(resetSummary.includes('Showing 40 of '), `expected visibleCount reset to 40, got: ${resetSummary}`);
      assert.equal(scrollCalls.length, 1, 'clearing search at scrollY === 0 does not call window.scrollTo again');
    } finally {
      window.scrollTo = origScrollTo;
      if (origScrollY) {
        Object.defineProperty(window, 'scrollY', origScrollY);
      }
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
