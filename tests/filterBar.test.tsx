import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { FilterBar } from '../src/components/FilterBar';
import type { SortMode } from '../src/types';
import { VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';
import { mountElement } from './testDom';
import { createFilterBarProps } from './testFixtures';

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

describe('FilterBar sort, rating, and price controls', () => {
  it('renders a native Sort order select with all five sort options and reflects sortMode', async (t) => {
    const { container, rerender, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );
    t.after(unmount);

    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]');
    assert.ok(sortSelect, 'sort select renders with Sort order aria-label');
    assert.equal(sortSelect.value, 'top-reward');

    const options = Array.from(sortSelect.options).map((o) => ({ value: o.value, label: o.textContent?.trim() }));
    assert.deepEqual(options, [
      { value: 'top-reward', label: 'Top %' },
      { value: 'closest', label: 'Closest' },
      { value: 'rating-desc', label: 'Rating' },
      { value: 'price-asc', label: 'Price: Low-High' },
      { value: 'name', label: 'Name' },
    ]);

    await rerender(<FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />);
    assert.equal(sortSelect.value, 'closest');

    await rerender(<FilterBar {...createFilterBarProps({ sortMode: 'rating-desc' })} />);
    assert.equal(sortSelect.value, 'rating-desc');

    await rerender(<FilterBar {...createFilterBarProps({ sortMode: 'price-asc' })} />);
    assert.equal(sortSelect.value, 'price-asc');

    await rerender(<FilterBar {...createFilterBarProps({ sortMode: 'name' })} />);
    assert.equal(sortSelect.value, 'name');
  });

  it('calls onSortModeChange when selecting new sort modes', async (t) => {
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

    const sortSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Sort order"]')!;
    assert.ok(sortSelect, 'sort select renders');
    assert.equal(sortSelect.value, 'top-reward');

    await act(async () => {
      setSelectValue(sortSelect, 'rating-desc');
    });
    assert.deepEqual(received, ['rating-desc']);
    assert.equal(sortSelect.value, 'rating-desc');

    await act(async () => {
      setSelectValue(sortSelect, 'closest');
    });
    assert.deepEqual(received, ['rating-desc', 'closest']);
    assert.equal(sortSelect.value, 'closest');

    await act(async () => {
      setSelectValue(sortSelect, 'top-reward');
    });
    assert.deepEqual(received, ['rating-desc', 'closest', 'top-reward']);
    assert.equal(sortSelect.value, 'top-reward');
  });

  it('renders Minimum rating select and inline price tier toggle buttons with aria-pressed', async (t) => {
    const toggled: string[] = [];
    const ratings: Array<number | null> = [];
    const { container, unmount } = await mountElement(
      <FilterBar
        {...createFilterBarProps({ sortMode: 'top-reward' })}
        selectedPrices={['$', '$$']}
        onTogglePrice={(p) => toggled.push(p)}
        minRating={4}
        onMinRatingChange={(r) => ratings.push(r)}
      />
    );
    t.after(unmount);

    const ratingSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Minimum rating"]');
    assert.ok(ratingSelect, 'Minimum rating select renders');
    assert.equal(ratingSelect.value, '4');
    assert.deepEqual(
      Array.from(ratingSelect.options).map((o) => o.value),
      ['', '4', '4.5']
    );

    await act(async () => {
      setSelectValue(ratingSelect, '4.5');
    });
    assert.deepEqual(ratings, [4.5]);

    const priceGroup = container.querySelector('[role="group"][aria-label="Price tier"]');
    assert.ok(priceGroup, 'price tier group renders');
    const priceButtons = Array.from(priceGroup.querySelectorAll('button'));
    assert.deepEqual(
      priceButtons.map((b) => ({ text: b.textContent?.trim(), pressed: b.getAttribute('aria-pressed') })),
      [
        { text: '$', pressed: 'true' },
        { text: '$$', pressed: 'true' },
        { text: '$$$', pressed: 'false' },
        { text: '$$$$', pressed: 'false' },
      ]
    );

    await act(async () => {
      priceButtons[2].click();
    });
    assert.deepEqual(toggled, ['$$$']);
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
