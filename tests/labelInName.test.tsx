import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Header } from '../src/components/Header';
import { WalletModal } from '../src/components/WalletModal';
import { VenueCard } from '../src/components/VenueCard';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';
import { USER_CARDS } from '../src/data/venues';
import type { CardProfile, Recommendation, Venue } from '../src/types';

function normalizeLabelText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isHiddenAtViewport(
  el: Element,
  viewport: 'desktop' | 'mobile',
  includeSrOnly = false
): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const classes = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  if (!includeSrOnly && classes.includes('sr-only')) return true;
  if (viewport === 'desktop') {
    return classes.includes('sm:hidden');
  }
  // On mobile (< 640px), Tailwind's `hidden` hides the element even if `sm:inline` is present.
  return classes.includes('hidden');
}

function getTextAtViewport(
  root: Element,
  viewport: 'desktop' | 'mobile',
  includeSrOnly: boolean
): string {
  let text = '';

  const walk = (node: Node) => {
    if (node.nodeType === window.Node.TEXT_NODE) {
      text += node.textContent || '';
      return;
    }
    if (node.nodeType === window.Node.ELEMENT_NODE) {
      const el = node as Element;
      if (isHiddenAtViewport(el, viewport, includeSrOnly)) return;
      for (const child of Array.from(el.childNodes)) {
        walk(child);
      }
    }
  };

  walk(root);
  return normalizeLabelText(text);
}

function getVisibleTextAtViewport(root: Element, viewport: 'desktop' | 'mobile'): string {
  return getTextAtViewport(root, viewport, false);
}

