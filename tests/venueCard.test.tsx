import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VenueCard } from '../src/components/VenueCard';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { FilterBar } from '../src/components/FilterBar';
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
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 22 }],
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

  it('shows Hours unverified for placeholder schedules and sanitizes copy in VenueCard and VenueDetailModal', async () => {
    const placeholderVenue: Venue = {
      ...baseVenue,
      id: 'v-placeholder',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
      description: 'Swagat in Upper West Side offering signature Indian fare. Rated 4.3★.',
    };
    const { container, cleanup } = await renderCard(placeholderVenue);
    try {
      const text = container.textContent ?? '';
      assert.match(text, /Hours unverified/);
      assert.doesNotMatch(text, /Open Now|Closed/);
      assert.doesNotMatch(text, /offering signature/i);
    } finally {
      await cleanup();
    }

    const modalContainer = document.createElement('div');
    document.body.appendChild(modalContainer);
    const root = createRoot(modalContainer);
    try {
      await act(async () =>
        root.render(
          <VenueDetailModal venue={placeholderVenue} userCards={sampleCards} isRentDay={false} onClose={() => {}} />
        )
      );
      const modalText = modalContainer.textContent ?? '';
      assert.match(modalText, /Hours unverified/);
      assert.doesNotMatch(modalText, /Open now|Closed/);
      assert.doesNotMatch(modalText, /offering signature/i);

      // Verified venue respects forwarded `now` prop in VenueDetailModal
      const verifiedVenue: Venue = {
        ...baseVenue,
        id: 'v-lartusi',
        hours: [
          { days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 },
          { days: [0, 6], openHour: 11, closeHour: 15 },
        ],
      };
      await act(async () =>
        root.render(
          <VenueDetailModal
            venue={verifiedVenue}
            userCards={sampleCards}
            isRentDay={false}
            onClose={() => {}}
            now={new Date('2026-06-01T19:00:00-04:00')}
          />
        )
      );
      assert.match(modalContainer.textContent ?? '', /Open now/);
      assert.match(modalContainer.textContent ?? '', /Daily 5:00 PM to 11:00 PM · Sat–Sun 11:00 AM to 3:00 PM/);

      await act(async () =>
        root.render(
          <VenueDetailModal
            venue={verifiedVenue}
            userCards={sampleCards}
            isRentDay={false}
            onClose={() => {}}
            now={new Date('2026-06-02T04:00:00-04:00')}
          />
        )
      );
      assert.match(modalContainer.textContent ?? '', /Closed/);
    } finally {
      await act(async () => root.unmount());
      modalContainer.remove();
    }
  });

  it('shows verified-hours-only note in FilterBar when Open toggle is active', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <FilterBar
            searchQuery=""
            onSearchChange={() => {}}
            selectedCuisine="All"
            onCuisineChange={() => {}}
            selectedNeighborhood="All"
            onNeighborhoodChange={() => {}}
            openNowOnly={true}
            onToggleOpenNow={() => {}}
            platformFilter="all"
            onPlatformFilterChange={() => {}}
            sortMode="top-reward"
            onSortModeChange={() => {}}
          />
        )
      );
      assert.match(container.textContent ?? '', /Verified hours only/i);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
