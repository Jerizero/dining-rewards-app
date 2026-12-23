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
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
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
    const valueIdx = text.indexOf('~43% back');
    const directiveIdx = text.indexOf('Activate in Seated monthly, pay with Amex Gold (linked in Bilt for +3x)');
    const nameIdx = text.indexOf('Swagat');

    assert.ok(valueIdx >= 0, 'renders effectiveValue');
    assert.ok(directiveIdx > valueIdx, 'renders directive after effectiveValue');
    assert.ok(nameIdx > directiveIdx, 'renders venue name below the top best-play strip');
    assert.match(text, /Bilt 6x/);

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
});
