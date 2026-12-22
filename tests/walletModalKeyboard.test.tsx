import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WalletModal } from '../src/components/WalletModal';
import { useDialogA11y } from '../src/hooks/useDialogA11y';
import { USER_CARDS } from '../src/data/venues';
import { CardProfile, PointValuations } from '../src/types';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function pressKey(target: EventTarget, key: string) {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function mountWalletModal() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let closeCount = 0;
  const multiplierUpdates: Array<{ id: string; multiplier: number }> = [];
  const valuationUpdates: PointValuations[] = [];

  function Harness() {
    const [isOpen, setIsOpen] = useState(true);
    const [cards, setCards] = useState<CardProfile[]>(() => USER_CARDS.map((c) => ({ ...c })));
    const [valuations, setValuations] = useState<PointValuations>(() => ({ ...DEFAULT_POINT_VALUATIONS }));

    return (
      <WalletModal
        isOpen={isOpen}
        onClose={() => {
          closeCount += 1;
          setIsOpen(false);
        }}
        cards={cards}
        valuations={valuations}
        onToggleCard={(id) =>
          setCards((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: c.enabled === false } : c)))
        }
        onUpdateCardMultiplier={(id, multiplier) => {
          multiplierUpdates.push({ id, multiplier });
          setCards((prev) => prev.map((c) => (c.id === id ? { ...c, diningMultiplier: multiplier } : c)));
        }}
        onAddCustomCard={(card) => setCards((prev) => [...prev, card])}
        onDeleteCustomCard={(id) => setCards((prev) => prev.filter((c) => c.id !== id))}
        onUpdateValuations={(next) => {
          valuationUpdates.push(next);
          setValuations(next);
        }}
      />
    );
  }

  return {
    container,
    getCloseCount: () => closeCount,
    multiplierUpdates,
    valuationUpdates,
    render: async () => {
      await act(async () => root.render(<Harness />));
    },
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('WalletModal keyboard Escape and focus restoration', () => {
  it('cancels an inline multiplier edit on Escape without closing or committing and restores focus to the edit button', async () => {
    const view = mountWalletModal();
    await view.render();
    try {
      const card = USER_CARDS[0];
      const editBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${card.name} dining multiplier (${card.diningMultiplier}x)"]`
      )!;
      assert.ok(editBtn, 'multiplier edit button renders');
      await act(async () => { editBtn.click(); });

      const input = view.container.querySelector<HTMLInputElement>(
        `input[aria-label="Dining multiplier for ${card.name}"]`
      )!;
      assert.ok(input, 'inline multiplier input renders');
      input.focus();
      await act(async () => { setInputValue(input, '9'); });
      assert.equal(input.value, '9');

      // Press Escape and simulate a stray blur event before/during unmount
      await act(async () => {
        pressKey(input, 'Escape');
        input.dispatchEvent(new window.FocusEvent('blur', { bubbles: false }));
      });

      assert.equal(view.getCloseCount(), 0, 'Escape during multiplier edit keeps WalletModal open');
      assert.ok(view.container.querySelector('[role="dialog"]'), 'dialog remains mounted');
      assert.equal(view.multiplierUpdates.length, 0, 'canceling with Escape does not commit multiplier');
      assert.equal(view.container.querySelector(`input[aria-label="Dining multiplier for ${card.name}"]`), null);

      const restoredBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${card.name} dining multiplier (${card.diningMultiplier}x)"]`
      )!;
      assert.ok(restoredBtn, 'multiplier edit button remounts with original value');
      assert.equal(document.activeElement, restoredBtn, 'focus is restored to the card edit multiplier button');

      await act(async () => { pressKey(restoredBtn, 'Escape'); });
      assert.equal(view.getCloseCount(), 1, 'second Escape closes WalletModal once edit mode ended');
      assert.equal(view.container.querySelector('[role="dialog"]'), null, 'dialog unmounts on second Escape');
    } finally {
      await view.unmount();
    }
  });

  it('commits an inline multiplier edit on Enter and restores focus to the edit button', async () => {
    const view = mountWalletModal();
    await view.render();
    try {
      const card = USER_CARDS[0];
      const editBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${card.name} dining multiplier (${card.diningMultiplier}x)"]`
      )!;
      await act(async () => { editBtn.click(); });

      const input = view.container.querySelector<HTMLInputElement>(
        `input[aria-label="Dining multiplier for ${card.name}"]`
      )!;
      input.focus();
      await act(async () => { setInputValue(input, '5.5'); });
      await act(async () => {
        pressKey(input, 'Enter');
        input.dispatchEvent(new window.FocusEvent('blur', { bubbles: false }));
      });

      assert.equal(view.getCloseCount(), 0, 'Enter keeps WalletModal open');
      assert.equal(view.multiplierUpdates.length, 1, 'Enter commits multiplier exactly once');
      assert.deepEqual(view.multiplierUpdates[0], { id: card.id, multiplier: 5.5 });

      const updatedBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${card.name} dining multiplier (5.5x)"]`
      )!;
      assert.ok(updatedBtn, 'edit button renders updated multiplier');
      assert.equal(document.activeElement, updatedBtn, 'focus is restored to the edit button after Enter');
    } finally {
      await view.unmount();
    }
  });

  it('commits multiplier on blur without stealing focus from the newly focused control', async () => {
    const view = mountWalletModal();
    await view.render();
    try {
      const card = USER_CARDS[0];
      const editBtn = view.container.querySelector<HTMLButtonElement>(
        `button[aria-label="Edit ${card.name} dining multiplier (${card.diningMultiplier}x)"]`
      )!;
      await act(async () => { editBtn.click(); });

      const input = view.container.querySelector<HTMLInputElement>(
        `input[aria-label="Dining multiplier for ${card.name}"]`
      )!;
      input.focus();
      await act(async () => { setInputValue(input, '6'); });

      const doneBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Done'
      )!;
      assert.ok(doneBtn, 'Done button renders');
      await act(async () => { doneBtn.focus(); });

      assert.equal(view.multiplierUpdates.length, 1, 'blur commits the updated multiplier');
      assert.deepEqual(view.multiplierUpdates[0], { id: card.id, multiplier: 6 });
      assert.equal(document.activeElement, doneBtn, 'focus stays on Done and is not stolen back');
    } finally {
      await view.unmount();
    }
  });

  it('reverts a dirty point valuation draft on first Escape keeping focus and closes modal on second Escape', async () => {
    const view = mountWalletModal();
    await view.render();
    try {
      await act(async () => {
        view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click();
      });
      const amexInput = view.container.querySelector<HTMLInputElement>('#cpp-amex-mr')!;
      assert.ok(amexInput, 'Amex MR cpp input renders');
      const initialVal = amexInput.value;
      amexInput.focus();
      await act(async () => { setInputValue(amexInput, '3.25'); });
      assert.equal(amexInput.value, '3.25');

      // First Escape: clears dirty draft, keeps modal open, keeps focus on input
      await act(async () => { pressKey(amexInput, 'Escape'); });
      assert.equal(view.getCloseCount(), 0, 'first Escape on dirty cpp draft keeps modal open');
      assert.ok(view.container.querySelector('[role="dialog"]'), 'dialog remains open');
      assert.equal(view.valuationUpdates.length, 0, 'Escape does not commit valuation draft');
      assert.equal(amexInput.value, initialVal, 'cpp input reverts to saved valuation');
      assert.equal(document.activeElement, amexInput, 'focus stays on the cpp input after reverting draft');

      // Second Escape (now clean): bubbles and closes modal
      await act(async () => { pressKey(amexInput, 'Escape'); });
      assert.equal(view.getCloseCount(), 1, 'second Escape on clean cpp input closes WalletModal');
      assert.equal(view.container.querySelector('[role="dialog"]'), null, 'dialog unmounts');
    } finally {
      await view.unmount();
    }
  });

  it('closes WalletModal immediately on Escape when idle or when cpp input is clean', async () => {
    const view = mountWalletModal();
    await view.render();
    try {
      const dialog = view.container.querySelector<HTMLElement>('[role="dialog"]')!;
      await act(async () => { pressKey(dialog, 'Escape'); });
      assert.equal(view.getCloseCount(), 1, 'Escape closes modal when idle');
      assert.equal(view.container.querySelector('[role="dialog"]'), null);
    } finally {
      await view.unmount();
    }

    const view2 = mountWalletModal();
    await view2.render();
    try {
      await act(async () => {
        view2.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click();
      });
      const amexInput = view2.container.querySelector<HTMLInputElement>('#cpp-amex-mr')!;
      amexInput.focus();
      await act(async () => { pressKey(amexInput, 'Escape'); });
      assert.equal(view2.getCloseCount(), 1, 'Escape on clean cpp input closes modal immediately');
      assert.equal(view2.container.querySelector('[role="dialog"]'), null);
    } finally {
      await view2.unmount();
    }
  });

  it('useDialogA11y ignores defaultPrevented Escape events and handles normal Escape events', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let closeCalls = 0;

    function DialogHarness() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogA11y({ isOpen: true, onClose: () => { closeCalls += 1; }, containerRef: ref });
      return <div ref={ref} role="dialog" tabIndex={-1}><button type="button">Inside</button></div>;
    }

    try {
      await act(async () => root.render(<DialogHarness />));
      const preventedEvent = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      preventedEvent.preventDefault();
      await act(async () => { window.dispatchEvent(preventedEvent); });
      assert.equal(closeCalls, 0, 'defaultPrevented Escape does not close dialog');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(closeCalls, 1, 'normal Escape closes dialog');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
