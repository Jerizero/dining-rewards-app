import './domSetup';
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { App } from '../src/App';
import { WalletOnboardingBanner } from '../src/components/WalletOnboardingBanner';
import { USER_CARDS } from '../src/data/venues';
import { CardProfile } from '../src/types';
import { CARDS_STORAGE_KEY, CARDS_V2_KEY, WALLET_CONFIRMED_KEY } from '../src/utils/storage';
import { mountElement, withMockLocalStorage } from './testDom';
import { createCards } from './testFixtures';

function getBanner(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('section[aria-labelledby="wallet-onboarding-heading"]');
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (btn) => btn.textContent?.trim() === text
  );
}

function activateButtonWithKey(button: HTMLButtonElement, key: 'Enter' | ' ') {
  button.focus();
  const keydown = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  const notPrevented = button.dispatchEvent(keydown);
  if (notPrevented) {
    // Native <button type="button"> activates click on Enter/Space in real browsers.
    button.click();
  }
}

describe('WalletOnboardingBanner', () => {
  const originalConsoleError = console.error;

  afterEach(() => {
    console.error = originalConsoleError;
  });

  it('displays the first-visit banner inside <main> above the spot count with expected copy and wrapping native buttons', () => withMockLocalStorage(async () => {
    const view = await mountElement(<App />);

    try {
      const main = view.container.querySelector('main#main-content');
      assert.ok(main, 'main landmark renders');

      const banner = getBanner(view.container);
      assert.ok(banner, 'WalletOnboardingBanner renders on first visit');
      assert.equal(banner.parentElement, main, 'banner is a direct child of <main>');
      assert.equal(main.firstElementChild, banner, 'banner appears above the spot count line');

      const headerWalletBtn = view.container.querySelector<HTMLButtonElement>(
        'header button[aria-label^="Wallet "]'
      );
      assert.ok(headerWalletBtn, 'header Wallet button renders');
      assert.equal(
        headerWalletBtn.getAttribute('aria-label'),
        `Wallet ${USER_CARDS.length} active ${USER_CARDS.length === 1 ? 'card' : 'cards'}`,
        'header wallet aria-label matches active default card count'
      );
      assert.ok(
        headerWalletBtn.textContent?.includes(String(USER_CARDS.length)),
        'header Wallet badge displays the default card count'
      );

      const heading = banner.querySelector('h2#wallet-onboarding-heading');
      assert.ok(heading, 'banner renders an h2 heading');
      assert.equal(
        heading.textContent?.trim(),
        `Using ${USER_CARDS.length} default cards`,
        'banner heading count matches header wallet badge on first visit'
      );

      const summary = banner.querySelector('p');
      assert.ok(summary, 'banner renders summary paragraph');
      const text = summary.textContent ?? '';
      assert.ok(text.includes(USER_CARDS[0].name), `copy lists first card (${USER_CARDS[0].name})`);
      assert.ok(text.includes(USER_CARDS[1].name), `copy lists second card (${USER_CARDS[1].name})`);
      assert.ok(text.includes(USER_CARDS[2].name), `copy lists third card (${USER_CARDS[2].name})`);
      assert.ok(
        text.includes(`and ${USER_CARDS.length - 3} more`),
        'copy summarizes remaining cards cleanly'
      );
      assert.equal(
        text.includes(USER_CARDS[3].name),
        false,
        'copy truncates after the first three active cards'
      );

      const customizeBtn = findButtonByText(banner, 'Customize wallet');
      const looksRightBtn = findButtonByText(banner, 'Looks right');
      assert.ok(customizeBtn, 'Customize wallet button renders');
      assert.ok(looksRightBtn, 'Looks right button renders');
      assert.equal(customizeBtn.tagName, 'BUTTON');
      assert.equal(customizeBtn.getAttribute('type'), 'button');
      assert.equal(looksRightBtn.tagName, 'BUTTON');
      assert.equal(looksRightBtn.getAttribute('type'), 'button');

      const buttonRow = customizeBtn.parentElement;
      assert.ok(buttonRow?.className.includes('flex-wrap'), 'button container wraps cleanly on narrow viewports');
      assert.ok(customizeBtn.className.includes('min-h-9'), 'Customize wallet uses touch-friendly min-height');
      assert.ok(looksRightBtn.className.includes('min-h-9'), 'Looks right uses touch-friendly min-height');
    } finally {
      await view.unmount();
    }
  }));

  it('suppresses the banner for returning users with saved cards or prior confirmation', () => withMockLocalStorage(async () => {
    // 1. Returning user with dining_arbitrage_cards_v1
    localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(USER_CARDS));
    const viewWithCards = await mountElement(<App />);
    try {
      assert.equal(getBanner(viewWithCards.container), null, 'banner is hidden when saved cards exist');
    } finally {
      await viewWithCards.unmount();
    }

    // 2. Returning user with dining_arbitrage_wallet_confirmed_v1
    localStorage.clear();
    localStorage.setItem(WALLET_CONFIRMED_KEY, 'true');
    const viewConfirmed = await mountElement(<App />);
    try {
      assert.equal(getBanner(viewConfirmed.container), null, 'banner is hidden when wallet is already confirmed');
    } finally {
      await viewConfirmed.unmount();
    }
  }));

  it('persists confirmation, dismisses the banner, and moves focus to main on "Looks right"', () => withMockLocalStorage(async () => {
    const view = await mountElement(<App />);

    try {
      const banner = getBanner(view.container)!;
      assert.ok(banner, 'banner renders initially');
      const looksRightBtn = findButtonByText(banner, 'Looks right')!;
      looksRightBtn.focus();

      await act(async () => {
        looksRightBtn.click();
      });

      assert.equal(getBanner(view.container), null, 'banner dismisses on Looks right');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'confirmation persists in localStorage');
      assert.equal(document.activeElement?.id, 'main-content', 'focus moves cleanly to main landmark');
    } finally {
      await view.unmount();
    }

    // Verify suppression across reload/remount
    const reloaded = await mountElement(<App />);
    try {
      assert.equal(getBanner(reloaded.container), null, 'banner stays hidden after reload');
    } finally {
      await reloaded.unmount();
    }
  }));

  it('opens WalletModal on "Customize wallet" and auto-dismisses on card toggle or modal close', () => withMockLocalStorage(async () => {
    // Case A: Toggle a card inside WalletModal
    const viewToggle = await mountElement(<App />);
    try {
      const customizeBtn = findButtonByText(getBanner(viewToggle.container)!, 'Customize wallet')!;
      customizeBtn.focus();
      await act(async () => {
        customizeBtn.click();
      });

      const dialog = viewToggle.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]');
      assert.ok(dialog, 'WalletModal opens when clicking Customize wallet');

      const firstCardToggle = dialog.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
      assert.ok(firstCardToggle, 'card toggle button renders inside WalletModal');
      await act(async () => {
        firstCardToggle.click();
      });

      assert.equal(getBanner(viewToggle.container), null, 'toggling a card auto-dismisses the banner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'confirmation key is saved on toggle');
      assert.notEqual(localStorage.getItem(CARDS_V2_KEY), null, 'cards are saved on toggle');
    } finally {
      await viewToggle.unmount();
    }

    // Case B: Close WalletModal without toggling any card
    localStorage.clear();
    const viewClose = await mountElement(<App />);
    try {
      const customizeBtn = findButtonByText(getBanner(viewClose.container)!, 'Customize wallet')!;
      customizeBtn.focus();
      await act(async () => {
        customizeBtn.click();
      });

      const dialog = viewClose.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      assert.ok(dialog, 'WalletModal opens');

      const doneBtn = findButtonByText(dialog, 'Done')!;
      doneBtn.focus();
      await act(async () => {
        doneBtn.click();
      });

      assert.equal(
        viewClose.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'WalletModal closes'
      );
      assert.equal(getBanner(viewClose.container), null, 'closing WalletModal auto-dismisses the banner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'confirmation persists on modal close');
      assert.equal(document.activeElement?.id, 'main-content', 'focus restores to main landmark when trigger unmounted');
    } finally {
      await viewClose.unmount();
    }
  }));

  it('syncs wallet confirmation and saved cards across tabs via window storage events', () => withMockLocalStorage(async () => {
    // 1. Cross-tab confirmation dismisses the banner
    const viewConfirmSync = await mountElement(<App />);
    try {
      assert.ok(getBanner(viewConfirmSync.container), 'banner renders initially');
      localStorage.setItem(WALLET_CONFIRMED_KEY, 'true');

      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: WALLET_CONFIRMED_KEY,
            newValue: 'true',
          })
        );
      });

      assert.equal(
        getBanner(viewConfirmSync.container),
        null,
        'storage event for wallet_confirmed dismisses banner in open tab'
      );
    } finally {
      await viewConfirmSync.unmount();
    }

    // 2. Cross-tab card update reloads cards and dismisses the banner
    localStorage.clear();
    const viewCardsSync = await mountElement(<App />);
    try {
      assert.ok(getBanner(viewCardsSync.container), 'banner renders initially');

      const onlyRobinhood = USER_CARDS.map((card) => ({
        ...card,
        enabled: card.id === 'robinhood',
      }));
      localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(onlyRobinhood));

      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: CARDS_STORAGE_KEY,
            newValue: JSON.stringify(onlyRobinhood),
          })
        );
      });

      assert.equal(
        getBanner(viewCardsSync.container),
        null,
        'storage event for cards dismisses banner in open tab'
      );

      // Open WalletModal via header button to verify cards state synced from localStorage
      const headerWalletBtn = viewCardsSync.container.querySelector<HTMLButtonElement>(
        'header button[aria-label*="Wallet"], header button[aria-label*="wallet"]'
      )!;
      assert.ok(headerWalletBtn, 'header Wallet button renders');
      await act(async () => {
        headerWalletBtn.click();
      });

      const toggles = Array.from(
        viewCardsSync.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button[aria-pressed]')
      );
      assert.equal(toggles.length, USER_CARDS.length);
      const enabledCount = toggles.filter((btn) => btn.getAttribute('aria-pressed') === 'true').length;
      assert.equal(enabledCount, 1, 'cards state synced to only 1 enabled card from other tab');
    } finally {
      await viewCardsSync.unmount();
    }
  }));

  it('dismisses the banner in React state without throwing when localStorage throws QuotaExceededError', async () => {
    console.error = () => {};
    await withMockLocalStorage({ throwOnSet: true }, async () => {
      const view = await mountElement(<App />);
      try {
        const banner = getBanner(view.container)!;
        assert.ok(banner, 'banner renders when storage reads null');

        const looksRightBtn = findButtonByText(banner, 'Looks right')!;
        await act(async () => {
          looksRightBtn.click();
        });

        assert.equal(
          getBanner(view.container),
          null,
          'banner still dismisses in React state despite QuotaExceededError'
        );
        assert.equal(document.activeElement?.id, 'main-content', 'focus still moves cleanly to main');
      } finally {
        await view.unmount();
      }
    });
  });

  it('supports keyboard Enter, Space, and Escape interactions cleanly', () => withMockLocalStorage(async () => {
    // 1. Unit check: Enter and Space on banner buttons invoke callbacks
    let customizeCalls = 0;
    let confirmCalls = 0;
    const unitView = await mountElement(
      <WalletOnboardingBanner
        onCustomize={() => {
          customizeCalls += 1;
        }}
        onConfirmDefaults={() => {
          confirmCalls += 1;
        }}
      />
    );
    try {
      const customizeBtn = findButtonByText(unitView.container, 'Customize wallet')!;
      const looksRightBtn = findButtonByText(unitView.container, 'Looks right')!;

      await act(async () => {
        activateButtonWithKey(customizeBtn, 'Enter');
      });
      assert.equal(customizeCalls, 1, 'Enter activates Customize wallet');

      await act(async () => {
        activateButtonWithKey(looksRightBtn, ' ');
      });
      assert.equal(confirmCalls, 1, 'Space activates Looks right');
    } finally {
      await unitView.unmount();
    }

    // 2. Integration check: Enter opens WalletModal and Escape closes it, dismisses banner, and restores focus to main
    const appView = await mountElement(<App />);
    try {
      const customizeBtn = findButtonByText(getBanner(appView.container)!, 'Customize wallet')!;
      await act(async () => {
        activateButtonWithKey(customizeBtn, 'Enter');
      });

      const dialog = appView.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]');
      assert.ok(dialog, 'Enter on Customize wallet opens WalletModal');

      const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close card wallet dialog"]')!;
      closeBtn.focus();

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      assert.equal(
        appView.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'Escape closes WalletModal'
      );
      assert.equal(getBanner(appView.container), null, 'Escape-closing WalletModal dismisses the onboarding banner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'confirmation is saved on Escape close');
      assert.equal(
        document.activeElement?.id,
        'main-content',
        'focus moves cleanly to main#main-content after Escape close'
      );
    } finally {
      await appView.unmount();
    }
  }));

  it('formats heading and summary dynamically for 0, 1, 2, 3-4, 7, default fallback, and custom cards', () => withMockLocalStorage(async () => {
    const noop = () => {};

    // 0 active cards (empty array)
    const emptyView = await mountElement(
      <WalletOnboardingBanner cards={[]} onCustomize={noop} onConfirmDefaults={noop} />
    );
    try {
      const heading = emptyView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = emptyView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), 'No active cards selected');
      assert.match(summary?.textContent ?? '', /no cards are currently active/i);
      assert.match(summary?.textContent ?? '', /customize your wallet/i);
    } finally {
      await emptyView.unmount();
    }

    // 0 active cards (all disabled)
    const allDisabledCards: CardProfile[] = USER_CARDS.slice(0, 2).map((card) => ({
      ...card,
      enabled: false,
    }));
    const disabledView = await mountElement(
      <WalletOnboardingBanner cards={allDisabledCards} onCustomize={noop} onConfirmDefaults={noop} />
    );
    try {
      const heading = disabledView.container.querySelector('h2#wallet-onboarding-heading');
      assert.equal(heading?.textContent?.trim(), 'No active cards selected');
    } finally {
      await disabledView.unmount();
    }

    // 1 active card (singular phrasing)
    const oneCardView = await mountElement(
      <WalletOnboardingBanner cards={[USER_CARDS[0]]} onCustomize={noop} onConfirmDefaults={noop} />
    );
    try {
      const heading = oneCardView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = oneCardView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), 'Using 1 default card');
      assert.equal(
        summary?.textContent?.trim(),
        `Rewards assume ${USER_CARDS[0].name}. Pick the cards you carry for accurate returns.`
      );
    } finally {
      await oneCardView.unmount();
    }

    // 2 active cards (joined with "and")
    const twoCardsView = await mountElement(
      <WalletOnboardingBanner
        cards={USER_CARDS.slice(0, 2)}
        onCustomize={noop}
        onConfirmDefaults={noop}
      />
    );
    try {
      const heading = twoCardsView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = twoCardsView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), 'Using 2 default cards');
      assert.equal(
        summary?.textContent?.trim(),
        `Rewards assume ${USER_CARDS[0].name} and ${USER_CARDS[1].name}. Pick the cards you carry for accurate returns.`
      );
    } finally {
      await twoCardsView.unmount();
    }

    // 4 active cards (all listed with commas and "and")
    const fourCardsView = await mountElement(
      <WalletOnboardingBanner
        cards={USER_CARDS.slice(0, 4)}
        onCustomize={noop}
        onConfirmDefaults={noop}
      />
    );
    try {
      const heading = fourCardsView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = fourCardsView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), 'Using 4 default cards');
      assert.equal(
        summary?.textContent?.trim(),
        `Rewards assume ${USER_CARDS[0].name}, ${USER_CARDS[1].name}, ${USER_CARDS[2].name}, and ${USER_CARDS[3].name}. Pick the cards you carry for accurate returns.`
      );
    } finally {
      await fourCardsView.unmount();
    }

    // Omitted cards prop safely falls back to USER_CARDS (7 default cards)
    const fallbackView = await mountElement(
      <WalletOnboardingBanner onCustomize={noop} onConfirmDefaults={noop} />
    );
    try {
      const heading = fallbackView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = fallbackView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), `Using ${USER_CARDS.length} default cards`);
      assert.equal(
        summary?.textContent?.trim(),
        `Rewards assume ${USER_CARDS[0].name}, ${USER_CARDS[1].name}, ${USER_CARDS[2].name}, and ${USER_CARDS.length - 3} more. Pick the cards you carry for accurate returns.`
      );
    } finally {
      await fallbackView.unmount();
    }

    // Custom cards with isCustom: true and a disabled card filtered out
    const customCards: CardProfile[] = createCards([
      {
        id: 'custom-citi',
        name: 'Citi Custom Cash',
        diningMultiplier: 5,
        pointType: 'Cash Back',
        enabled: true,
        isCustom: true,
      },
      {
        id: 'custom-disabled',
        name: 'Disabled Custom Card',
        diningMultiplier: 2,
        rentDayMultiplier: undefined,
        pointType: 'Cash Back',
        enabled: false,
        isCustom: true,
      },
      {
        id: 'custom-bofa',
        name: 'BofA Customized Cash',
        diningMultiplier: 3,
        pointType: 'Cash Back',
        enabled: true,
        isCustom: true,
      },
      {
        id: 'custom-wf',
        name: 'Wells Fargo Autograph',
        diningMultiplier: 3,
        pointType: 'Cash Back',
        enabled: true,
        isCustom: true,
      },
    ]);
    const customView = await mountElement(
      <WalletOnboardingBanner cards={customCards} onCustomize={noop} onConfirmDefaults={noop} />
    );
    try {
      const heading = customView.container.querySelector('h2#wallet-onboarding-heading');
      const summary = customView.container.querySelector('p');
      assert.equal(heading?.textContent?.trim(), 'Using 3 default cards');
      assert.equal(
        summary?.textContent?.trim(),
        'Rewards assume Citi Custom Cash, BofA Customized Cash, and Wells Fargo Autograph. Pick the cards you carry for accurate returns.'
      );
      assert.equal(summary?.textContent?.includes('Disabled Custom Card'), false);
    } finally {
      await customView.unmount();
    }
  }));
});
