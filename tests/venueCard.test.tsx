import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VenueCard } from '../src/components/VenueCard';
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

async function renderCard(venue: Venue, distance?: number, onShowDetails?: (v: Venue) => void) {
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
        onShowDetails={onShowDetails}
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
  it('opens details modal when clicking venue.name button, renders explicit Directions Maps link, and displays neighborhood as non-interactive span', async () => {
    let openedVenue: Venue | null = null;
    const { container, cleanup } = await renderCard(baseVenue, undefined, (v) => {
      openedVenue = v;
    });
    try {
      const expectedMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${baseVenue.name} ${baseVenue.address}`
      )}`;

      const titleBtn = container.querySelector<HTMLButtonElement>('h2 button[data-venue-primary-link]');
      assert.ok(titleBtn, 'venue title renders as a button');
      assert.equal(titleBtn.textContent?.trim(), baseVenue.name, 'title button text is venue.name');
      assert.equal(container.querySelector('h2 a'), null, 'venue title is not an external anchor');
      await act(async () => titleBtn.click());
      assert.equal(openedVenue?.id, baseVenue.id, 'clicking venue title invokes onShowDetails');

      const anchors = Array.from(container.querySelectorAll('a'));
      assert.equal(anchors.length, 1, 'card renders exactly one anchor element');
      assert.equal(anchors[0].getAttribute('href'), expectedMapsUrl, 'sole anchor points to Google Maps');
      assert.equal(anchors[0].getAttribute('target'), '_blank', 'Directions link opens in new tab');
      assert.equal(anchors[0].getAttribute('rel'), 'noopener noreferrer', 'Directions link sets noopener noreferrer');
      assert.equal(anchors[0].textContent?.trim(), 'Directions', 'sole anchor text is Directions');
      assert.ok(anchors[0].querySelector('svg'), 'Directions link renders an external link icon');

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

  it('shows Details on single-program venues and Compare N programs on multi-program venues', async () => {
    const singleProgramVenue: Venue = {
      ...baseVenue,
      id: 'v-single-program',
      bilt: undefined,
    };
    const single = await renderCard(singleProgramVenue, undefined, () => {});
    try {
      const toggle = single.container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
      await act(async () => toggle.click());
      const detailsBtn = Array.from(single.container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'Details'
      );
      assert.ok(detailsBtn, 'single-program venue shows Details button');
      assert.equal(detailsBtn.getAttribute('aria-label'), `Details for ${singleProgramVenue.name}`);
      assert.equal(
        Array.from(single.container.querySelectorAll('button')).some((b) => b.textContent?.includes('All programs')),
        false
      );
    } finally {
      await single.cleanup();
    }

    const multi = await renderCard(baseVenue, undefined, () => {});
    try {
      const toggle = multi.container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
      await act(async () => toggle.click());
      const compareBtn = Array.from(multi.container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'Compare 2 programs'
      );
      assert.ok(compareBtn, 'multi-program venue shows Compare 2 programs button');
      assert.equal(compareBtn.getAttribute('aria-label'), `Compare 2 programs for ${baseVenue.name}`);
    } finally {
      await multi.cleanup();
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
