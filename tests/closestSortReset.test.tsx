import './domSetup';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { App } from '../src/App';
import { LOCATION_OFF_NOTICE, resolveEffectiveSortMode } from '../src/utils/location';

type GeoSuccess = (pos: { coords: { latitude: number; longitude: number } }) => void;
type GeoError = (e: { code: number; PERMISSION_DENIED: number }) => void;

function installLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  });
}

function installGeolocation(
  impl: (ok: GeoSuccess, err: GeoError) => void
) {
  let calls = 0;
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(ok: GeoSuccess, err: GeoError) {
        calls += 1;
        impl(ok, err);
      },
    },
  });
  return () => calls;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function parseDistanceMiles(text: string): number {
  if (text.trim() === 'Steps away') return 0;
  const match = text.match(/([\d.]+)\s*mi/);
  assert.ok(match, `expected formatted distance badge, got: "${text}"`);
  return parseFloat(match[1]);
}

function getSortButton(container: HTMLElement): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>(
    'button[aria-label*="Switch to Closest"], button[aria-label*="Switch to Top %"], button[aria-label="Locating to sort by closest"]'
  );
  assert.ok(btn, 'sort toggle button should exist');
  return btn;
}

function getNearMeButton(container: HTMLElement): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('header button')) as HTMLButtonElement[];
  const btn = buttons.find((b) => b.textContent?.includes('Near Me') || b.getAttribute('aria-busy') === 'true');
  assert.ok(btn, 'Near Me button should exist');
  return btn;
}

function getStatusBannerText(container: HTMLElement): string {
  const main = container.querySelector('main');
  const statusSpan = main?.querySelector('span[aria-live="polite"]');
  assert.ok(statusSpan, 'status banner should exist');
  return statusSpan.textContent ?? '';
}

function getFilterBarResetButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
}

