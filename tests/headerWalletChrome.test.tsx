import './domSetup';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { Header } from '../src/components/Header';
import { WalletModal } from '../src/components/WalletModal';
import { USER_CARDS } from '../src/data/venues';
import { loadWalletCards } from '../src/utils/storage';

async function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Streamlined Header, WalletModal Rent Day & empty-state recovery', () => {
  beforeEach(() => localStorage.clear());

  it('Header hides Rent Day when Bilt is disabled and shows Rent Day 2x pill only when Bilt and Rent Day are active', async () => {
    const base = {
      isNearMeActive: false,
      locationLoading: false,
      onLocateMe: () => {},
      hiddenCount: 0,
      onOpenHiddenModal: () => {},
      onOpenWalletModal: () => {},
    };
    const m1 = await mount(<Header {...base} isRentDay={true} isBiltEnabled={false} />);
    try {
      const buttons = Array.from(m1.container.querySelectorAll('header button'));
      assert.equal(buttons.length, 2, 'only Wallet and Near Me render when Bilt is disabled');
      assert.ok(!buttons.some((b) => /Rent Day/i.test(b.textContent ?? '')), 'Rent Day hidden when Bilt is disabled');
      assert.ok(!buttons.some((b) => /Improve/i.test(b.textContent ?? '')), 'Improve is not in Header');
      const nearMeBtn = buttons.find((b) => /Near Me/i.test(b.textContent ?? ''));
      assert.equal(nearMeBtn?.getAttribute('aria-pressed'), 'false', 'Near Me reflects isNearMeActive=false');
    } finally {
      await m1.unmount();
    }

    const m2 = await mount(<Header {...base} isRentDay={true} isBiltEnabled={true} />);
    try {
      const buttons = Array.from(m2.container.querySelectorAll('header button'));
      assert.equal(buttons.length, 3, 'Rent Day 2x status pill, Wallet, and Near Me render');
      assert.ok(buttons.some((b) => /Rent Day 2x/i.test(b.textContent ?? '')), 'Rent Day 2x status pill is shown');
    } finally {
      await m2.unmount();
    }
  });

  it('Header renders cleanly with only live props, defaults isBiltEnabled to true when omitted, and opens WalletModal when clicking Rent Day 2x pill', async () => {
    let walletModalOpens = 0;
    const m = await mount(
      <Header
        locationLoading={false}
        onLocateMe={() => {}}
        isRentDay={true}
        hiddenCount={0}
        onOpenHiddenModal={() => {}}
        onOpenWalletModal={() => {
          walletModalOpens += 1;
        }}
      />
    );
    try {
      const rentDayPill = m.container.querySelector<HTMLButtonElement>('button[aria-label="Rent Day 2x, Bilt bonus active"]');
      assert.ok(rentDayPill, 'Rent Day 2x pill renders when isBiltEnabled is omitted (defaults to true)');
      assert.equal(rentDayPill.textContent?.trim(), 'Rent Day 2x');
      await act(async () => rentDayPill.click());
      assert.equal(walletModalOpens, 1, 'clicking Rent Day 2x pill invokes onOpenWalletModal');
    } finally {
      await m.unmount();
    }
  });

  it('WalletModal renders Rent Day toggle beside Bilt row and disables it when Bilt is turned off', async () => {
    let toggled = 0;
    const enabledCards = loadWalletCards(USER_CARDS).map((c) => ({ ...c, enabled: true }));
    const m1 = await mount(
      <WalletModal isOpen={true} onClose={() => {}} cards={enabledCards} onToggleCard={() => {}} isRentDay={false} onToggleRentDay={() => { toggled += 1; }} />
    );
    try {
      const rentDayBtn = m1.container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
      assert.ok(rentDayBtn, 'Rent Day toggle renders inside WalletModal');
      assert.equal(rentDayBtn.disabled, false, 'Rent Day toggle is enabled when Bilt is enabled');
      await act(async () => rentDayBtn.click());
      assert.equal(toggled, 1);
    } finally {
      await m1.unmount();
    }

    const biltDisabledCards = loadWalletCards(USER_CARDS).map((c) => (c.rentDayMultiplier ? { ...c, enabled: false } : c));
    const m2 = await mount(
      <WalletModal isOpen={true} onClose={() => {}} cards={biltDisabledCards} onToggleCard={() => {}} isRentDay={true} onToggleRentDay={() => {}} />
    );
    try {
      const rentDayBtn = m2.container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
      assert.ok(rentDayBtn, 'Rent Day toggle renders when Bilt is disabled');
      assert.equal(rentDayBtn.disabled, true, 'Rent Day toggle is disabled when Bilt is disabled');
    } finally {
      await m2.unmount();
    }
  });

  it('App renders Improve in footer, omits duplicate Open Now badge, and shows Manage hidden places in empty state', async () => {
    const { container, unmount } = await mount(<App />);
    try {
      assert.ok(container.querySelector('footer button[aria-label="Improve"]'), 'Improve button renders inside page footer');
      assert.equal(container.querySelector('header button[aria-label="Improve"]'), null, 'Improve is not in header');

      const openBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('search button')).find((b) => b.textContent?.trim() === 'Open')!;
      await act(async () => openBtn.click());
      assert.ok(!container.querySelector('main > div')!.textContent?.includes('Open Now'), 'duplicate Open Now badge is removed');
      await act(async () => openBtn.click());

      const hideBtn = container.querySelector<HTMLButtonElement>('main article button[aria-label^="Hide "]')!;
      await act(async () => hideBtn.click());

      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, street, or neighborhood"]')!;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(searchInput, 'zzzz-nonexistent-venue-xyz');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });

      const manageHiddenBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
        /Manage hidden places/i.test(b.textContent ?? '')
      );
      assert.ok(manageHiddenBtn, 'Manage hidden places button renders in empty state when hiddenIds > 0');
      await act(async () => manageHiddenBtn.click());
      assert.ok(container.querySelector('[role="dialog"]'), 'clicking Manage hidden places opens HiddenPlacesModal');
    } finally {
      await unmount();
      localStorage.clear();
    }
  });
});
