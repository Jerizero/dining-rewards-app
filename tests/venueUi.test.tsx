import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VenueCard } from '../src/components/VenueCard';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import type { CardProfile, Venue } from '../src/types';
import type { PointValuations } from '../src/types';

const cards: CardProfile[] = [
  { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
];

const swagatVenue: Venue = {
  id: 'swagat',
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
  bookingUrl: 'https://resy.com/cities/ny/swagat',
};

async function withMounted(el: React.ReactElement, check: (container: HTMLDivElement) => Promise<void> | void) {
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

describe('VenueCard and VenueDetailModal freshness gating, caps, and conflicts', () => {
  it('withholds all reward percentages in VenueCard when catalog is older than 45 days', async () => {
    await withMounted(
      <VenueCard venue={swagatVenue} userCards={cards} isRentDay onHideVenue={() => {}} asOf="2026-10-15" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /%/, 'stale VenueCard must not display any reward percentage');
        assert.match(text, /too stale to show\. Re-verify before relying/i);
      }
    );
  });

  it('withholds all reward percentages in VenueCard when offer expiresAt is in the past', async () => {
    const expiredVenue: Venue = {
      ...swagatVenue,
      seated: undefined,
      bilt: undefined,
      inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
    };
    await withMounted(
      <VenueCard venue={expiredVenue} userCards={cards} isRentDay={false} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /%/, 'expired VenueCard must not display any reward percentage');
        assert.match(text, /Re-verify before relying/i);
      }
    );
  });

  it('renders inline Rent Day cap and conflict pills and expanded crossover details in VenueCard', async () => {
    await withMounted(
      <VenueCard venue={swagatVenue} userCards={cards} isRentDay onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      async (container) => {
        const collapsedText = container.textContent ?? '';
        assert.match(collapsedText, /1,000 pt cap \(\$333 max\)/);
        assert.match(collapsedText, /Conflict: inKind forfeits Bilt & Seated/);

        const expandBtn = container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
        assert.ok(expandBtn, 'expand button exists');
        await act(async () => expandBtn.click());

        const expandedText = container.textContent ?? '';
        assert.match(expandedText, /\$333\.33/);
        assert.match(expandedText, /\$692\.31/);
        assert.match(expandedText, /Amex Gold/);
        assert.match(expandedText, /Pay in-app with inKind OR swipe a linked card/);
      }
    );
  });

  it('withholds all reward percentages in VenueDetailModal when stale', async () => {
    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay onClose={() => {}} asOf="2026-10-15" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /%/, 'stale VenueDetailModal must not display any reward percentage');
        assert.match(text, /Re-verify before relying/i);
      }
    );
  });

  it('groups stackable vs mutually exclusive actions and shows Rent Day cap in VenueDetailModal', async () => {
    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /1,000 pt cap/);
        assert.match(text, /\$333\.33/);
        assert.match(text, /\$692\.31/);
        assert.match(text, /Stackable with card/i);
        assert.match(text, /Mutually exclusive/i);
        assert.match(text, /forfeits card-linked Bilt & Seated rewards/i);
      }
    );
  });

  it('does not render mutually exclusive panel when inKind overlaps only with Blackbird', async () => {
    const inKindBlackbird: Venue = {
      ...swagatVenue,
      seated: undefined,
      bilt: undefined,
      blackbird: { available: true, flyEarn: 50 },
    };
    await withMounted(
      <VenueDetailModal venue={inKindBlackbird} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-12T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /Mutually exclusive/i);
        assert.doesNotMatch(text, /forfeits card-linked/i);
      }
    );
  });

  it('hides stale individual offers and their dates in VenueDetailModal when another offer is fresh', async () => {
    const mixedStale: Venue = {
      ...swagatVenue,
      seated: undefined,
      inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-09-01' },
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    };
    await withMounted(
      <VenueDetailModal venue={mixedStale} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-12T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /20%/);
        assert.doesNotMatch(text, /Sep 1, 2026/);
        assert.doesNotMatch(text, /Mutually exclusive/i);
        assert.match(text, /Dec 6, 2026/);
        assert.match(text, /Bilt/);
      }
    );
  });

  it('deduplicates inKind exclusivity warning to once, omits chevrons on static rows, filters template-echo descriptions, and shows header Directions/Book links', async () => {
    const boilerplateVenue: Venue = {
      ...swagatVenue,
      description: 'Swagat in Upper West Side offering signature Indian fare. Rated 4.3 stars.',
    };
    await withMounted(
      <VenueDetailModal venue={boilerplateVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /offering signature Indian fare/i, 'template-echo description is hidden in modal');

        const exclusivityMatches = text.match(/forfeits card-linked/gi) ?? [];
        assert.equal(exclusivityMatches.length, 1, 'exclusivity warning renders exactly once');

        const staticRows = Array.from(container.querySelectorAll('li > div'));
        assert.equal(staticRows.length, 3, 'Seated, Bilt, and inKind render as static div rows');
        for (const row of staticRows) {
          assert.equal(row.querySelector('svg'), null, 'static action rows render without ChevronRight or any SVG');
        }

        const headerLinks = Array.from(container.querySelectorAll('a'));
        const directionsLink = headerLinks.find((a) => a.textContent?.trim() === 'Directions');
        const bookLink = headerLinks.find((a) => a.textContent?.trim() === 'Book');
        assert.ok(directionsLink, 'Directions link renders in modal header');
        assert.equal(directionsLink.getAttribute('target'), '_blank');
        assert.equal(directionsLink.getAttribute('rel'), 'noopener noreferrer');
        assert.ok(directionsLink.querySelector('svg'), 'Directions link displays external icon');
        assert.ok(bookLink, 'valid Book link renders in modal header');
        assert.equal(bookLink.getAttribute('href'), swagatVenue.bookingUrl);
        assert.equal(bookLink.getAttribute('rel'), 'noopener noreferrer');
      }
    );

    const invalidBookStaleVenue: Venue = {
      ...swagatVenue,
      bookingUrl: 'javascript:alert(1)',
    };
    await withMounted(
      <VenueDetailModal venue={invalidBookStaleVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-10-15" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const links = Array.from(container.querySelectorAll('a'));
        assert.ok(links.some((a) => a.textContent?.trim() === 'Directions'), 'Directions stays visible when stale');
        assert.equal(links.some((a) => a.textContent?.trim() === 'Book'), false, 'invalid bookingUrl never renders a Book link');
      }
    );
  });

  it('falls back to calculateRankedStacks when an empty rankedStacks array is passed', async () => {
    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay rankedStacks={[]} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Swagat/);
        assert.match(text, /1,000 pt cap/);
      }
    );
  });

  it('aligns Best way to pay and Next actions under custom valuations and custom cards', async () => {
    const biltOnlyVenue: Venue = { ...swagatVenue, inKind: undefined, seated: undefined, bilt: { available: true, baseMultiplier: 3, verified: true } };
    const resyVenue: Venue = { ...biltOnlyVenue, resyRewards: { available: true, bonusMultiplier: 4 } };
    const cash1c: PointValuations = { 'Amex MR': 1, 'Bilt Points': 1, 'Chase UR': 1, 'CapOne Miles': 1, 'Cash Back': 1 };
    const cashWallet: CardProfile[] = [
      { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
      { id: 'custom-cash', name: 'Custom 5% Cash', diningMultiplier: 5, pointType: 'Cash Back', enabled: true },
    ];
    await withMounted(
      <VenueDetailModal venue={biltOnlyVenue} userCards={cashWallet} isRentDay={false} valuations={cash1c} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Recommended card:\s*Custom 5% Cash/);
        assert.match(text, /Pay with Custom 5% Cash linked in Bilt/);
      }
    );
    const customAmex: CardProfile[] = [{ id: 'custom-amex', name: 'Custom Amex Dining', diningMultiplier: 5, pointType: 'Amex MR', enabled: true }];
    await withMounted(
      <VenueDetailModal venue={resyVenue} userCards={customAmex} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Recommended card:\s*Custom Amex Dining/);
        assert.match(text, /up to 9x total on Custom Amex Dining/);
      }
    );
  });

  it('displays total-bill normalization caption with active tip rate and F&B scope in Best way to pay and Compare all programs', async () => {
    await withMounted(
      <VenueDetailModal
        venue={swagatVenue}
        userCards={cards}
        isRentDay={false}
        tipPercent={18}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Effective return on total bill \(8\.875% NYC tax \+ 18% tip\)/);
        assert.match(text, /Seated earns on pre-tax F&B only; card & Bilt earn on total bill/i);
        assert.match(text, /Pre-tax F&B programs \(inKind, Seated, Resy Rewards\) are normalized to total spend/i);
      }
    );
  });

  it('hides unverified Bilt action row and inKind-vs-Bilt conflict banner by default and restores both when includeUnverifiedBilt is enabled', async () => {
    const inKindAndUnverifiedBilt: Venue = {
      ...swagatVenue,
      id: 'death-and-co-test',
      name: 'Death & Co',
      seated: undefined,
      inKind: { available: true, bonusPercentage: 20 },
      bilt: {
        available: true,
        baseMultiplier: 3,
        isNeighborhoodPartner: true,
        source: 'rewards-network-proxy',
        verified: false,
      },
    };

    // Default mode (includeUnverifiedBilt: false): VenueDetailModal omits Bilt action and inKind-vs-Bilt split banner
    await withMounted(
      <VenueDetailModal
        venue={inKindAndUnverifiedBilt}
        userCards={cards}
        isRentDay={false}
        includeUnverifiedBilt={false}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Save 20% upfront with inKind/);
        assert.doesNotMatch(text, /Mutually exclusive/i);
        assert.doesNotMatch(text, /forfeits card-linked/i);
        assert.doesNotMatch(text, /Confirm enrollment in the Bilt app/i);
        const actionPrograms = Array.from(container.querySelectorAll('li > div span.font-semibold')).map((el) =>
          el.textContent?.trim()
        );
        assert.deepEqual(actionPrograms, ['inKind']);
      }
    );

    // Default mode: VenueCard omits inKind-vs-Bilt conflict pill
    await withMounted(
      <VenueCard
        venue={inKindAndUnverifiedBilt}
        userCards={cards}
        isRentDay={false}
        includeUnverifiedBilt={false}
        onHideVenue={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /Conflict: inKind forfeits Bilt/i);
      }
    );

    // Opt-in mode (includeUnverifiedBilt: true): VenueDetailModal restores proxy Bilt action row and inKind-vs-Bilt banner
    await withMounted(
      <VenueDetailModal
        venue={inKindAndUnverifiedBilt}
        userCards={cards}
        isRentDay={false}
        includeUnverifiedBilt={true}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Mutually exclusive/i);
        assert.match(text, /forfeits card-linked Bilt rewards/i);
        assert.match(text, /Confirm enrollment in the Bilt app \(proxy listing\)/i);
        const actionPrograms = Array.from(container.querySelectorAll('li > div span.font-semibold')).map((el) =>
          el.textContent?.trim()
        );
        assert.deepEqual(actionPrograms, ['Bilt', 'inKind']);
      }
    );

    // Opt-in mode: VenueCard restores inKind-vs-Bilt conflict pill
    await withMounted(
      <VenueCard
        venue={inKindAndUnverifiedBilt}
        userCards={cards}
        isRentDay={false}
        includeUnverifiedBilt={true}
        onHideVenue={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Conflict: inKind forfeits Bilt/i);
      }
    );
  });
});
