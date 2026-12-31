import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WalletModal } from '../src/components/WalletModal';
import { useDialogA11y } from '../src/hooks/useDialogA11y';
import { CardProfile, PointValuations } from '../src/types';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';

function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function dispatchKey(el: EventTarget, key: string) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function findBtn(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(text)
  )!;
}

function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    render: async (el: React.ReactElement = element) => { await act(async () => root.render(el)); },
    unmount: async () => { await act(async () => root.unmount()); container.remove(); },
  };
}

const BASE_CARDS: CardProfile[] = [
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'chase-sapphire', name: 'Chase Sapphire', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
];

function WalletModalHarness({
  initialCards = BASE_CARDS,
  onCloseSpy,
  onUpdateMultiplierSpy,
  ignoreAdd = false,
}: {
  initialCards?: CardProfile[];
  onCloseSpy?: () => void;
  onUpdateMultiplierSpy?: (id: string, mult: number) => void;
  ignoreAdd?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [cards, setCards] = useState<CardProfile[]>(initialCards);
  const [valuations, setValuations] = useState<PointValuations>({ ...DEFAULT_POINT_VALUATIONS });

  return (
    <WalletModal
      isOpen={isOpen}
      onClose={() => { onCloseSpy?.(); setIsOpen(false); }}
      cards={cards}
      valuations={valuations}
      onToggleCard={(id) => setCards((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: c.enabled === false } : c)))}
      onUpdateCardMultiplier={(id, mult) => {
        onUpdateMultiplierSpy?.(id, mult);
        setCards((prev) => prev.map((c) => (c.id === id ? { ...c, diningMultiplier: mult } : c)));
      }}
      onAddCustomCard={(card) => { if (!ignoreAdd) setCards((prev) => [...prev, card]); }}
      onDeleteCustomCard={(id) => setCards((prev) => prev.filter((c) => c.id !== id))}
      onUpdateValuations={setValuations}
    />
  );
}

