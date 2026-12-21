import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { DesktopStackWorkbench } from '../src/components/DesktopStackWorkbench';
import { FilterBar } from '../src/components/FilterBar';
import { useDesktopWorkbenchKeys } from '../src/hooks/useDesktopWorkbenchKeys';
import { groupPrepaymentChecklist } from '../src/utils/prepaymentChecklist';
import { venueNextActions, visibleActions } from '../src/utils/nextActions';
import type { CardProfile, Venue } from '../src/types';

const sampleCards: CardProfile[] = [
  { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
];

const multiProgramVenue: Venue = {
  id: 'wb-swagat',
  name: 'Swagat',
  neighborhood: 'Upper West Side',
  address: '411 Amsterdam Ave, New York, NY 10024',
  lat: 40.7834,
  lng: -73.9776,
  cuisine: 'Indian',
  priceRange: '$$',
  description: 'Classic Upper West Side Indian dining.',
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
  inKind: { available: true, bonusPercentage: 20 },
  seated: { available: true, rewardPercentage: 30, bookingRequired: true },
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  blackbird: { available: true, flyEarn: 50 },
  bookingUrl: 'https://resy.com/cities/ny/swagat',
};

const singleProgramVenue: Venue = {
  id: 'wb-single',
  name: 'Solo Bistro',
  neighborhood: 'West Village',
  address: '10 Grove St, New York, NY 10014',
  lat: 40.733,
  lng: -74.003,
  cuisine: 'French',
  priceRange: '$$$',
  description: 'Neighborhood bistro.',
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 22 }],
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
};

const exactTieVenue: Venue = {
  id: 'wb-tie',
  name: 'Tie Kitchen',
  neighborhood: 'SoHo',
  address: '50 Mercer St, New York, NY 10013',
  lat: 40.722,
  lng: -73.998,
  cuisine: 'American',
  priceRange: '$$$',
  description: 'Tied stacks test venue.',
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 22 }],
  inKind: { available: true, bonusPercentage: 14 },
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
};

async function withMounted(
  el: React.ReactElement,
  check: (container: HTMLDivElement) => Promise<void> | void
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(el));
  try {
    await check(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
}

function mockMatchMedia(matchesDesktop: boolean) {
  const original = window.matchMedia;
  const mq = {
    matches: matchesDesktop,
    media: '(min-width: 1024px)',
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => mq,
  });
  return () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: original,
    });
  };
}

describe('groupPrepaymentChecklist', () => {
  it('groups actions into chronological stages and preserves conflict metadata', () => {
    const actions = venueNextActions(
      multiProgramVenue,
      'https://maps.google.com/?q=Swagat',
      sampleCards,
      false,
      { asOf: '2026-12-06', now: new Date('2026-12-11T12:00:00Z') }
    );
    const stages = groupPrepaymentChecklist(actions);
    assert.deepEqual(
      stages.map((s) => s.id),
      ['before-arriving', 'on-arrival', 'when-paying']
    );
    assert.deepEqual(
      stages[0].actions.map((a) => a.program),
      ['Seated', 'Go', 'Book']
    );
    assert.deepEqual(
      stages[1].actions.map((a) => a.program),
      ['Blackbird']
    );
    assert.deepEqual(
      stages[2].actions.map((a) => a.program),
      ['inKind', 'Bilt']
    );
    const inKindAction = stages[2].actions.find((a) => a.program === 'inKind');
    assert.ok(inKindAction?.conflictNote, 'preserves conflictNote on inKind action');
    assert.equal(inKindAction?.exclusivityGroup, 'in-app-exclusive');
  });

  it('omits empty stages and keeps only venue utility links when freshness is hidden', () => {
    const actions = venueNextActions(
      multiProgramVenue,
      'https://maps.google.com/?q=Swagat',
      sampleCards,
      false,
      { asOf: '2026-10-01', now: new Date('2026-12-11T12:00:00Z') }
    );
    const stages = groupPrepaymentChecklist(visibleActions(actions, 'hidden'));
    assert.deepEqual(
      stages.map((s) => s.id),
      ['before-arriving']
    );
    assert.deepEqual(
      stages[0].actions.map((a) => a.program),
      ['Go', 'Book']
    );
  });
});

