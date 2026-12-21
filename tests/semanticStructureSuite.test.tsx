import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { HiddenPlacesModal } from '../src/components/HiddenPlacesModal';
import { VenueCard } from '../src/components/VenueCard';
import type { CardProfile, Recommendation, Venue } from '../src/types';

const sampleCards: CardProfile[] = [
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
];

const venueAlpha: Venue = {
  id: 'v-semantic-alpha',
  name: 'Osteria Morini',
  neighborhood: 'SoHo',
  cuisine: 'Italian',
  priceRange: '$$$',
  address: '218 Lafayette St, New York, NY 10012',
  lat: 40.722,
  lng: -73.998,
  rating: 4.5,
  reviewCount: 820,
  tags: [],
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
  inKind: { available: true, bonusPercentage: 20 },
  seated: { available: true, rewardPercentage: 18, bookingRequired: false },
};

const venueBeta: Venue = {
  id: 'v-semantic-beta',
  name: 'Raku',
  neighborhood: 'East Village',
  cuisine: 'Japanese',
  priceRange: '$$',
  address: '342 E 6th St, New York, NY 10003',
  lat: 40.7265,
  lng: -73.9866,
  rating: 4.7,
  reviewCount: 1240,
  tags: [],
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 22 }],
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
};

function hasTokens(el: Element, tokens: string[]) {
  const classList = el.className.split(/\s+/);
  return tokens.every((token) => classList.includes(token));
}

describe('Semantic HTML and contextual ARIA labels (WCAG 2.2 SC 1.3.1, 2.4.6, 2.5.3)', () => {
  it('exposes Best way to pay and Next actions as h3 headings beneath the h2 title in VenueDetailModal', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <VenueDetailModal
            venue={venueAlpha}
            userCards={sampleCards}
            isRentDay={false}
            onClose={() => {}}
          />
        )
      );

      const h2 = container.querySelector('h2');
      assert.ok(h2, 'VenueDetailModal renders an h2 venue title');
      assert.equal(h2.textContent?.trim(), venueAlpha.name);

      const h3s = Array.from(container.querySelectorAll('h3'));
      const bestWayH3 = h3s.find((el) => el.textContent?.trim() === 'Best way to pay');
      const nextActionsH3 = h3s.find((el) => el.textContent?.trim() === 'Next actions');

      assert.ok(bestWayH3, 'Best way to pay renders as an h3 element');
      assert.ok(
        hasTokens(bestWayH3, ['text-[10px]', 'font-bold', 'text-text-muted-neutral', 'uppercase', 'tracking-wider']),
        'Best way to pay h3 preserves original visual classes'
      );

      assert.ok(nextActionsH3, 'Next actions renders as an h3 element');
      assert.ok(
        hasTokens(nextActionsH3, [
          'text-[10px]',
          'font-bold',
          'text-text-muted-neutral',
          'uppercase',
          'tracking-wider',
          'mb-2',
        ]),
        'Next actions h3 preserves original visual classes'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('renders HiddenPlacesModal rows inside a single ul/li list with unique Unhide aria-labels', async () => {
    const unhiddenIds: string[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <HiddenPlacesModal
            isOpen
            onClose={() => {}}
            hiddenVenues={[venueAlpha, venueBeta]}
            onUnhide={(id) => unhiddenIds.push(id)}
            onRestoreAll={() => {}}
          />
        )
      );

      const lists = container.querySelectorAll('ul');
      assert.equal(lists.length, 1, 'HiddenPlacesModal renders a single ul when venues are hidden');
      const ul = lists[0];
      assert.ok(
        hasTokens(ul, ['list-none', 'm-0', 'p-0', 'space-y-2.5']),
        'HiddenPlacesModal ul applies list-none m-0 p-0 space-y-2.5'
      );

      const items = Array.from(ul.children);
      assert.equal(items.length, 2, 'ul contains one child per hidden venue');
      for (const item of items) {
        assert.equal(item.tagName, 'LI', 'each hidden venue row renders as an li element');
      }

      const alphaBtn = ul.querySelector<HTMLButtonElement>(`button[aria-label="Unhide ${venueAlpha.name}"]`);
      const betaBtn = ul.querySelector<HTMLButtonElement>(`button[aria-label="Unhide ${venueBeta.name}"]`);
      assert.ok(alphaBtn, 'first Unhide button has contextual aria-label');
      assert.ok(betaBtn, 'second Unhide button has contextual aria-label');
      assert.equal(alphaBtn.textContent?.trim(), 'Unhide', 'visible button text remains Unhide');
      assert.equal(betaBtn.textContent?.trim(), 'Unhide', 'visible button text remains Unhide');
      assert.ok(
        alphaBtn.getAttribute('aria-label')?.startsWith('Unhide'),
        'accessible name starts with visible label text'
      );

      await act(async () => {
        betaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.deepEqual(unhiddenIds, [venueBeta.id], 'clicking Unhide invokes onUnhide with the venue id');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('omits ul and displays the empty state in HiddenPlacesModal when zero venues are hidden', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <HiddenPlacesModal
            isOpen
            onClose={() => {}}
            hiddenVenues={[]}
            onUnhide={() => {}}
            onRestoreAll={() => {}}
          />
        )
      );

      assert.equal(container.querySelector('ul'), null, 'no empty ul renders when hiddenVenues is empty');
      assert.ok(
        container.textContent?.includes('No hidden places right now.'),
        'empty state message still displays'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('labels All programs buttons in VenueCard with venue name while preserving visible text', async () => {
    const shownVenues: string[] = [];
    const higherOverallStack: Recommendation = {
      primaryPlatform: 'inKind',
      headline: 'Pay with inKind',
      directive: 'Pay in-app with inKind',
      effectiveValue: '20% back',
      numericReturnPercent: 20,
      recommendedCard: 'Amex Gold',
      details: ['20% back via inKind'],
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <VenueCard
            venue={venueAlpha}
            userCards={sampleCards}
            isRentDay={false}
            higherOverallStack={higherOverallStack}
            onHideVenue={() => {}}
            onShowDetails={(v) => shownVenues.push(v.id)}
          />
        )
      );

      const expandBtn = container.querySelector<HTMLButtonElement>(
        `button[aria-label="Expand details for ${venueAlpha.name}"]`
      );
      assert.ok(expandBtn, 'expand details button renders');
      await act(async () => {
        expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const allProgramsBtns = Array.from(container.querySelectorAll('button')).filter(
        (btn) => btn.textContent?.trim() === 'All programs'
      );
      assert.equal(
        allProgramsBtns.length,
        2,
        'both the higher-offer callout and expanded breakdown render All programs buttons'
      );
      for (const btn of allProgramsBtns) {
        const label = btn.getAttribute('aria-label');
        assert.equal(label, `All programs for ${venueAlpha.name}`);
        assert.ok(label?.startsWith('All programs'), 'accessible name starts with visible label text');
      }

      await act(async () => {
        allProgramsBtns[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.deepEqual(shownVenues, [venueAlpha.id], 'clicking expanded All programs invokes onShowDetails');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