function getAccessibleNameAtViewport(el: Element, viewport: 'desktop' | 'mobile'): string {
  const ariaLabel = el.getAttribute('aria-label');
  return normalizeLabelText(ariaLabel ?? getTextAtViewport(el, viewport, true));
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

    const accessibleName = getAccessibleNameAtViewport(btn, viewport);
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
      isNearMeActive: boolean;
      isRentDay: boolean;
      isBiltEnabled: boolean;
      activeCardCount: number;
      hiddenCount: number;
      expectedRentDayLabel: string | null;
      expectedWalletLabel: string;
    }> = [
      {
        name: 'Rent Day hidden without Bilt card, 0 active cards, Near Me off',
        isNearMeActive: false,
        isRentDay: true,
        isBiltEnabled: false,
        activeCardCount: 0,
        hiddenCount: 0,
        expectedRentDayLabel: null,
        expectedWalletLabel: 'Wallet 0 active cards',
      },
      {
        name: 'inactive Rent Day with Bilt enabled, 1 active card (singular), 1 hidden place, Near Me on',
        isNearMeActive: true,
        isRentDay: false,
        isBiltEnabled: true,
        activeCardCount: 1,
        hiddenCount: 1,
        expectedRentDayLabel: null,
        expectedWalletLabel: 'Wallet 1 active card',
      },
      {
        name: 'active Rent Day with Bilt enabled, 7 active cards (plural), 3 hidden places, Near Me off',
        isNearMeActive: false,
        isRentDay: true,
        isBiltEnabled: true,
        activeCardCount: 7,
        hiddenCount: 3,
        expectedRentDayLabel: 'Rent Day 2x, Bilt bonus active',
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
              isNearMeActive={state.isNearMeActive}
              locationLoading={false}
              onLocateMe={noop}
              isRentDay={state.isRentDay}
              isBiltEnabled={state.isBiltEnabled}
              hiddenCount={state.hiddenCount}
              onOpenHiddenModal={noop}
              onOpenWalletModal={noop}
              activeCardCount={state.activeCardCount}
            />
          )
        );

        assertButtonsSatisfyLabelInName(container, 'desktop', `Header [${state.name}]`);
        assertButtonsSatisfyLabelInName(container, 'mobile', `Header [${state.name}]`);
        assert.equal(
          container.querySelector('button[aria-label="Near Me"]')?.getAttribute('aria-pressed'),
          String(state.isNearMeActive),
          `${state.name}: Near Me aria-pressed matches isNearMeActive independently of isRentDay`
        );

        const rentDayBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
        if (state.expectedRentDayLabel) {
          assert.ok(rentDayBtn, `${state.name}: Rent Day 2x pill renders when isRentDay && isBiltEnabled`);
          assert.equal(rentDayBtn.getAttribute('aria-label'), state.expectedRentDayLabel);

          const rentDayDesktopVisible = getVisibleTextAtViewport(rentDayBtn, 'desktop');
          const rentDayMobileVisible = getVisibleTextAtViewport(rentDayBtn, 'mobile');
          assert.equal(rentDayDesktopVisible, 'Rent Day 2x', `${state.name}: desktop Rent Day pill text is "Rent Day 2x"`);
          assert.equal(rentDayMobileVisible, 'Rent Day 2x', `${state.name}: mobile Rent Day pill text is "Rent Day 2x"`);
          assert.ok(
            state.expectedRentDayLabel.startsWith(rentDayDesktopVisible),
            `${state.name}: aria-label starts with desktop visible text "${rentDayDesktopVisible}"`
          );
          assert.ok(
            state.expectedRentDayLabel.startsWith(rentDayMobileVisible),
            `${state.name}: aria-label starts with mobile visible text "${rentDayMobileVisible}"`
          );
        } else {
          assert.equal(
            rentDayBtn,
            null,
            `${state.name}: Rent Day 2x pill is omitted unless both isRentDay and isBiltEnabled are true`
          );
        }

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

  it('VenueCard disclosure and action buttons satisfy Label in Name across collapsed, expanded, warning, conflict, and higher-offer states', async () => {
    const noop = () => {};
    const richVenue: Venue = {
      id: 'swagat-test',
      name: 'Swagat Indian Cuisine',
      neighborhood: 'Upper West Side',
      address: '411A Amsterdam Ave, New York, NY',
      lat: 40.7834,
      lng: -73.9776,
      cuisine: 'Indian',
      priceRange: '$$',
      description: 'Neighborhood Indian dining room.',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 30, bookingRequired: true },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    };
    const minimalVenue: Venue = {
      id: 'simple-bistro-test',
      name: 'Simple Bistro',
      neighborhood: 'SoHo',
      address: '100 Spring St, New York, NY',
      lat: 40.7233,
      lng: -74.0007,
      cuisine: 'Bistro',
      priceRange: '$$',
      description: 'Classic neighborhood bistro.',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 22 }],
      inKind: { available: true, bonusPercentage: 20 },
    };
    const minimalStack: Recommendation = {
      primaryPlatform: 'inKind',
      headline: 'Pay with inKind',
      directive: 'Pay in-app with inKind',
      effectiveValue: '20% back',
      numericReturnPercent: 20,
      recommendedCard: 'Amex Gold',
      details: ['20% back via inKind'],
      warnings: [],
      conflicts: [],
    };
    const higherOverallStack: Recommendation = {
      primaryPlatform: 'inKind',
      headline: 'Pay with inKind',
      directive: 'Pay in-app with inKind',
      effectiveValue: '20% back',
      numericReturnPercent: 20,
      recommendedCard: 'Amex Gold',
      details: ['20% back via inKind'],
      warnings: [],
      conflicts: [],
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      // 1. Rich venue with Rent Day cap warnings, conflict pills, and higher-offer callout
      await act(async () =>
        root.render(
          <VenueCard
            key={richVenue.id}
            venue={richVenue}
            userCards={USER_CARDS}
            isRentDay={true}
            higherOverallStack={higherOverallStack}
            onHideVenue={noop}
            onFlagVenue={noop}
            onShowDetails={noop}
            asOf="2026-12-06"
            now={new Date('2026-12-11T12:00:00Z')}
          />
        )
      );

      for (const viewport of ['desktop', 'mobile'] as const) {
        assertButtonsSatisfyLabelInName(container, viewport, 'VenueCard [rich collapsed]');
      }

      const expandBtn = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
      assert.ok(expandBtn, 'rich VenueCard disclosure button renders collapsed');
      assert.equal(expandBtn.getAttribute('aria-label'), null, 'disclosure button does not override visible text with aria-label');

      const collapsedVisible = getVisibleTextAtViewport(expandBtn, 'desktop');
      const collapsedName = getAccessibleNameAtViewport(expandBtn, 'desktop');
      assert.ok(collapsedVisible.includes('1,000 pt cap'), 'visible text includes cap warning pill');
      assert.ok(collapsedVisible.includes('Conflict: inKind forfeits'), 'visible text includes conflict pill');
      assert.ok(
        collapsedName.startsWith(collapsedVisible),
        `accessible name "${collapsedName}" starts with visible text "${collapsedVisible}"`
      );
      assert.ok(
        collapsedName.endsWith(`, ${richVenue.name} reward details`),
        `accessible name "${collapsedName}" ends with sr-only venue context`
      );
      assert.ok(
        !collapsedVisible.includes('reward details'),
        'sr-only venue context is excluded from visible text'
      );

      // Expand the disclosure button and verify expanded state (including expanded All programs button)
      await act(async () => {
        expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(expandBtn.getAttribute('aria-expanded'), 'true', 'disclosure button toggles aria-expanded to true');
      assert.equal(expandBtn.getAttribute('aria-label'), null, 'expanded disclosure button still omits aria-label');

      for (const viewport of ['desktop', 'mobile'] as const) {
        assertButtonsSatisfyLabelInName(container, viewport, 'VenueCard [rich expanded]');
      }

      // 2. Minimal venue without optional marginCueLabel, stackEquation, capWarnings, or conflictPills
      await act(async () =>
        root.render(
          <VenueCard
            key={minimalVenue.id}
            venue={minimalVenue}
            userCards={USER_CARDS}
            isRentDay={false}
            stack={minimalStack}
            onHideVenue={noop}
            onFlagVenue={noop}
            onShowDetails={noop}
            asOf="2026-12-06"
            now={new Date('2026-12-11T12:00:00Z')}
          />
        )
      );

      for (const viewport of ['desktop', 'mobile'] as const) {
        assertButtonsSatisfyLabelInName(container, viewport, 'VenueCard [minimal collapsed]');
      }

      const minimalBtn = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
      assert.ok(minimalBtn, 'minimal VenueCard disclosure button renders');
      const minimalRawAccessible = getTextAtViewport(minimalBtn, 'desktop', true);
      assert.equal(
        minimalRawAccessible,
        `20% back Pay In-App at Table Pay in-app with inKind, ${minimalVenue.name} reward details`,
        'adjacent spans are space-separated without duplicate spaces or broken punctuation'
      );

      // 3. Stale/hidden freshness venue renders no disclosure button and remaining buttons satisfy SC 2.5.3
      await act(async () =>
        root.render(
          <VenueCard
            venue={richVenue}
            userCards={USER_CARDS}
            isRentDay={false}
            onHideVenue={noop}
            onFlagVenue={noop}
            onShowDetails={noop}
            asOf="2026-10-15"
            now={new Date('2026-12-11T12:00:00Z')}
          />
        )
      );

      assert.equal(
        container.querySelector('button[aria-expanded]'),
        null,
        'freshness=hidden venue renders no disclosure button'
      );
      for (const viewport of ['desktop', 'mobile'] as const) {
        assertButtonsSatisfyLabelInName(container, viewport, 'VenueCard [freshness hidden]');
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
