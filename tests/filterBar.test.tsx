import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { USER_CARDS } from '../src/data/venues';
import { saveCards } from '../src/utils/storage';
import type { SortMode } from '../src/types';
import { VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';
import { mountElement } from './testDom';
import { createFilterBarProps } from './testFixtures';

describe('FilterBar sort button accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('starts aria-label with "Top %" when sortMode is top-reward', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Top %');
    assert.equal(ariaLabel, 'Top %, sorted by top reward. Switch to Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('starts aria-label with "Closest" when sortMode is closest', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.equal(ariaLabel, 'Closest, sorted by distance. Switch to Top %');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('keeps visible text and aria-label aligned for fallback SortMode values', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders for fallback sortMode');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'fallback aria-label starts with visible label text');

  });

  it('toggles sortMode via onSortModeChange and updates aria-label on click', async (t) => {
    const received: SortMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<SortMode>('top-reward');
      return (
        <FilterBar
          {...createFilterBarProps({
            sortMode: mode,
            onSortModeChange: (next) => {
              received.push(next);
              setMode(next);
            },
          })}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest']);
    assert.equal(sortBtn.textContent?.trim(), 'Closest');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Closest, sorted by distance. Switch to Top %');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest', 'top-reward']);
    assert.equal(sortBtn.textContent?.trim(), 'Top %');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

  });
});

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 19 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 3', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

      const cuisineSelect = container.querySelector('select[aria-label="Cuisine"]');
      assert.ok(cuisineSelect, 'cuisine select renders');

      const options = Array.from(cuisineSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 19);
      assert.deepEqual(values, [...VALID_CUISINES]);
      assert.equal(values[2], 'Japanese');
      assert.equal(values[3], 'Cocktails & Bar');
      assert.equal(labels[0], 'All Cuisines');
      assert.deepEqual(labels.slice(1), [...VALID_CUISINES].slice(1));
    } finally {
      await unmount();
    }
  });

  it('renders all 6 rewards program options from VALID_PLATFORMS with formatted labels', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

      const platformSelect = container.querySelector('select[aria-label="Rewards Program"]');
      assert.ok(platformSelect, 'rewards program select renders');

      const options = Array.from(platformSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 6);
      assert.deepEqual(values, [...VALID_PLATFORMS]);
      assert.deepEqual(labels, [
        'All Programs',
        'inKind',
        'Seated',
        'Bilt Dining',
        'Blackbird',
        'Resy Rewards',
      ]);
    } finally {
      await unmount();
    }
  });
});

