import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VenueCard } from '../src/components/VenueCard';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { Header } from '../src/components/Header';
import {
  COPY,
  formatAmexPointsMultiplier,
  formatCheckedDate,
  formatFeedbackTarget,
  formatFlyPoints,
  formatWarningPrefix,
} from '../src/utils/copy';
import type { CardProfile, Venue } from '../src/types';

const baseVenue: Venue = {
  id: 'v-swagat',
  name: 'Swagat',
  neighborhood: 'Upper West Side',
  cuisine: 'Indian',
  priceRange: '$$',
  address: '411A Amsterdam Ave, New York, NY 10024',
  lat: 40.7834,
  lng: -73.9776,
  rating: 4.3,
  reviewCount: 551,
  tags: [],
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
  seated: { available: true, rewardPercentage: 30, bookingRequired: false },
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
};

const sampleCards: CardProfile[] = [
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt', enabled: true },
];

async function renderCard(venue: Venue, distance?: number) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <VenueCard
        venue={venue}
        userCards={sampleCards}
        isRentDay={false}
        distance={distance}
        isOpen={true}
        onHideVenue={() => {}}
      />
    )
  );
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('VenueCard neighborhood metadata and Maps link', () => {
  it('renders exactly one Google Maps link on venue.name and displays neighborhood as non-interactive span', async () => {
    const { container, cleanup } = await renderCard(baseVenue);
    try {
      const expectedMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${baseVenue.name} ${baseVenue.address}`
      )}`;

      const anchors = Array.from(container.querySelectorAll('a'));
      assert.equal(anchors.length, 1, 'card renders exactly one anchor element');
      assert.equal(anchors[0].getAttribute('href'), expectedMapsUrl, 'sole anchor points to Google Maps');
      assert.equal(anchors[0].textContent?.trim(), baseVenue.name, 'sole anchor text is venue.name');

      const neighborhoodSpan = Array.from(container.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === baseVenue.neighborhood && el.querySelector('svg') !== null
      );
      assert.ok(neighborhoodSpan, 'neighborhood renders inside a span with MapPin icon');
      assert.equal(neighborhoodSpan.getAttribute('href'), null, 'neighborhood span has no href');
      assert.equal(neighborhoodSpan.getAttribute('title'), null, 'neighborhood span has no link title');
      assert.equal(neighborhoodSpan.closest('a'), null, 'neighborhood span is not nested inside a link');

      const pinSvg = neighborhoodSpan.querySelector('svg');
      assert.ok(pinSvg, 'MapPin SVG renders inside neighborhood span');
      assert.equal(pinSvg.getAttribute('aria-hidden'), 'true', 'MapPin icon is marked aria-hidden="true"');
    } finally {
      await cleanup();
    }
  });

  it('wraps long neighborhood names cleanly inside the flex-wrap metadata row', async () => {
    const longVenue: Venue = {
      ...baseVenue,
      id: 'v-long-neighborhood',
      neighborhood: 'Chinatown & Little Italy',
    };
    const { container, cleanup } = await renderCard(longVenue, 0.4);
    try {
      const neighborhoodSpan = Array.from(container.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === longVenue.neighborhood && el.querySelector('svg') !== null
      );
      assert.ok(neighborhoodSpan, 'long neighborhood renders inside metadata span');
      const metadataRow = neighborhoodSpan.parentElement;
      assert.ok(metadataRow, 'metadata row parent exists');
      assert.ok(metadataRow.className.includes('flex-wrap'), 'metadata row allows flex wrapping');
      assert.equal(
        container.querySelectorAll('a').length,
        1,
        'still renders only the single venue name link'
      );
    } finally {
      await cleanup();
    }
  });

  it('omits neighborhood span and stray leading bullet separators when neighborhood is empty', async () => {
    const emptyNeighborhoodVenue: Venue = {
      ...baseVenue,
      id: 'v-empty-neighborhood',
      neighborhood: '   ',
    };

    const withoutDistance = await renderCard(emptyNeighborhoodVenue);
    try {
      const openSpan = Array.from(withoutDistance.container.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === 'Open Now'
      );
      assert.ok(openSpan, 'Open Now status renders');
      const metadataRow = openSpan.parentElement!;
      const bullets = Array.from(metadataRow.querySelectorAll('span')).filter(
        (el) => el.textContent?.trim() === '•'
      );
      assert.equal(bullets.length, 0, 'no stray bullet separator when both neighborhood and distance are absent');
    } finally {
      await withoutDistance.cleanup();
    }

    const withDistance = await renderCard(emptyNeighborhoodVenue, 0.8);
    try {
      const openSpan = Array.from(withDistance.container.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === 'Open Now'
      );
      assert.ok(openSpan, 'Open Now status renders with distance');
      const metadataRow = openSpan.parentElement!;
      const firstChildText = metadataRow.firstElementChild?.textContent?.trim();
      assert.notEqual(firstChildText, '•', 'no leading bullet separator before distance when neighborhood is empty');
      const bullets = Array.from(metadataRow.querySelectorAll('span')).filter(
        (el) => el.textContent?.trim() === '•'
      );
      assert.equal(bullets.length, 1, 'single bullet separator between distance and Open Now');
    } finally {
      await withDistance.cleanup();
    }
  });
});

