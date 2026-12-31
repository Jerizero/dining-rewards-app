import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WalletModal } from '../src/components/WalletModal';
import { USER_CARDS } from '../src/data/venues';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';
import { CardProfile, PointValuations } from '../src/types';

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    render: async (el: React.ReactElement = element) => {
      await act(async () => root.render(el));
    },
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('WalletModal form validation, input hints, and clamping live announcements', () => {
  it('shows accessible error on empty and whitespace-only custom card submit, clears on typing, and submits valid card', async () => {
    const addedCards: CardProfile[] = [];
    const noop = () => {};

    const view = mount(
      <WalletModal
        isOpen
        onClose={noop}
        cards={USER_CARDS}
        valuations={DEFAULT_POINT_VALUATIONS}
        onToggleCard={noop}
        onUpdateCardMultiplier={noop}
        onAddCustomCard={(card) => addedCards.push(card)}
        onDeleteCustomCard={noop}
        onUpdateValuations={noop}
      />
    );
    await view.render();

    try {
      const addTrigger = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Add Custom Card')
      )!;
      assert.ok(addTrigger, 'Add Custom Card button renders');
      await act(async () => addTrigger.click());

      const form = view.container.querySelector<HTMLFormElement>('form')!;
      assert.ok(form, 'custom card form renders');
      assert.equal(form.noValidate, true, 'custom card form uses noValidate for accessible inline validation');

      const nameInput = view.container.querySelector<HTMLInputElement>('#custom-card-name')!;
      assert.ok(nameInput, '#custom-card-name renders');
      assert.equal(nameInput.getAttribute('aria-required'), 'true', '#custom-card-name sets aria-required="true"');
      assert.equal(nameInput.getAttribute('aria-invalid'), null, '#custom-card-name is not invalid initially');
      assert.equal(nameInput.getAttribute('aria-describedby'), null, '#custom-card-name has no error describedby initially');

      const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

      // 1. Empty submit shows role="alert" error and focuses #custom-card-name
      submitBtn.focus();
      await act(async () => submitBtn.click());

      const emptyError = view.container.querySelector<HTMLElement>('#custom-card-name-error');
      assert.ok(emptyError, 'empty submit renders #custom-card-name-error');
      assert.equal(emptyError.getAttribute('role'), 'alert', 'error element uses role="alert"');
      assert.match(emptyError.textContent || '', /enter a card name/i);
      assert.equal(nameInput.getAttribute('aria-invalid'), 'true', 'sets aria-invalid="true" on empty submit');
      assert.equal(
        nameInput.getAttribute('aria-describedby'),
        'custom-card-name-error',
        'wires aria-describedby to #custom-card-name-error'
      );
      assert.equal(document.activeElement, nameInput, 'moves focus to #custom-card-name on invalid submit');
      assert.equal(addedCards.length, 0, 'does not add a card on empty submit');

      // 2. Typing whitespace-only keeps error, and submitting whitespace-only still blocks and focuses input
      await act(async () => setInputValue(nameInput, '   '));
      assert.ok(view.container.querySelector('#custom-card-name-error'), 'whitespace-only input does not clear error');
      submitBtn.focus();
      await act(async () => submitBtn.click());
      assert.equal(document.activeElement, nameInput, 'moves focus back to #custom-card-name on whitespace-only submit');
      assert.equal(addedCards.length, 0, 'does not add a card on whitespace-only submit');

      // 3. Typing a non-empty name clears error and aria-invalid
      await act(async () => setInputValue(nameInput, '  Citi Custom Cash  '));
      assert.equal(view.container.querySelector('#custom-card-name-error'), null, 'non-empty typing clears error');
      assert.equal(nameInput.getAttribute('aria-invalid'), null, 'non-empty typing removes aria-invalid');
      assert.equal(nameInput.getAttribute('aria-describedby'), null, 'non-empty typing removes aria-describedby');

      // 4. Valid submit adds card with trimmed name and closes form
      await act(async () => submitBtn.click());
      assert.equal(addedCards.length, 1, 'valid submit adds custom card');
      assert.equal(addedCards[0].name, 'Citi Custom Cash', 'trims custom card name on submit');
      assert.equal(view.container.querySelector('form'), null, 'closes add form after valid submit');
    } finally {
      await view.unmount();
    }
  });

  it('clears stale nameError and cpp status notice on cancel, tab switch, and modal close/reopen', async () => {
    const noop = () => {};

    function Harness() {
      const [isOpen, setIsOpen] = useState(true);
      const [valuations, setValuations] = useState<PointValuations>({ ...DEFAULT_POINT_VALUATIONS });
      return (
        <div>
          <button type="button" data-test-toggle onClick={() => setIsOpen((v) => !v)}>
            Toggle
          </button>
          <WalletModal
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            cards={USER_CARDS}
            valuations={valuations}
            onToggleCard={noop}
            onUpdateCardMultiplier={noop}
            onAddCustomCard={noop}
            onDeleteCustomCard={noop}
            onUpdateValuations={setValuations}
          />
        </div>
      );
    }

    const view = mount(<Harness />);
    await view.render();

    try {
      // Trigger nameError, then click Cancel -> reopen form -> error must be cleared
      const openAddForm = async () => {
        const btn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          b.textContent?.includes('Add Custom Card')
        )!;
        await act(async () => btn.click());
      };

      await openAddForm();
      await act(async () => {
        view.container.querySelector<HTMLButtonElement>('form button[type="submit"]')!.click();
      });
      assert.ok(view.container.querySelector('#custom-card-name-error'), 'error shown before cancel');

      const cancelBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('form button')).find(
        (b) => b.textContent?.trim() === 'Cancel'
      )!;
      await act(async () => cancelBtn.click());
      await openAddForm();
      assert.equal(view.container.querySelector('#custom-card-name-error'), null, 'Cancel clears stale nameError');

      // Trigger nameError again, switch to valuations tab and back -> error must be cleared
      await act(async () => {
        view.container.querySelector<HTMLButtonElement>('form button[type="submit"]')!.click();
      });
      assert.ok(view.container.querySelector('#custom-card-name-error'), 'error shown before tab switch');
      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click());
      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-cards')!.click());
      assert.equal(view.container.querySelector('#custom-card-name-error'), null, 'tab switch clears stale nameError');

      // Trigger cpp clamp announcement, close and reopen modal -> status announcement and notice must be cleared
      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click());
      const amexInput = view.container.querySelector<HTMLInputElement>('#cpp-amex-mr')!;
      await act(async () => setInputValue(amexInput, '10'));
      await act(async () => {
        amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const liveRegion = view.container.querySelector<HTMLElement>(
        '[role="dialog"] [role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      assert.match(liveRegion.textContent || '', /5\.0¢\/pt/, 'clamping announces before close');
      assert.equal(liveRegion.classList.contains('sr-only'), false, 'live region is visible when notice is active');

      const toggleBtn = view.container.querySelector<HTMLButtonElement>('[data-test-toggle]')!;
      await act(async () => toggleBtn.click()); // close
      await act(async () => toggleBtn.click()); // reopen

      const reopenedLiveRegion = view.container.querySelector<HTMLElement>(
        '[role="dialog"] [role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      assert.equal(reopenedLiveRegion.textContent?.trim(), '', 'reopening modal clears stale live region text');
      assert.equal(
        reopenedLiveRegion.classList.contains('sr-only'),
        true,
        'reopening modal hides stale visible cpp notice'
      );
    } finally {
      await view.unmount();
    }
  });

  it('wires aria-describedby hints on Point Values inputs and announces clamped and reverted edits via persistent live region', async () => {
    const noop = () => {};

    function Harness() {
      const [valuations, setValuations] = useState<PointValuations>({ ...DEFAULT_POINT_VALUATIONS });
      return (
        <WalletModal
          isOpen
          onClose={noop}
          cards={USER_CARDS}
          valuations={valuations}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={noop}
          onDeleteCustomCard={noop}
          onUpdateValuations={setValuations}
        />
      );
    }

    const view = mount(<Harness />);
    await view.render();

    try {
      // Persistent polite live region is mounted before any edits occur
      const liveRegion = view.container.querySelector<HTMLElement>(
        '[role="dialog"] [role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      assert.ok(liveRegion, 'persistent polite live region is mounted inside dialog');
      assert.equal(liveRegion.textContent?.trim(), '', 'live region starts empty');
      assert.equal(liveRegion.classList.contains('sr-only'), true, 'live region starts visually hidden when empty');

      // Switch to Point Values tab
      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click());

      const rangeHint = view.container.querySelector<HTMLElement>('#wallet-cpp-range-hint');
      assert.ok(rangeHint, '#wallet-cpp-range-hint renders above Point Values list');
      assert.match(rangeHint.textContent || '', /0\.5.*5\.0¢\/pt/);

      const panel = view.container.querySelector<HTMLElement>('#wallet-panel-valuations')!;
      const cppInputs = Array.from(panel.querySelectorAll<HTMLInputElement>('input[id^="cpp-"]'));
      assert.ok(cppInputs.length > 0, 'editable Point Values inputs render');

      for (const input of cppInputs) {
        const describedBy = input.getAttribute('aria-describedby');
        assert.ok(describedBy, `${input.id} sets aria-describedby`);
        const ids = describedBy.split(/\s+/);
        assert.ok(ids.includes(`${input.id}-default`), `${input.id} references its Default hint ID`);
        assert.ok(ids.includes(`${input.id}-unit`), `${input.id} references its ¢/pt unit ID`);
        assert.ok(ids.includes('wallet-cpp-range-hint'), `${input.id} references #wallet-cpp-range-hint`);
        for (const id of ids) {
          const target = panel.querySelector(`#${id}`);
          assert.ok(target, `referenced aria-describedby target #${id} exists in #wallet-panel-valuations`);
        }
      }

      const amexInput = panel.querySelector<HTMLInputElement>('#cpp-amex-mr')!;

      // 1. Below-min clamp: 0.1 -> 0.5
      await act(async () => setInputValue(amexInput, '0.1'));
      await act(async () => {
        amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(amexInput.value, '0.5', 'clamps 0.1 up to 0.5');
      assert.match(liveRegion.textContent || '', /Amex MR.*0\.5¢\/pt/, 'announces lower bound clamp');
      assert.equal(liveRegion.classList.contains('sr-only'), false, 'renders visible clamping notice');

      // 2. Above-max clamp: 10 -> 5.0
      await act(async () => setInputValue(amexInput, '10'));
      await act(async () => {
        amexInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(amexInput.value, '5', 'clamps 10 down to 5');
      const firstMaxSpan = liveRegion.querySelector('span');
      assert.ok(firstMaxSpan, 'renders keyed span inside live region');
      assert.match(firstMaxSpan.textContent || '', /Amex MR.*5\.0¢\/pt/, 'announces upper bound clamp');

      // 3. Repeated identical out-of-range input (10 again) replaces keyed span for re-announcement
      await act(async () => setInputValue(amexInput, '10'));
      await act(async () => {
        amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const secondMaxSpan = liveRegion.querySelector('span');
      assert.ok(secondMaxSpan, 'renders new keyed span on repeated clamp');
      assert.equal(secondMaxSpan.textContent, firstMaxSpan.textContent);
      assert.notEqual(
        secondMaxSpan,
        firstMaxSpan,
        'repeated identical clamp replaces live-region child node so screen readers re-announce'
      );

      // 4. Non-numeric input ('abc') reverts and announces
      await act(async () => setInputValue(amexInput, 'abc'));
      await act(async () => {
        amexInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(amexInput.value, '5', 'reverts non-numeric input to previous value');
      assert.match(liveRegion.textContent || '', /Amex MR.*5\.0¢\/pt/, 'announces reverted value on invalid text');
      assert.match(liveRegion.textContent || '', /reverted to 5\.0¢\/pt/i);

      // 5. Valid in-range edit clears previous clamping notice
      await act(async () => setInputValue(amexInput, '1.8'));
      await act(async () => {
        amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(amexInput.value, '1.8', 'accepts valid in-range edit');
      assert.equal(liveRegion.textContent?.trim(), '', 'valid in-range edit clears live region');
      assert.equal(liveRegion.classList.contains('sr-only'), true, 'valid in-range edit hides visible notice');
    } finally {
      await view.unmount();
    }
  });

  it('wires aria-describedby hints and announces clamped/reverted edits for #inkind-credit-discount and #tip-percent-input', async () => {
    const noop = () => {};

    function Harness() {
      const [valuations, setValuations] = useState<PointValuations>({ ...DEFAULT_POINT_VALUATIONS });
      const [inKindDiscount, setInKindDiscount] = useState(0);
      const [tipPercent, setTipPercent] = useState(20);
      return (
        <WalletModal
          isOpen
          onClose={noop}
          cards={USER_CARDS}
          valuations={valuations}
          inKindCreditDiscountPct={inKindDiscount}
          tipPercent={tipPercent}
          onToggleCard={noop}
          onUpdateCardMultiplier={noop}
          onAddCustomCard={noop}
          onDeleteCustomCard={noop}
          onUpdateValuations={setValuations}
          onUpdateInKindCreditDiscount={setInKindDiscount}
          onUpdateTipPercent={setTipPercent}
        />
      );
    }

    const view = mount(<Harness />);
    await view.render();

    try {
      const liveRegion = view.container.querySelector<HTMLElement>(
        '[role="dialog"] [role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      assert.ok(liveRegion, 'persistent polite live region is mounted');

      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click());
      const panel = view.container.querySelector<HTMLElement>('#wallet-panel-valuations')!;

      // --- #inkind-credit-discount ---
      const inKindInput = panel.querySelector<HTMLInputElement>('#inkind-credit-discount')!;
      assert.ok(inKindInput, '#inkind-credit-discount renders');
      const inKindDescribedBy = inKindInput.getAttribute('aria-describedby');
      assert.ok(inKindDescribedBy, '#inkind-credit-discount sets aria-describedby');
      const inKindIds = inKindDescribedBy.split(/\s+/);
      assert.ok(inKindIds.includes('inkind-credit-discount-hint'), 'references range hint ID');
      assert.ok(inKindIds.includes('inkind-credit-discount-unit'), 'references % unit ID');
      for (const id of inKindIds) {
        const target = panel.querySelector(`#${id}`);
        assert.ok(target, `referenced aria-describedby target #${id} exists in #wallet-panel-valuations`);
      }

      // Lower bound clamp: -5 -> 0
      await act(async () => setInputValue(inKindInput, '-5'));
      await act(async () => {
        inKindInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(inKindInput.value, '0', 'clamps -5 up to 0');
      assert.match(liveRegion.textContent || '', /inKind credit discount clamped to 0%.*0%-35%/i);
      assert.equal(liveRegion.classList.contains('sr-only'), false);

      // Upper bound clamp: 99 -> 35
      await act(async () => setInputValue(inKindInput, '99'));
      await act(async () => {
        inKindInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(inKindInput.value, '35', 'clamps 99 down to 35');
      const firstInKindMaxSpan = liveRegion.querySelector('span');
      assert.ok(firstInKindMaxSpan, 'renders keyed span for upper clamp');
      assert.match(firstInKindMaxSpan.textContent || '', /inKind credit discount clamped to 35%.*0%-35%/i);

      // Repeated identical clamp (99 again) replaces keyed span for re-announcement
      await act(async () => setInputValue(inKindInput, '99'));
      await act(async () => {
        inKindInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const secondInKindMaxSpan = liveRegion.querySelector('span');
      assert.ok(secondInKindMaxSpan, 'renders new keyed span on repeated clamp');
      assert.equal(secondInKindMaxSpan.textContent, firstInKindMaxSpan.textContent);
      assert.notEqual(secondInKindMaxSpan, firstInKindMaxSpan, 'replaces span node on repeated identical clamp');

      // Non-numeric input ('abc') reverts and announces
      await act(async () => setInputValue(inKindInput, 'abc'));
      await act(async () => {
        inKindInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(inKindInput.value, '35', 'reverts non-numeric input to previous value');
      assert.match(liveRegion.textContent || '', /inKind credit discount reverted to 35%.*0%-35%/i);

      // Valid in-range decimal (12.56 -> rounds to 12.6 without clamping) clears notice
      await act(async () => setInputValue(inKindInput, '12.56'));
      await act(async () => {
        inKindInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(inKindInput.value, '12.6', 'accepts and rounds in-range decimal');
      assert.equal(liveRegion.textContent?.trim(), '', 'valid in-range edit clears live region');
      assert.equal(liveRegion.classList.contains('sr-only'), true);

      // --- #tip-percent-input ---
      const tipInput = panel.querySelector<HTMLInputElement>('#tip-percent-input')!;
      assert.ok(tipInput, '#tip-percent-input renders');
      const tipDescribedBy = tipInput.getAttribute('aria-describedby');
      assert.ok(tipDescribedBy, '#tip-percent-input sets aria-describedby');
      const tipIds = tipDescribedBy.split(/\s+/);
      assert.ok(tipIds.includes('tip-percent-hint'), 'references range hint ID');
      assert.ok(tipIds.includes('tip-percent-unit'), 'references % unit ID');
      for (const id of tipIds) {
        const target = panel.querySelector(`#${id}`);
        assert.ok(target, `referenced aria-describedby target #${id} exists in #wallet-panel-valuations`);
      }

      // Lower bound clamp: -10 -> 0
      await act(async () => setInputValue(tipInput, '-10'));
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(tipInput.value, '0', 'clamps -10 up to 0');
      assert.match(liveRegion.textContent || '', /Assumed tip rate clamped to 0%.*0%-50%/i);
      assert.equal(liveRegion.classList.contains('sr-only'), false);

      // Upper bound clamp: 99 -> 50
      await act(async () => setInputValue(tipInput, '99'));
      await act(async () => {
        tipInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(tipInput.value, '50', 'clamps 99 down to 50');
      const firstTipMaxSpan = liveRegion.querySelector('span');
      assert.ok(firstTipMaxSpan, 'renders keyed span for upper tip clamp');
      assert.match(firstTipMaxSpan.textContent || '', /Assumed tip rate clamped to 50%.*0%-50%/i);

      // Repeated identical clamp (99 again) replaces keyed span
      await act(async () => setInputValue(tipInput, '99'));
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      const secondTipMaxSpan = liveRegion.querySelector('span');
      assert.ok(secondTipMaxSpan, 'renders new keyed span on repeated tip clamp');
      assert.equal(secondTipMaxSpan.textContent, firstTipMaxSpan.textContent);
      assert.notEqual(secondTipMaxSpan, firstTipMaxSpan, 'replaces span node on repeated identical tip clamp');

      // Non-numeric input ('abc') reverts and announces
      await act(async () => setInputValue(tipInput, 'abc'));
      await act(async () => {
        tipInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
      });
      assert.equal(tipInput.value, '50', 'reverts non-numeric tip input to previous value');
      assert.match(liveRegion.textContent || '', /Assumed tip rate reverted to 50%.*0%-50%/i);

      // Valid in-range decimal (18.5) clears notice without announcing clamp
      await act(async () => setInputValue(tipInput, '18.5'));
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(tipInput.value, '18.5', 'accepts valid decimal tip rate');
      assert.equal(liveRegion.textContent?.trim(), '', 'valid tip edit clears live region');
      assert.equal(liveRegion.classList.contains('sr-only'), true);

      // Tip preset click clears stale feedback notice
      await act(async () => setInputValue(tipInput, '99'));
      await act(async () => {
        tipInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.equal(liveRegion.classList.contains('sr-only'), false, 'notice visible before preset click');
      const presetBtn = Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="group"] button')).find(
        (b) => b.textContent?.trim() === '20%'
      )!;
      assert.ok(presetBtn, '20% tip preset button renders');
      await act(async () => presetBtn.click());
      assert.equal(tipInput.value, '20', 'preset updates tip rate to 20');
      assert.equal(liveRegion.textContent?.trim(), '', 'tip preset click clears live region');
      assert.equal(liveRegion.classList.contains('sr-only'), true, 'tip preset click hides visible notice');
    } finally {
      await view.unmount();
    }
  });
});