describe('DesktopStackWorkbench', () => {
  it('renders #1 vs #2 runner-up, warnings, conflicts, and chronological stages for multi-program venues', async () => {
    await withMounted(
      <DesktopStackWorkbench
        venue={multiProgramVenue}
        userCards={sampleCards}
        isRentDay
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const aside = container.querySelector('aside[aria-label="Pre-payment stack inspector"]');
        assert.ok(aside, 'renders complementary inspector aside');
        assert.match(aside.className, /--sticky-chrome-offset/, 'uses --sticky-chrome-offset for sticky positioning');

        const rank1 = container.querySelector('[data-stack-rank="1"]');
        const rank2 = container.querySelector('[data-stack-rank="2"]');
        assert.ok(rank1, 'renders #1 winning stack');
        assert.ok(rank2, 'renders #2 runner-up stack');

        const text = container.textContent ?? '';
        assert.match(text, /#1 Best/);
        assert.match(text, /#2 Runner-up/);
        assert.match(text, /Conflict Warning:/);
        assert.match(text, /Cap & Crossover:/);
        assert.match(text, /Before arriving/);
        assert.match(text, /On arrival/);
        assert.match(text, /When paying/);
      }
    );
  });

  it('renders single-program venue cleanly without an empty runner-up box', async () => {
    await withMounted(
      <DesktopStackWorkbench
        venue={singleProgramVenue}
        userCards={sampleCards}
        isRentDay={false}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        assert.ok(container.querySelector('[data-stack-rank="1"]'), 'renders #1 stack');
        assert.equal(container.querySelector('[data-stack-rank="2"]'), null, 'does not render empty runner-up box');
        assert.doesNotMatch(container.textContent ?? '', /#2 Runner-up/);
      }
    );
  });

  it('highlights exact ties between #1 and #2 stacks', async () => {
    await withMounted(
      <DesktopStackWorkbench
        venue={exactTieVenue}
        userCards={sampleCards}
        isRentDay={false}
        rankedStacks={[
          {
            primaryPlatform: 'inKind',
            headline: 'inKind 20%',
            directive: 'Pay in-app with inKind credit',
            effectiveValue: '20% back',
            rawPercentValue: 20,
            recommendedCard: 'American Express Gold',
            details: [],
            warnings: [],
            conflicts: [],
          },
          {
            primaryPlatform: 'Seated',
            headline: 'Seated 20%',
            directive: 'Activate in Seated and pay with linked card',
            effectiveValue: '20% back',
            rawPercentValue: 20,
            recommendedCard: 'American Express Gold',
            details: [],
            warnings: [],
            conflicts: [],
          },
        ]}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        assert.match(container.textContent ?? '', /Exact tie/);
      }
    );
  });

  it('withholds reward percentages and program actions when freshness is hidden while keeping venue links', async () => {
    await withMounted(
      <DesktopStackWorkbench
        venue={multiProgramVenue}
        userCards={sampleCards}
        isRentDay
        asOf="2026-10-01"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /%/, 'stale workbench must not show reward percentages');
        assert.match(text, /Re-verify before relying/i);
        assert.match(text, /Get directions/i);
        assert.match(text, /Grab a table/i);
        assert.equal(container.querySelector('[data-stack-rank="1"]'), null);
      }
    );
  });

  it('renders a clear empty state when venue is null', async () => {
    await withMounted(
      <DesktopStackWorkbench venue={null} userCards={sampleCards} isRentDay={false} />,
      (container) => {
        assert.match(container.textContent ?? '', /No spot selected/);
      }
    );
  });
});

