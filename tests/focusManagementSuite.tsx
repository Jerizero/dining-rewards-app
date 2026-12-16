import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { Header } from '../src/components/Header';
import { VENUES } from '../src/data/venues';

type GeoCallback = {
  ok: (pos: { coords: { latitude: number; longitude: number } }) => void;
  err: (e: { code: number; PERMISSION_DENIED: number }) => void;
};

function setMockGeolocation(mockGeo: unknown) {
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  Object.defineProperty(navigator, 'geolocation', {
    value: mockGeo,
    configurable: true,
    writable: true,
  });
  return () => {
    if (originalDescriptor) {
      Object.defineProperty(navigator, 'geolocation', originalDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>).geolocation;
    }
  };
}

function click(el: Element) {
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
}

function findButton(root: ParentNode, match: string): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes(match)
    ) ?? null
  );
}

describe('Near Me focus retention and live-region status announcements (WCAG 2.2 SC 2.4.3 & 4.1.3)', () => {
  it('keeps Near Me focusable with aria-disabled and blocks clicks in Header while loading', async () => {
    let locateClicks = 0;
    const locateRef = React.createRef<HTMLButtonElement>();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <Header
            userLocation={null}
            locationLoading={true}
            onLocateMe={() => {
              locateClicks += 1;
            }}
            locateButtonRef={locateRef}
            isRentDay={false}
            onToggleRentDay={() => {}}
            hiddenCount={0}
            onOpenHiddenModal={() => {}}
            onOpenWalletModal={() => {}}
            onOpenImprove={() => {}}
          />
        )
      );

      const nearMeBtn = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Locating nearby venues"]'
      );
      assert.ok(nearMeBtn, 'Near Me button renders with loading aria-label');
      assert.equal(locateRef.current, nearMeBtn, 'locateButtonRef attaches to Near Me button');
      assert.equal(nearMeBtn.disabled, false, 'Near Me does not use native disabled while loading');
      assert.equal(nearMeBtn.getAttribute('aria-disabled'), 'true');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'true');
      assert.ok(nearMeBtn.className.includes('aria-disabled:opacity-70'));
      assert.ok(nearMeBtn.className.includes('aria-disabled:cursor-wait'));

      nearMeBtn.focus();
      assert.equal(document.activeElement, nearMeBtn, 'Near Me remains focusable while loading');
      await act(async () => click(nearMeBtn));
      assert.equal(locateClicks, 0, 'clicks are ignored while locationLoading is true');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('retains focus on Near Me during and after loading, blocks duplicate clicks, and announces repeat proximity lookups', async () => {
    localStorage.clear();
    const pending: GeoCallback[] = [];
    const restoreGeo = setMockGeolocation({
      getCurrentPosition(ok: GeoCallback['ok'], err: GeoCallback['err']) {
        pending.push({ ok, err });
      },
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const liveRegion = container.querySelector<HTMLElement>('main [role="status"]');
      assert.ok(liveRegion, 'permanent status live region is mounted on initial render');
      assert.equal(liveRegion.getAttribute('aria-live'), 'polite');
      assert.equal(liveRegion.getAttribute('aria-atomic'), 'true');
      assert.ok(liveRegion.className.includes('sr-only'));
      assert.equal(liveRegion.textContent?.trim(), '');

      const nearMeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Near Me"]')!;
      nearMeBtn.focus();
      assert.equal(document.activeElement, nearMeBtn);

      await act(async () => click(nearMeBtn));
      await act(async () => click(nearMeBtn));

      assert.equal(pending.length, 1, 'duplicate clicks while loading do not issue a second lookup');
      assert.equal(nearMeBtn.disabled, false, 'Near Me stays natively enabled while loading');
      assert.equal(nearMeBtn.getAttribute('aria-disabled'), 'true');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'true');
      assert.equal(document.activeElement, nearMeBtn, 'focus remains on Near Me while loading');
      assert.match(liveRegion.textContent ?? '', /locating/i);

      await act(async () => pending[0].ok({ coords: { latitude: 40.7282, longitude: -74.0006 } }));
      assert.equal(nearMeBtn.getAttribute('aria-disabled'), 'false');
      assert.equal(nearMeBtn.getAttribute('aria-busy'), 'false');
      assert.equal(document.activeElement, nearMeBtn, 'focus stays on Near Me after lookup resolves');
      assert.match(liveRegion.textContent ?? '', /nearest/i);

      // Repeat proximity lookup while sortMode is already "closest"
      await act(async () => click(nearMeBtn));
      assert.equal(pending.length, 2);
      assert.match(liveRegion.textContent ?? '', /locating/i, 'repeat lookup announces loading state');

      // Tab away while second lookup runs: handleLocateMe must not pull focus back
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      searchInput.focus();
      await act(async () => pending[1].ok({ coords: { latitude: 40.7306, longitude: -73.9866 } }));
      assert.equal(document.activeElement, searchInput, 'does not steal focus if user tabbed away');
      assert.match(liveRegion.textContent ?? '', /nearest/i, 'repeat lookup announces completion');
    } finally {
      restoreGeo();
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });

  it('announces location errors once via the permanent live region and moves focus to Near Me when Try again succeeds', async () => {
    localStorage.clear();
    const pending: GeoCallback[] = [];
    const restoreGeo = setMockGeolocation({
      getCurrentPosition(ok: GeoCallback['ok'], err: GeoCallback['err']) {
        pending.push({ ok, err });
      },
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));
      const nearMeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Near Me"]')!;
      await act(async () => click(nearMeBtn));
      await act(async () => pending[0].err({ code: 1, PERMISSION_DENIED: 1 }));

      const notice = container.querySelector<HTMLElement>('main [data-testid="location-notice"]');
      assert.ok(notice, 'location notice banner renders on error');
      assert.equal(notice.getAttribute('role'), null, 'locationNotice does not duplicate role="status"');
      assert.equal(notice.getAttribute('aria-live'), null, 'locationNotice does not duplicate aria-live');

      const statusRegions = container.querySelectorAll('main [role="status"]');
      assert.equal(statusRegions.length, 1, 'only permanent live region has role="status" inside main');
      assert.ok(statusRegions[0].textContent?.includes('Location is off'));

      const tryAgainBtn = findButton(notice, 'Try again');
      assert.ok(tryAgainBtn, 'Try again button renders inside locationNotice');
      tryAgainBtn.focus();
      await act(async () => click(tryAgainBtn));
      await act(async () => pending[1].ok({ coords: { latitude: 40.7282, longitude: -74.0006 } }));

      assert.equal(container.querySelector('main [data-testid="location-notice"]'), null);
      assert.equal(document.activeElement, nearMeBtn, 'focus moves to Near Me when Try again succeeds');
    } finally {
      restoreGeo();
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});

describe('Load 40 More Spots pagination focus transfer (WCAG 2.2 SC 2.4.3)', () => {
  it('moves focus to the first newly revealed venue card heading link on intermediate and final pages without stealing focus on filter reset', async () => {
    localStorage.clear();
    const remainingCount = 95;
    localStorage.setItem(
      'dining_arbitrage_hidden_venues_v1',
      JSON.stringify(VENUES.slice(remainingCount).map((v) => v.id))
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));
      const main = container.querySelector<HTMLElement>('main#main-content')!;
      assert.equal(main.querySelectorAll('article').length, 40);

      // Intermediate page (40 -> 80)
      const firstLoadMoreBtn = findButton(main, 'Load 40 More Spots');
      assert.ok(firstLoadMoreBtn);
      firstLoadMoreBtn.focus();
      await act(async () => click(firstLoadMoreBtn));

      const page2Articles = main.querySelectorAll('article');
      assert.equal(page2Articles.length, 80);
      assert.equal(document.activeElement, page2Articles[40]?.querySelector('h2 a'));

      // Final page (80 -> 95), button unmounts
      const finalLoadMoreBtn = findButton(main, 'Load 40 More Spots');
      assert.ok(finalLoadMoreBtn);
      finalLoadMoreBtn.focus();
      await act(async () => click(finalLoadMoreBtn));

      assert.equal(findButton(main, 'Load 40 More Spots'), null, 'Load More unmounts on final page');
      const finalArticles = main.querySelectorAll('article');
      assert.equal(finalArticles.length, remainingCount);
      assert.equal(document.activeElement, finalArticles[80]?.querySelector('h2 a'));

      // Filter change afterwards does not steal focus
      const searchInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      searchInput.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(searchInput, 'a');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.equal(document.activeElement, searchInput, 'filter change does not steal focus');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
