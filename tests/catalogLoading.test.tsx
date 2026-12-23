import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VIEW_STATE_KEY } from '../src/utils/storage';
import type { Venue } from '../src/types';

const HOURS = [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }];
const SAMPLE_VENUES: Venue[] = [
  { id: 'test-soho', name: 'SoHo Test Bistro', neighborhood: 'SoHo', address: '100 Spring St, New York, NY 10012', lat: 40.7233, lng: -73.9999, cuisine: 'Italian', priceRange: '$$$', description: 'Italian spot.', hours: HOURS, inKind: { available: true, bonusPercentage: 20 } },
  { id: 'test-wv', name: 'West Village Test Grill', neighborhood: 'West Village', address: '200 Bleecker St, New York, NY 10014', lat: 40.7295, lng: -74.0018, cuisine: 'American', priceRange: '$$', description: 'American grill.', hours: HOURS, seated: { available: true, rewardPercentage: 15, bookingRequired: false } },
];

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function mountApp(loadCatalog: () => Promise<Venue[]>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<App loadCatalog={loadCatalog} />));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Async venue catalog loading', () => {
  beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/'); });
  afterEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/'); });

  it('renders an accessible loading state before resolution and populates venue cards once resolved', async () => {
    const deferred = createDeferred<Venue[]>();
    const view = await mountApp(() => deferred.promise);
    try {
      assert.ok(view.container.querySelector('main [role="status"][aria-live="polite"]'));
      assert.match(view.container.textContent ?? '', /Loading NYC dining/i);
      assert.equal(view.container.querySelectorAll('main article').length, 0);
      await act(async () => { deferred.resolve(SAMPLE_VENUES); await deferred.promise; });
      assert.equal(view.container.querySelectorAll('main article').length, 2);
    } finally {
      await view.unmount();
    }
  });

  it('shows an error alert with a Retry button on load failure and recovers on Retry', async () => {
    let attempts = 0;
    const view = await mountApp(() => (++attempts === 1 ? Promise.reject(new Error('Network offline')) : Promise.resolve(SAMPLE_VENUES)));
    try {
      const alert = view.container.querySelector('main [role="alert"]');
      assert.ok(alert);
      assert.match(alert.textContent ?? '', /Network offline/);
      const retryBtn = Array.from(alert.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Retry');
      assert.ok(retryBtn);
      await act(async () => { retryBtn.click(); });
      assert.equal(attempts, 2);
      assert.equal(view.container.querySelector('main [role="alert"]'), null);
      assert.equal(view.container.querySelectorAll('main article').length, 2);
    } finally {
      await view.unmount();
    }
  });

  it('ignores late catalog resolution after unmount without throwing', async () => {
    const deferred = createDeferred<Venue[]>();
    const view = await mountApp(() => deferred.promise);
    await view.unmount();
    await act(async () => { deferred.resolve(SAMPLE_VENUES); await deferred.promise; });
    assert.equal(view.container.childElementCount, 0);
  });

  it('restores a saved neighborhood once loaded unless the user already changed it during loading', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ selectedNeighborhood: 'SoHo' }));
    const d1 = createDeferred<Venue[]>();
    const v1 = await mountApp(() => d1.promise);
    try {
      await act(async () => { d1.resolve(SAMPLE_VENUES); await d1.promise; });
      assert.equal(v1.container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'SoHo');
      assert.equal(v1.container.querySelectorAll('main article').length, 1);
    } finally {
      await v1.unmount();
    }

    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ selectedNeighborhood: 'SoHo' }));
    const d2 = createDeferred<Venue[]>();
    const v2 = await mountApp(() => d2.promise);
    try {
      const sel = v2.container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'All');
        sel.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
      await act(async () => { d2.resolve(SAMPLE_VENUES); await d2.promise; });
      assert.equal(sel.value, 'All');
      assert.equal(v2.container.querySelectorAll('main article').length, 2);
    } finally {
      await v2.unmount();
    }
  });

  it('preserves a saved neighborhood in UI and storage when another filter changes during loading', async () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ selectedNeighborhood: 'SoHo' }));
    const deferred = createDeferred<Venue[]>();
    const view = await mountApp(() => deferred.promise);
    try {
      const searchInput = view.container.querySelector<HTMLInputElement>('input[type="text"]');
      assert.ok(searchInput);
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(searchInput, 'Bistro');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      const openNowBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find(
        (b) => b.textContent?.trim() === 'Open'
      );
      assert.ok(openNowBtn);
      await act(async () => { openNowBtn.click(); });

      const midLoadStored = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) ?? '{}');
      assert.equal(midLoadStored.selectedNeighborhood, 'SoHo');
      assert.equal(midLoadStored.searchQuery, 'Bistro');
      assert.equal(midLoadStored.openNowOnly, true);

      await act(async () => { deferred.resolve(SAMPLE_VENUES); await deferred.promise; });
      assert.equal(view.container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'SoHo');
      const finalStored = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) ?? '{}');
      assert.equal(finalStored.selectedNeighborhood, 'SoHo');
      assert.equal(finalStored.searchQuery, 'Bistro');
      assert.equal(finalStored.openNowOnly, true);
    } finally {
      await view.unmount();
    }
  });
});
