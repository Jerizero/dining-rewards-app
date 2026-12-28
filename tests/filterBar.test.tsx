import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { isVerifiedBilt } from '../src/utils/calculator';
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

describe('FilterBar and contextual Bilt Dining unverified toggle accessibility', () => {
  it('omits Include unverified Bilt from FilterBar Row 2 on all views while preserving Reset when active', async () => {
    function Wrapper() {
      const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(true);
      const [platformFilter, setPlatformFilter] = useState('Bilt');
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
          platformFilter={platformFilter}
          onPlatformFilterChange={setPlatformFilter}
          sortMode="top-reward"
          onSortModeChange={() => {}}
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={() => setIncludeUnverifiedBilt((prev) => !prev)}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<Wrapper />));

      const findFilterBarBiltToggle = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Include unverified Bilt')
        );

      assert.equal(
        findFilterBarBiltToggle(),
        undefined,
        'FilterBar never renders an Include unverified Bilt button'
      );

      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset appears when platformFilter or includeUnverifiedBilt is active');

      await act(async () => {
        resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'Reset clears platformFilter and includeUnverifiedBilt cleanly'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('scopes contextual Bilt bar to Bilt Dining, supports keyboard/focus, filters to verified spots, and resets cleanly in App', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setSelectValue = async (select: HTMLSelectElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(select, value);
        select.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
    };

    try {
      await act(async () => root.render(<App />));

      // Default view: no unverified Bilt control in FilterBar or feed header
      assert.equal(
        container.querySelector('[data-bilt-scope-bar]'),
        null,
        'Bilt scope bar is hidden on default All Programs view'
      );
      assert.equal(
        Array.from(container.querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Include unverified Bilt')
        ),
        false,
        'No Include unverified Bilt button renders on default view'
      );

      // Non-Bilt program view: still hidden
      const platformSelect = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Rewards Program"]'
      )!;
      await setSelectValue(platformSelect, 'inKind');
      assert.equal(
        container.querySelector('[data-bilt-scope-bar]'),
        null,
        'Bilt scope bar stays hidden on non-Bilt program views'
      );

      // Select Bilt Dining: contextual scope bar appears with verified count and toggle off
      await setSelectValue(platformSelect, 'Bilt');
      const scopeBar = container.querySelector('[data-bilt-scope-bar]');
      assert.ok(scopeBar, 'Contextual Bilt scope bar renders when Bilt Dining is selected');
      assert.match(scopeBar.textContent ?? '', /Showing \d+ verified Bilt Dining spots/);

      const toggleBtn = scopeBar.querySelector<HTMLButtonElement>('button[aria-pressed]');
      assert.ok(toggleBtn, 'Contextual Include unverified Bilt toggle button renders');
      assert.equal(toggleBtn.tagName, 'BUTTON');
      assert.equal(toggleBtn.type, 'button');
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');
      assert.match(toggleBtn.textContent ?? '', /Include unverified Bilt/);
      assert.equal(
        toggleBtn.getAttribute('title'),
        'Also show unverified Bilt Dining listings that require checking enrollment in the Bilt app'
      );
      assert.doesNotMatch(toggleBtn.getAttribute('title') ?? '', /Rewards Network|proxy/i);

      // Every rendered card on verified-only Bilt view recommends Bilt Dining (zero Direct Card fallbacks or unverified pills)
      const verifiedCards = Array.from(container.querySelectorAll('main article'));
      assert.ok(verifiedCards.length > 0, 'Verified Bilt Dining cards render');
      for (const card of verifiedCards) {
        const cardText = card.textContent ?? '';
        assert.doesNotMatch(cardText, /Pay Directly with Card/, 'Verified Bilt card never falls back to Direct Card');
        assert.doesNotMatch(cardText, /· Unverified/, 'Verified Bilt card renders zero unverified pills');
      }

      // Focus retention + Escape ignored + click/Enter/Space toggle behavior
      toggleBtn.focus();
      assert.equal(document.activeElement, toggleBtn);
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Escape leaves toggle state unchanged');
      assert.equal(document.activeElement, toggleBtn, 'Focus stays on toggle after Escape');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Click turns toggle on');
      assert.equal(document.activeElement, toggleBtn, 'Focus stays on toggle after click');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Enter toggles off');
      assert.equal(document.activeElement, toggleBtn, 'Focus stays on toggle after Enter');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keyup', { key: ' ', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Space toggles on');
      assert.equal(document.activeElement, toggleBtn, 'Focus stays on toggle after Space');

      // Reset clears Bilt filter and includeUnverifiedBilt
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset button renders while Bilt filter is active');
      await act(async () => {
        resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(container.querySelector('[data-bilt-scope-bar]'), null, 'Reset hides Bilt scope bar');
      assert.equal(platformSelect.value, 'all', 'Reset restores All Programs');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.localStorage.clear();
      window.sessionStorage.clear();
    }
  });

  it('does not let unverified Bilt affect scoring or venue-card badges after switching from Bilt Dining to All Programs', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const setSelectValue = async (select: HTMLSelectElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(select, value);
        select.dispatchEvent(new window.Event('change', { bubbles: true }));
      });
    };

    const setInputValue = async (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    };

    try {
      await act(async () => root.render(<App />));

      const platformSelect = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Rewards Program"]'
      )!;
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[type="search"], input[placeholder*="Search"]'
      )!;

      const unverifiedVenue = VENUES.find(
        (v) => v.bilt?.available && !isVerifiedBilt(v.bilt)
      );
      assert.ok(unverifiedVenue, 'Catalog includes at least one unverified Bilt venue');

      // Select Bilt Dining, search for the unverified Bilt venue, and enable Include unverified Bilt
      await setSelectValue(platformSelect, 'Bilt');
      await setInputValue(searchInput, unverifiedVenue.name);
      const toggleBtn = container.querySelector<HTMLButtonElement>(
        '[data-bilt-scope-bar] button[aria-pressed]'
      )!;
      await act(async () => {
        toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');

      // Under Bilt + unverified enabled, the venue renders with its unverified badge and proxy warning
      const biltUnverifiedCards = Array.from(container.querySelectorAll('main article')).filter(
        (card) => (card.textContent ?? '').includes(unverifiedVenue.name)
      );
      assert.ok(
        biltUnverifiedCards.length > 0,
        'Unverified Bilt venue renders while Bilt filter + toggle are active'
      );
      assert.match(
        biltUnverifiedCards[0].textContent ?? '',
        /· Unverified/,
        'Unverified Bilt badge renders while Bilt filter + toggle are active'
      );

      // Switch back to All Programs without turning off the toggle first
      await setSelectValue(platformSelect, 'all');
      assert.equal(
        container.querySelector('[data-bilt-scope-bar]'),
        null,
        'Bilt scope bar disappears on All Programs'
      );

      // The same unverified Bilt venue on All Programs must not show unverified badges or proxy scoring
      const allProgramCards = Array.from(container.querySelectorAll('main article')).filter(
        (card) => (card.textContent ?? '').includes(unverifiedVenue.name)
      );
      assert.ok(allProgramCards.length > 0, 'Venue still appears when searched on All Programs');
      for (const card of allProgramCards) {
        const text = card.textContent ?? '';
        assert.doesNotMatch(
          text,
          /· Unverified/,
          'Unverified Bilt footer badge does not leak onto All Programs'
        );
        assert.doesNotMatch(
          text,
          /Unverified Bilt proxy/,
          'Unverified Bilt scoring warning does not leak onto All Programs'
        );
      }

      // Clearing search on All Programs leaves no phantom Reset button
      await setInputValue(searchInput, '');
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'No phantom Reset button appears on All Programs'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      window.localStorage.clear();
      window.sessionStorage.clear();
    }
  });
});