async function mountApp(): Promise<{ container: HTMLDivElement; root: Root; unmount: () => Promise<void> }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  return {
    container,
    root,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('resolveEffectiveSortMode', () => {
  it('only allows closest when userLocation is present', () => {
    assert.equal(resolveEffectiveSortMode('closest', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('top-reward', null), 'top-reward');
    assert.equal(resolveEffectiveSortMode('top-reward', { lat: 40.73, lng: -74.0 }), 'top-reward');
    assert.equal(resolveEffectiveSortMode('closest', { lat: 40.73, lng: -74.0 }), 'closest');
  });
});

describe('Closest toggle geolocation & unified reset', () => {
  beforeEach(() => {
    installLocalStorage();
  });

  it('requests geolocation on Closest toggle, locks duplicate clicks while pending, and keeps top-reward order until resolved', async () => {
    let pendingResolve: GeoSuccess | null = null;
    const getCalls = installGeolocation((ok) => {
      pendingResolve = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      const initialCardNames = Array.from(container.querySelectorAll('article a.font-display')).map((a) => a.textContent);
      assert.ok(initialCardNames.length > 0, 'renders initial venue cards');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);

      const sortBtn = getSortButton(container);
      assert.equal(sortBtn.textContent?.trim(), 'Top %');

      await act(async () => {
        sortBtn.click();
      });

      assert.equal(getCalls(), 1, 'invokes getCurrentPosition once');
      assert.equal(sortBtn.disabled, true, 'sort toggle disabled while loading');
      assert.equal(sortBtn.getAttribute('aria-busy'), 'true', 'sort toggle sets aria-busy');
      const nearMeBtn = getNearMeButton(container);
      assert.equal(nearMeBtn.disabled, true, 'Near Me disabled while loading');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'true', 'Near Me sets aria-busy');

      // Duplicate clicks while pending do not fire overlapping geolocation requests
      await act(async () => {
        sortBtn.click();
        nearMeBtn.click();
      });
      assert.equal(getCalls(), 1, 'no overlapping geolocation calls while loading');

      // Feed remains in top-reward order and status never falsely claims proximity
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.doesNotMatch(getStatusBannerText(container), /sorted by proximity/);
      const pendingCardNames = Array.from(container.querySelectorAll('article a.font-display')).map((a) => a.textContent);
      assert.deepEqual(pendingCardNames, initialCardNames, 'order stays top-reward while pending');

      // Resolve with West Village coordinates
      assert.ok(pendingResolve, 'geolocation callback captured');
      await act(async () => {
        pendingResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });

      assert.equal(getSortButton(container).disabled, false);
      assert.equal(getSortButton(container).getAttribute('aria-busy'), 'false');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);

      // Every rendered VenueCard has a distance badge and distances increase monotonically
      const cards = Array.from(container.querySelectorAll('article'));
      assert.equal(cards.length, 40, 'renders first 40 cards');
      const distances = cards.map((card) => {
        const badge = Array.from(card.querySelectorAll('span.font-mono')).find((el) =>
          /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
        );
        assert.ok(badge, 'every visible VenueCard should display a formatted distance badge');
        return parseDistanceMiles(badge.textContent ?? '');
      });
      for (let i = 1; i < distances.length; i++) {
        assert.ok(
          distances[i] >= distances[i - 1],
          `distances must be monotonic: card ${i - 1} (${distances[i - 1]}) <= card ${i} (${distances[i]})`
        );
      }
    } finally {
      await unmount();
    }
  });

  it('keeps top-reward order and shows amber notice with working Try again when geolocation is denied', async () => {
    let shouldGrant = false;
    const getCalls = installGeolocation((ok, err) => {
      if (shouldGrant) {
        ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      } else {
        err({ code: 1, PERMISSION_DENIED: 1 });
      }
    });

    const { container, unmount } = await mountApp();
    try {
      await act(async () => {
        getSortButton(container).click();
      });

      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.doesNotMatch(getStatusBannerText(container), /sorted by proximity/);

      const notice = container.querySelector('main div[role="status"]');
      assert.ok(notice, 'amber locationNotice renders');
      assert.ok(notice.textContent?.includes(LOCATION_OFF_NOTICE));

      const tryAgainBtn = Array.from(notice.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try again')
      );
      assert.ok(tryAgainBtn, 'Try again button renders in notice');

      // Grant on retry
      shouldGrant = true;
      await act(async () => {
        tryAgainBtn.click();
      });

      assert.equal(getCalls(), 2);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'locationNotice cleared after grant');
    } finally {
      await unmount();
    }
  });

  it('unifies FilterBar Reset and empty-state Reset All Filters while preserving granted userLocation', async () => {
    const getCalls = installGeolocation((ok) => {
      ok({ coords: { latitude: 40.7336, longitude: -74.0027 } });
    });

    const { container, unmount } = await mountApp();
    try {
      assert.equal(getFilterBarResetButton(container), null, 'Reset hidden when no filters or proximity sort active');

      // Switch to Closest with no other filters active
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');

      // Reset button should appear in FilterBar purely because sortMode !== 'top-reward'
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset appears when sorted by Closest');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(getFilterBarResetButton(container), null, 'Reset hides after restoring defaults');

      // Toggling Closest again reuses preserved userLocation with no second browser prompt
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1, 'preserved userLocation avoids second geolocation prompt');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');

      // Apply filters to reach empty state, then use empty-state Reset All Filters
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      const [areasTrigger, cuisinesTrigger] = Array.from(
        container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      );
      const programSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;

      await act(async () => {
        areasTrigger.click();
      });
      const sohoCheckbox = Array.from(container.querySelectorAll('[role="dialog"] label'))
        .find((l) => l.textContent?.includes('SoHo'))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(sohoCheckbox, 'SoHo option renders in Areas popover');
      await act(async () => {
        sohoCheckbox.click();
      });
      await act(async () => {
        cuisinesTrigger.click();
      });
      const italianCheckbox = Array.from(container.querySelectorAll('[role="dialog"] label'))
        .find((l) => l.textContent?.includes('Italian'))
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(italianCheckbox, 'Italian option renders in Cuisines popover');
      await act(async () => {
        italianCheckbox.click();
      });

      await act(async () => {
        setSelectValue(programSelect, 'inKind');
        setInputValue(searchInput, 'zzzz-no-venue-matches-this-query');
      });

      const emptyResetBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('Reset All Filters')
      );
      assert.ok(emptyResetBtn, 'empty state Reset All Filters renders');

      await act(async () => {
        emptyResetBtn.click();
      });

      assert.equal(searchInput.value, '');
      assert.equal(cuisinesTrigger.textContent?.trim(), 'All Cuisines');
      assert.equal(areasTrigger.textContent?.trim(), 'All Areas');
      assert.equal(programSelect.value, 'all');
      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(getFilterBarResetButton(container), null);
    } finally {
      await unmount();
    }
  });

  it('clears stale locationNotice when clicking FilterBar Reset', async () => {
    installGeolocation((_ok, err) => {
      err({ code: 1, PERMISSION_DENIED: 1 });
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });
      await act(async () => {
        getSortButton(container).click();
      });

      assert.ok(container.querySelector('main div[role="status"]'), 'locationNotice visible after denial');
      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible when search is active');

      await act(async () => {
        resetBtn.click();
      });

      assert.equal(searchInput.value, '');
      assert.equal(container.querySelector('main div[role="status"]'), null, 'locationNotice cleared by FilterBar Reset');
    } finally {
      await unmount();
    }
  });

  it('does not switch to Closest if Reset is clicked while geolocation is pending, but still caches granted coordinates', async () => {
    let pendingResolve: GeoSuccess | null = null;
    const getCalls = installGeolocation((ok) => {
      pendingResolve = ok;
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });

      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.ok(pendingResolve, 'geolocation request is pending');

      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible while search is active');
      await act(async () => {
        resetBtn.click();
      });

      assert.equal(searchInput.value, '');

      // Grant after Reset was clicked
      await act(async () => {
        pendingResolve!({ coords: { latitude: 40.7336, longitude: -74.0027 } });
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %', 'stays in Top % after Reset');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'no location notice shown');

      // Toggling Closest later reuses the cached coordinates without re-prompting
      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1, 'cached userLocation avoids a second geolocation prompt');
      assert.equal(getSortButton(container).textContent?.trim(), 'Closest');
      assert.match(getStatusBannerText(container), /sorted by proximity/);
    } finally {
      await unmount();
    }
  });

  it('does not show stale locationNotice if Reset is clicked while geolocation is pending and then denied', async () => {
    let pendingReject: GeoError | null = null;
    const getCalls = installGeolocation((_ok, err) => {
      pendingReject = err;
    });

    const { container, unmount } = await mountApp();
    try {
      const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
      await act(async () => {
        setInputValue(searchInput, 'sushi');
      });

      await act(async () => {
        getSortButton(container).click();
      });
      assert.equal(getCalls(), 1);
      assert.ok(pendingReject, 'geolocation request is pending');

      const resetBtn = getFilterBarResetButton(container);
      assert.ok(resetBtn, 'FilterBar Reset visible while search is active');
      await act(async () => {
        resetBtn.click();
      });

      // Deny after Reset was clicked
      await act(async () => {
        pendingReject!({ code: 1, PERMISSION_DENIED: 1 });
      });

      assert.equal(getSortButton(container).textContent?.trim(), 'Top %');
      assert.match(getStatusBannerText(container), /sorted by highest reward/);
      assert.equal(container.querySelector('main div[role="status"]'), null, 'suppressed stale locationNotice after Reset');
    } finally {
      await unmount();
    }
  });
});
