import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { VenueCard } from '../src/components/VenueCard';
import { WalletModal } from '../src/components/WalletModal';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { FilterBar } from '../src/components/FilterBar';
import { SAVED_VENUES_STORAGE_KEY } from '../src/utils/storage';
import { calculateBestStack } from '../src/utils/calculator';
import type { CardProfile, DiningProgram, Recommendation, Venue } from '../src/types';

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
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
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

  it('renders a one-click View details button when onShowDetails is provided and uses Details on single-program venues', async () => {
    let openedVenue: Venue | null = null;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCard
            venue={baseVenue}
            userCards={sampleCards}
            isRentDay={false}
            isOpen={true}
            onHideVenue={() => {}}
            onShowDetails={(v) => {
              openedVenue = v;
            }}
          />
        )
      );

      const viewDetailsBtn = container.querySelector<HTMLButtonElement>(
        `button[aria-label="View details for ${baseVenue.name}"]`
      );
      assert.ok(viewDetailsBtn, 'View details button renders in card metadata row');
      assert.equal(viewDetailsBtn.textContent?.trim(), 'View details');
      await act(async () => viewDetailsBtn.click());
      assert.equal(openedVenue?.id, baseVenue.id, 'clicking View details invokes onShowDetails directly');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }

    const singleProgramVenue: Venue = {
      ...baseVenue,
      id: 'v-single-program',
      bilt: undefined,
    };
    const singleContainer = document.createElement('div');
    document.body.appendChild(singleContainer);
    const singleRoot = createRoot(singleContainer);
    try {
      await act(async () =>
        singleRoot.render(
          <VenueCard
            venue={singleProgramVenue}
            userCards={sampleCards}
            isRentDay={false}
            isOpen={true}
            onHideVenue={() => {}}
            onShowDetails={() => {}}
          />
        )
      );

      const toggle = singleContainer.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
      await act(async () => toggle.click());
      const detailsBtn = Array.from(singleContainer.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'Details'
      );
      assert.ok(detailsBtn, 'single-program venue shows Details button');
      assert.equal(detailsBtn.getAttribute('aria-label'), `Details for ${singleProgramVenue.name}`);
      assert.equal(
        Array.from(singleContainer.querySelectorAll('button')).some((b) => b.textContent?.includes('All programs')),
        false
      );
    } finally {
      await act(async () => singleRoot.unmount());
      singleContainer.remove();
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
      const firstVenueName = firstCard.querySelector('h2 [data-venue-primary-link]')!.textContent!.trim();
      await act(async () => { (firstCard.querySelector(`button[aria-label="Save ${firstVenueName}"]`) as HTMLButtonElement).click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved 1');

      await act(async () => { findSavedPill().click(); });
      assert.equal(container.querySelectorAll('main article').length, 1);

      await act(async () => { (container.querySelector(`main article button[aria-label="Hide ${firstVenueName}"]`) as HTMLButtonElement).click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved');
      assert.equal(container.querySelectorAll('main article').length, 0);
      assert.ok(container.textContent?.includes('Your saved spot is hidden'));
      assert.ok(!container.textContent?.includes('No saved spots yet'));
      const viewHiddenBtn = Array.from(container.querySelectorAll('main button')).find((b) =>
        b.textContent?.includes('View Hidden Places')
      ) as HTMLButtonElement | undefined;
      assert.ok(viewHiddenBtn, 'renders View Hidden Places action when all saved spots are hidden');
      await act(async () => { viewHiddenBtn.click(); });
      assert.ok(document.body.textContent?.includes(firstVenueName));
      const closeHiddenBtn = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) =>
        b.getAttribute('aria-label')?.toLowerCase().includes('close')
      ) as HTMLButtonElement | undefined;
      if (closeHiddenBtn) await act(async () => { closeHiddenBtn.click(); });

      const undoBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Undo')) as HTMLButtonElement | undefined;
      if (undoBtn) await act(async () => { undoBtn.click(); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved 1');

      // Cross-tab storage event with stale IDs not in catalog shows unavailable copy, not "No saved spots yet"
      window.localStorage.setItem(SAVED_VENUES_STORAGE_KEY, JSON.stringify(['non-existent-venue-id']));
      await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: SAVED_VENUES_STORAGE_KEY })); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved');
      assert.ok(container.textContent?.includes('Saved spots unavailable'));
      assert.ok(!container.textContent?.includes('No saved spots yet'));

      // Cross-tab storage event clears bookmarks
      window.localStorage.setItem(SAVED_VENUES_STORAGE_KEY, JSON.stringify([]));
      await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: SAVED_VENUES_STORAGE_KEY })); });
      assert.equal(findSavedPill().textContent?.trim(), 'Saved');
      assert.equal(container.querySelectorAll('main article').length, 0);
      assert.ok(container.textContent?.includes('No saved spots yet'));
    } finally {
      window.localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('does not mark a venue as saved in React state when localStorage.setItem throws', async () => {
    window.localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
    const originalLocalStorage = globalThis.localStorage;
    const originalConsoleError = console.error;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<App />));
      console.error = () => {};
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (key: string) => originalLocalStorage.getItem(key),
          setItem: () => {
            throw new Error('QuotaExceededError');
          },
          removeItem: (key: string) => originalLocalStorage.removeItem(key),
        },
        configurable: true,
        writable: true,
      });

      const firstCard = container.querySelector('main article')!;
      const firstVenueName = firstCard.querySelector('h2 [data-venue-primary-link]')!.textContent!.trim();
      const saveBtn = firstCard.querySelector(`button[aria-label="Save ${firstVenueName}"]`) as HTMLButtonElement;
      await act(async () => { saveBtn.click(); });

      assert.equal(saveBtn.getAttribute('aria-pressed'), 'false');
      const savedPill = Array.from(container.querySelectorAll('search button')).find((b) =>
        b.textContent?.includes('Saved')
      ) as HTMLButtonElement;
      assert.equal(savedPill.textContent?.trim(), 'Saved');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
      console.error = originalConsoleError;
      window.localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
      await act(async () => root.unmount());
      container.remove();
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
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
      blackbird: { available: true, flyEarn: 50 },
      resyRewards: { available: true, bonusMultiplier: 2 },
    };

    const { container, cleanup } = await renderCard(allProgramsVenue);
    try {
      const expected: Array<{ program: string; classToken: string; text: RegExp }> = [
        { program: 'inKind', classToken: 'bg-emerald-500/10', text: /inKind 25%/ },
        { program: 'Seated', classToken: 'bg-sky-500/10', text: /Seated 30%/ },
        { program: 'Bilt', classToken: 'bg-indigo-500/10', text: /Bilt \+3x/ },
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
      assert.match(proxyBadge.textContent ?? '', /Bilt ~\+3x · Unverified/);
      assert.ok(proxyBadge.querySelector('svg[aria-hidden="true"]'), 'proxy badge keeps Bilt SVG mark');
    } finally {
      await proxyRender.cleanup();
    }

    const verifiedBiltVenue: Venue = {
      ...baseVenue,
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <VenueCard
            venue={verifiedBiltVenue}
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

describe('WalletModal dining programs tab and VenueDetailModal ranking', () => {
  it('switches between Cards and Dining Programs tabs and toggles all 5 programs with aria-pressed', async () => {
    const toggled: DiningProgram[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <WalletModal isOpen={true} onClose={() => {}} cards={sampleCards} onToggleCard={() => {}} enabledPrograms={new Set<DiningProgram>(['inKind', 'Bilt', 'Blackbird'])} onToggleProgram={(p) => toggled.push(p)} />
        )
      );
      const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      assert.deepEqual(tabs.map((t) => t.textContent?.trim()), ['Cards (2)', 'Programs (3)', 'Point Values']);
      assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
      await act(async () => tabs[1].click());
      assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
      const programButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tabpanel"] button[aria-pressed]'));
      assert.equal(programButtons.length, 5);
      assert.equal(programButtons[0].getAttribute('aria-pressed'), 'true');
      assert.equal(programButtons[1].getAttribute('aria-pressed'), 'false');
      await act(async () => programButtons[1].click());
      assert.deepEqual(toggled, ['Seated']);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('ranks only enabled programs as #1 Best in VenueDetailModal', async () => {
    const multiVenue: Venue = { ...baseVenue, inKind: { available: true, bonusPercentage: 25 }, seated: { available: true, rewardPercentage: 20, bookingRequired: false }, bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true } };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(<VenueDetailModal venue={multiVenue} userCards={sampleCards} isRentDay={false} enabledPrograms={new Set<DiningProgram>(['Bilt'])} onClose={() => {}} />)
      );
      const text = container.textContent ?? '';
      assert.ok(text.includes('3x Bilt'), 'Bilt Dining renders as best way to pay');
      assert.equal(text.includes('Save 25% upfront with inKind'), false, 'disabled inKind is not #1 Best');
      assert.equal(text.includes('Get 20% back via Seated'), false, 'disabled Seated is not #1 Best');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe('VenueCard', () => {
  const defaultWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
  ];

  const swagatVenue: Venue = {
    id: 'swagat',
    name: 'Swagat',
    neighborhood: 'Upper West Side',
    address: '411 Amsterdam Ave, New York, NY',
    lat: 40.7836,
    lng: -73.9781,
    cuisine: 'Indian',
    priceRange: '$$',
    description: 'Classic Upper West Side Indian dining room.',
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
    seated: { available: true, rewardPercentage: 30, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  };

  const resyVenue: Venue = {
    id: 'le-pavillon',
    name: 'Le Pavillon',
    neighborhood: 'Midtown',
    address: '1 Vanderbilt Ave, New York, NY',
    lat: 40.7527,
    lng: -73.9785,
    cuisine: 'French',
    priceRange: '$$$$',
    description: 'Refined seafood-focused French dining room.',
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 22 }],
    resyRewards: { available: true, bonusMultiplier: 4 },
  };

  const directVenue: Venue = {
    id: 'plain-spot',
    name: 'Plain Bistro',
    neighborhood: 'SoHo',
    address: '10 Spring St, New York, NY',
    lat: 40.722,
    lng: -73.997,
    cuisine: 'American',
    priceRange: '$$',
    description: 'Neighborhood bistro.',
    hours: [],
  };

  async function renderVenueCard(props: React.ComponentProps<typeof VenueCard>) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<VenueCard {...props} />);
    });
    return {
      container,
      unmount: async () => {
        await act(async () => root.unmount());
        container.remove();
      },
    };
  }

  it('renders best-play effectiveValue and directive in a top strip above the venue name', async () => {
    const { container, unmount } = await renderVenueCard({
      venue: swagatVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });

    const text = container.textContent || '';
    const valueIdx = text.indexOf('~36.7% back');
    const directiveIdx = text.indexOf('Activate in Seated monthly, pay with Amex Gold (linked in Bilt for +3x)');
    const nameIdx = text.indexOf('Swagat');

    assert.ok(valueIdx >= 0, 'renders effectiveValue');
    assert.ok(directiveIdx > valueIdx, 'renders directive after effectiveValue');
    assert.ok(nameIdx > directiveIdx, 'renders venue name below the top best-play strip');
    assert.match(text, /Bilt \+3x/);
    assert.doesNotMatch(text, /Bilt 6x/);

    await unmount();
  });

  it('derives Bilt badge from userCards and isRentDay (6x, 9x Rent Day, +3x when disabled)', async () => {
    // Rent Day with Bilt active -> Bilt 9x Rent Day
    const rentDay = await renderVenueCard({
      venue: swagatVenue,
      userCards: defaultWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    assert.match(rentDay.container.textContent || '', /Bilt 9x Rent Day/);
    await rentDay.unmount();

    // Bilt + Amex Gold disabled -> Bilt +3x and Chase Sapphire in directive, zero Amex Gold / 4x MR
    const noBiltNoAmex = defaultWallet.map((c) =>
      c.id === 'bilt' || c.id === 'amex-gold' ? { ...c, enabled: false } : c
    );
    const disabled = await renderVenueCard({
      venue: swagatVenue,
      userCards: noBiltNoAmex,
      isRentDay: true,
      onHideVenue: () => {},
    });
    const disabledText = disabled.container.textContent || '';
    assert.match(disabledText, /Bilt \+3x/);
    assert.doesNotMatch(disabledText, /Bilt 6x|Bilt 9x Rent Day/);
    assert.match(disabledText, /Chase Sapphire/);
    assert.doesNotMatch(disabledText, /Amex Gold|4x MR/);
    await disabled.unmount();
  });

  it('renders dedicated Resy Rewards mechanic badge on expand and adapts to Amex Gold toggle', async () => {
    // With Amex Gold enabled
    const withAmex = await renderVenueCard({
      venue: resyVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const expandBtn = withAmex.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
    assert.equal(expandBtn.getAttribute('aria-expanded'), 'false');
    await act(async () => {
      expandBtn.click();
    });
    assert.equal(expandBtn.getAttribute('aria-expanded'), 'true');
    const expandedText = withAmex.container.textContent || '';
    assert.match(expandedText, /Book in Resy Rewards Tab/);
    assert.doesNotMatch(expandedText, /Pay Directly with Card/);
    assert.match(expandedText, /enrolled Amex Gold/i);
    await withAmex.unmount();

    // With Amex Gold disabled, Resy Rewards is not scored as the winning play; falls back to achievable Direct Card
    const noAmex = defaultWallet.map((c) => (c.id === 'amex-gold' ? { ...c, enabled: false } : c));
    const withoutAmex = await renderVenueCard({
      venue: resyVenue,
      userCards: noAmex,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const expandBtn2 = withoutAmex.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
    await act(async () => {
      expandBtn2.click();
    });
    const expandedText2 = withoutAmex.container.textContent || '';
    const topStripText2 = (withoutAmex.container.querySelector('article > div:first-child')?.textContent) || '';
    assert.match(topStripText2, /Chase Sapphire/);
    assert.doesNotMatch(topStripText2, /Book in Resy Rewards Tab|Amex Gold|4x MR|8x/);
    assert.doesNotMatch(expandedText2, /Amex Gold|8x/);
    await withoutAmex.unmount();
  });

  it('renders neutral direct-card prompt when all wallet cards are disabled', async () => {
    const emptyWallet = defaultWallet.map((c) => ({ ...c, enabled: false }));
    const rendered = await renderVenueCard({
      venue: directVenue,
      userCards: emptyWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const text = rendered.container.textContent || '';
    assert.match(text, /0% back/);
    assert.match(text, /No active cards in wallet/);
    assert.doesNotMatch(text, /Amex Gold|Bilt Card|Chase Sapphire|Robinhood/);
    await rendered.unmount();
  });

  it('fails closed on missing or false bilt.verified and keeps confirmed copy when verified is true', async () => {
    const baseBiltOnly: Venue = {
      ...directVenue,
      id: 'bilt-guard-check',
      name: 'Bilt Guard Bistro',
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    };

    for (const verified of [undefined, false] as const) {
      const venue: Venue = { ...baseBiltOnly, bilt: { ...baseBiltOnly.bilt!, verified } };
      const rendered = await renderVenueCard({
        venue,
        userCards: defaultWallet,
        isRentDay: false,
        includeUnverifiedBilt: true,
        onHideVenue: () => {},
      });
      try {
        const text = rendered.container.textContent || '';
        assert.match(text, /Confirm in Bilt App \+ Linked Card/);
        assert.match(text, /Bilt ~\+3x · Unverified/);
        assert.doesNotMatch(text, /Swipe Any Linked Card/);
      } finally {
        await rendered.unmount();
      }
    }

    const verifiedVenue: Venue = { ...baseBiltOnly, bilt: { ...baseBiltOnly.bilt!, verified: true } };
    const rendered = await renderVenueCard({
      venue: verifiedVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const text = rendered.container.textContent || '';
      assert.match(text, /Swipe Any Linked Card/);
      assert.match(text, /Bilt \+3x/);
      assert.doesNotMatch(text, /Unverified|Confirm in Bilt App/);
    } finally {
      await rendered.unmount();
    }
  });

  it('renders inline stack breakdown pills above the fold without expanding and hides them for stale hidden venues', async () => {
    const rendered = await renderVenueCard({
      venue: { ...swagatVenue, bilt: { ...swagatVenue.bilt!, verified: true } },
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const pills = rendered.container.querySelector('[data-stack-pills="true"]');
    assert.ok(pills, 'inline stack pills render without expanding the card');
    assert.match(pills.textContent || '', /Seated 30%/);
    assert.match(pills.textContent || '', /Bilt 3x/);
    assert.doesNotMatch(pills.textContent || '', /~Bilt 3x/);
    assert.match(pills.textContent || '', /Amex Gold 4x/);
    await rendered.unmount();

    const unverifiedOmitted = await renderVenueCard({
      venue: { ...swagatVenue, bilt: { ...swagatVenue.bilt!, verified: undefined } },
      userCards: defaultWallet,
      isRentDay: false,
      includeUnverifiedBilt: true,
      onHideVenue: () => {},
    });
    const unverifiedPills = unverifiedOmitted.container.querySelector('[data-stack-pills="true"]');
    assert.ok(unverifiedPills, 'inline stack pills fail closed when bilt.verified is omitted');
    assert.match(unverifiedPills.textContent || '', /~Bilt 3x/);
    await unverifiedOmitted.unmount();

    const rentDayProxy = await renderVenueCard({
      venue: {
        ...directVenue,
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
      },
      userCards: defaultWallet,
      isRentDay: true,
      includeUnverifiedBilt: true,
      onHideVenue: () => {},
    });
    const rentDayPills = rentDayProxy.container.querySelector('[data-stack-pills="true"]');
    assert.ok(rentDayPills, 'inline stack pills render for Rent Day + unverified Bilt proxy');
    assert.match(rentDayPills.textContent || '', /~Bilt 3x/);
    assert.match(rentDayPills.textContent || '', /Bilt Card 6x Rent Day/);
    await rentDayProxy.unmount();

    const hiddenFreshness = await renderVenueCard({
      venue: swagatVenue,
      userCards: defaultWallet,
      isRentDay: false,
      asOf: '2026-09-01',
      now: new Date('2026-12-11T12:00:00Z'),
      onHideVenue: () => {},
    });
    assert.equal(
      hiddenFreshness.container.querySelector('[data-stack-pills="true"]'),
      null,
      'inline stack pills are withheld when freshness is hidden'
    );
    await hiddenFreshness.unmount();
  });

  it('branches Seated mechanic badge on bookingRequired (Book in Seated vs Activate Monthly)', async () => {
    const bookingRequiredVenue: Venue = {
      ...swagatVenue,
      id: 'quality-bistro',
      name: 'Quality Bistro',
      seated: { available: true, rewardPercentage: 15, bookingRequired: true },
      bilt: undefined,
    };

    const requiredCard = await renderVenueCard({
      venue: bookingRequiredVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const collapsedText = requiredCard.container.textContent || '';
    assert.match(collapsedText, /Book in Seated \+ Linked Card/);
    assert.doesNotMatch(collapsedText, /Activate Monthly \+ Linked Card/);

    const expandBtn = requiredCard.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
    await act(async () => {
      expandBtn.click();
    });
    const expandedText = requiredCard.container.textContent || '';
    assert.match(expandedText, /Book in Seated \+ Linked Card/);
    assert.match(expandedText, /Book through the Seated app and pay with a linked card/i);
    assert.doesNotMatch(expandedText, /Activate Monthly \+ Linked Card/);
    await requiredCard.unmount();

    // Non-booking Seated venue preserves Activate Monthly + Linked Card
    const monthlyCard = await renderVenueCard({
      venue: swagatVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    const monthlyText = monthlyCard.container.textContent || '';
    assert.match(monthlyText, /Activate Monthly \+ Linked Card/);
    assert.doesNotMatch(monthlyText, /Book in Seated \+ Linked Card/);
    await monthlyCard.unmount();
  });

  it('routes venue title click to onShowDetails and shows compact Maps link when onShowDetails is provided', async () => {
    const shown: Venue[] = [];
    const expectedMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${swagatVenue.name} ${swagatVenue.address}`
    )}`;
    const { container, unmount } = await renderVenueCard({
      venue: swagatVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
      onShowDetails: (v) => shown.push(v),
    });

    try {
      const titleBtn = container.querySelector<HTMLButtonElement>('h2 button[type="button"]');
      assert.ok(titleBtn, 'venue heading renders a button when onShowDetails is provided');
      assert.equal(titleBtn.textContent?.trim(), swagatVenue.name);
      assert.equal(container.querySelector('h2 a'), null, 'heading does not render an anchor when onShowDetails is provided');

      await act(async () => {
        titleBtn.click();
      });
      assert.deepEqual(shown.map((v) => v.id), [swagatVenue.id], 'clicking venue title invokes onShowDetails');

      const mapsLink = container.querySelector<HTMLAnchorElement>(`a[aria-label="Open ${swagatVenue.name} in Google Maps"]`);
      assert.ok(mapsLink, 'compact Maps anchor renders when onShowDetails is provided');
      assert.equal(mapsLink.getAttribute('href'), expectedMapsUrl);
      assert.equal(mapsLink.getAttribute('target'), '_blank');
      assert.equal(mapsLink.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(mapsLink.textContent?.trim(), 'Maps');
    } finally {
      await unmount();
    }
  });

  it('renders direct Book link for valid bookingUrl, preserves Seated booking conflict, and omits Book for disallowed URLs', async () => {
    const bookableSeatedConflictVenue: Venue = {
      ...swagatVenue,
      bookingUrl: 'https://resy.com/cities/ny/swagat',
      seated: { available: true, rewardPercentage: 30, bookingRequired: true },
    };
    const validView = await renderVenueCard({
      venue: bookableSeatedConflictVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
      onShowDetails: () => {},
    });

    try {
      const bookLink = validView.container.querySelector<HTMLAnchorElement>(
        `a[aria-label="Book a table at ${bookableSeatedConflictVenue.name}"]`
      );
      assert.ok(bookLink, 'Book anchor renders for valid bookingUrl');
      assert.equal(bookLink.getAttribute('href'), 'https://resy.com/cities/ny/swagat');
      assert.equal(bookLink.getAttribute('target'), '_blank');
      assert.equal(bookLink.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(bookLink.textContent?.trim(), 'Book');
      assert.match(
        validView.container.textContent || '',
        /Seated requires in-app booking/i,
        'Seated booking conflict warning remains visible alongside Book link'
      );
    } finally {
      await validView.unmount();
    }

    for (const badBookingUrl of [undefined, '', '   ', 'javascript:alert(1)', 'data:text/html,hi']) {
      const badVenue: Venue = {
        ...swagatVenue,
        bookingUrl: badBookingUrl,
      };
      const badView = await renderVenueCard({
        venue: badVenue,
        userCards: defaultWallet,
        isRentDay: false,
        onHideVenue: () => {},
        onShowDetails: () => {},
      });
      try {
        const bookLink = badView.container.querySelector(`a[aria-label="Book a table at ${badVenue.name}"]`);
        assert.equal(bookLink, null, `Book anchor omitted for bookingUrl=${JSON.stringify(badBookingUrl)}`);
      } finally {
        await badView.unmount();
      }
    }
  });

  it('derives Bilt badge from winning card across non-Rent Day, Rent Day, custom Bilt, custom Amex, inKind, proxy, and empty wallet', async () => {
    const viaCarotaVenue: Venue = {
      id: 'via-carota',
      name: 'Via Carota',
      neighborhood: 'West Village',
      address: '51 Grove St, New York, NY',
      lat: 40.7331,
      lng: -74.0036,
      cuisine: 'Italian',
      priceRange: '$$$',
      description: 'Beloved West Village trattoria.',
      hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
      bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
    };

    const customBiltVenue: Venue = {
      ...viaCarotaVenue,
      id: 'bilt-4x-spot',
      name: 'Bilt 4x Spot',
      bilt: { available: true, baseMultiplier: 4, isNeighborhoodPartner: true, verified: true },
    };

    const inKindBiltVenue: Venue = {
      ...viaCarotaVenue,
      id: 'inkind-bilt-spot',
      name: 'inKind Bilt Spot',
      inKind: { available: true, bonusPercentage: 25 },
      bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true },
    };

    const proxyBiltVenue: Venue = {
      ...swagatVenue,
      id: 'proxy-bilt-spot',
      name: 'Proxy Bilt Spot',
      seated: undefined,
      bilt: {
        available: true,
        baseMultiplier: 3,
        isNeighborhoodPartner: true,
        source: 'rewards-network-proxy',
        verified: false,
      },
    };

    // 1. Bilt winning on non-Rent Day (Amex Gold & CSR disabled -> Bilt 3x wins -> Bilt 6x)
    const biltOnlyWallet = defaultWallet.map((c) =>
      c.id === 'bilt' ? { ...c, enabled: true } : { ...c, enabled: false }
    );
    const biltNonRentDay = await renderVenueCard({
      venue: swagatVenue,
      userCards: biltOnlyWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const text = biltNonRentDay.container.textContent || '';
      assert.match(text, /Bilt 6x/);
      assert.doesNotMatch(text, /Bilt \+3x|Rent Day/);
    } finally {
      await biltNonRentDay.unmount();
    }

    // 2. Rent Day with Bilt winning on 5x Bilt venue -> Bilt 11x Rent Day with amber highlight
    const viaCarotaRentDay = await renderVenueCard({
      venue: viaCarotaVenue,
      userCards: defaultWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(viaCarotaRentDay.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders Bilt badge on Rent Day');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt 11x Rent Day');
      assert.ok(biltBadge.className.includes('bg-amber-500/20'), 'applies amber Rent Day highlight');
    } finally {
      await viaCarotaRentDay.unmount();
    }

    // 3. Custom Bilt card (5x) winning on 4x Bilt venue with preset Bilt disabled -> Bilt 9x
    const customBiltWallet: CardProfile[] = [
      ...defaultWallet.map((c) => (c.id === 'bilt' ? { ...c, enabled: false } : c)),
      {
        id: 'custom-bilt-5x',
        name: 'Custom Bilt Dining',
        diningMultiplier: 5,
        pointType: 'Bilt Points',
        enabled: true,
        isCustom: true,
      },
    ];
    const customBiltCard = await renderVenueCard({
      venue: customBiltVenue,
      userCards: customBiltWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(customBiltCard.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders Bilt badge for custom Bilt card');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt 9x');
      assert.ok(!biltBadge.className.includes('bg-amber-500/20'), 'does not apply Rent Day highlight');
    } finally {
      await customBiltCard.unmount();
    }

    // 4. Custom Amex card (6x MR = 12%) beating Bilt (6x = 10.8%) on Rent Day -> Bilt +5x without Rent Day highlight
    const rentDayBeaterWallet: CardProfile[] = [
      ...defaultWallet,
      {
        id: 'custom-amex-6x',
        name: 'Custom Amex 6x',
        diningMultiplier: 6,
        pointType: 'Amex MR',
        enabled: true,
        isCustom: true,
      },
    ];
    const rentDayBeater = await renderVenueCard({
      venue: viaCarotaVenue,
      userCards: rentDayBeaterWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(rentDayBeater.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders Bilt badge when custom Amex beats Bilt on Rent Day');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt +5x');
      assert.ok(!biltBadge.className.includes('bg-amber-500/20'), 'omits amber Rent Day highlight when Bilt did not win');
    } finally {
      await rentDayBeater.unmount();
    }

    // 5. inKind winning on a Bilt venue on Rent Day -> Bilt +5x without Rent Day highlight
    const inKindWin = await renderVenueCard({
      venue: inKindBiltVenue,
      userCards: defaultWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(inKindWin.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders Bilt badge when inKind wins on Rent Day');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt +5x');
      assert.ok(!biltBadge.className.includes('bg-amber-500/20'), 'omits Rent Day highlight when inKind wins');
    } finally {
      await inKindWin.unmount();
    }

    // 6. Unverified Bilt proxy listing: Amex Gold wins -> ~+3x · Unverified; Bilt wins on Rent Day -> ~9x Rent Day · Unverified
    const proxyNonRent = await renderVenueCard({
      venue: proxyBiltVenue,
      userCards: defaultWallet,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(proxyNonRent.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders unverified proxy Bilt badge');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt ~+3x · Unverified');
      assert.match(biltBadge.getAttribute('title') || '', /Unverified Rewards Network proxy listing/);
    } finally {
      await proxyNonRent.unmount();
    }

    const proxyRentDay = await renderVenueCard({
      venue: proxyBiltVenue,
      userCards: defaultWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      const biltBadge = Array.from(proxyRentDay.container.querySelectorAll('span')).find((el) =>
        /^Bilt /.test(el.textContent?.trim() || '')
      );
      assert.ok(biltBadge, 'renders unverified proxy Bilt badge on Rent Day');
      assert.equal(biltBadge.textContent?.trim(), 'Bilt ~9x Rent Day · Unverified');
      assert.match(biltBadge.getAttribute('title') || '', /Unverified Rewards Network proxy listing/);
    } finally {
      await proxyRentDay.unmount();
    }

    // 7. All cards disabled -> Bilt +3x (Swagat) and Bilt +5x (Via Carota)
    const emptyWallet = defaultWallet.map((c) => ({ ...c, enabled: false }));
    const disabledSwagat = await renderVenueCard({
      venue: swagatVenue,
      userCards: emptyWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      assert.match(disabledSwagat.container.textContent || '', /Bilt \+3x/);
      assert.doesNotMatch(disabledSwagat.container.textContent || '', /Bilt 6x|Bilt 9x/);
    } finally {
      await disabledSwagat.unmount();
    }

    const disabledViaCarota = await renderVenueCard({
      venue: viaCarotaVenue,
      userCards: emptyWallet,
      isRentDay: true,
      onHideVenue: () => {},
    });
    try {
      assert.match(disabledViaCarota.container.textContent || '', /Bilt \+5x/);
      assert.doesNotMatch(disabledViaCarota.container.textContent || '', /Bilt 8x|Bilt 11x/);
    } finally {
      await disabledViaCarota.unmount();
    }

    // 8. Precomputed stack without recommendedCardId falls back to recommendedCard name matching
    const fullStack = calculateBestStack(viaCarotaVenue, defaultWallet, true);
    const { recommendedCardId: _omitted, ...legacyStack }: Recommendation = fullStack;
    const legacyRender = await renderVenueCard({
      venue: viaCarotaVenue,
      userCards: defaultWallet,
      isRentDay: true,
      stack: legacyStack,
      onHideVenue: () => {},
    });
    try {
      assert.match(legacyRender.container.textContent || '', /Bilt 11x Rent Day/);
    } finally {
      await legacyRender.unmount();
    }
  });

  it('uses winning custom Amex MR card in Resy Rewards mechanic copy without duplicating "card"', async () => {
    const customAmexNoSuffix: CardProfile[] = [
      ...defaultWallet,
      {
        id: 'custom-amex-5x',
        name: 'Amex Platinum Dining',
        diningMultiplier: 5,
        pointType: 'Amex MR',
        enabled: true,
        isCustom: true,
      },
    ];
    const rendered1 = await renderVenueCard({
      venue: resyVenue,
      userCards: customAmexNoSuffix,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const expandBtn = rendered1.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
      await act(async () => {
        expandBtn.click();
      });
      const text = rendered1.container.textContent || '';
      assert.match(text, /pay with your enrolled Amex Platinum Dining card/);
      assert.doesNotMatch(text, /enrolled Amex Gold/i);
    } finally {
      await rendered1.unmount();
    }

    const customAmexWithCardSuffix: CardProfile[] = [
      ...defaultWallet,
      {
        id: 'custom-amex-card-5x',
        name: 'Amex Centurion Card',
        diningMultiplier: 5,
        pointType: 'Amex MR',
        enabled: true,
        isCustom: true,
      },
    ];
    const rendered2 = await renderVenueCard({
      venue: resyVenue,
      userCards: customAmexWithCardSuffix,
      isRentDay: false,
      onHideVenue: () => {},
    });
    try {
      const expandBtn = rendered2.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
      await act(async () => {
        expandBtn.click();
      });
      const text = rendered2.container.textContent || '';
      assert.match(text, /pay with your enrolled Amex Centurion Card(?!\s+card)/i);
      assert.doesNotMatch(text, /Card card/i);
    } finally {
      await rendered2.unmount();
    }

    // Fallback when precomputed Resy stack has no matching enabled card in userCards
    const precomputedResyStack = calculateBestStack(resyVenue, defaultWallet, false);
    const renderedFallback = await renderVenueCard({
      venue: resyVenue,
      userCards: defaultWallet.map((c) => ({ ...c, enabled: false })),
      isRentDay: false,
      stack: precomputedResyStack,
      onHideVenue: () => {},
    });
    try {
      const expandBtn = renderedFallback.container.querySelector('button[aria-expanded]') as HTMLButtonElement;
      await act(async () => {
        expandBtn.click();
      });
      const text = renderedFallback.container.textContent || '';
      assert.match(text, /pay with an enrolled Amex card/);
    } finally {
      await renderedFallback.unmount();
    }
  });

  it('fails closed on missing or false bilt.verified and shows Proxy Listing warning only when includeUnverifiedBilt is enabled', async () => {
    const missingVerifiedBiltVenue: Venue = {
      ...swagatVenue,
      id: 'proxy-bilt-venue',
      name: 'Proxy Bilt Bistro',
      seated: { available: true, rewardPercentage: 18, bookingRequired: false },
      inKind: { available: true, bonusPercentage: 20 },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    };

    // Default (includeUnverifiedBilt: false): Seated (14% + 8% = 22%) wins over inKind (17.3%), Bilt chip shows ~+3x · Unverified, no Proxy Listing warning
    const defaultCard = await renderVenueCard({
      venue: missingVerifiedBiltVenue,
      userCards: defaultWallet,
      isRentDay: false,
      includeUnverifiedBilt: false,
      onHideVenue: () => {},
    });
    const defaultText = defaultCard.container.textContent || '';
    assert.match(defaultText, /Bilt ~\+3x · Unverified/);
    assert.match(defaultText, /22%/);
    assert.doesNotMatch(defaultText, /Unverified Bilt proxy/);
    await defaultCard.unmount();

    // Opt-in (includeUnverifiedBilt: true): Seated+Bilt (14% + 8% + 5.4% = 27.4%) wins and displays Proxy Listing warning
    const optInCard = await renderVenueCard({
      venue: missingVerifiedBiltVenue,
      userCards: defaultWallet,
      isRentDay: false,
      includeUnverifiedBilt: true,
      onHideVenue: () => {},
    });
    const optInText = optInCard.container.textContent || '';
    assert.match(optInText, /Bilt ~\+3x · Unverified/);
    assert.match(optInText, /27\.4%/);
    assert.match(optInText, /Unverified Bilt proxy/);
    await optInCard.unmount();
  });

  it('displays total-bill normalization caption with active tip percentage and F&B scope in expanded breakdown', async () => {
    const inKindVenue: Venue = {
      ...directVenue,
      id: 'inkind-spot',
      name: 'inKind Bistro',
      inKind: { available: true, bonusPercentage: 20 },
    };
    const rendered = await renderVenueCard({
      venue: inKindVenue,
      userCards: defaultWallet,
      isRentDay: false,
      tipPercent: 25,
      onHideVenue: () => {},
    });
    const expandBtn = rendered.container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
    await act(async () => expandBtn.click());
    const expandedText = rendered.container.textContent || '';
    assert.match(expandedText, /Effective return on total bill \(8\.875% NYC tax \+ 25% tip\)/);
    assert.match(expandedText, /inKind covers pre-tax F&B only; card earn applies to tax & tip/i);
    await rendered.unmount();
  });

  it('normalizes raw neighborhood aliases, shows Area only for approximateLocation venues, and avoids duplicated venue names in Maps URLs', async () => {
    const approxVenue: Venue = {
      ...baseVenue,
      id: 'v-sweet-graffiti',
      name: 'Sweet Graffiti',
      neighborhood: 'Flatiron',
      address: 'Sweet Graffiti, Flatiron & NoMad, New York, NY',
      approximateLocation: true,
    };

    const { container, cleanup } = await renderCard(approxVenue, 0.2);
    try {
      const text = container.textContent ?? '';
      assert.match(text, /Flatiron & NoMad/, 'VenueCard renders normalized neighborhood name');
      assert.match(text, /Area only/, 'VenueCard renders Area only for approximateLocation venues');
      assert.doesNotMatch(text, /0\.2\s*mi/, 'VenueCard does not render fake distance for approximateLocation venues');

      const link = container.querySelector('a[data-venue-primary-link]');
      assert.ok(link, 'primary Maps link exists');
      const href = link.getAttribute('href') ?? '';
      assert.equal(
        href,
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sweet Graffiti Flatiron & NoMad, New York, NY')}`
      );
    } finally {
      await cleanup();
    }
  });

  it('omits distance badge and extra bullet separator when distance is undefined for approximate-coordinate venues', async () => {
    const approximateBlackbirdVenue: Venue = {
      ...baseVenue,
      id: 'bb-lic-approx',
      name: 'LIC Blackbird Spot',
      neighborhood: 'Long Island City',
      lat: 40.758,
      lng: -73.9855,
      coordinatesApproximate: true,
      seated: undefined,
      bilt: undefined,
      blackbird: { available: true, flyEarn: 200, perkTitle: '200 $FLY per visit + Tier Rewards' },
    };

    const { container, cleanup } = await renderCard(approximateBlackbirdVenue, undefined);
    try {
      const distanceBadges = Array.from(container.querySelectorAll('span.font-mono')).filter((el) =>
        /Steps away|\d+\.\d+\s*mi/.test(el.textContent ?? '')
      );
      assert.equal(distanceBadges.length, 0, 'no distance badge renders when distance is undefined');

      const openSpan = Array.from(container.querySelectorAll('span')).find(
        (el) => el.textContent?.trim() === 'Open Now'
      );
      assert.ok(openSpan, 'Open Now status renders');
      const metadataRow = openSpan.parentElement!;
      const bullets = Array.from(metadataRow.querySelectorAll('span')).filter(
        (el) => el.textContent?.trim() === '•'
      );
      assert.equal(bullets.length, 1, 'exactly one bullet separator between neighborhood and Open Now');
    } finally {
      await cleanup();
    }
  });

  it('shows Rent Day crossover note only on Direct Card when Rent Day is active, with tax/tip-derived F&B check threshold', async () => {
    const activeRentDayNow = new Date('2026-12-01T17:00:00Z');
    const expiredRentDayNow = new Date('2027-01-02T17:00:00Z');

    // 1. Direct Card at $550 check (default 8.875% tax + 20% tip -> $708.81 total bill > $692.31):
    //    Gold wins and crossover note prints the ~$537 F&B check threshold, not $692.
    const directAt550 = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 550,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directAt550.container.textContent || '';
      assert.match(text, /Amex Gold beats capped Bilt above \$537 check/);
      assert.doesNotMatch(text, /above \$692/);
    } finally {
      await directAt550.unmount();
    }

    // 2. Direct Card at $650 check with 0% tip (8.875% tax -> $707.69 total bill):
    //    Threshold adjusts to $635 check.
    const directZeroTip = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 650,
      tipPercent: 0,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directZeroTip.container.textContent || '';
      assert.match(text, /Amex Gold beats capped Bilt above \$635 check/);
    } finally {
      await directZeroTip.unmount();
    }

    // 3. Direct Card at $500 check (default tax + tip -> $644.38 < $692.31):
    //    Bilt still wins, so crossover note does not render.
    const directBelowThreshold = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 500,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directBelowThreshold.container.textContent || '';
      assert.doesNotMatch(text, /beats capped Bilt/);
    } finally {
      await directBelowThreshold.unmount();
    }

    // 4. Direct Card at $750 check AFTER Rent Day double points expire (isRentDayBoosted is false):
    //    Crossover note must not render.
    const directExpired = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 750,
      now: expiredRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directExpired.container.textContent || '';
      assert.doesNotMatch(text, /beats capped Bilt/);
    } finally {
      await directExpired.unmount();
    }

    // 5. Non-Direct-Card winning stacks (inKind, Seated, Blackbird) at $750 check on Rent Day:
    //    Gold is only the leftover/attached card, not the winning Direct Card call -> note suppressed.
    const inKindVenue: Venue = {
      ...directVenue,
      id: 'inkind-crossover-test',
      name: 'inKind Crossover Spot',
      inKind: { available: true, bonusPercentage: 20 },
    };
    const blackbirdVenue: Venue = {
      ...directVenue,
      id: 'blackbird-crossover-test',
      name: 'Blackbird Crossover Spot',
      blackbird: { available: true, flyEarn: 200 },
    };

    for (const nonDirectVenue of [inKindVenue, swagatVenue, blackbirdVenue]) {
      const rendered = await renderVenueCard({
        venue: nonDirectVenue,
        userCards: defaultWallet,
        isRentDay: true,
        checkDollars: 750,
        now: activeRentDayNow,
        onHideVenue: () => {},
      });
      try {
        const text = rendered.container.textContent || '';
        assert.doesNotMatch(
          text,
          /beats capped Bilt/,
          `suppresses Rent Day crossover note when ${nonDirectVenue.name} wins via a non-Direct-Card platform`
        );
      } finally {
        await rendered.unmount();
      }
    }

    // 6. Custom valuations (Bilt Points = 2.0cpp -> crossover at $1,000 total bill / $775 check):
    //    At $800 check, Gold wins and displays $775 check threshold (not hardcoded $537).
    const customValuations = {
      'Amex MR': 2.0,
      'Chase UR': 2.0,
      'Bilt Points': 2.0,
      'CapOne Miles': 1.8,
      'Cash Back': 1.0,
    };
    const directCustomVal = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 800,
      valuations: customValuations,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directCustomVal.container.textContent || '';
      assert.match(text, /Amex Gold beats capped Bilt above \$775 check/);
      assert.doesNotMatch(text, /above \$537/);
    } finally {
      await directCustomVal.unmount();
    }

    // 7. Amex Gold disabled -> Chase Sapphire Reserve wins at $2,500 check and shows its own name & threshold.
    const noAmexWallet: CardProfile[] = defaultWallet.map((c) =>
      c.id === 'amex-gold' ? { ...c, enabled: false } : c
    );
    const directCsr = await renderVenueCard({
      venue: directVenue,
      userCards: noAmexWallet,
      isRentDay: true,
      checkDollars: 2500,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directCsr.container.textContent || '';
      assert.match(text, /Chase Sapphire beats capped Bilt above \$2327 check/);
    } finally {
      await directCsr.unmount();
    }

    // 8. Low Bilt valuation (1.3cpp -> boosted Bilt 7.8% < Amex Gold 8.0% at all check sizes):
    //    At $300 check, Gold wins outright without any crossover -> note must stay hidden.
    const lowBiltValuations = {
      ...customValuations,
      'Bilt Points': 1.3,
    };
    const directLowBilt = await renderVenueCard({
      venue: directVenue,
      userCards: defaultWallet,
      isRentDay: true,
      checkDollars: 300,
      valuations: lowBiltValuations,
      now: activeRentDayNow,
      onHideVenue: () => {},
    });
    try {
      const text = directLowBilt.container.textContent || '';
      assert.doesNotMatch(text, /beats capped Bilt/);
    } finally {
      await directLowBilt.unmount();
    }
  });
});
