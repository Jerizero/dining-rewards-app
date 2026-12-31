import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { AppErrorBoundary } from '../src/components/AppErrorBoundary';
import { withMockLocalStorage, withMounted } from './testDom';

function HealthyChild() {
  return <div data-testid="healthy">All good</div>;
}

function CrashingChild(): React.ReactElement {
  throw new Error('Simulated render crash');
}

describe('AppErrorBoundary', () => {
  it('renders children when no error occurs', async () => {
    await withMounted(
      <AppErrorBoundary>
        <HealthyChild />
      </AppErrorBoundary>,
      ({ container }) => {
        assert.equal(container.textContent, 'All good');
      }
    );
  });

  it('renders dark fallback UI on error and supports reload and storage reset', async () => {
    const prevConsoleError = console.error;
    console.error = () => {};

    let reloadCalls = 0;

    try {
      await withMockLocalStorage(
        {
          initialEntries: {
            dining_arbitrage_hidden_venues_v1: '{}',
            dining_arbitrage_neighborhood_v1: '"SoHo"',
            dining_arbitrage_cards_v1: '{}',
          },
        },
        async (storage) => {
          await withMounted(
            <AppErrorBoundary
              onReload={() => {
                reloadCalls += 1;
              }}
            >
              <CrashingChild />
            </AppErrorBoundary>,
            async ({ container }) => {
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
              assert.equal(storage.length, 3, 'Reload alone does not clear app storage');

              // Clicking Reset Storage & Reload clears all three keys and reloads
              await act(async () => {
                resetBtn.click();
              });
              assert.equal(reloadCalls, 2);
              assert.equal(storage.getItem('dining_arbitrage_hidden_venues_v1'), null);
              assert.equal(storage.getItem('dining_arbitrage_neighborhood_v1'), null);
              assert.equal(storage.getItem('dining_arbitrage_cards_v1'), null);
            }
          );
        }
      );
    } finally {
      console.error = prevConsoleError;
    }
  });
});