describe('Plain diner copy, mobile Rent 2x label, and text selection', () => {
  it('formats copy helpers and removes global user-select: none from src/index.css', () => {
    assert.equal(formatFlyPoints(200), '200 FLY points');
    assert.equal(formatAmexPointsMultiplier(4, '+'), '+4x Amex points');
    assert.equal(formatCheckedDate('2026-12-06'), 'Checked 12/06');
    assert.equal(formatCheckedDate('2026-12-06', true), 'Checked 12/06 · re-verify');
    assert.equal(formatWarningPrefix('rent-day-cap'), 'Rent Day point limit: ');
    assert.equal(formatWarningPrefix('other'), 'Cap Note: ');
    assert.equal(formatFeedbackTarget('header'), 'Dining Arbitrage');
    assert.equal(formatFeedbackTarget('venue-card', 'Swagat'), 'Swagat');
    assert.equal(formatFeedbackTarget('venue-card'), 'this restaurant');
    assert.equal(COPY.mobileRentDayLabel, 'Rent 2x');
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    assert.doesNotMatch(css, /user-select:\s*none/i);
  });

  it('renders plain copy on VenueCard, VenueDetailModal, and Header with select-none on icon buttons', async () => {
    const jargonVenue: Venue = {
      ...baseVenue,
      id: 'v-jargon-check',
      seated: undefined,
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, source: 'rewards-network-proxy', verified: false },
      blackbird: { available: true, flyEarn: 200 },
      resyRewards: { available: true, bonusMultiplier: 4 },
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <>
            <Header
              userLocation={null}
              locationLoading={false}
              onLocateMe={() => {}}
              isRentDay={false}
              onToggleRentDay={() => {}}
              hiddenCount={0}
              onOpenHiddenModal={() => {}}
              onOpenWalletModal={() => {}}
              onOpenImprove={() => {}}
            />
            <VenueCard
              venue={jargonVenue}
              userCards={sampleCards}
              isRentDay
              isOpen
              onHideVenue={() => {}}
              onFlagVenue={() => {}}
              asOf="2026-12-06"
              now={new Date('2026-12-11T12:00:00Z')}
            />
          </>
        )
      );
      const mobileSpan = container.querySelector('header button[aria-pressed] span.sm\\:hidden');
      assert.equal(mobileSpan?.textContent?.trim(), 'Rent 2x');

      const expandBtn = container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
      assert.ok(expandBtn.className.includes('select-none'));
      await act(async () => expandBtn.click());
      assert.ok(container.querySelector('button[aria-label^="Flag "]')!.className.includes('select-none'));
      assert.ok(container.querySelector('button[aria-label^="Hide "]')!.className.includes('select-none'));

      const cardText = container.textContent ?? '';
      assert.match(cardText, /Blackbird 200 FLY points/);
      assert.match(cardText, /Resy Rewards \+4x Amex points/);
      assert.match(cardText, /Checked 12\/06/);
      assert.match(cardText, /Rent Day point limit:/);
      assert.doesNotMatch(cardText, /proxy data|proxy listing|Cap & Crossover|NFC Puck Tap|\$FLY|\bTerms \d{2}\/\d{2}/i);

      await act(async () =>
        root.render(
          <VenueDetailModal venue={jargonVenue} userCards={sampleCards} isRentDay onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />
        )
      );
      const modalText = container.textContent ?? '';
      assert.match(modalText, /Rent Day point limit:/);
      assert.doesNotMatch(modalText, /proxy data|proxy listing|Cap & Crossover|NFC Puck Tap|\$FLY/i);
      assert.ok(container.querySelector('button[aria-label="Close details"]')!.className.includes('select-none'));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