describe('useDesktopWorkbenchKeys and FilterBar searchInputRef', () => {
  it('handles /, ArrowDown, ArrowUp, Esc and ignores editable targets and open modals', async () => {
    const scrolled: string[] = [];

    function Harness({ modalOpen = false }: { modalOpen?: boolean }) {
      const searchRef = useRef<HTMLInputElement>(null);
      const [query, setQuery] = useState('');
      const [selected, setSelected] = useState<string>('v1');
      useDesktopWorkbenchKeys({
        enabled: true,
        isModalOpen: modalOpen,
        venueIds: ['v1', 'v2', 'v3'],
        selectedVenueId: selected,
        onSelectVenue: setSelected,
        searchInputRef: searchRef,
        searchQuery: query,
        onClearSearch: () => setQuery(''),
        onScrollToVenue: (id) => scrolled.push(id),
      });
      return (
        <div>
          <FilterBar
            searchQuery={query}
            onSearchChange={setQuery}
            selectedCuisine="All"
            onCuisineChange={() => {}}
            selectedNeighborhood="All"
            onNeighborhoodChange={() => {}}
            openNowOnly={false}
            onToggleOpenNow={() => {}}
            platformFilter="all"
            onPlatformFilterChange={() => {}}
            sortMode="top-reward"
            onSortModeChange={() => {}}
            searchInputRef={searchRef}
          />
          <div data-selected={selected} data-query={query} />
          <textarea aria-label="Notes" />
        </div>
      );
    }

    await withMounted(<Harness />, async (container) => {
      const searchInput = container.querySelector('input[type="text"]') as HTMLInputElement;
      const stateEl = container.querySelector('[data-selected]')!;
      const textarea = container.querySelector('textarea') as HTMLTextAreaElement;

      // ArrowDown steps v1 -> v2 and scrolls
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert.equal(stateEl.getAttribute('data-selected'), 'v2');
      assert.deepEqual(scrolled, ['v2']);

      // ArrowUp steps v2 -> v1
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      });
      assert.equal(stateEl.getAttribute('data-selected'), 'v1');

      // '/' focuses search input
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
      });
      assert.equal(document.activeElement, searchInput);

      // Typing into search then pressing Escape clears search text
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
        setter.call(searchInput, 'ramen');
        searchInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      assert.equal(stateEl.getAttribute('data-query'), 'ramen');

      await act(async () => {
        searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(stateEl.getAttribute('data-query'), '');

      // Second Escape blurs empty search box
      await act(async () => {
        searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.notEqual(document.activeElement, searchInput);

      // Focus inside textarea ignores '/' and ArrowDown
      textarea.focus();
      await act(async () => {
        textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
        textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert.equal(document.activeElement, textarea);
      assert.equal(stateEl.getAttribute('data-selected'), 'v1');
    });

    // Open modal ignores all shortcuts
    await withMounted(<Harness modalOpen />, async (container) => {
      const searchInput = container.querySelector('input[type="text"]') as HTMLInputElement;
      const stateEl = container.querySelector('[data-selected]')!;
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      assert.notEqual(document.activeElement, searchInput);
      assert.equal(stateEl.getAttribute('data-selected'), 'v1');
    });
  });
});

describe('App desktop split-pane vs mobile modal behavior', () => {
  it('renders split-pane workbench on desktop (>=1024px) and updates inspector without opening modal', async () => {
    window.localStorage.clear();
    const restore = mockMatchMedia(true);
    try {
      await withMounted(<App />, async (container) => {
        const main = container.querySelector('main#main-content')!;
        assert.ok(main.className.includes('lg:max-w-7xl'), 'main expands to lg:max-w-7xl');
        assert.ok(main.className.includes('max-w-2xl'), 'main preserves max-w-2xl below lg');

        const cards = Array.from(container.querySelectorAll<HTMLElement>('article[data-venue-card]'));
        assert.ok(cards.length >= 2, 'renders venue cards');
        assert.equal(cards[0].getAttribute('aria-current'), 'true', 'auto-selects first visible venue');

        const inspector = container.querySelector('aside[aria-label="Pre-payment stack inspector"]')!;
        assert.ok(inspector, 'renders desktop stack inspector');
        const firstCardName = cards[0].querySelector('h2')?.textContent?.trim() ?? '';
        assert.equal(inspector.querySelector('h2')?.textContent?.trim(), firstCardName);

        // Clicking second card updates inspector without opening VenueDetailModal
        await act(async () => {
          cards[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        assert.equal(cards[1].getAttribute('aria-current'), 'true');
        const secondCardName = cards[1].querySelector('h2')?.textContent?.trim() ?? '';
        assert.equal(inspector.querySelector('h2')?.textContent?.trim(), secondCardName);
        assert.equal(container.querySelector('[role="dialog"][aria-modal="true"]'), null, 'does not open modal on desktop');
      });
    } finally {
      restore();
    }
  });

  it('preserves mobile (<1024px) behavior where All programs opens VenueDetailModal', async () => {
    window.localStorage.clear();
    const restore = mockMatchMedia(false);
    try {
      await withMounted(<App />, async (container) => {
        const firstCard = container.querySelector<HTMLElement>('article[data-venue-card]')!;
        assert.equal(firstCard.getAttribute('aria-current'), null, 'no desktop aria-current on mobile');

        const expandBtn = firstCard.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
        await act(async () => expandBtn.click());

        const allProgramsBtn = firstCard.querySelector<HTMLButtonElement>('button[aria-label^="All programs for"]')!;
        assert.ok(allProgramsBtn, 'All programs button renders when expanded');
        await act(async () => allProgramsBtn.click());

        const dialog = container.querySelector('[role="dialog"][aria-modal="true"]');
        assert.ok(dialog, 'opens VenueDetailModal on mobile');
      });
    } finally {
      restore();
    }
  });
});
