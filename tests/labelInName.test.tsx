import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from '../src/components/Header';
import { WalletModal } from '../src/components/WalletModal';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';
import { USER_CARDS } from '../src/data/venues';
import type { CardProfile } from '../src/types';

function normalizeLabelText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isHiddenAtViewport(el: Element, viewport: 'desktop' | 'mobile'): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const classes = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  if (viewport === 'desktop') {
    return classes.includes('sm:hidden');
  }
  // On mobile (< 640px), Tailwind's `hidden` hides the element even if `sm:inline` is present.
  return classes.includes('hidden');
}

function getVisibleTextAtViewport(root: Element, viewport: 'desktop' | 'mobile'): string {
  let text = '';

  const walk = (node: Node) => {
    if (node.nodeType === window.Node.TEXT_NODE) {
      text += node.textContent || '';
      return;
    }
    if (node.nodeType === window.Node.ELEMENT_NODE) {
      const el = node as Element;
      if (isHiddenAtViewport(el, viewport)) return;
      for (const child of Array.from(el.childNodes)) {
        walk(child);
      }
    }
  };

  walk(root);
  return normalizeLabelText(text);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertButtonsSatisfyLabelInName(
  container: HTMLElement,
  viewport: 'desktop' | 'mobile',
  context: string
) {
  const buttons = Array.from(container.querySelectorAll('button'));
  assert.ok(buttons.length > 0, `${context}: expected at least one button`);

  for (const btn of buttons) {
    const visibleText = getVisibleTextAtViewport(btn, viewport);
    // Icon-only buttons have no visible text label.
    if (!visibleText) continue;

    const ariaLabel = btn.getAttribute('aria-label');
    const accessibleName = normalizeLabelText(ariaLabel ?? visibleText);
    assert.ok(accessibleName.length > 0, `${context} (${viewport}): button has empty accessible name`);

    // Verify visible text appears verbatim (case-insensitive) and is not wrapped in parentheses.
    const lowerName = accessibleName.toLowerCase();
    const lowerVisible = visibleText.toLowerCase();
    assert.ok(
      lowerName.includes(lowerVisible),
      `${context} (${viewport}): accessible name "${accessibleName}" must contain visible text "${visibleText}"`
    );

    const parenthesizedPattern = new RegExp(`\\(${escapeRegExp(lowerVisible)}\\)`, 'i');
    assert.ok(
      !parenthesizedPattern.test(accessibleName),
      `${context} (${viewport}): visible text "${visibleText}" must not be wrapped in parentheses in "${accessibleName}"`
    );
  }
}

describe('WCAG 2.2 SC 2.5.3 Label in Name regression checks', () => {
  it('Header non-icon-only buttons contain desktop and mobile visible text across Rent Day and card count states', async () => {
    const noop = () => {};
    const states: Array<{
      name: string;
      isRentDay: boolean;
      hasBiltCard: boolean;
      activeCardCount: number;
      hiddenCount: number;
      expectedRentDayLabel: string;
      expectedWalletLabel: string;
    }> = [
      {
        name: 'disabled Rent Day without Bilt card, 0 active cards',
        isRentDay: true,
        hasBiltCard: false,
        activeCardCount: 0,
        hiddenCount: 0,
        expectedRentDayLabel: 'Rent Day, unavailable without Bilt Mastercard',
        expectedWalletLabel: 'Wallet 0 active cards',
      },
      {
        name: 'enabled inactive Rent Day, 1 active card (singular), 1 hidden place',
        isRentDay: false,
        hasBiltCard: true,
        activeCardCount: 1,
        hiddenCount: 1,
        expectedRentDayLabel: 'Rent Day, enable Bilt 2x bonus',
        expectedWalletLabel: 'Wallet 1 active card',
      },
      {
        name: 'enabled active Rent Day, 7 active cards (plural), 3 hidden places',
        isRentDay: true,
        hasBiltCard: true,
        activeCardCount: 7,
        hiddenCount: 3,
        expectedRentDayLabel: 'Rent Day 2x, Bilt bonus enabled',
        expectedWalletLabel: 'Wallet 7 active cards',
      },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      for (const state of states) {
        await act(async () =>
          root.render(
            <Header
              userLocation={null}
              locationLoading={false}
              onLocateMe={noop}
              isRentDay={state.isRentDay}
              onToggleRentDay={noop}
              hiddenCount={state.hiddenCount}
              onOpenHiddenModal={noop}
              onOpenWalletModal={noop}
              onOpenImprove={noop}
              activeCardCount={state.activeCardCount}
              hasBiltCard={state.hasBiltCard}
            />
          )
        );

        assertButtonsSatisfyLabelInName(container, 'desktop', `Header [${state.name}]`);
        assertButtonsSatisfyLabelInName(container, 'mobile', `Header [${state.name}]`);

        const rentDayBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
        assert.ok(rentDayBtn, `${state.name}: Rent Day button renders`);
        assert.equal(rentDayBtn.getAttribute('aria-label'), state.expectedRentDayLabel);
        assert.equal(
          rentDayBtn.getAttribute('aria-pressed'),
          String(state.isRentDay && state.hasBiltCard),
          `${state.name}: preserves aria-pressed`
        );

        const rentDayDesktopVisible = getVisibleTextAtViewport(rentDayBtn, 'desktop');
        const rentDayMobileVisible = getVisibleTextAtViewport(rentDayBtn, 'mobile');
        assert.equal(rentDayMobileVisible, 'Rent Day', `${state.name}: mobile Rent Day text is unified as "Rent Day"`);
        assert.ok(
          state.expectedRentDayLabel.startsWith(rentDayDesktopVisible),
          `${state.name}: aria-label starts with desktop visible text "${rentDayDesktopVisible}"`
        );
        assert.ok(
          state.expectedRentDayLabel.startsWith(rentDayMobileVisible),
          `${state.name}: aria-label starts with mobile visible text "${rentDayMobileVisible}"`
        );

        const walletBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="Wallet "]');
        assert.ok(walletBtn, `${state.name}: Wallet button renders`);
        assert.equal(walletBtn.getAttribute('aria-label'), state.expectedWalletLabel);
        assert.ok(
          state.expectedWalletLabel.startsWith(`Wallet ${state.activeCardCount}`),
          `${state.name}: Wallet aria-label starts with "Wallet ${state.activeCardCount}"`
        );
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('WalletModal non-icon-only buttons and multiplier edit buttons satisfy Label in Name across card states', async () => {
    const noop = () => {};
    const customCard: CardProfile = {
      id: 'custom-citi',
      name: 'Citi Custom Cash',
      diningMultiplier: 5,
      pointType: 'Cash Back',
      enabled: true,
      isCustom: true,
    };
    const disabledCard: CardProfile = {
      id: 'amex-disabled',
      name: 'Amex Green',
      diningMultiplier: 3.5,
      pointType: 'Amex MR',
      enabled: false,
    };
    const cardsWithStates: CardProfile[] = [...USER_CARDS, customCard, disabledCard];
    const allDisabledCards: CardProfile[] = cardsWithStates.map((c) => ({ ...c, enabled: false }));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      for (const [label, cards] of [
        ['mixed enabled, disabled, and custom cards', cardsWithStates],
        ['zero active cards', allDisabledCards],
      ] as const) {
        await act(async () =>
          root.render(
            <WalletModal
              isOpen
              onClose={noop}
              cards={cards}
              valuations={DEFAULT_POINT_VALUATIONS}
              onToggleCard={noop}
              onUpdateCardMultiplier={noop}
              onAddCustomCard={noop}
              onDeleteCustomCard={noop}
              onUpdateValuations={noop}
            />
          )
        );

        assertButtonsSatisfyLabelInName(container, 'desktop', `WalletModal [${label}]`);
        assertButtonsSatisfyLabelInName(container, 'mobile', `WalletModal [${label}]`);

        for (const card of cards) {
          const expectedLabel = `${card.diningMultiplier}x, edit ${card.name} dining multiplier`;
          const multBtn = Array.from(container.querySelectorAll('button')).find(
            (btn) => btn.getAttribute('aria-label') === expectedLabel
          );
          assert.ok(multBtn, `${label}: multiplier button for ${card.name} has aria-label "${expectedLabel}"`);
          assert.equal(normalizeLabelText(multBtn.textContent || ''), `${card.diningMultiplier}x`);
          assert.ok(
            expectedLabel.startsWith(`${card.diningMultiplier}x`),
            `${label}: multiplier aria-label starts with "${card.diningMultiplier}x"`
          );
        }
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
