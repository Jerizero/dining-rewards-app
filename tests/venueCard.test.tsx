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

describe('VenueCard program brand badges and rating formatting', () => {
  it('renders tinted SVG brand marks for all five rewards programs', async () => {
    const allProgramsVenue: Venue = {
      ...baseVenue,
      id: 'v-all-programs',
      inKind: { available: true, bonusPercentage: 25 },
      seated: { available: true, rewardPercentage: 30, bookingRequired: false },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
      blackbird: { available: true, flyEarn: 50 },
      resyRewards: { available: true, bonusMultiplier: 2 },
    };

    const { container, cleanup } = await renderCard(allProgramsVenue);
    try {
      const expected: Array<{ program: string; classToken: string; text: RegExp }> = [
        { program: 'inKind', classToken: 'bg-emerald-500/10', text: /inKind 25%/ },
        { program: 'Seated', classToken: 'bg-sky-500/10', text: /Seated 30%/ },
        { program: 'Bilt', classToken: 'bg-indigo-500/10', text: /Bilt 6x/ },
        { program: 'Blackbird', classToken: 'bg-purple-500/10', text: /Blackbird 50 \$FLY/ },
        { program: 'Resy Rewards', classToken: 'bg-rose-500/10', text: /Resy Rewards \+2x MR/ },
      ];

      for (const { program, classToken, text } of expected) {
        const badge = container.querySelector<HTMLElement>(`[data-program-badge="${program}"]`);
        assert.ok(badge, `${program} badge renders`);
        assert.match(badge.textContent ?? '', text, `${program} badge shows expected reward label`);
        assert.ok(badge.className.includes(classToken), `${program} badge uses ${classToken} tint`);
        const svg = badge.querySelector('svg');
        assert.ok(svg, `${program} badge includes an SVG brand mark`);
        assert.equal(svg.getAttribute('aria-hidden'), 'true', `${program} SVG mark is aria-hidden`);
      }
    } finally {
      await cleanup();
    }
  });

  it('keeps Bilt Rent Day and unverified proxy badges visually distinct from standard Bilt', async () => {
    const proxyVenue: Venue = {
      ...baseVenue,
      id: 'v-bilt-proxy',
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
    };

    const proxyRender = await renderCard(proxyVenue);
    try {
      const proxyBadge = proxyRender.container.querySelector<HTMLElement>('[data-program-badge="Bilt"]');
      assert.ok(proxyBadge, 'unverified Bilt proxy badge renders');
      assert.ok(proxyBadge.className.includes('bg-amber-950/30'), 'proxy badge uses amber-950 tint');
      assert.match(proxyBadge.textContent ?? '', /Bilt ~6x · Unverified/);
      assert.ok(proxyBadge.querySelector('svg[aria-hidden="true"]'), 'proxy badge keeps Bilt SVG mark');
    } finally {
      await proxyRender.cleanup();
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCard
            venue={baseVenue}
            userCards={sampleCards}
            isRentDay={true}
            isOpen={true}
            onHideVenue={() => {}}
          />
        )
      );
      const rentDayBadge = container.querySelector<HTMLElement>('[data-program-badge="Bilt"]');
      assert.ok(rentDayBadge, 'Rent Day Bilt badge renders');
      assert.ok(rentDayBadge.className.includes('bg-amber-500/20'), 'Rent Day badge uses amber-500/20 highlight');
      assert.match(rentDayBadge.textContent ?? '', /Bilt 9x Rent Day/);
      assert.ok(rentDayBadge.querySelector('svg[aria-hidden="true"]'), 'Rent Day badge keeps Bilt SVG mark');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('formats integer ratings with .toFixed(1) and a Lucide Star icon, and omits zero or missing ratings', async () => {
    const wholeNumberVenue: Venue = {
      ...baseVenue,
      id: 'v-rating-int',
      rating: 4,
      reviewCount: 120,
    };
    const withRating = await renderCard(wholeNumberVenue);
    try {
      const ratingEl = Array.from(withRating.container.querySelectorAll('span')).find(
        (el) => el.textContent?.includes('4.0 (120)') && el.querySelector('svg') !== null
      );
      assert.ok(ratingEl, 'rating renders as 4.0 (120) with a Star SVG');
      assert.doesNotMatch(ratingEl.textContent ?? '', /★/, 'does not render raw Unicode star');
      const starSvg = ratingEl.querySelector('svg');
      assert.ok(starSvg, 'Star SVG renders');
      assert.equal(starSvg.getAttribute('aria-hidden'), 'true', 'Star SVG is aria-hidden');
      assert.ok(starSvg.getAttribute('class')?.includes('fill-current'), 'Star SVG uses fill-current');
    } finally {
      await withRating.cleanup();
    }

    for (const rating of [0, undefined]) {
      const noRatingVenue: Venue = {
        ...baseVenue,
        id: `v-rating-${String(rating)}`,
        rating,
        reviewCount: undefined,
      };
      const rendered = await renderCard(noRatingVenue);
      try {
        assert.doesNotMatch(rendered.container.textContent ?? '', /0\.0/, 'does not render 0.0 for zero/missing rating');
        const filledStars = rendered.container.querySelectorAll('svg.fill-current');
        assert.equal(filledStars.length, 0, 'omits Star icon when rating is zero or missing');
      } finally {
        await rendered.cleanup();
      }
    }
  });
});
