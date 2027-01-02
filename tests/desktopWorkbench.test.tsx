import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { DesktopStackWorkbench } from '../src/components/DesktopStackWorkbench';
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
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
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
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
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
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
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
  const listeners = new Set<() => void>();
  const mq = {
    matches: matchesDesktop,
    media: '(min-width: 1024px)',
    onchange: null,
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
    addListener: (listener: () => void) => {
      listeners.add(listener);
    },
    removeListener: (listener: () => void) => {
      listeners.delete(listener);
    },
    dispatchEvent: () => false,
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => mq,
  });
  const restore = () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: original,
    });
  };
  const setMatches = (nextMatches: boolean) => {
    mq.matches = nextMatches;
    for (const listener of Array.from(listeners)) {
      listener();
    }
  };
  return Object.assign(restore, { setMatches });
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
        const splitGrid = inspector.parentElement?.parentElement;
        assert.ok(splitGrid && !splitGrid.className.includes('lg:items-start'), 'split-pane grid stretches inspector column so sticky positioning works during scroll');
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

  it('closes VenueDetailModal and hands off selection to desktop workbench when widening from <1024px to >=1024px', async () => {
    window.localStorage.clear();
    const restore = mockMatchMedia(false);
    try {
      await withMounted(<App />, async (container) => {
        const cards = Array.from(container.querySelectorAll<HTMLElement>('article[data-venue-card]'));
        assert.ok(cards.length >= 2, 'renders venue cards');
        const secondCard = cards[1];
        const secondCardName = secondCard.querySelector('h2')?.textContent?.trim() ?? '';

        const expandBtn = secondCard.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
        await act(async () => expandBtn.click());

        const allProgramsBtn = secondCard.querySelector<HTMLButtonElement>('button[aria-label^="All programs for"]')!;
        await act(async () => allProgramsBtn.click());
        assert.ok(
          container.querySelector('[role="dialog"][aria-modal="true"]'),
          'opens VenueDetailModal below 1024px'
        );

        // Widen / rotate to desktop (>=1024px)
        await act(async () => {
          restore.setMatches(true);
        });

        assert.equal(
          container.querySelector('[role="dialog"][aria-modal="true"]'),
          null,
          'closes VenueDetailModal when switching to desktop split-pane'
        );
        const inspector = container.querySelector('aside[aria-label="Pre-payment stack inspector"]');
        assert.ok(inspector, 'mounts desktop stack inspector');
        assert.equal(
          inspector.querySelector('h2')?.textContent?.trim(),
          secondCardName,
          'hands off inspected venue to desktop workbench'
        );

        // Narrowing back below 1024px must not reopen the stale mobile modal
        await act(async () => {
          restore.setMatches(false);
        });
        assert.equal(
          container.querySelector('[role="dialog"][aria-modal="true"]'),
          null,
          'does not reopen VenueDetailModal when narrowing back to mobile'
        );
      });
    } finally {
      restore();
    }
  });

  it('hands off VenueDetailModal to desktop workbench on map-to-list and table-to-cards switches', async () => {
    window.localStorage.clear();
    const restore = mockMatchMedia(true);
    const findBtn = (root: ParentNode, text: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === text)!;
    try {
      await withMounted(<App />, async (container) => {
        const cards = Array.from(container.querySelectorAll<HTMLElement>('article[data-venue-card]'));
        assert.ok(cards.length >= 2, 'renders venue cards on desktop');
        const firstCardName = cards[0].querySelector('h2')?.textContent?.trim() ?? '';
        const secondCardName = cards[1].querySelector('h2')?.textContent?.trim() ?? '';
        const nonFirstVisibleNames = new Set(
          cards.slice(1).map((c) => c.querySelector('h2')?.textContent?.trim() ?? '').filter(Boolean)
        );

        // 1. Desktop map -> list handoff
        const viewModeGroup = container.querySelector('[role="group"][aria-label="View mode"]')!;
        await act(async () => findBtn(viewModeGroup, 'Map').click());
        await act(async () => new Promise((r) => setTimeout(r, 50)));

        let targetVenueName = '';
        let targetPin: HTMLButtonElement | null = null;
        for (let i = 0; i < 5 && !targetPin; i++) {
          for (const pin of container.querySelectorAll<HTMLButtonElement>('button[aria-label$=" back"]')) {
            const name = (pin.getAttribute('aria-label') ?? '').split(',')[0]?.trim() ?? '';
            if (name && name !== firstCardName && nonFirstVisibleNames.has(name)) {
              targetVenueName = name;
              targetPin = pin;
              break;
            }
          }
          if (!targetPin) {
            const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]');
            if (!zoomIn || zoomIn.disabled) break;
            await act(async () => zoomIn.click());
          }
        }
        assert.ok(targetPin && targetVenueName, 'finds a non-first visible venue pin on the map');

        await act(async () => targetPin!.click());
        await act(async () => findBtn(container, 'View Details').click());
        assert.ok(container.querySelector('[role="dialog"][aria-modal="true"]'), 'opens modal from map view');

        await act(async () => findBtn(viewModeGroup, 'List').click());
        assert.equal(container.querySelector('[role="dialog"][aria-modal="true"]'), null, 'closes modal on map-to-list');
        assert.equal(
          container.querySelector('aside[aria-label="Pre-payment stack inspector"] h2')?.textContent?.trim(),
          targetVenueName,
          'hands off map-inspected venue to desktop workbench'
        );

        await act(async () => restore.setMatches(false));
        assert.equal(container.querySelector('[role="dialog"][aria-modal="true"]'), null, 'no stale modal on narrow');

        // 2. Desktop table -> cards handoff
        await act(async () => restore.setMatches(true));
        const feedViewGroup = container.querySelector('[role="group"][aria-label="Feed view"]')!;
        await act(async () => findBtn(feedViewGroup, 'Table').click());
        const tableAllPrograms = container.querySelector<HTMLButtonElement>(
          `button[aria-label="All programs for ${secondCardName.replace(/"/g, '\\"')}"]`
        )!;
        assert.ok(tableAllPrograms, 'renders All programs button in table view');
        await act(async () => tableAllPrograms.click());
        assert.ok(container.querySelector('[role="dialog"][aria-modal="true"]'), 'opens modal from table view');

        await act(async () => findBtn(feedViewGroup, 'Cards').click());
        assert.equal(container.querySelector('[role="dialog"][aria-modal="true"]'), null, 'closes modal on table-to-cards');
        assert.equal(
          container.querySelector('aside[aria-label="Pre-payment stack inspector"] h2')?.textContent?.trim(),
          secondCardName,
          'hands off table-inspected venue to desktop workbench'
        );

        await act(async () => restore.setMatches(false));
        assert.equal(container.querySelector('[role="dialog"][aria-modal="true"]'), null, 'no stale modal on narrow');
      });
    } finally {
      restore();
    }
  });
});
