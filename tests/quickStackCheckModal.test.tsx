import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QuickStackCheckModal } from '../src/components/QuickStackCheckModal';
import { Header } from '../src/components/Header';
import { EmptyStateRecovery } from '../src/components/EmptyStateRecovery';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';
import { USER_CARDS, VENUES } from '../src/data/venues';
import type { EmptyStateRecoveryResult } from '../src/utils/emptyStateRecovery';

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

describe('QuickStackCheckModal', () => {
  const ellaFunt = VENUES.find((v) => v.id === 'ella-funt')!;
  const fixedNow = new Date('2026-12-26T18:00:00Z');

  it('recalculates live on Ella Funt when confirming 5x Bilt, shows conflict banner, and resets inputs without closing', async () => {
    let closeCalls = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <QuickStackCheckModal
            isOpen
            onClose={() => {
              closeCalls += 1;
            }}
            userCards={USER_CARDS}
            isRentDay={false}
            valuations={DEFAULT_POINT_VALUATIONS}
            initialVenue={ellaFunt}
            asOf="2026-12-26"
            now={fixedNow}
          />
        )
      );

      const dialog = container.querySelector('[role="dialog"]');
      assert.ok(dialog, 'Quick Stack Check dialog renders');

      const nameInput = container.querySelector<HTMLInputElement>('#quick-stack-restaurant-name')!;
      assert.equal(nameInput.value, 'Ella Funt');

      const biltToggle = container.querySelector<HTMLInputElement>('#quick-stack-bilt-toggle')!;
      const biltInput = container.querySelector<HTMLInputElement>('#quick-stack-bilt-value')!;
      assert.equal(biltToggle.checked, false, 'unverified Bilt proxy starts unchecked');
      assert.equal(biltInput.disabled, true, 'Bilt input is disabled while unchecked');
      assert.ok(
        dialog.textContent?.includes('~21.2% back'),
        'Seated 21.2% leads before confirming Bilt under NYC total-bill normalization'
      );
      assert.ok(
        dialog.textContent?.includes('Conflict: inKind forfeits Seated'),
        'conflict warning renders for overlapping inKind and Seated'
      );

      // Enable Bilt and enter 5x
      await act(async () => {
        biltToggle.click();
      });
      assert.equal(biltToggle.checked, true);
      assert.equal(biltInput.disabled, false);

      await act(async () => {
        setInputValue(biltInput, '5');
      });

      assert.ok(
        dialog.textContent?.includes('~30.2% back'),
        'winner updates live to ~30.2% back after entering 5x Bilt'
      );
      assert.ok(
        dialog.textContent?.includes('Conflict: inKind forfeits Bilt and Seated') ||
          dialog.textContent?.includes('Conflict: inKind forfeits Seated and Bilt'),
        'conflict banner includes both Bilt and Seated'
      );

      // Reset inputs should restore initial Ella Funt state without closing the modal
      const resetBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Reset inputs'
      )!;
      assert.ok(resetBtn, 'Reset inputs button renders');
      await act(async () => {
        resetBtn.click();
      });

      assert.equal(closeCalls, 0, 'Reset inputs does not close the dialog');
      assert.equal(biltToggle.checked, false, 'Reset inputs unchecks unverified Bilt');
      assert.equal(biltInput.value, '', 'Reset inputs clears Bilt multiplier');
      assert.ok(
        dialog.textContent?.includes('~21.2% back'),
        'winner reverts to ~21.2% back after reset'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('traps Tab focus inside the dialog and dismisses on Escape', async () => {
    let closeCalls = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <QuickStackCheckModal
            isOpen
            onClose={() => {
              closeCalls += 1;
            }}
            userCards={USER_CARDS}
            isRentDay={false}
            valuations={DEFAULT_POINT_VALUATIONS}
            initialQuery="Atomix"
            asOf="2026-12-26"
            now={fixedNow}
          />
        )
      );

      const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.ok(dialog, 'dialog renders');
      assert.ok(dialog.textContent?.includes('~8% back'), 'unlisted Atomix shows ~8% back');
      assert.ok(
        dialog.textContent?.includes('American Express Gold'),
        'unlisted Atomix recommends Amex Gold'
      );

      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      assert.ok(focusables.length >= 2, 'dialog has multiple focusable controls');

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      // Tab from last wraps to first
      last.focus();
      assert.equal(document.activeElement, last);
      await act(async () => {
        window.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
        );
      });
      assert.equal(document.activeElement, first, 'Tab wraps from last focusable to first');

      // Shift+Tab from first wraps to last
      await act(async () => {
        window.dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key: 'Tab',
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      assert.equal(document.activeElement, last, 'Shift+Tab wraps from first focusable to last');

      // Escape dismisses dialog
      await act(async () => {
        window.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });
      assert.equal(closeCalls, 1, 'Escape calls onClose once');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('wires entry triggers in Header, EmptyStateRecovery, and VenueDetailModal', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let headerClicked = 0;
    let emptyQueryReceived = '';
    let detailVenueReceived = '';

    const recovery: EmptyStateRecoveryResult = {
      heading: 'No spots match "Atomix"',
      diagnostic: 'Try clearing your search or checking a live stack.',
      actions: [{ kind: 'search', label: 'Clear query (3300 spots)', count: 3300 }],
      hiddenMatchIds: [],
      hasFilterConstraint: true,
    };

    try {
      await act(async () =>
        root.render(
          <>
            <Header
              locationLoading={false}
              onLocateMe={() => {}}
              isRentDay={false}
              onToggleRentDay={() => {}}
              hiddenCount={0}
              onOpenHiddenModal={() => {}}
              onOpenWalletModal={() => {}}
              onOpenQuickStack={() => {
                headerClicked += 1;
              }}
              onOpenImprove={() => {}}
              activeCardCount={7}
              hasBiltCard
            />
            <EmptyStateRecovery
              recovery={recovery}
              onRelaxFilter={() => {}}
              onUnhideMatching={() => {}}
              onOpenHiddenModal={() => {}}
              onResetAllFilters={() => {}}
              searchQuery="Atomix"
              onOpenQuickStack={(q) => {
                emptyQueryReceived = q;
              }}
            />
            <VenueDetailModal
              venue={ellaFunt}
              userCards={USER_CARDS}
              isRentDay={false}
              valuations={DEFAULT_POINT_VALUATIONS}
              onTestLiveRates={(v) => {
                detailVenueReceived = v.id;
              }}
              onClose={() => {}}
            />
          </>
        )
      );

      const stackCheckBtn = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Stack Check"]'
      );
      assert.ok(stackCheckBtn, 'Header renders Stack Check button');
      await act(async () => stackCheckBtn.click());
      assert.equal(headerClicked, 1);

      const emptyStackBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Check stack for')
      );
      assert.ok(emptyStackBtn, 'EmptyStateRecovery renders Check stack for "Atomix" button');
      assert.ok(emptyStackBtn.textContent?.includes('Atomix'));
      await act(async () => emptyStackBtn.click());
      assert.equal(emptyQueryReceived, 'Atomix');

      const testLiveRatesBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Test live rates'
      );
      assert.ok(testLiveRatesBtn, 'VenueDetailModal renders Test live rates button');
      await act(async () => testLiveRatesBtn.click());
      assert.equal(detailVenueReceived, 'ella-funt');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('clamps out-of-range displayed offer inputs on change and normalizes on blur so UI matches calculation', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <QuickStackCheckModal
            isOpen
            onClose={() => {}}
            userCards={USER_CARDS}
            isRentDay={false}
            valuations={DEFAULT_POINT_VALUATIONS}
            initialQuery="Atomix"
            asOf="2026-12-26"
            now={fixedNow}
          />
        )
      );

      const dialog = container.querySelector('[role="dialog"]')!;
      const seatedToggle = container.querySelector<HTMLInputElement>('#quick-stack-seated-toggle')!;
      const seatedInput = container.querySelector<HTMLInputElement>('#quick-stack-seated-value')!;
      const inKindToggle = container.querySelector<HTMLInputElement>('#quick-stack-inkind-toggle')!;
      const inKindInput = container.querySelector<HTMLInputElement>('#quick-stack-inkind-value')!;
      const biltToggle = container.querySelector<HTMLInputElement>('#quick-stack-bilt-toggle')!;
      const biltInput = container.querySelector<HTMLInputElement>('#quick-stack-bilt-value')!;
      const blackbirdToggle = container.querySelector<HTMLInputElement>(
        '#quick-stack-blackbird-toggle'
      )!;
      const blackbirdInput = container.querySelector<HTMLInputElement>(
        '#quick-stack-blackbird-value'
      )!;
      const resyToggle = container.querySelector<HTMLInputElement>('#quick-stack-resy-toggle')!;
      const resyInput = container.querySelector<HTMLInputElement>('#quick-stack-resy-value')!;

      // Enable Seated and enter 150 -> displayed input clamps to 100 and matches 100% F&B (~77.6% total bill) + 8% card = ~85.6% back
      await act(async () => {
        seatedToggle.click();
      });
      await act(async () => {
        setInputValue(seatedInput, '150');
      });
      assert.equal(seatedInput.value, '100', 'Seated displayed input clamps 150 to 100');
      assert.ok(
        dialog.textContent?.includes('~85.6% back'),
        'Seated calculation reflects the displayed 100% value (~85.6% back on NYC total bill with 8% Amex Gold)'
      );

      // Negative values clamp to 0 on change
      await act(async () => {
        setInputValue(seatedInput, '-5');
      });
      assert.equal(seatedInput.value, '0', 'Negative Seated input clamps to 0');

      // inKind clamps 180 -> 100
      await act(async () => {
        inKindToggle.click();
      });
      await act(async () => {
        setInputValue(inKindInput, '180');
      });
      assert.equal(inKindInput.value, '100', 'inKind displayed input clamps 180 to 100');

      // Bilt clamps 40 -> 25
      await act(async () => {
        biltToggle.click();
      });
      await act(async () => {
        setInputValue(biltInput, '40');
      });
      assert.equal(biltInput.value, '25', 'Bilt displayed input clamps 40 to 25');

      // Blackbird clamps 25000 -> 10000
      await act(async () => {
        blackbirdToggle.click();
      });
      await act(async () => {
        setInputValue(blackbirdInput, '25000');
      });
      assert.equal(blackbirdInput.value, '10000', 'Blackbird displayed input clamps 25000 to 10000');

      // Resy clamps 80 -> 25 and normalizes trailing decimal on blur
      await act(async () => {
        resyToggle.click();
      });
      await act(async () => {
        setInputValue(resyInput, '80');
      });
      assert.equal(resyInput.value, '25', 'Resy displayed input clamps 80 to 25');

      await act(async () => {
        resyInput.focus();
        setInputValue(resyInput, '5.0');
      });
      await act(async () => {
        resyInput.blur();
      });
      assert.equal(resyInput.value, '5', 'Resy input normalizes on blur');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('forwards custom tipPercent to calculateRankedStacks so Quick Stack matches wallet tip settings', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <QuickStackCheckModal
            isOpen
            onClose={() => {}}
            userCards={USER_CARDS}
            isRentDay={false}
            valuations={DEFAULT_POINT_VALUATIONS}
            tipPercent={0}
            initialVenue={ellaFunt}
            asOf="2026-12-26"
            now={fixedNow}
          />
        )
      );

      const dialog = container.querySelector('[role="dialog"]')!;
      // At 0% tip (8.875% NYC tax only, fbShare = 1 / 1.08875 ≈ 0.91848):
      // Seated 17% F&B + 8% Amex Gold = 23.6%
      assert.ok(
        dialog.textContent?.includes('~23.6% back'),
        'custom tipPercent=0 updates effective return to ~23.6% back'
      );
      assert.ok(
        dialog.textContent?.includes('0% tip'),
        'stack math footnote displays configured tipPercent'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('keeps DOM input synced to max when typing extra digits at the ceiling (e.g. 100 -> 1000)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <QuickStackCheckModal
            isOpen
            onClose={() => {}}
            userCards={USER_CARDS}
            isRentDay={false}
            valuations={DEFAULT_POINT_VALUATIONS}
            initialQuery="Atomix"
            asOf="2026-12-26"
            now={fixedNow}
          />
        )
      );

      const dialog = container.querySelector('[role="dialog"]')!;
      const seatedToggle = container.querySelector<HTMLInputElement>('#quick-stack-seated-toggle')!;
      const seatedInput = container.querySelector<HTMLInputElement>('#quick-stack-seated-value')!;
      const biltToggle = container.querySelector<HTMLInputElement>('#quick-stack-bilt-toggle')!;
      const biltInput = container.querySelector<HTMLInputElement>('#quick-stack-bilt-value')!;

      await act(async () => {
        seatedToggle.click();
      });

      // Set Seated to its max (100), then type another digit ('1000') and again ('1005')
      await act(async () => {
        setInputValue(seatedInput, '100');
      });
      assert.equal(seatedInput.value, '100');

      await act(async () => {
        setInputValue(seatedInput, '1000');
      });
      assert.equal(
        seatedInput.value,
        '100',
        'typing an extra digit when Seated is already 100 forces DOM value back to 100'
      );
      assert.ok(
        dialog.textContent?.includes('~85.6% back'),
        'stack calculation stays at 100% Seated (~85.6% back)'
      );

      await act(async () => {
        setInputValue(seatedInput, '1005');
      });
      assert.equal(
        seatedInput.value,
        '100',
        'repeated over-max input after clamping still keeps DOM value at 100'
      );

      // Subsequent normal edit (e.g. backspacing to 10) still updates state & DOM cleanly
      await act(async () => {
        setInputValue(seatedInput, '10');
      });
      assert.equal(seatedInput.value, '10', 'subsequent valid edit updates input after clamping');

      // Same ceiling check for multiplier input (Bilt max = 25)
      await act(async () => {
        biltToggle.click();
      });
      await act(async () => {
        setInputValue(biltInput, '25');
      });
      assert.equal(biltInput.value, '25');

      await act(async () => {
        setInputValue(biltInput, '250');
      });
      assert.equal(
        biltInput.value,
        '25',
        'typing an extra digit when Bilt is already 25 forces DOM value back to 25'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
