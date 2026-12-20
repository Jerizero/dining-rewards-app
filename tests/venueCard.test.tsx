import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VenueCard } from '../src/components/VenueCard';
import { SAVED_VENUES_STORAGE_KEY } from '../src/utils/storage';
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

describe('Bookmarks, Saved filter, modal sync, and cross-tab storage sync', () => {
  it('renders VenueCard bookmark toggle with aria-pressed and venue-specific aria-label', async () => {
    const toggled: string[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCard venue={baseVenue} userCards={sampleCards} isRentDay={false} isOpen={true}
            isSaved={false} onToggleSave={(id) => toggled.push(id)} onHideVenue={() => {}} />
        )
      );
      const saveBtn = container.querySelector(`button[aria-label="Save ${baseVenue.name}"]`)!;
      assert.equal(saveBtn.getAttribute('aria-pressed'), 'false');
      await act(async () => { saveBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
      assert.deepEqual(toggled, [baseVenue.id]);

      await act(async () =>
        root.render(
          <VenueCard venue={baseVenue} userCards={sampleCards} isRentDay={false} isOpen={true}
            isSaved={true} onToggleSave={(id) => toggled.push(id)} onHideVenue={() => {}} />
        )
      );
      const removeBtn = container.querySelector(`button[aria-label="Remove ${baseVenue.name} from saved"]`)!;
      assert.equal(removeBtn.getAttribute('aria-pressed'), 'true');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('filters by Saved, updates count on hide/modal toggle, shows empty state, resets, and syncs across tabs', async () => {
    window.localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      const findSavedPill = () =>
        Array.from(container.querySelectorAll('search button')).find((b) => b.textContent?.includes('Saved')) as HTMLButtonElement;

      await act(async () => { findSavedPill().click(); });
      assert.equal(findSavedPill().getAttribute('aria-pressed'), 'true');
      assert.ok(container.textContent?.includes('No saved spots yet'));

      const resetAllBtn = Array.from(container.querySelectorAll('main button')).find((b) => b.textContent?.includes('Reset All Filters')) as HTMLButtonElement;
      await act(async () => { resetAllBtn.click(); });
      assert.equal(findSavedPill().getAttribute('aria-pressed'), 'false');

      const firstCard = container.querySelector('main article')!;
      const firstVenueName = firstCard.querySelector('h2 a')!.textContent!.trim();
      await act(async () => { (firstCard.querySelector(`button[aria-label="Save ${firstVenueName}"]`) as HTMLButtonElement).click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved 1');

      await act(async () => { findSavedPill().click(); });
      assert.equal(container.querySelectorAll('main article').length, 1);

      await act(async () => { (container.querySelector(`main article button[aria-label="Hide ${firstVenueName}"]`) as HTMLButtonElement).click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved');
      assert.equal(container.querySelectorAll('main article').length, 0);

      const undoBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Undo')) as HTMLButtonElement | undefined;
      if (undoBtn) await act(async () => { undoBtn.click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved 1');

      // Cross-tab storage event clears bookmarks
      window.localStorage.setItem(SAVED_VENUES_STORAGE_KEY, JSON.stringify([]));
      await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: SAVED_VENUES_STORAGE_KEY })); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved');
      assert.equal(container.querySelectorAll('main article').length, 0);
    } finally {
      window.localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
