import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { FilterBar } from '../src/components/FilterBar';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { isVerifiedBilt } from '../src/utils/calculator';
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

describe('App Bilt Dining scope bar and empty-state recovery', () => {
  it('explains verified-only Bilt count beside the list, toggles unverified spots inline, and offers empty-state recovery', async () => {
    window.localStorage.clear();
    const verifiedTotal = VENUES.filter((v) => v.bilt?.available && isVerifiedBilt(v.bilt)).length;
    const unverifiedTotal = VENUES.filter((v) => v.bilt?.available && !isVerifiedBilt(v.bilt)).length;
    assert.ok(verifiedTotal > 0 && unverifiedTotal > 0, 'Catalog contains verified and unverified Bilt spots');

    const { container, unmount } = await mountElement(<App />);
    try {
      // Scope bar is hidden under All Programs
      assert.equal(container.querySelector('[data-bilt-scope-bar]'), null);

      // Select Bilt Dining program filter
      const platformSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]');
      assert.ok(platformSelect, 'Rewards Program select renders');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
        setter?.call(platformSelect, 'Bilt');
        platformSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
      });

      // Scope bar explains verified-only count and renders the single toggle beside the list
      const scopeBar = container.querySelector('[data-bilt-scope-bar]');
      assert.ok(scopeBar, 'Bilt scope bar renders when Bilt Dining filter is active');
      assert.match(
        scopeBar.textContent ?? '',
        new RegExp(`Showing ${verifiedTotal.toLocaleString()} verified Bilt Dining spots`)
      );
      const inlineToggle = scopeBar.querySelector<HTMLButtonElement>('button[aria-pressed]');
      assert.ok(inlineToggle, 'Inline Include unverified Bilt toggle renders in scope bar');
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'false');
      assert.match(
        inlineToggle.textContent ?? '',
        new RegExp(`Include unverified Bilt \\(\\+${unverifiedTotal.toLocaleString()}\\)`)
      );

      // FilterBar does not render a duplicate Include unverified Bilt toggle while Bilt filter is active
      const allUnverifiedButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
        b.textContent?.includes('Include unverified Bilt')
      );
      assert.equal(allUnverifiedButtons.length, 1, 'Only one Include unverified Bilt toggle renders');

      // Clicking the inline toggle expands to verified + unverified spots
      await act(async () => {
        inlineToggle.click();
      });
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'true');
      assert.match(
        scopeBar.textContent ?? '',
        new RegExp(
          `Showing ${verifiedTotal.toLocaleString()} verified \\+ ${unverifiedTotal.toLocaleString()} unverified Bilt Dining spots`
        )
      );
      const statusText = container.querySelector('main [role="status"]')?.textContent ?? '';
      assert.match(statusText, new RegExp(`of ${verifiedTotal + unverifiedTotal} spots`));

      // Toggle back off and search for an unverified-only Bilt venue to trigger empty-state recovery
      await act(async () => {
        inlineToggle.click();
      });
      const unverifiedSample = VENUES.find((v) => v.bilt?.available && !isVerifiedBilt(v.bilt));
      assert.ok(unverifiedSample, 'Found unverified Bilt venue');
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      );
      assert.ok(searchInput, 'Search input renders');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(searchInput, unverifiedSample.name);
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });

      const recoveryActions = container.querySelector('[data-empty-state-actions]');
      assert.ok(recoveryActions, 'Empty-state recovery renders for unverified-only Bilt search');
      assert.match(container.textContent ?? '', /on verified Bilt Dining/);
      const recoverUnverifiedBtn = Array.from(recoveryActions.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Include unverified Bilt')
      );
      assert.ok(recoverUnverifiedBtn, 'Empty-state recovery offers Include unverified Bilt action');

      await act(async () => {
        recoverUnverifiedBtn.click();
      });
      assert.equal(container.querySelector('[data-empty-state-actions]'), null);
      assert.equal(inlineToggle.getAttribute('aria-pressed'), 'true');
      assert.match(container.textContent ?? '', new RegExp(unverifiedSample.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    } finally {
      window.localStorage.clear();
      await unmount();
    }
  });
});
