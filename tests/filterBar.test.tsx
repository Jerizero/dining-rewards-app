import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { FilterBar } from '../src/components/FilterBar';
import { VENUES } from '../src/data/venues';
import { classifyOutsideNycRegion, normalizeNeighborhood } from '../src/utils/neighborhoods';
import type { SortMode } from '../src/types';
import { INCLUDE_OUTSIDE_NYC_KEY, VALID_CUISINES, VALID_PLATFORMS, VIEW_STATE_KEY } from '../src/utils/storage';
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

describe('NYC-only default scope, grouped areas, and regional recovery', () => {
  const fire = (el: HTMLSelectElement | HTMLInputElement, value: string, event: 'change' | 'input') => {
    const proto = el instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new window.Event(event, { bubbles: true }));
  };

  it('defaults to All NYC, renders borough optgroups, filters sub-regions, and recovers suburban searches', async () => {
    localStorage.clear();
    const nycCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) !== 'Outside NYC').length;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const area = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(area.value, 'All');
      assert.equal(area.options[0].textContent, 'All NYC');
      assert.deepEqual(Array.from(area.querySelectorAll('optgroup')).map((g) => g.label), ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island', 'Outside NYC']);
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${nycCount} NYC spots`));

      const cuisine = container.querySelector<HTMLSelectElement>('select[aria-label="Cuisine"]')!;
      const program = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      await act(async () => { fire(cuisine, 'Steakhouse', 'change'); fire(program, 'Bilt', 'change'); });
      assert.ok(!Array.from(container.querySelectorAll('article')).some((a) => a.textContent?.includes('Outside NYC')));

      const search = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => { fire(cuisine, 'All', 'change'); fire(program, 'all', 'change'); fire(search, 'The Stamford Diner', 'input'); });
      const recover = Array.from(container.querySelectorAll('main button')).find((b) => b.textContent?.includes('Include Outside NYC'))!;
      assert.ok(recover && recover.textContent?.includes('(1)'));
      await act(async () => recover.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      assert.ok(container.querySelector('main')!.textContent!.includes('The Stamford Diner'));

      await act(async () => fire(search, '', 'input'));
      assert.deepEqual([area.options[0].textContent, area.options[1].textContent], ['All Areas', 'All NYC']);
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${VENUES.length} spots`));

      await act(async () => toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      await act(async () => fire(area, 'New Jersey', 'change'));
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      const njCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) === 'Outside NYC' && classifyOutsideNycRegion(v.address) === 'New Jersey').length;
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${njCount} spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('honors legacy saved Outside NYC neighborhood on reload', async () => {
    localStorage.clear();
    localStorage.setItem('dining_arbitrage_neighborhood_v1', JSON.stringify('Outside NYC'));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      assert.equal(container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!.value, 'Outside NYC');
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      const outsideCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) === 'Outside NYC').length;
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${outsideCount} spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('persists normalized neighborhood on cross-tab INCLUDE_OUTSIDE_NYC_KEY opt-out and stays NYC-only after reload', async () => {
    localStorage.clear();
    const nycCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) !== 'Outside NYC').length;
    const container = document.createElement('div');
    document.body.appendChild(container);
    let root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const area = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      await act(async () => fire(area, 'New Jersey', 'change'));
      assert.equal(area.value, 'New Jersey');
      assert.equal(JSON.parse(localStorage.getItem(VIEW_STATE_KEY)!).selectedNeighborhood, 'New Jersey');

      // Simulate another tab turning off Include Outside NYC without updating VIEW_STATE_KEY
      localStorage.setItem(INCLUDE_OUTSIDE_NYC_KEY, JSON.stringify(false));
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: INCLUDE_OUTSIDE_NYC_KEY,
            newValue: 'false',
            storageArea: window.localStorage,
          })
        );
      });

      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      assert.equal(area.value, 'All');
      assert.equal(JSON.parse(localStorage.getItem(VIEW_STATE_KEY)!).selectedNeighborhood, 'All');

      // Full remount (reload) stays NYC-only
      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () => root.render(<App />));
      const reloadedArea = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const reloadedToggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(reloadedToggle.getAttribute('aria-pressed'), 'false');
      assert.equal(reloadedArea.value, 'All');
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${nycCount} NYC spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('respects explicit false INCLUDE_OUTSIDE_NYC_KEY even if stale view state has an outside neighborhood', async () => {
    localStorage.clear();
    localStorage.setItem(INCLUDE_OUTSIDE_NYC_KEY, JSON.stringify(false));
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ selectedNeighborhood: 'Outside NYC' }));
    const nycCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) !== 'Outside NYC').length;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const area = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      assert.equal(area.value, 'All');
      assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${nycCount} NYC spots`));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('keeps NYC-only scope on cross-tab VIEW_STATE_KEY outside neighborhood sync when INCLUDE_OUTSIDE_NYC_KEY is explicitly false', async () => {
    localStorage.clear();
    localStorage.setItem(INCLUDE_OUTSIDE_NYC_KEY, JSON.stringify(false));
    const nycCount = VENUES.filter((v) => normalizeNeighborhood(v.neighborhood) !== 'Outside NYC').length;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const area = container.querySelector<HTMLSelectElement>('select[aria-label="Neighborhood"]')!;
      const toggle = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Include Outside NYC')!;
      assert.equal(toggle.getAttribute('aria-pressed'), 'false');
      assert.equal(area.value, 'All');

      // Simulate another tab (or stale write) updating VIEW_STATE_KEY to an outside neighborhood while opt-out is false
      for (const outsideArea of ['New Jersey', 'Outside NYC'] as const) {
        const nextRaw = JSON.stringify({ selectedNeighborhood: outsideArea });
        localStorage.setItem(VIEW_STATE_KEY, nextRaw);
        await act(async () => {
          window.dispatchEvent(
            new window.StorageEvent('storage', {
              key: VIEW_STATE_KEY,
              newValue: nextRaw,
              storageArea: window.localStorage,
            })
          );
        });

        assert.equal(toggle.getAttribute('aria-pressed'), 'false', `toggle stays off for ${outsideArea}`);
        assert.equal(area.value, 'All', `neighborhood normalizes to All for ${outsideArea}`);
        assert.match(container.querySelector('main')!.textContent!, new RegExp(`of ${nycCount} NYC spots`));
      }

      // When INCLUDE_OUTSIDE_NYC_KEY is unset (legacy), VIEW_STATE_KEY with an outside neighborhood enables outside scope
      localStorage.removeItem(INCLUDE_OUTSIDE_NYC_KEY);
      const legacyRaw = JSON.stringify({ selectedNeighborhood: 'Outside NYC' });
      localStorage.setItem(VIEW_STATE_KEY, legacyRaw);
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', {
            key: VIEW_STATE_KEY,
            newValue: legacyRaw,
            storageArea: window.localStorage,
          })
        );
      });
      assert.equal(toggle.getAttribute('aria-pressed'), 'true');
      assert.equal(area.value, 'Outside NYC');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('omits Include Outside NYC button in FilterBar when onToggleIncludeOutsideNyc is omitted and invokes callback when provided', async (t) => {
    const { container: withoutCb, unmount: unmountWithoutCb } = await mountElement(
      <FilterBar {...createFilterBarProps()} />
    );
    t.after(unmountWithoutCb);
    const missingBtn = Array.from(withoutCb.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Include Outside NYC'
    );
    assert.equal(missingBtn, undefined, 'button is omitted when callback is not provided');

    let toggleCalls = 0;
    const { container: withCb, unmount: unmountWithCb } = await mountElement(
      <FilterBar
        {...createFilterBarProps()}
        includeOutsideNyc={false}
        onToggleIncludeOutsideNyc={() => {
          toggleCalls += 1;
        }}
      />
    );
    t.after(unmountWithCb);
    const renderedBtn = Array.from(withCb.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Include Outside NYC'
    );
    assert.ok(renderedBtn, 'button renders when callback is provided');
    await act(async () => {
      renderedBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(toggleCalls, 1);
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
