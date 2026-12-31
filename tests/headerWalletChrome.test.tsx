import './domSetup';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { App } from '../src/App';
import { Header } from '../src/components/Header';
import { WalletModal } from '../src/components/WalletModal';
import { USER_CARDS } from '../src/data/venues';
import { loadWalletCards } from '../src/utils/storage';
import { typeIntoInput, withMounted } from './testDom';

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
    await withMounted(<Header {...base} isRentDay={true} isBiltEnabled={false} />, ({ container }) => {
      const buttons = Array.from(container.querySelectorAll('header button'));
      assert.equal(buttons.length, 2, 'only Wallet and Near Me render when Bilt is disabled');
      assert.ok(!buttons.some((b) => /Rent Day/i.test(b.textContent ?? '')), 'Rent Day hidden when Bilt is disabled');
      assert.ok(!buttons.some((b) => /Improve/i.test(b.textContent ?? '')), 'Improve is not in Header');
      const nearMeBtn = buttons.find((b) => /Near Me/i.test(b.textContent ?? ''));
      assert.equal(nearMeBtn?.getAttribute('aria-pressed'), 'false', 'Near Me reflects isNearMeActive=false');
    });

    await withMounted(<Header {...base} isRentDay={true} isBiltEnabled={true} />, ({ container }) => {
      const buttons = Array.from(container.querySelectorAll('header button'));
      assert.equal(buttons.length, 3, 'Rent Day 2x status pill, Wallet, and Near Me render');
      assert.ok(buttons.some((b) => /Rent Day 2x/i.test(b.textContent ?? '')), 'Rent Day 2x status pill is shown');
    });
  });

  it('WalletModal renders Rent Day toggle beside Bilt row and disables it when Bilt is turned off', async () => {
    let toggled = 0;
    const enabledCards = loadWalletCards(USER_CARDS).map((c) => ({ ...c, enabled: true }));
    await withMounted(
      <WalletModal isOpen={true} onClose={() => {}} cards={enabledCards} onToggleCard={() => {}} isRentDay={false} onToggleRentDay={() => { toggled += 1; }} />,
      async ({ container }) => {
        const rentDayBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
        assert.ok(rentDayBtn, 'Rent Day toggle renders inside WalletModal');
        assert.equal(rentDayBtn.disabled, false, 'Rent Day toggle is enabled when Bilt is enabled');
        await act(async () => rentDayBtn.click());
        assert.equal(toggled, 1);
      }
    );

    const biltDisabledCards = loadWalletCards(USER_CARDS).map((c) => (c.rentDayMultiplier ? { ...c, enabled: false } : c));
    await withMounted(
      <WalletModal isOpen={true} onClose={() => {}} cards={biltDisabledCards} onToggleCard={() => {}} isRentDay={true} onToggleRentDay={() => {}} />,
      ({ container }) => {
        const rentDayBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="Rent Day"]');
        assert.ok(rentDayBtn, 'Rent Day toggle renders when Bilt is disabled');
        assert.equal(rentDayBtn.disabled, true, 'Rent Day toggle is disabled when Bilt is disabled');
      }
    );
  });

  it('App renders Improve in footer, omits duplicate Open Now badge, and shows Manage hidden places in empty state', async () => {
    try {
      await withMounted(<App />, async ({ container }) => {
        assert.ok(container.querySelector('footer button[aria-label="Improve"]'), 'Improve button renders inside page footer');
        assert.equal(container.querySelector('header button[aria-label="Improve"]'), null, 'Improve is not in header');

        const openBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('search button')).find((b) => b.textContent?.trim() === 'Open')!;
        await act(async () => openBtn.click());
        assert.ok(!container.querySelector('main > div')!.textContent?.includes('Open Now'), 'duplicate Open Now badge is removed');
        await act(async () => openBtn.click());

        const hideBtn = container.querySelector<HTMLButtonElement>('main article button[aria-label^="Hide "]')!;
        await act(async () => hideBtn.click());

        const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
        await act(async () => {
          typeIntoInput(searchInput, 'zzzz-nonexistent-venue-xyz');
        });

        const manageHiddenBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
          /Manage hidden places/i.test(b.textContent ?? '')
        );
        assert.ok(manageHiddenBtn, 'Manage hidden places button renders in empty state when hiddenIds > 0');
        await act(async () => manageHiddenBtn.click());
        assert.ok(container.querySelector('[role="dialog"]'), 'clicking Manage hidden places opens HiddenPlacesModal');
      });
    } finally {
      localStorage.clear();
    }
  });
});