describe('WalletModal focus restoration and Escape containment', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('contains Escape in inline multiplier input, discards draft without blur commit, and restores focus to edit button', async () => {
    let closeCalls = 0;
    const updates: Array<{ id: string; mult: number }> = [];
    const view = mount(
      <WalletModalHarness
        onCloseSpy={() => { closeCalls += 1; }}
        onUpdateMultiplierSpy={(id, mult) => updates.push({ id, mult })}
      />
    );
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="4x, edit Amex Gold dining multiplier"]')!.click());
      const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Amex Gold"]')!;
      input.focus();
      await act(async () => setInputValue(input, '6'));
      await act(async () => dispatchKey(input, 'Escape'));

      assert.equal(closeCalls, 0);
      assert.equal(updates.length, 0);
      assert.equal(Boolean(view.container.querySelector('input[aria-label="Dining multiplier for Amex Gold"]')), false);
      assert.equal(document.activeElement, view.container.querySelector('button[aria-label="4x, edit Amex Gold dining multiplier"]'));
    } finally {
      await view.unmount();
    }
  });

  it('commits inline multiplier on Enter and restores focus to the card edit button', async () => {
    let closeCalls = 0;
    const updates: Array<{ id: string; mult: number }> = [];
    const view = mount(
      <WalletModalHarness
        onCloseSpy={() => { closeCalls += 1; }}
        onUpdateMultiplierSpy={(id, mult) => updates.push({ id, mult })}
      />
    );
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="4x, edit Amex Gold dining multiplier"]')!.click());
      const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Amex Gold"]')!;
      input.focus();
      await act(async () => setInputValue(input, '5'));
      await act(async () => dispatchKey(input, 'Enter'));

      assert.equal(closeCalls, 0);
      assert.deepEqual(updates, [{ id: 'amex-gold', mult: 5 }]);
      assert.equal(document.activeElement, view.container.querySelector('button[aria-label="5x, edit Amex Gold dining multiplier"]'));
    } finally {
      await view.unmount();
    }
  });

  it('commits inline multiplier onBlur without stealing focus from the newly focused control', async () => {
    const updates: Array<{ id: string; mult: number }> = [];
    const view = mount(<WalletModalHarness onUpdateMultiplierSpy={(id, mult) => updates.push({ id, mult })} />);
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="4x, edit Amex Gold dining multiplier"]')!.click());
      const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Amex Gold"]')!;
      input.focus();
      await act(async () => setInputValue(input, '4.5'));
      const doneBtn = findBtn(view.container, 'Done');
      await act(async () => doneBtn.focus());

      assert.deepEqual(updates, [{ id: 'amex-gold', mult: 4.5 }]);
      assert.equal(document.activeElement, doneBtn);
    } finally {
      await view.unmount();
    }
  });

  it('renders visible keyboard focus ring classes on the inline dining multiplier input', async () => {
    const view = mount(<WalletModalHarness />);
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="4x, edit Amex Gold dining multiplier"]')!.click());
      const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for Amex Gold"]')!;
      assert.ok(input, 'inline dining multiplier input renders');
      assert.equal(input.classList.contains('focus:outline-hidden'), false, 'does not hide focus outline unconditionally');
      assert.equal(input.classList.contains('focus-visible:outline-hidden'), true, 'uses focus-visible:outline-hidden');
      assert.equal(input.classList.contains('focus-visible:ring-2'), true, 'sets focus-visible:ring-2');
      assert.equal(input.classList.contains('focus-visible:ring-emerald-400'), true, 'sets focus-visible:ring-emerald-400');
    } finally {
      await view.unmount();
    }
  });

  it('contains first Escape in Point Values input when draft exists and closes dialog on second Escape', async () => {
    let closeCalls = 0;
    const view = mount(<WalletModalHarness onCloseSpy={() => { closeCalls += 1; }} />);
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('#wallet-tab-valuations')!.click());
      const amexInput = view.container.querySelector<HTMLInputElement>('#cpp-amex-mr')!;
      const initialVal = amexInput.value;
      amexInput.focus();
      await act(async () => setInputValue(amexInput, '2.75'));
      assert.equal(amexInput.value, '2.75');

      await act(async () => dispatchKey(amexInput, 'Escape'));
      assert.equal(closeCalls, 0);
      assert.equal(amexInput.value, initialVal);
      assert.equal(document.activeElement, amexInput);

      await act(async () => dispatchKey(amexInput, 'Escape'));
      assert.equal(closeCalls, 1);
    } finally {
      await view.unmount();
    }
  });

  it('moves focus to #custom-card-name on + Add Custom Card and back on Cancel', async () => {
    const view = mount(<WalletModalHarness />);
    await view.render();
    try {
      const addBtn = findBtn(view.container, '+ Add Custom Card');
      addBtn.focus();
      await act(async () => addBtn.click());
      assert.equal(document.activeElement, view.container.querySelector('#custom-card-name'));

      const cancelBtn = findBtn(view.container, 'Cancel');
      cancelBtn.focus();
      await act(async () => cancelBtn.click());
      assert.equal(document.activeElement, findBtn(view.container, '+ Add Custom Card'));
    } finally {
      await view.unmount();
    }
  });

  it('moves focus to the new card edit button after submitting custom card, with fallback to + Add Custom Card', async () => {
    for (const ignoreAdd of [false, true]) {
      const view = mount(<WalletModalHarness ignoreAdd={ignoreAdd} />);
      await view.render();
      try {
        await act(async () => findBtn(view.container, '+ Add Custom Card').click());
        await act(async () => setInputValue(view.container.querySelector<HTMLInputElement>('#custom-card-name')!, 'Citi Custom Cash'));
        await act(async () => {
          view.container.querySelector<HTMLFormElement>('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
        });
        const expected = ignoreAdd
          ? findBtn(view.container, '+ Add Custom Card')
          : view.container.querySelector('button[aria-label="3x, edit Citi Custom Cash dining multiplier"]');
        assert.equal(document.activeElement, expected);
      } finally {
        await view.unmount();
      }
    }
  });

  it('moves focus to next card toggle, then previous card toggle, then + Add Custom Card when deleting custom cards', async () => {
    const customCards: CardProfile[] = [
      { id: 'custom-1', name: 'Card One', diningMultiplier: 3, pointType: 'Cash Back', enabled: true, isCustom: true },
      { id: 'custom-2', name: 'Card Two', diningMultiplier: 4, pointType: 'Cash Back', enabled: true, isCustom: true },
      { id: 'custom-3', name: 'Card Three', diningMultiplier: 5, pointType: 'Cash Back', enabled: true, isCustom: true },
    ];
    const view = mount(<WalletModalHarness initialCards={customCards} />);
    await view.render();
    try {
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="Delete Card One"]')!.click());
      const toggleTwo = view.container.querySelector<HTMLButtonElement>('button[aria-label="Disable Card Two"]')!;
      assert.equal(document.activeElement, toggleTwo);

      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="Delete Card Three"]')!.click());
      assert.equal(document.activeElement, toggleTwo);

      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="Delete Card Two"]')!.click());
      assert.equal(document.activeElement, findBtn(view.container, '+ Add Custom Card'));
    } finally {
      await view.unmount();
    }
  });

  it('useDialogA11y ignores Escape when e.defaultPrevented is true and closes otherwise', async () => {
    let closeCalls = 0;
    function TestDialog() {
      const containerRef = useRef<HTMLDivElement>(null);
      useDialogA11y({ isOpen: true, onClose: () => { closeCalls += 1; }, containerRef });
      return (
        <div ref={containerRef} role="dialog">
          <input id="handled-escape-input" onKeyDown={(e) => { if (e.key === 'Escape') e.preventDefault(); }} />
          <button id="unhandled-escape-btn" type="button">Plain button</button>
        </div>
      );
    }
    const view = mount(<TestDialog />);
    await view.render();
    try {
      const input = view.container.querySelector<HTMLInputElement>('#handled-escape-input')!;
      input.focus();
      await act(async () => dispatchKey(input, 'Escape'));
      assert.equal(closeCalls, 0);

      const btn = view.container.querySelector<HTMLButtonElement>('#unhandled-escape-btn')!;
      btn.focus();
      await act(async () => dispatchKey(btn, 'Escape'));
      assert.equal(closeCalls, 1);
    } finally {
      await view.unmount();
    }
  });
});
