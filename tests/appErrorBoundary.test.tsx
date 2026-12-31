import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AppErrorBoundary } from '../src/components/AppErrorBoundary';

function HealthyChild() {
  return <div data-testid="healthy">All good</div>;
}

function CrashingChild(): React.ReactElement {
  throw new Error('Simulated render crash');
}

describe('AppErrorBoundary', () => {
  it('renders children when no error occurs', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AppErrorBoundary>
          <HealthyChild />
        </AppErrorBoundary>
      );
    });

    assert.equal(container.textContent, 'All good');

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders dark fallback UI on error and supports reload and storage reset', async () => {
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    const prevConsoleError = console.error;
    const store = new Map<string, string>([
      ['dining_arbitrage_hidden_venues_v1', '{}'],
      ['dining_arbitrage_neighborhood_v1', '"SoHo"'],
      ['dining_arbitrage_cards_v1', '{}'],
    ]);
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    console.error = () => {};

    let reloadCalls = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <AppErrorBoundary onReload={() => { reloadCalls += 1; }}>
            <CrashingChild />
          </AppErrorBoundary>
        );
      });

      const alertEl = container.querySelector('[role="alert"]');
      assert.ok(alertEl, 'fallback alert container renders');
      assert.match(alertEl.className, /bg-\[#0B0E14\]/);
      assert.match(container.textContent ?? '', /Something went wrong/i);

      const buttons = Array.from(container.querySelectorAll('button'));
      const reloadBtn = buttons.find((b) => /reload app/i.test(b.textContent ?? ''));
      const resetBtn = buttons.find((b) => /reset storage/i.test(b.textContent ?? ''));
      assert.ok(reloadBtn, 'Reload button is rendered');
      assert.ok(resetBtn, 'Reset Storage & Reload button is rendered');

      const reloadClasses = reloadBtn.className.split(/\s+/);
      assert.ok(reloadClasses.includes('text-slate-950'), 'Reload button uses dark slate text');
      assert.ok(reloadClasses.includes('bg-emerald-500'), 'Reload button uses emerald-500 fill');
      assert.ok(reloadClasses.includes('hover:bg-emerald-400'), 'Reload button uses emerald-400 hover fill');
      assert.ok(reloadClasses.includes('focus-visible:ring-offset-2'), 'Reload button uses 2px focus ring offset');
      assert.ok(reloadClasses.includes('focus-visible:ring-offset-zinc-900'), 'Reload button offsets focus ring against zinc-900 card');
      assert.ok(!reloadClasses.includes('text-white'), 'Reload button does not use low-contrast white text');
      assert.ok(!reloadClasses.includes('bg-emerald-600'), 'Reload button does not use emerald-600 fill');

      // Clicking Reload reloads without clearing storage
      await act(async () => {
        reloadBtn.click();
      });
      assert.equal(reloadCalls, 1);
      assert.equal(store.size, 3, 'Reload alone does not clear app storage');

      // Clicking Reset Storage & Reload clears all three keys and reloads
      await act(async () => {
        resetBtn.click();
      });
      assert.equal(reloadCalls, 2);
      assert.equal(store.has('dining_arbitrage_hidden_venues_v1'), false);
      assert.equal(store.has('dining_arbitrage_neighborhood_v1'), false);
      assert.equal(store.has('dining_arbitrage_cards_v1'), false);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      console.error = prevConsoleError;
      (globalThis as Record<string, unknown>).localStorage = prevStorage;
    }
  });
});