describe('FilterBar Include unverified Bilt toggle and keyboard accessibility', () => {
  it('defaults off, toggles via click/Enter/Space, ignores Escape, and resets cleanly', async () => {
    function Wrapper() {
      const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(false);
      return (
        <FilterBar
          {...createFilterBarProps()}
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={() => setIncludeUnverifiedBilt((prev) => !prev)}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);

    try {

      const findToggle = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Include unverified Bilt')
        ) as HTMLButtonElement | undefined;

      const toggleBtn = findToggle();
      assert.ok(toggleBtn, 'Include unverified Bilt toggle renders');
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'defaults to off');
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'Reset stays hidden when toggle is off'
      );

      // Click turns it on and surfaces Reset
      await act(async () => {
        toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset appears when Include unverified Bilt is active');

      // Escape does not inadvertently toggle the button
      toggleBtn.focus();
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Escape leaves toggle state unchanged');

      // Enter / Space activate native <button type="button">
      assert.equal(toggleBtn.tagName, 'BUTTON');
      assert.equal(toggleBtn.type, 'button');
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Enter activation toggles off');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keyup', { key: ' ', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Space activation toggles on');

      // Reset turns Include unverified Bilt back off
      const activeResetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(activeResetBtn, 'Reset button renders while active');
      await act(async () => {
        activeResetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Reset turns toggle off');
      assert.equal(container.querySelector('button[title="Reset filters"]'), null);
    } finally {
      await unmount();
    }
  });
});

describe('Resy Rewards platform eligibility in FilterBar and App', () => {
  it('labels Resy Rewards option when no Amex MR card is enabled while keeping it selectable', async (t) => {
    let selected = 'all';
    const { container, unmount } = await mountElement(
      <FilterBar
        {...createFilterBarProps({
          platformFilter: 'all',
          onPlatformFilterChange: (p) => {
            selected = p;
          },
          hasAmexMrCard: false,
        })}
      />
    );
    t.after(unmount);

    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
    assert.ok(select, 'Rewards Program select renders');
    const resyOption = Array.from(select.options).find((o) => o.value === 'Resy Rewards')!;
    assert.ok(resyOption, 'Resy Rewards option exists');
    assert.equal(resyOption.disabled, false);
    assert.equal(resyOption.textContent, 'Resy Rewards (needs Amex MR)');

    await act(async () => {
      select.value = 'Resy Rewards';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    assert.equal(selected, 'Resy Rewards');
  });

  it('shows 0 venues and an Amex MR empty-state with working Manage Wallet when Amex Gold is disabled', async () => {
    localStorage.clear();
    saveCards(USER_CARDS.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c)));
    const { container, unmount } = await mountElement(<App />);

    try {
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      assert.ok(programSelect, 'Rewards Program select renders');
      await act(async () => {
        programSelect.value = 'Resy Rewards';
        programSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });

      assert.equal(container.querySelectorAll('article').length, 0);
      assert.ok(
        container.textContent?.includes('Resy Rewards requires an Amex MR card'),
        'empty-state explains Amex MR requirement'
      );

      const manageWalletBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Manage Wallet')
      );
      assert.ok(manageWalletBtn, 'Manage Wallet button renders in empty state');
      assert.ok(
        Array.from(container.querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Reset All Filters')
        ),
        'Reset All Filters button renders alongside Manage Wallet'
      );

      await act(async () => {
        manageWalletBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const walletDialog = container.querySelector('[role="dialog"][aria-labelledby="wallet-modal-title"]');
      assert.ok(walletDialog, 'Manage Wallet opens WalletModal');

      const amexToggle = walletDialog.querySelector<HTMLButtonElement>(
        'button[aria-label="Enable American Express Gold"]'
      );
      assert.ok(amexToggle, 'Amex Gold toggle renders in WalletModal');
      await act(async () => {
        amexToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.ok(container.querySelectorAll('article').length >= 6, 're-enabling Amex Gold restores Resy Rewards venues');
    } finally {
      localStorage.clear();
      saveCards(USER_CARDS);
      await unmount();
    }
  });

  it('falls back to EmptyStateRecovery when Resy Rewards has no Amex MR card AND another binding filter leaves 0 venues', async () => {
    localStorage.clear();
    saveCards(USER_CARDS.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c)));
    const { container, unmount } = await mountElement(<App />);

    try {
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      const cuisineSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const setInputValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;

      await act(async () => {
        programSelect.value = 'Resy Rewards';
        programSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
      assert.ok(
        container.textContent?.includes('Resy Rewards requires an Amex MR card'),
        'baseline shows Amex MR empty state when wallet is the sole blocker'
      );

      // Add a binding search query that would still leave 0 venues even after enabling Amex
      await act(async () => {
        setInputValue.call(searchInput, 'zzz-no-resy-match');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.equal(container.querySelectorAll('article').length, 0);
      assert.equal(
        container.textContent?.includes('Resy Rewards requires an Amex MR card'),
        false,
        'does not blame wallet when search query leaves zero Resy venues'
      );
      assert.ok(
        container.textContent?.includes('zzz-no-resy-match'),
        'renders EmptyStateRecovery diagnostic referencing the binding search query'
      );

      // Clear search -> wallet is again the sole blocker
      await act(async () => {
        setInputValue.call(searchInput, '');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.ok(
        container.textContent?.includes('Resy Rewards requires an Amex MR card'),
        'clearing the other binding filter restores the Amex MR empty state'
      );

      // Add a binding cuisine filter with no Resy Rewards venues (e.g. Bakery)
      await act(async () => {
        cuisineSelect.value = 'Bakery';
        cuisineSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
      assert.equal(container.querySelectorAll('article').length, 0);
      assert.equal(
        container.textContent?.includes('Resy Rewards requires an Amex MR card'),
        false,
        'does not blame wallet when cuisine filter leaves zero Resy venues'
      );
      assert.ok(
        container.textContent?.includes('Reset All Filters'),
        'renders EmptyStateRecovery actions for binding cuisine filter'
      );
    } finally {
      localStorage.clear();
      saveCards(USER_CARDS);
      await unmount();
    }
  });
});
