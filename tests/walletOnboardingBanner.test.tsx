import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { WalletOnboardingBanner } from '../src/components/WalletOnboardingBanner';
import { USER_CARDS } from '../src/data/venues';
import { CARD_CATALOG, ISSUER_FILTERS } from '../src/data/cardCatalog';
import { CardProfile } from '../src/types';
import { CARDS_STORAGE_KEY, CARDS_V2_KEY, WALLET_CONFIRMED_KEY } from '../src/utils/storage';

function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    root,
    render: async (el: React.ReactElement = element) => {
      await act(async () => root.render(el));
    },
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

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

function createMemoryStorage(options?: { throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options?.throwOnSet) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

describe('WalletOnboardingBanner', () => {
  const originalConsoleError = console.error;
  let originalLocalStorageDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
    }
  });

  it('displays the first-visit banner inside <main> above the spot count with expected copy and wrapping native buttons', async () => {
    const view = mount(<App />);
    await view.render();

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
  });

  it('suppresses the banner for returning users with saved cards or prior confirmation', async () => {
    // 1. Returning user with dining_arbitrage_cards_v1
    localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(USER_CARDS));
    const viewWithCards = mount(<App />);
    await viewWithCards.render();
    try {
      assert.equal(getBanner(viewWithCards.container), null, 'banner is hidden when saved cards exist');
    } finally {
      await viewWithCards.unmount();
    }

    // 2. Returning user with dining_arbitrage_wallet_confirmed_v1
    localStorage.clear();
    localStorage.setItem(WALLET_CONFIRMED_KEY, 'true');
    const viewConfirmed = mount(<App />);
    await viewConfirmed.render();
    try {
      assert.equal(getBanner(viewConfirmed.container), null, 'banner is hidden when wallet is already confirmed');
    } finally {
      await viewConfirmed.unmount();
    }
  });

  it('persists confirmation, dismisses the banner, and moves focus to main on "Looks right"', async () => {
    const view = mount(<App />);
    await view.render();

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
    const reloaded = mount(<App />);
    await reloaded.render();
    try {
      assert.equal(getBanner(reloaded.container), null, 'banner stays hidden after reload');
    } finally {
      await reloaded.unmount();
    }
  });

  it('opens WalletModal on "Customize wallet", preserves banner on passive dismiss, and confirms on card edit or "Confirm wallet"', async () => {
    // Case A: Toggle a card inside WalletModal confirms wallet and hides banner
    const viewToggle = mount(<App />);
    await viewToggle.render();
    try {
      const customizeBtn = findButtonByText(getBanner(viewToggle.container)!, 'Customize wallet')!;
      customizeBtn.focus();
      await act(async () => {
        customizeBtn.click();
      });

      const dialog = viewToggle.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]');
      assert.ok(dialog, 'WalletModal opens when clicking Customize wallet');
      assert.ok(findButtonByText(dialog, 'Confirm wallet'), 'footer button reads Confirm wallet when unconfirmed');

      const firstCardToggle = dialog.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
      assert.ok(firstCardToggle, 'card toggle button renders inside WalletModal');
      await act(async () => {
        firstCardToggle.click();
      });

      assert.equal(getBanner(viewToggle.container), null, 'toggling a card auto-dismisses the banner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'confirmation key is saved on toggle');
      assert.notEqual(localStorage.getItem(CARDS_V2_KEY), null, 'cards are saved on toggle');
      assert.ok(findButtonByText(dialog, 'Done'), 'footer button updates to Done once wallet is confirmed');
    } finally {
      await viewToggle.unmount();
    }

    // Case B: Passive dismiss via X button or backdrop click without edits keeps banner and restores focus to Customize wallet
    localStorage.clear();
    const viewDismiss = mount(<App />);
    await viewDismiss.render();
    try {
      const customizeBtn = findButtonByText(getBanner(viewDismiss.container)!, 'Customize wallet')!;
      customizeBtn.focus();
      await act(async () => {
        customizeBtn.click();
      });

      const dialog = viewDismiss.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      assert.ok(dialog, 'WalletModal opens');
      const xCloseBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close card wallet dialog"]')!;
      xCloseBtn.focus();
      await act(async () => {
        xCloseBtn.click();
      });

      assert.equal(
        viewDismiss.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'X button closes WalletModal'
      );
      assert.ok(getBanner(viewDismiss.container), 'X button passive dismiss keeps WalletOnboardingBanner visible');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), null, 'X button passive dismiss leaves WALLET_CONFIRMED_KEY unset');
      assert.equal(document.activeElement, customizeBtn, 'X button passive dismiss restores focus to Customize wallet');

      // Reopen and dismiss via backdrop click
      await act(async () => {
        customizeBtn.click();
      });
      const backdrop = viewDismiss.container.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      assert.ok(backdrop, 'WalletModal reopens');
      await act(async () => {
        backdrop.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
        backdrop.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });
      assert.equal(
        viewDismiss.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'backdrop click closes WalletModal'
      );
      assert.ok(getBanner(viewDismiss.container), 'backdrop dismiss keeps WalletOnboardingBanner visible');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), null, 'backdrop dismiss leaves WALLET_CONFIRMED_KEY unset');
      assert.equal(document.activeElement, customizeBtn, 'backdrop dismiss restores focus to Customize wallet');

      // Case C: Explicit Confirm wallet confirms, hides banner, and moves focus to main#main-content
      await act(async () => {
        customizeBtn.click();
      });
      const dialogConfirm = viewDismiss.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      const confirmBtn = findButtonByText(dialogConfirm, 'Confirm wallet')!;
      assert.ok(confirmBtn, 'Confirm wallet button renders in footer when unconfirmed');
      confirmBtn.focus();
      await act(async () => {
        confirmBtn.click();
      });

      assert.equal(
        viewDismiss.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'Confirm wallet closes WalletModal'
      );
      assert.equal(getBanner(viewDismiss.container), null, 'Confirm wallet hides WalletOnboardingBanner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'Confirm wallet persists WALLET_CONFIRMED_KEY');
      assert.equal(document.activeElement?.id, 'main-content', 'focus restores to main landmark when trigger unmounted');
    } finally {
      await viewDismiss.unmount();
    }
  });

  it('syncs wallet confirmation and saved cards across tabs via window storage events', async () => {
    // 1. Cross-tab confirmation dismisses the banner
    const viewConfirmSync = mount(<App />);
    await viewConfirmSync.render();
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
    const viewCardsSync = mount(<App />);
    await viewCardsSync.render();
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
  });

  it('dismisses the banner in React state without throwing when localStorage throws QuotaExceededError', async () => {
    console.error = () => {};
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const throwingStorage = {
      getItem: () => null,
      setItem: () => {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      },
      removeItem: () => {},
      clear: () => {},
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: throwingStorage,
      configurable: true,
      writable: true,
    });

    const view = mount(<App />);
    try {
      await view.render();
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
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      }
    }
  });

  it('supports keyboard Enter, Space, and Escape interactions cleanly', async () => {
    // 1. Unit check: Enter and Space on banner buttons invoke callbacks
    let customizeCalls = 0;
    let confirmCalls = 0;
    const unitView = mount(
      <WalletOnboardingBanner
        onCustomize={() => {
          customizeCalls += 1;
        }}
        onConfirmDefaults={() => {
          confirmCalls += 1;
        }}
      />
    );
    await unitView.render();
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

    // 2. Integration check: Enter opens WalletModal and Escape passively dismisses it, keeping banner and restoring focus to Customize wallet
    const appView = mount(<App />);
    await appView.render();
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
      assert.ok(getBanner(appView.container), 'Escape passive dismiss keeps WalletOnboardingBanner visible');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), null, 'Escape passive dismiss leaves WALLET_CONFIRMED_KEY unset');
      assert.equal(
        document.activeElement,
        customizeBtn,
        'focus returns to Customize wallet after passive Escape dismiss'
      );

      // Reopen, edit a card via Clear all, and verify Escape restores focus to main#main-content since banner unmounted
      await act(async () => {
        activateButtonWithKey(customizeBtn, 'Enter');
      });
      const dialog2 = appView.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      const clearAllBtn = findButtonByText(dialog2, 'Clear all')!;
      assert.ok(clearAllBtn, 'Clear all button renders in My Cards toolbar');
      await act(async () => {
        clearAllBtn.click();
      });
      assert.equal(getBanner(appView.container), null, 'bulk Clear all confirms wallet and hides banner');
      assert.equal(localStorage.getItem(WALLET_CONFIRMED_KEY), 'true', 'bulk Clear all persists WALLET_CONFIRMED_KEY');

      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(
        document.activeElement?.id,
        'main-content',
        'focus moves cleanly to main#main-content after Escape close once banner unmounted'
      );
    } finally {
      await appView.unmount();
    }
  });

  it('supports bulk Clear all and Reset defaults in My Cards while preserving custom cards and handling QuotaExceededError', async () => {
    const view = mount(<App />);
    await view.render();
    try {
      const customizeBtn = findButtonByText(getBanner(view.container)!, 'Customize wallet')!;
      await act(async () => {
        customizeBtn.click();
      });

      const dialog = view.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      assert.ok(dialog.textContent?.includes(`${USER_CARDS.length} of ${USER_CARDS.length} active`), 'toolbar shows initial active count');

      // Add a custom card first so we can verify Reset defaults preserves it
      const addCustomBtn = findButtonByText(dialog, '+ Add Custom Card')!;
      await act(async () => {
        addCustomBtn.click();
      });
      const nameInput = dialog.querySelector<HTMLInputElement>('#custom-card-name')!;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(nameInput, 'Citi Custom Cash');
        nameInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        nameInput.closest('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
      assert.ok(dialog.textContent?.includes('Citi Custom Cash'), 'custom card is added');

      // Edit a default card multiplier (Amex Gold 4x -> 6x)
      const amexEditBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="4x, edit American Express Gold dining multiplier"]')!;
      await act(async () => {
        amexEditBtn.click();
      });
      const amexInput = dialog.querySelector<HTMLInputElement>('input[aria-label="Dining multiplier for American Express Gold"]')!;
      await act(async () => {
        setter.call(amexInput, '6');
        amexInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        amexInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      assert.ok(dialog.querySelector('button[aria-label="6x, edit American Express Gold dining multiplier"]'), 'Amex Gold multiplier updated to 6x');

      // Click Clear all -> disables every card, shows 0-card warning banner, announces in live region
      const clearAllBtn = findButtonByText(dialog, 'Clear all')!;
      await act(async () => {
        clearAllBtn.click();
      });
      const togglesAfterClear = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
      assert.equal(togglesAfterClear.filter((b) => b.getAttribute('aria-pressed') === 'true').length, 0, 'all cards disabled after Clear all');
      assert.equal(clearAllBtn.disabled, true, 'Clear all disables when 0 cards are active');
      assert.ok(dialog.textContent?.includes('All cards are off.'), '0-card warning banner renders after Clear all');
      const liveRegion = dialog.querySelector('[role="status"][aria-live="polite"]')!;
      assert.match(liveRegion.textContent ?? '', /All cards disabled/i, 'live region announces Clear all');

      // Click Reset defaults -> restores all 7 USER_CARDS enabled states & multipliers while preserving custom card
      const resetDefaultsBtn = findButtonByText(dialog, 'Reset defaults')!;
      await act(async () => {
        resetDefaultsBtn.click();
      });
      assert.ok(dialog.querySelector('button[aria-label="4x, edit American Express Gold dining multiplier"]'), 'Amex Gold multiplier restored to 4x');
      assert.ok(dialog.textContent?.includes('Citi Custom Cash'), 'custom card is preserved after Reset defaults');
      const biltToggle = dialog.querySelector<HTMLButtonElement>('button[aria-label="Disable Bilt Mastercard"]');
      assert.ok(biltToggle, 'default Bilt card re-enabled after Reset defaults');
      assert.match(liveRegion.textContent ?? '', /Default cards restored/i, 'live region announces Reset defaults');
    } finally {
      await view.unmount();
    }

    // QuotaExceededError during Confirm wallet & bulk Clear all updates React state cleanly without throwing
    console.error = () => {};
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });
    const quotaView = mount(<App />);
    try {
      await quotaView.render();
      const customizeBtn = findButtonByText(getBanner(quotaView.container)!, 'Customize wallet')!;
      await act(async () => {
        customizeBtn.click();
      });
      const dialog = quotaView.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      const clearAllBtn = findButtonByText(dialog, 'Clear all')!;
      await act(async () => {
        clearAllBtn.click();
      });
      assert.equal(getBanner(quotaView.container), null, 'Clear all updates confirmed state despite QuotaExceededError');
      assert.ok(dialog.textContent?.includes('All cards are off.'), '0-card warning renders despite QuotaExceededError');
      const doneBtn = findButtonByText(dialog, 'Done')!;
      await act(async () => {
        doneBtn.click();
      });
      assert.equal(
        quotaView.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'),
        null,
        'confirm/done closes modal cleanly despite QuotaExceededError'
      );
    } finally {
      await quotaView.unmount();
    }
  });

  it('formats heading and summary dynamically for 0, 1, 2, 3-4, 7, default fallback, and custom cards', async () => {
    const noop = () => {};

    // 0 active cards (empty array)
    const emptyView = mount(
      <WalletOnboardingBanner cards={[]} onCustomize={noop} onConfirmDefaults={noop} />
    );
    await emptyView.render();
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
    const disabledView = mount(
      <WalletOnboardingBanner cards={allDisabledCards} onCustomize={noop} onConfirmDefaults={noop} />
    );
    await disabledView.render();
    try {
      const heading = disabledView.container.querySelector('h2#wallet-onboarding-heading');
      assert.equal(heading?.textContent?.trim(), 'No active cards selected');
    } finally {
      await disabledView.unmount();
    }

    // 1 active card (singular phrasing)
    const oneCardView = mount(
      <WalletOnboardingBanner cards={[USER_CARDS[0]]} onCustomize={noop} onConfirmDefaults={noop} />
    );
    await oneCardView.render();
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
    const twoCardsView = mount(
      <WalletOnboardingBanner
        cards={USER_CARDS.slice(0, 2)}
        onCustomize={noop}
        onConfirmDefaults={noop}
      />
    );
    await twoCardsView.render();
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
    const fourCardsView = mount(
      <WalletOnboardingBanner
        cards={USER_CARDS.slice(0, 4)}
        onCustomize={noop}
        onConfirmDefaults={noop}
      />
    );
    await fourCardsView.render();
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
    const fallbackView = mount(
      <WalletOnboardingBanner onCustomize={noop} onConfirmDefaults={noop} />
    );
    await fallbackView.render();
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
    const customCards: CardProfile[] = [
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
    ];
    const customView = mount(
      <WalletOnboardingBanner cards={customCards} onCustomize={noop} onConfirmDefaults={noop} />
    );
    await customView.render();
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
  });
});

function typeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('WalletModal inline searchable card catalog', () => {
  const originalConsoleError = console.error;
  let originalLocalStorageDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    console.error = originalConsoleError;
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
    }
  });

  it('ships 24 unique curated US dining cards while keeping USER_CARDS unchanged at 7 defaults', () => {
    assert.equal(USER_CARDS.length, 7);
    assert.equal(CARD_CATALOG.length, 24);
    assert.equal(new Set(CARD_CATALOG.map((c) => c.id)).size, 24);
    const issuers = new Set(CARD_CATALOG.map((c) => c.issuer));
    for (const issuer of ['Chase', 'American Express', 'Citi', 'Capital One', 'Bilt', 'Wells Fargo', 'US Bank']) {
      assert.ok(issuers.has(issuer as never), `catalog covers ${issuer}`);
    }
    assert.deepEqual([...ISSUER_FILTERS], ['All', 'Chase', 'Amex', 'Citi', 'Capital One', 'Bilt', 'Other']);

    const cfu = CARD_CATALOG.find((c) => c.id === 'chase-cfu');
    const cff = CARD_CATALOG.find((c) => c.id === 'chase-cff');
    assert.equal(cfu?.diningMultiplier, 1.5, 'Chase Freedom Unlimited earns 1.5x on dining');
    assert.equal(cff?.diningMultiplier, 3, 'Chase Freedom Flex earns 3x on dining');

    const wfAutograph = CARD_CATALOG.find((c) => c.id === 'wf-autograph');
    const wfJourney = CARD_CATALOG.find((c) => c.id === 'wf-autograph-journey');
    assert.equal(wfAutograph?.diningMultiplier, 3, 'Wells Fargo Autograph earns 3x on dining');
    assert.equal(wfJourney?.diningMultiplier, 4, 'Wells Fargo Autograph Journey earns 4x on dining');

    const citiDoubleCash = CARD_CATALOG.find((c) => c.id === 'citi-double-cash');
    assert.equal(citiDoubleCash?.diningMultiplier, 2, 'Citi Double Cash earns 2x on dining');
    assert.equal(citiDoubleCash?.pointType, 'Cash Back', 'Citi Double Cash earns Cash Back (2%), not Citi TYP');

    const caponeSavor = CARD_CATALOG.find((c) => c.id === 'capone-savor');
    const caponeSavorOne = CARD_CATALOG.find((c) => c.id === 'capone-savor-one');
    assert.equal(caponeSavor?.diningMultiplier, 4, 'Capital One Savor earns 4x on dining');
    assert.equal(caponeSavorOne?.diningMultiplier, 3, 'Capital One SavorOne earns 3x on dining');
  });

  it('searches, filters by issuer, adds a catalog card once without duplicates, persists to CARDS_V2_KEY, and allows deletion', async () => {
    const view = mount(<App />);
    await view.render();
    try {
      const customizeBtn = findButtonByText(getBanner(view.container)!, 'Customize wallet')!;
      await act(async () => customizeBtn.click());

      const dialog = view.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      const searchInput = dialog.querySelector<HTMLInputElement>('#wallet-card-search')!;
      assert.ok(searchInput, 'inline card search input renders');

      // Filter by issuer chip "Citi"
      const citiChip = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find(
        (b) => b.textContent?.trim() === 'Citi'
      )!;
      assert.ok(citiChip, 'Citi issuer chip renders');
      await act(async () => citiChip.click());
      assert.equal(citiChip.getAttribute('aria-checked'), 'true');
      assert.ok(dialog.textContent?.includes('Citi Custom Cash'), 'Citi Custom Cash surfaces under Citi chip');
      assert.ok(dialog.textContent?.includes('5x Citi TYP'), 'shows prefilled 5x Citi TYP rate');
      assert.ok(dialog.textContent?.includes('Citi Double Cash'), 'Citi Double Cash surfaces under Citi chip');
      assert.ok(dialog.textContent?.includes('2x Cash Back · ~2.0% at 1.0¢'), 'Citi Double Cash displays 2x Cash Back (~2.0% at 1.0¢)');
      assert.ok(!dialog.textContent?.includes('Chase Freedom Unlimited'), 'non-Citi cards hidden under Citi chip');

      // Add Citi Custom Cash in one click
      const addCitiBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Add Citi Custom Cash to wallet"]')!;
      assert.ok(addCitiBtn, '+ Add button renders for Citi Custom Cash');
      await act(async () => addCitiBtn.click());

      // Now in wallet (enabled) and no longer in unadded catalog
      assert.equal(dialog.querySelector('button[aria-label="Add Citi Custom Cash to wallet"]'), null);
      const citiToggle = dialog.querySelector<HTMLButtonElement>('button[aria-label="Disable Citi Custom Cash"]')!;
      assert.ok(citiToggle, 'added catalog card appears enabled in configured wallet');

      const saved = JSON.parse(localStorage.getItem(CARDS_V2_KEY) || '[]') as Array<{ id: string }>;
      assert.equal(saved.filter((c) => c.id === 'citi-custom-cash').length, 1, 'no duplicate card IDs saved');

      // Switch back to All and search "Freedom"
      const allChip = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find(
        (b) => b.textContent?.trim() === 'All'
      )!;
      await act(async () => allChip.click());
      await act(async () => typeInput(searchInput, 'Freedom'));
      assert.ok(dialog.textContent?.includes('Chase Freedom Unlimited'), 'Freedom search finds Chase Freedom Unlimited');
      assert.ok(dialog.textContent?.includes('1.5x Chase UR · ~3.0% at 2.0¢'), 'CFU displays 1.5x Chase UR (~3.0% at 2.0¢)');
      assert.ok(dialog.textContent?.includes('Chase Freedom Flex'), 'Freedom search finds Chase Freedom Flex');

      await act(async () => typeInput(searchInput, 'Autograph'));
      assert.ok(dialog.textContent?.includes('Wells Fargo Autograph Journey'), 'Autograph search finds Wells Fargo Autograph Journey');
      assert.ok(dialog.textContent?.includes('4x Cash Back · ~4.0% at 1.0¢'), 'Autograph Journey displays 4x Cash Back (~4.0% at 1.0¢)');
      assert.ok(dialog.textContent?.includes('3x Cash Back · ~3.0% at 1.0¢'), 'Autograph displays 3x Cash Back (~3.0% at 1.0¢)');

      // Escape clears non-empty search without closing modal
      await act(async () => {
        searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(searchInput.value, '', 'first Escape clears search query');
      assert.ok(view.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]'), 'modal stays open');

      // Delete the added catalog card using existing delete button
      const deleteBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Delete Citi Custom Cash"]')!;
      assert.ok(deleteBtn, 'added catalog card can be deleted');
      await act(async () => deleteBtn.click());
      assert.ok(
        dialog.querySelector('button[aria-label="Add Citi Custom Cash to wallet"]'),
        'deleted catalog card returns to catalog'
      );
    } finally {
      await view.unmount();
    }
  });

  it('prefills custom card form from zero-match search state and tolerates QuotaExceededError when adding', async () => {
    console.error = () => {};
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage({ throwOnSet: true }),
      configurable: true,
      writable: true,
    });

    const view = mount(<App />);
    await view.render();
    try {
      const customizeBtn = findButtonByText(getBanner(view.container)!, 'Customize wallet')!;
      await act(async () => customizeBtn.click());

      const dialog = view.container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]')!;
      const searchInput = dialog.querySelector<HTMLInputElement>('#wallet-card-search')!;

      // Adding a catalog card under QuotaExceededError still succeeds in memory
      await act(async () => typeInput(searchInput, 'Altitude Go'));
      const addUsBank = dialog.querySelector<HTMLButtonElement>('button[aria-label="Add US Bank Altitude Go to wallet"]')!;
      assert.ok(addUsBank, 'US Bank Altitude Go matches search');
      await act(async () => addUsBank.click());
      assert.ok(
        dialog.querySelector('button[aria-label="Disable US Bank Altitude Go"]'),
        'catalog card added in-memory despite storage write error'
      );

      // Zero-match search prefills custom card form
      await act(async () => typeInput(searchInput, 'Regional Credit Union'));
      const zeroMatchBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Regional Credit Union')
      )!;
      assert.ok(zeroMatchBtn, 'zero-match custom card prompt renders');
      await act(async () => zeroMatchBtn.click());

      const customNameInput = dialog.querySelector<HTMLInputElement>('#custom-card-name')!;
      assert.ok(customNameInput, 'custom card form opens');
      assert.equal(customNameInput.value, 'Regional Credit Union', 'search query is prefilled into custom card name');
    } finally {
      await view.unmount();
    }
  });
});
