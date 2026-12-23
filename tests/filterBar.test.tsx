import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { USER_CARDS } from '../src/data/venues';
import { saveCards } from '../src/utils/storage';
import type { SortMode } from '../src/types';
import { VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';

function renderFilterBar(
  root: ReturnType<typeof createRoot>,
  sortMode: SortMode,
  onSortModeChange: (m: SortMode) => void = () => {}
) {
  return act(async () => {
    root.render(
      <FilterBar
        searchQuery=""
        onSearchChange={() => {}}
        selectedCuisine="All"
        onCuisineChange={() => {}}
        selectedNeighborhood="All"
        onNeighborhoodChange={() => {}}
        neighborhoods={['All']}
        openNowOnly={false}
        onToggleOpenNow={() => {}}
        platformFilter="all"
        onPlatformFilterChange={() => {}}
        sortMode={sortMode}
        onSortModeChange={onSortModeChange}
      />
    );
  });
}

describe('FilterBar sort button accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('starts aria-label with "Top %" when sortMode is top-reward', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'top-reward');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Top %');
    assert.equal(ariaLabel, 'Top %, sorted by top reward. Switch to Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('starts aria-label with "Closest" when sortMode is closest', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'closest');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.equal(ariaLabel, 'Closest, sorted by distance. Switch to Top %');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps visible text and aria-label aligned for fallback SortMode values', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await renderFilterBar(root, 'closest');

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders for fallback sortMode');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'fallback aria-label starts with visible label text');

    await act(async () => root.unmount());
    container.remove();
  });

  it('toggles sortMode via onSortModeChange and updates aria-label on click', async () => {
    const received: SortMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<SortMode>('top-reward');
      return (
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode={mode}
          onSortModeChange={(next) => {
            received.push(next);
            setMode(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Wrapper />));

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

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 19 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 3', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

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
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders all 6 rewards program options from VALID_PLATFORMS with formatted labels', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await renderFilterBar(root, 'top-reward');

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
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('Resy Rewards platform eligibility in FilterBar and App', () => {
  it('labels Resy Rewards option when no Amex MR card is enabled while keeping it selectable', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let selected = 'all';

    await act(async () => {
      root.render(
        <FilterBar
          searchQuery=""
          onSearchChange={() => {}}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={(p) => {
            selected = p;
          }}
          hasAmexMrCard={false}
          sortMode="top-reward"
          onSortModeChange={() => {}}
        />
      );
    });

    try {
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
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('shows 0 venues and an Amex MR empty-state with working Manage Wallet when Amex Gold is disabled', async () => {
    localStorage.clear();
    saveCards(USER_CARDS.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c)));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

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
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
