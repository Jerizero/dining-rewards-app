import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { MapErrorBoundary } from '../src/components/MapErrorBoundary';
import { VenueCard } from '../src/components/VenueCard';
import { VenueCompareTable } from '../src/components/VenueCompareTable';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { EmptyStateRecovery, type RelaxableFilterKind } from '../src/components/EmptyStateRecovery';
import { HiddenPlacesModal } from '../src/components/HiddenPlacesModal';
import { RewardAlertPills } from '../src/components/RewardAlerts';
import { StackPills } from '../src/components/StackPills';
import VenueMapView from '../src/components/VenueMapView';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { calculateBestStack, hasEstimatedHours } from '../src/utils/calculator';
import { normalizeNeighborhood } from '../src/utils/neighborhoods';
import { VIEW_STATE_KEY, clearAppStorage } from '../src/utils/storage';
import { extractRewardAlerts } from '../src/utils/rewardAlerts';
import { getPaymentMechanicLabel } from '../src/utils/venueDisplay';
import type { CardProfile, ProgramConflict, Recommendation, StackComponent, Venue } from '../src/types';
import type { PointValuations } from '../src/types';
import { createFilterBarProps } from './testFixtures';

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

  it('formats integer ratings with .toFixed(1) in VenueDetailModal, omits zero/missing ratings, and uses navy-slate modal chrome', async () => {
    const ratedVenue: Venue = {
      ...swagatVenue,
      rating: 4,
      reviewCount: 88,
    };
    await withMounted(
      <VenueDetailModal venue={ratedVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-12T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /4\.0\s*\(88\)/, 'formats integer rating 4 as 4.0 (88)');
        const starSvg = container.querySelector('svg.fill-current');
        assert.ok(starSvg, 'renders filled Lucide Star icon');
        assert.equal(starSvg.getAttribute('aria-hidden'), 'true');

        const title = container.querySelector('#venue-detail-title');
        assert.ok(title?.className.includes('font-display'), 'modal title uses font-display serif styling');
        const sheet = container.querySelector('[tabindex="-1"]');
        assert.ok(sheet?.className.includes('bg-[#141923]'), 'modal sheet uses #141923 surface');
        assert.ok(sheet?.className.includes('border-slate-700/80'), 'modal sheet uses slate border');
        assert.ok(sheet?.className.includes('rounded-t-2xl'), 'modal sheet uses rounded-t-2xl');
      }
    );

    for (const rating of [0, undefined]) {
      const unratedVenue: Venue = { ...swagatVenue, rating, reviewCount: undefined };
      await withMounted(
        <VenueDetailModal venue={unratedVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-12T12:00:00Z')} />,
        (container) => {
          assert.equal(container.querySelectorAll('svg.fill-current').length, 0, 'omits Star icon when rating is zero or missing');
          assert.doesNotMatch(container.textContent ?? '', /0\.0/, 'does not display 0.0 rating');
        }
      );
    }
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

        const partnerLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('li > a'));
        assert.equal(partnerLinks.length, 3, 'Seated, Bilt, and inKind render as official partner portal links');
        for (const link of partnerLinks) {
          assert.equal(link.getAttribute('target'), '_blank');
          assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
          assert.ok(link.querySelector('svg'), 'linked partner action rows display external icon');
        }
        const staticRows = Array.from(container.querySelectorAll('li > div'));
        for (const row of staticRows) {
          assert.equal(row.querySelector('svg'), null, 'static action rows render without ChevronRight or any SVG');
        }

        const headerLinks = Array.from(container.querySelectorAll('a'));
        const directionsLink = headerLinks.find((a) => a.textContent?.trim() === 'Directions');
        const bookLink = headerLinks.find((a) => a.textContent?.trim() === 'Book on Resy');
        assert.ok(directionsLink, 'Directions link renders in modal header');
        assert.equal(directionsLink.getAttribute('target'), '_blank');
        assert.equal(directionsLink.getAttribute('rel'), 'noopener noreferrer');
        assert.ok(directionsLink.querySelector('svg'), 'Directions link displays external icon');
        assert.ok(bookLink, 'valid Book on Resy link renders in modal header');
        assert.equal(bookLink.getAttribute('href'), swagatVenue.bookingUrl);
        assert.equal(bookLink.getAttribute('rel'), 'noopener noreferrer');
        const bookAriaLabel = bookLink.getAttribute('aria-label') ?? '';
        assert.equal(bookAriaLabel, `Book on Resy for ${swagatVenue.name}`);
        assert.ok(
          bookAriaLabel.toLowerCase().includes((bookLink.textContent ?? '').trim().toLowerCase()),
          'modal Book link satisfies WCAG 2.5.3 Label in Name'
        );
      }
    );

    const directBookVenue: Venue = {
      ...swagatVenue,
      bookingUrl: 'https://www.gigino-trattoria.com/reservations/',
    };
    await withMounted(
      <VenueDetailModal venue={directBookVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const bookLink = Array.from(container.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Book');
        assert.ok(bookLink, 'direct restaurant booking URL renders plain Book fallback label');
        assert.equal(bookLink.getAttribute('href'), 'https://www.gigino-trattoria.com/reservations/');
        assert.equal(bookLink.getAttribute('aria-label'), `Book for ${swagatVenue.name}`);
      }
    );

    for (const badBookingUrl of ['javascript:alert(1)', 'https://www.yelp.com/biz/tavola-new-york', 'https://resy.com/']) {
      const invalidBookStaleVenue: Venue = {
        ...swagatVenue,
        bookingUrl: badBookingUrl,
      };
      await withMounted(
        <VenueDetailModal venue={invalidBookStaleVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-10-15" now={new Date('2026-12-11T12:00:00Z')} />,
        (container) => {
          const links = Array.from(container.querySelectorAll('a'));
          assert.ok(links.some((a) => a.textContent?.trim() === 'Directions'), 'Directions stays visible when stale');
          assert.equal(
            links.some((a) => /^Book\b/.test(a.textContent?.trim() ?? '')),
            false,
            `invalid or non-booking bookingUrl (${badBookingUrl}) never renders a Book link`
          );
        }
      );
    }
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

  it('links partner actions to official portals and omits ChevronRight on non-link rows in VenueDetailModal', async () => {
    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const partnerLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('li a'));
        const partnerHrefs = partnerLinks.map((a) => a.getAttribute('href'));
        const allHrefs = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).map((a) => a.getAttribute('href'));
        assert.ok(partnerHrefs.includes('https://inkind.com/'), 'inKind action links to official portal');
        assert.ok(partnerHrefs.includes('https://seatedapp.io/'), 'Seated action links to official portal');
        assert.ok(partnerHrefs.includes('https://www.bilt.com/neighborhood'), 'Bilt action links to official portal');
        assert.ok(allHrefs.includes('https://resy.com/cities/ny/swagat'), 'Book action links to venue bookingUrl');
      }
    );

    const malformedResyVenue: Venue = {
      ...swagatVenue,
      inKind: undefined,
      seated: undefined,
      bilt: undefined,
      resyRewards: { available: true, bonusMultiplier: 4 },
      bookingUrl: 'javascript:alert(1)',
    };
    await withMounted(
      <VenueDetailModal venue={malformedResyVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const resyRow = Array.from(container.querySelectorAll('li')).find((li) =>
          li.textContent?.includes('Resy Rewards')
        );
        assert.ok(resyRow, 'Resy Rewards action row renders');
        assert.equal(resyRow.querySelector('a'), null, 'disallowed bookingUrl renders Resy Rewards row as non-link');
        assert.equal(resyRow.querySelector('svg'), null, 'non-link action row omits misleading ChevronRight or ExternalLink icon');
      }
    );
  });

  it('renders Blackbird in a separate Check-in section outside card-linked and inKind conflict groups on Sotto La Luna and David Burke Tavern', async () => {
    const { default: venues } = await import('../src/data/venues.json');
    const byId = new Map((venues as Venue[]).map((v) => [v.id, v]));
    const sottoLaLuna = byId.get('sotto-la-luna');
    const davidBurkeTavern = byId.get('david-burke-tavern');
    assert.ok(sottoLaLuna && davidBurkeTavern, 'Expected Sotto La Luna and David Burke Tavern in catalog');

    const assertCheckInSection = (container: HTMLDivElement, expectedCardLinked: string[]) => {
      const text = container.textContent ?? '';
      assert.match(text, /~18\.9% back/);
      assert.match(text, /tap phone on Blackbird reader at arrival/i);
      assert.match(text, /Check-in \(stacks with any payment\)/i);

      const headings = Array.from(container.querySelectorAll('p'));
      const cardLinkedHeading = headings.find((p) => /Stackable with card/i.test(p.textContent ?? ''));
      const exclusiveHeading = headings.find((p) => /Mutually exclusive — in-app payment/i.test(p.textContent ?? ''));
      const checkInHeading = headings.find((p) => /Check-in \(stacks with any payment\)/i.test(p.textContent ?? ''));

      assert.ok(cardLinkedHeading && exclusiveHeading && checkInHeading, 'Expected all three grouped program action headings');

      const cardLinkedText = cardLinkedHeading.parentElement?.textContent ?? '';
      const exclusiveText = exclusiveHeading.parentElement?.textContent ?? '';
      const checkInText = checkInHeading.parentElement?.textContent ?? '';

      for (const prog of expectedCardLinked) {
        assert.ok(cardLinkedText.includes(prog), `Expected ${prog} inside Stackable with card`);
      }
      assert.doesNotMatch(cardLinkedText, /Blackbird/, 'Blackbird must not be grouped under Stackable with card');
      assert.doesNotMatch(exclusiveText, /Blackbird/, 'Blackbird must not be inside the mutually exclusive inKind box');
      assert.match(checkInText, /Blackbird/);
      assert.match(checkInText, /200 FLY points/);

      // Verify Check-in appears after Mutually exclusive box
      assert.ok(
        headings.indexOf(exclusiveHeading) < headings.indexOf(checkInHeading),
        'Check-in section should appear after Mutually exclusive box'
      );
    };

    await withMounted(
      <VenueDetailModal venue={sottoLaLuna} userCards={cards} isRentDay={false} includeUnverifiedBilt={true} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => assertCheckInSection(container, ['Bilt'])
    );

    await withMounted(
      <VenueDetailModal venue={davidBurkeTavern} userCards={cards} isRentDay={false} includeUnverifiedBilt={true} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => assertCheckInSection(container, ['Seated', 'Bilt'])
    );
  });

  it('omits the reporting footer in VenueDetailModal when onFlagVenue is not provided', async () => {
    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay={false} onClose={() => {}} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /Spot a stale rate or broken link\?/);
        assert.equal(container.querySelector(`button[aria-label="Flag ${swagatVenue.name}"]`), null);
      }
    );
  });

  it('renders a pinned reporting footer in VenueDetailModal and invokes onFlagVenue with the venue', async () => {
    const flagged: Venue[] = [];
    await withMounted(
      <VenueDetailModal
        venue={swagatVenue}
        userCards={cards}
        isRentDay={false}
        onClose={() => {}}
        onFlagVenue={(v) => flagged.push(v)}
      />,
      async (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Spot a stale rate or broken link\?/);

        const flagBtn = container.querySelector<HTMLButtonElement>(
          `button[aria-label="Flag ${swagatVenue.name}"]`
        );
        assert.ok(flagBtn, 'Flag issue button renders with venue aria-label');
        assert.equal(flagBtn.textContent?.trim(), 'Flag issue');
        assert.ok(flagBtn.className.includes('min-h-8'), 'Flag issue button enforces at least 32px height');

        await act(async () => {
          flagBtn.click();
        });
        assert.equal(flagged.length, 1);
        assert.equal(flagged[0].id, swagatVenue.id);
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

  it('renders identical 3-way semantic margin colors and itemized StackMathBreakdown across VenueCard and VenueDetailModal', async () => {
    const tieVenue: Venue = {
      ...swagatVenue,
      id: 'tie-venue',
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 12, bookingRequired: false },
      bilt: undefined,
    };
    const closeVenue: Venue = {
      ...swagatVenue,
      id: 'close-venue',
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 14.5, bookingRequired: false },
      bilt: undefined,
    };
    const leadVenue: Venue = {
      ...swagatVenue,
      id: 'lead-venue',
      inKind: { available: true, bonusPercentage: 20 },
      seated: { available: true, rewardPercentage: 30, bookingRequired: false },
      bilt: undefined,
    };

    const cases: Array<{
      name: string;
      venue: Venue;
      expectedHeaderLabel: string;
      expectedHeaderClass: string;
      expectedComparisonBestClass: string;
      expectedRunnerUpClass: string;
      expectedCollapsedPill: string | null;
    }> = [
      {
        name: 'exact tie (0pp)',
        venue: tieVenue,
        expectedHeaderLabel: 'Tied with inKind (0pp)',
        expectedHeaderClass: 'text-sky-300',
        expectedComparisonBestClass: 'text-sky-300',
        expectedRunnerUpClass: 'text-sky-300',
        expectedCollapsedPill: 'Tied with inKind (0pp)',
      },
      {
        name: 'close margin boundary (2pp)',
        venue: closeVenue,
        expectedHeaderLabel: '+2pp vs inKind',
        expectedHeaderClass: 'text-amber-300',
        expectedComparisonBestClass: 'text-amber-300',
        expectedRunnerUpClass: 'text-zinc-400',
        expectedCollapsedPill: 'Close call · +2pp vs inKind',
      },
      {
        name: 'clear lead (> 2pp)',
        venue: leadVenue,
        expectedHeaderLabel: '+14pp vs inKind',
        expectedHeaderClass: 'text-emerald-300',
        expectedComparisonBestClass: 'text-emerald-400',
        expectedRunnerUpClass: 'text-zinc-400',
        expectedCollapsedPill: null,
      },
    ];

    for (const c of cases) {
      await withMounted(
        <VenueCard venue={c.venue} userCards={cards} isRentDay={false} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
        async (container) => {
          const collapsedText = container.textContent ?? '';
          if (c.expectedCollapsedPill) {
            assert.ok(collapsedText.includes(c.expectedCollapsedPill), `${c.name}: collapsed pill renders "${c.expectedCollapsedPill}"`);
          } else {
            assert.doesNotMatch(collapsedText, /Close call|Tied with/, `${c.name}: no close-margin pill for clear lead`);
          }

          const expandBtn = container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
          await act(async () => expandBtn.click());

          const spans = Array.from(container.querySelectorAll('span'));
          const marginSpan = spans.find(
            (s) => s.textContent?.trim() === c.expectedHeaderLabel && s.className.includes('normal-case')
          );
          assert.ok(marginSpan, `${c.name}: VenueCard expanded Stack math header shows "${c.expectedHeaderLabel}"`);
          assert.ok(
            marginSpan.className.includes(c.expectedHeaderClass),
            `${c.name}: VenueCard expanded margin uses ${c.expectedHeaderClass}, got "${marginSpan.className}"`
          );
          assert.match(container.textContent ?? '', /Stack math/);
          assert.match(container.textContent ?? '', /Total estimated return/);
        }
      );

      await withMounted(
        <VenueDetailModal venue={c.venue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
        (container) => {
          const spans = Array.from(container.querySelectorAll('span'));
          const bestHeaderMargin = spans.find(
            (s) => s.textContent?.trim() === c.expectedHeaderLabel && s.className.includes('normal-case')
          );
          assert.ok(bestHeaderMargin, `${c.name}: VenueDetailModal Best stack header shows "${c.expectedHeaderLabel}"`);
          assert.ok(
            bestHeaderMargin.className.includes(c.expectedHeaderClass),
            `${c.name}: VenueDetailModal Best stack header uses ${c.expectedHeaderClass}, got "${bestHeaderMargin.className}"`
          );

          const compareSection = container.querySelector('section[aria-label="Compare all programs"]');
          assert.ok(compareSection, `${c.name}: Compare all programs section renders`);
          const compareCards = Array.from(compareSection.querySelectorAll('article'));
          assert.equal(compareCards.length, 2, `${c.name}: Compare all programs renders 2 cards`);

          const bestCardMargin = Array.from(compareCards[0].querySelectorAll('span')).find(
            (s) => s.textContent?.trim() === c.expectedHeaderLabel
          );
          assert.ok(bestCardMargin, `${c.name}: #1 Best comparison card shows "${c.expectedHeaderLabel}"`);
          assert.ok(
            bestCardMargin.className.includes(c.expectedComparisonBestClass),
            `${c.name}: #1 Best comparison card uses ${c.expectedComparisonBestClass}, got "${bestCardMargin.className}"`
          );
          assert.ok(compareCards[0].querySelector('ul li'), `${c.name}: #1 Best comparison card renders compact StackMathBreakdown`);

          const runnerUpMargin = Array.from(compareCards[1].querySelectorAll('span')).find(
            (s) => s.textContent?.includes('vs #1') || s.textContent?.includes('Tied with #1')
          );
          assert.ok(runnerUpMargin, `${c.name}: runner-up comparison card shows margin vs #1`);
          assert.ok(
            runnerUpMargin.className.includes(c.expectedRunnerUpClass),
            `${c.name}: runner-up comparison card uses ${c.expectedRunnerUpClass}, got "${runnerUpMargin.className}"`
          );
          assert.ok(compareCards[1].querySelector('ul li'), `${c.name}: runner-up comparison card renders compact StackMathBreakdown`);
        }
      );
    }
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
        const actionPrograms = Array.from(
          container.querySelectorAll('li > a span.font-semibold, li > div span.font-semibold')
        ).map((el) =>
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
        assert.match(text, /Confirm enrollment in the Bilt app, then pay/i);
        const actionPrograms = Array.from(
          container.querySelectorAll('li > a span.font-semibold, li > div span.font-semibold')
        ).map((el) =>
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

  it('extractRewardAlerts formats single/multi-target conflicts, booking warnings, unverified-proxy warnings, and filters stale-terms or unknown codes', () => {
    const empty = extractRewardAlerts(undefined);
    assert.equal(empty.hasAlerts, false);
    assert.deepEqual(empty.pills, []);
    assert.deepEqual(empty.details, []);

    const mkStack = (warnings: Recommendation['warnings'], conflicts: ProgramConflict[]): Recommendation => ({
      primaryPlatform: 'inKind', headline: 'Pay with inKind', directive: 'Pay in-app',
      effectiveValue: '20% back', rawPercentValue: 20, recommendedCard: 'American Express Gold',
      details: [], breakdown: [], warnings, conflicts,
    });
    const inKindConflict = (target: string): ProgramConflict => ({
      code: 'inkind-vs-card-linked', programs: ['inKind', target],
      label: `Conflict: inKind forfeits ${target}`, detail: `Forfeits ${target}.`,
    });
    const bookingConflict: ProgramConflict = {
      code: 'seated-booking-vs-third-party', programs: ['Seated', 'Book'],
      label: 'Conflict: Seated requires in-app booking', detail: 'Seated requires booking through the Seated app.',
    };

    const single = extractRewardAlerts(
      mkStack(
        [
          { code: 'stale-terms', label: 'Stale', detail: 'Ignored' },
          { code: 'offer-cap', label: 'Max $50', detail: 'Cap $50.' },
          { code: 'unverified-proxy', label: 'Unverified Bilt proxy', detail: 'Confirm enrollment in the Bilt app.' },
        ],
        [inKindConflict('Bilt')]
      )
    );
    assert.equal(single.hasAlerts, true);
    assert.deepEqual(single.inKindConflictTargets, ['Bilt']);
    assert.deepEqual(single.pills.map((p) => p.label), ['Max $50', 'Unverified Bilt proxy', 'Conflict: inKind forfeits Bilt']);
    assert.equal(single.details[0].label, 'Cap Note: ');
    assert.equal(single.details[1].label, 'Proxy Listing: ');
    assert.equal(single.details[2].label, 'Conflict Warning: ');
    assert.equal(single.details[2].text, 'Paying in-app with inKind forfeits card-linked Bilt rewards. Pay in-app with inKind OR swipe a linked card.');

    const multi = extractRewardAlerts(mkStack([], [inKindConflict('Bilt'), inKindConflict('Seated'), inKindConflict('Resy'), bookingConflict]));
    assert.deepEqual(multi.pills.map((p) => p.label), ['Conflict: inKind forfeits Bilt & Seated & Resy', bookingConflict.label]);
    assert.equal(multi.details[0].text, 'Paying in-app with inKind forfeits card-linked Bilt & Seated & Resy rewards. Pay in-app with inKind OR swipe a linked card.');
    assert.equal(multi.details[1].label, 'Booking Warning: ');

    const noInKind = extractRewardAlerts(mkStack([], [inKindConflict('Bilt')]), { includeInKindConflict: false });
    assert.deepEqual(noInKind.inKindConflictTargets, ['Bilt']);
    assert.equal(noInKind.hasAlerts, false);

    const unknown = extractRewardAlerts(
      mkStack([{ code: 'stale-terms', label: 'Stale', detail: 'Ignored' }], [{ code: 'unknown-conflict' as ProgramConflict['code'], programs: ['A', 'B'], label: 'Unknown', detail: 'Unknown' }])
    );
    assert.equal(unknown.hasAlerts, false);
  });

  it('renders unified single/multi-target Conflict Warning, Booking Warning, and empty-alert gating in VenueCard and VenueDetailModal', async () => {
    const mkStack = (warnings: Recommendation['warnings'], conflicts: ProgramConflict[]): Recommendation => ({
      primaryPlatform: 'inKind', headline: 'Pay with inKind', directive: 'Pay in-app',
      effectiveValue: '20% back', rawPercentValue: 20, recommendedCard: 'American Express Gold',
      details: [], breakdown: [], warnings, conflicts,
    });
    const inKindConflict = (target: string): ProgramConflict => ({
      code: 'inkind-vs-card-linked', programs: ['inKind', target],
      label: `Conflict: inKind forfeits ${target}`, detail: `Forfeits ${target}.`,
    });
    const bookingConflict: ProgramConflict = {
      code: 'seated-booking-vs-third-party', programs: ['Seated', 'Book'],
      label: 'Conflict: Seated requires in-app booking', detail: 'Seated requires booking through the Seated app.',
    };
    const unknownStack = mkStack(
      [{ code: 'stale-terms', label: 'Stale', detail: 'Ignored' }],
      [{ code: 'unknown-conflict' as ProgramConflict['code'], programs: ['A', 'B'], label: 'Unknown conflict', detail: 'Should not render' }]
    );
    const singleTargetVenue: Venue = { ...swagatVenue, seated: undefined, bookingUrl: undefined };
    const biltOnlyVenue: Venue = { ...swagatVenue, inKind: undefined, seated: undefined, bookingUrl: undefined };

    await withMounted(
      <VenueCard venue={singleTargetVenue} userCards={cards} isRentDay={false} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      async (container) => {
        assert.match(container.textContent ?? '', /Conflict: inKind forfeits Bilt/);
        await act(async () => (container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement).click());
        assert.match(container.textContent ?? '', /Conflict Warning:\s*Paying in-app with inKind forfeits card-linked Bilt rewards\. Pay in-app with inKind OR swipe a linked card\./);
      }
    );

    await withMounted(
      <VenueCard venue={swagatVenue} userCards={cards} isRentDay={false} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      async (container) => {
        await act(async () => (container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement).click());
        const text = container.textContent ?? '';
        assert.match(text, /Conflict Warning:\s*Paying in-app with inKind forfeits card-linked Bilt & Seated rewards\. Pay in-app with inKind OR swipe a linked card\./);
        assert.match(text, /Conflict: Seated requires in-app booking/);
        assert.match(text, /Booking Warning:\s*Seated requires booking through the Seated app/);
      }
    );

    await withMounted(
      <VenueCard venue={biltOnlyVenue} userCards={cards} isRentDay={false} stack={unknownStack} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      async (container) => {
        await act(async () => (container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement).click());
        const text = container.textContent ?? '';
        assert.doesNotMatch(text, /Conflict Warning:|Booking Warning:|Unknown conflict/);
      }
    );

    await withMounted(
      <VenueDetailModal venue={biltOnlyVenue} userCards={cards} isRentDay={false} rankedStacks={[mkStack([], [inKindConflict('Bilt'), bookingConflict])]} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Conflict: inKind forfeits Bilt/);
        assert.match(text, /Conflict Warning:\s*Paying in-app with inKind forfeits card-linked Bilt rewards\. Pay in-app with inKind OR swipe a linked card\./);
        assert.match(text, /Conflict: Seated requires in-app booking/);
        assert.match(text, /Booking Warning:\s*Seated requires booking through the Seated app\./);
      }
    );

    await withMounted(
      <VenueDetailModal venue={biltOnlyVenue} userCards={cards} isRentDay={false} rankedStacks={[mkStack([], [inKindConflict('Bilt'), inKindConflict('Seated')])]} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Conflict: inKind forfeits Bilt & Seated/);
        assert.match(text, /Conflict Warning:\s*Paying in-app with inKind forfeits card-linked Bilt & Seated rewards\. Pay in-app with inKind OR swipe a linked card\./);
      }
    );

    await withMounted(
      <VenueDetailModal venue={biltOnlyVenue} userCards={cards} isRentDay={false} rankedStacks={[unknownStack]} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        assert.equal(container.querySelector('.border-t.border-zinc-700\\/60'), null, 'modal must not render an empty alert divider when no renderable alerts exist');
      }
    );
  });

  it('normalizes neighborhood labels and shows Area only in VenueDetailModal and HiddenPlacesModal', async () => {
    const rawApproxVenue: Venue = {
      ...swagatVenue,
      id: 'v-raw-approx',
      name: 'Spygold',
      neighborhood: 'Husdon Yards',
      address: 'Hudson Yards, New York, NY',
      approximateLocation: true,
    };

    await withMounted(
      <VenueDetailModal venue={rawApproxVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Hudson Yards/, 'VenueDetailModal displays normalized neighborhood');
        assert.doesNotMatch(text, /Husdon Yards/, 'VenueDetailModal omits raw typo neighborhood');
        assert.match(text, /Area only/, 'VenueDetailModal displays Area only for approximateLocation venues');
      }
    );

    await withMounted(
      <HiddenPlacesModal
        isOpen
        onClose={() => {}}
        hiddenVenues={[rawApproxVenue]}
        onUnhide={() => {}}
        onRestoreAll={() => {}}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Hudson Yards/, 'HiddenPlacesModal displays normalized neighborhood');
        assert.doesNotMatch(text, /Husdon Yards/, 'HiddenPlacesModal omits raw typo neighborhood');
      }
    );
  });

  it('uses canonical wrap-break-word utilities across VenueCard, VenueDetailModal, and EmptyStateRecovery', async () => {
    await withMounted(
      <VenueCard venue={swagatVenue} userCards={cards} isRentDay={false} onHideVenue={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      async (container) => {
        const expandBtn = container.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
        assert.ok(expandBtn, 'expand button exists');
        await act(async () => expandBtn.click());

        assert.equal(container.querySelectorAll('.break-words').length, 0, 'VenueCard does not use legacy break-words');
        assert.ok(
          container.querySelectorAll('.wrap-break-word').length >= 2,
          'VenueCard uses canonical wrap-break-word on stackEquation and breakdown rows'
        );
      }
    );

    await withMounted(
      <VenueDetailModal venue={swagatVenue} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => {
        assert.equal(container.querySelectorAll('.break-words').length, 0, 'VenueDetailModal does not use legacy break-words');
        assert.ok(
          container.querySelectorAll('.wrap-break-word').length >= 2,
          'VenueDetailModal uses canonical wrap-break-word on primary and comparison breakdown rows'
        );
        const warningIcon = container.querySelector('svg.lucide-triangle-alert');
        assert.ok(warningIcon, 'VenueDetailModal renders canonical TriangleAlert icon in exclusivity banner');
        assert.equal(warningIcon.getAttribute('aria-hidden'), 'true', 'TriangleAlert icon preserves aria-hidden="true"');
      }
    );

    await withMounted(
      <EmptyStateRecovery
        recovery={{
          heading: 'No spots match your filters',
          diagnostic: 'Try relaxing a filter.',
          hiddenMatchCount: 1,
          hiddenMatchIds: ['swagat'],
          hasFilterConstraint: true,
          actions: [{ kind: 'platform', label: 'All programs (12 spots)', count: 12 }],
        }}
        onRelaxFilter={() => {}}
        onUnhideMatching={() => {}}
        onOpenHiddenModal={() => {}}
        onResetAllFilters={() => {}}
      />,
      (container) => {
        assert.equal(container.querySelectorAll('.break-words').length, 0, 'EmptyStateRecovery does not use legacy break-words');
        assert.equal(
          container.querySelectorAll('.wrap-break-word').length,
          3,
          'EmptyStateRecovery uses canonical wrap-break-word on hidden-match and recovery action labels'
        );
      }
    );
  });

  it('renders Higher offer callouts, exact-tie and close-call margin badges, and hidden-terms withholding in VenueCompareTable', async () => {
    const mkTableStack = (overrides: Partial<Recommendation>): Recommendation => ({
      primaryPlatform: 'inKind',
      headline: 'Pay with inKind',
      directive: 'Pay in-app with inKind',
      effectiveValue: '~15.5% back',
      rawPercentValue: 15.5,
      recommendedCard: 'American Express Gold',
      details: [],
      breakdown: [],
      warnings: [],
      conflicts: [],
      freshness: 'fresh',
      ...overrides,
    });

    const biltHigher: Recommendation = mkTableStack({
      primaryPlatform: 'Bilt',
      headline: 'Pay with Bilt',
      effectiveValue: '~19.2% back',
      rawPercentValue: 19.2,
    });

    const items = [
      // 1. Fresh row with higherOverallStack (also has <= 2pp margin to verify higherOverallStack suppresses margin badge)
      {
        venue: { ...swagatVenue, id: 'tbl-arb-fresh', name: 'Arbitrage Fresh' },
        stack: mkTableStack({
          effectiveValue: '~15.5% back',
          rawPercentValue: 15.5,
          marginVsNextPct: 1.0,
          runnerUpPlatform: 'Seated',
        }),
        higherOverallStack: biltHigher,
        isOpen: true,
      },
      // 2. Muted-freshness row with higherOverallStack (must use amber muted styling)
      {
        venue: { ...swagatVenue, id: 'tbl-arb-muted', name: 'Arbitrage Muted' },
        stack: mkTableStack({
          effectiveValue: '~14.0% back',
          rawPercentValue: 14.0,
          freshness: 'muted',
        }),
        higherOverallStack: mkTableStack({
          primaryPlatform: 'Seated',
          effectiveValue: '~22.5% back',
          rawPercentValue: 22.5,
        }),
        isOpen: true,
      },
      // 3. Hidden-terms row with higherOverallStack and tie margin (must withhold both)
      {
        venue: { ...swagatVenue, id: 'tbl-hidden', name: 'Hidden Terms Spot' },
        stack: mkTableStack({
          effectiveValue: '~15.5% back',
          rawPercentValue: 15.5,
          freshness: 'hidden',
          isExactTie: true,
          marginVsNextPct: 0,
          runnerUpPlatform: 'Bilt',
        }),
        higherOverallStack: biltHigher,
        isOpen: true,
      },
      // 4. Exact-tie row without higherOverallStack (sky badge)
      {
        venue: { ...swagatVenue, id: 'tbl-tie', name: 'Exact Tie Spot' },
        stack: mkTableStack({
          effectiveValue: '~18.0% back',
          rawPercentValue: 18.0,
          isExactTie: true,
          marginVsNextPct: 0,
          runnerUpPlatform: 'Bilt',
        }),
        isOpen: true,
      },
      // 5. Close-call row at upper boundary (marginVsNextPct === 2, amber badge)
      {
        venue: { ...swagatVenue, id: 'tbl-close', name: 'Close Call Spot' },
        stack: mkTableStack({
          effectiveValue: '~17.5% back',
          rawPercentValue: 17.5,
          isExactTie: false,
          marginVsNextPct: 2,
          runnerUpPlatform: 'Seated',
        }),
        isOpen: true,
      },
      // 6. Wide-margin row (marginVsNextPct === 2.1, no badge)
      {
        venue: { ...swagatVenue, id: 'tbl-wide', name: 'Wide Margin Spot' },
        stack: mkTableStack({
          effectiveValue: '~24.0% back',
          rawPercentValue: 24.0,
          isExactTie: false,
          marginVsNextPct: 2.1,
          runnerUpPlatform: 'Seated',
        }),
        isOpen: true,
      },
      // 7. No marginVsNextPct and no higherOverallStack (unchanged baseline behavior)
      {
        venue: { ...swagatVenue, id: 'tbl-plain', name: 'Plain Row Spot' },
        stack: mkTableStack({
          effectiveValue: '~12.0% back',
          rawPercentValue: 12.0,
        }),
        isOpen: true,
      },
      // 8. Fresh primary stack with hidden higherOverallStack (must skip Higher offer and withhold its return)
      {
        venue: { ...swagatVenue, id: 'tbl-arb-hidden-higher', name: 'Hidden Higher Offer Spot' },
        stack: mkTableStack({
          effectiveValue: '~15.5% back',
          rawPercentValue: 15.5,
          freshness: 'fresh',
          marginVsNextPct: 1.0,
          runnerUpPlatform: 'Seated',
        }),
        higherOverallStack: mkTableStack({
          primaryPlatform: 'Bilt',
          effectiveValue: '~19.2% back',
          rawPercentValue: 19.2,
          freshness: 'hidden',
        }),
        isOpen: true,
      },
      // 9. Fresh primary stack with muted higherOverallStack (must use amber muted styling on Higher offer)
      {
        venue: { ...swagatVenue, id: 'tbl-arb-muted-higher', name: 'Muted Higher Offer Spot' },
        stack: mkTableStack({
          effectiveValue: '~15.5% back',
          rawPercentValue: 15.5,
          freshness: 'fresh',
        }),
        higherOverallStack: mkTableStack({
          primaryPlatform: 'Bilt',
          effectiveValue: '~19.2% back',
          rawPercentValue: 19.2,
          freshness: 'muted',
        }),
        isOpen: true,
      },
      // 10. Exact-tie row without runnerUpPlatform (falls back to 'Tied for best (0pp)' with sky badge)
      {
        venue: { ...swagatVenue, id: 'tbl-tie-fallback', name: 'Exact Tie Fallback Spot' },
        stack: mkTableStack({
          effectiveValue: '~18.0% back',
          rawPercentValue: 18.0,
          isExactTie: true,
          marginVsNextPct: 0,
        }),
        isOpen: true,
      },
    ];

    const shown: string[] = [];
    await withMounted(
      <VenueCompareTable
        items={items}
        onShowDetails={(v) => shown.push(v.id)}
        onHideVenue={() => {}}
      />,
      async (container) => {
        const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'));
        assert.equal(rows.length, items.length);

        // Row 1: Fresh arbitrage callout, formats Bilt -> Bilt Dining, suppresses Close call
        const row1Return = rows[0].cells[3];
        assert.match(row1Return.textContent ?? '', /~15\.5% back/);
        assert.match(row1Return.textContent ?? '', /Higher offer:\s*Bilt Dining \(~19\.2% back\)/);
        assert.doesNotMatch(row1Return.textContent ?? '', /Close call/);
        const row1Strong = row1Return.querySelector('strong');
        assert.ok(row1Strong?.className.includes('text-emerald-300'), 'fresh arbitrage highlight uses emerald styling');

        // Row 2: Muted arbitrage callout uses amber styling
        const row2Return = rows[1].cells[3];
        assert.match(row2Return.textContent ?? '', /Higher offer:\s*Seated \(~22\.5% back\)/);
        const row2Strong = row2Return.querySelector('strong');
        assert.ok(row2Strong?.className.includes('text-amber-200'), 'muted arbitrage highlight uses amber styling');
        assert.ok(row2Strong?.parentElement?.className.includes('text-amber-300/80'), 'muted arbitrage wrapper uses amber styling');

        // Row 3: Hidden freshness withholds percentages, Higher offer, and tie badge
        const row3Return = rows[2].cells[3];
        assert.match(row3Return.textContent ?? '', /Re-verify/);
        assert.doesNotMatch(row3Return.textContent ?? '', /%|Higher offer|Tied|Close call/);

        // Row 4: Exact tie renders sky badge
        const row4Return = rows[3].cells[3];
        assert.match(row4Return.textContent ?? '', /Tied with Bilt Dining \(0pp\)/);
        assert.doesNotMatch(row4Return.textContent ?? '', /Higher offer/);
        const tieBadge = Array.from(row4Return.querySelectorAll('span')).find((el) =>
          /Tied with Bilt Dining/.test(el.textContent ?? '')
        );
        assert.ok(tieBadge?.className.includes('text-sky-300'), 'exact-tie badge uses sky styling');
        assert.ok(tieBadge?.className.includes('border-sky-500/40'), 'exact-tie badge uses sky border');

        // Row 5: Close call (<= 2pp) renders amber badge
        const row5Return = rows[4].cells[3];
        assert.match(row5Return.textContent ?? '', /Close call · \+2pp vs Seated/);
        const closeBadge = Array.from(row5Return.querySelectorAll('span')).find((el) =>
          /Close call/.test(el.textContent ?? '')
        );
        assert.ok(closeBadge?.className.includes('text-amber-300'), 'close-call badge uses amber styling');
        assert.ok(closeBadge?.className.includes('border-amber-500/40'), 'close-call badge uses amber border');

        // Row 6: Margin > 2pp suppresses margin badge
        const row6Return = rows[5].cells[3];
        assert.match(row6Return.textContent ?? '', /~24\.0% back/);
        assert.doesNotMatch(row6Return.textContent ?? '', /Close call|Tied|Higher offer/);

        // Row 7: Undefined margin suppresses margin badge
        const row7Return = rows[6].cells[3];
        assert.match(row7Return.textContent ?? '', /~12\.0% back/);
        assert.doesNotMatch(row7Return.textContent ?? '', /Close call|Tied|Higher offer/);

        // Row 8: Fresh primary stack with hidden higherOverallStack skips Higher offer and withholds its return
        const row8Return = rows[7].cells[3];
        assert.match(row8Return.textContent ?? '', /~15\.5% back/);
        assert.doesNotMatch(row8Return.textContent ?? '', /Higher offer|~19\.2%|Bilt Dining|Close call|Tied/);

        // Row 9: Fresh primary stack with muted higherOverallStack renders amber muted styling
        const row9Return = rows[8].cells[3];
        assert.match(row9Return.textContent ?? '', /~15\.5% back/);
        assert.match(row9Return.textContent ?? '', /Higher offer:\s*Bilt Dining \(~19\.2% back\)/);
        const row9Strong = row9Return.querySelector('strong');
        assert.ok(row9Strong?.className.includes('text-amber-200'), 'muted higherOverallStack highlight uses amber styling');
        assert.ok(row9Strong?.parentElement?.className.includes('text-amber-300/80'), 'muted higherOverallStack wrapper uses amber styling');

        // Row 10: Exact tie without runnerUpPlatform falls back to 'Tied for best (0pp)' with sky badge
        const row10Return = rows[9].cells[3];
        assert.match(row10Return.textContent ?? '', /Tied for best \(0pp\)/);
        const fallbackTieBadge = Array.from(row10Return.querySelectorAll('span')).find((el) =>
          /Tied for best \(0pp\)/.test(el.textContent ?? '')
        );
        assert.ok(fallbackTieBadge?.className.includes('text-sky-300'), 'fallback exact-tie badge uses sky styling');
        assert.ok(fallbackTieBadge?.className.includes('border-sky-500/40'), 'fallback exact-tie badge uses sky border');

        // Row navigation attributes & All programs action preserved
        assert.equal(rows[0].getAttribute('data-venue-item'), 'tbl-arb-fresh');
        assert.ok(rows[0].querySelector('a[data-venue-primary-link="tbl-arb-fresh"]'));
        const detailsBtn = rows[0].querySelector<HTMLButtonElement>('button[aria-label="All programs for Arbitrage Fresh"]');
        assert.ok(detailsBtn);
        await act(async () => detailsBtn.click());
        assert.deepEqual(shown, ['tbl-arb-fresh']);
      }
    );
  });

  it('renders rent-day-cap, offer-cap, and unverified-proxy pills with title tooltips on VenueDetailModal comparison cards while excluding stale-terms', async () => {
    const rankedStacks: Recommendation[] = [
      {
        primaryPlatform: 'Seated',
        headline: 'Book via Seated + Bilt Card',
        directive: 'Book in Seated and pay with Bilt Card',
        effectiveValue: '~33.2% back',
        rawPercentValue: 33.2,
        recommendedCard: 'Bilt Mastercard',
        details: [],
        breakdown: [],
        marginVsNextPct: 1.8,
        runnerUpPlatform: 'inKind',
        warnings: [
          {
            code: 'rent-day-cap',
            label: '1,000 pt cap ($333 max)',
            detail: 'Bilt Rent Day 2x bonus caps at 1,000 bonus pts ($333.33 spend).',
          },
          {
            code: 'stale-terms',
            label: 'Stale terms',
            detail: 'Should be excluded from comparison card pills.',
          },
        ],
        conflicts: [],
      },
      {
        primaryPlatform: 'inKind',
        headline: 'Pay with inKind',
        directive: 'Pay in-app with inKind',
        effectiveValue: '~20.0% back',
        rawPercentValue: 20.0,
        recommendedCard: 'American Express Gold',
        details: [],
        breakdown: [],
        marginVsNextPct: -13.2,
        warnings: [
          {
            code: 'offer-cap',
            label: 'Max $50 reward',
            detail: 'Offer capped at $50 back per visit.',
          },
          {
            code: 'stale-terms',
            label: 'Stale terms',
            detail: 'Should not render on inKind card.',
          },
        ],
        conflicts: [],
      },
      {
        primaryPlatform: 'Bilt',
        headline: 'Pay with Bilt',
        directive: 'Confirm in Bilt app and pay with Bilt Card',
        effectiveValue: '~16.0% back',
        rawPercentValue: 16.0,
        recommendedCard: 'Bilt Mastercard',
        details: [],
        breakdown: [],
        marginVsNextPct: -17.2,
        warnings: [
          {
            code: 'rent-day-cap',
            label: '1,000 pt cap ($333 max)',
            detail: 'Bilt Rent Day 2x bonus caps at 1,000 bonus pts ($333.33 spend).',
          },
          {
            code: 'unverified-proxy',
            label: 'Unverified Bilt proxy',
            detail: 'Confirm active Bilt Dining enrollment in the Bilt app before paying.',
          },
        ],
        conflicts: [],
      },
    ];

    await withMounted(
      <VenueDetailModal
        venue={swagatVenue}
        userCards={cards}
        isRentDay
        rankedStacks={rankedStacks}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const compareSection = container.querySelector('section[aria-label="Compare all programs"]');
        assert.ok(compareSection, 'Compare all programs section renders when freshness is not hidden');
        const cardsInGrid = Array.from(compareSection.querySelectorAll('article'));
        assert.equal(cardsInGrid.length, 3);

        // Card 1 (Seated): rent-day-cap renders with title, stale-terms excluded
        const seatedCapPill = Array.from(cardsInGrid[0].querySelectorAll('span')).find(
          (el) => el.textContent === '1,000 pt cap ($333 max)'
        );
        assert.ok(seatedCapPill, 'Seated comparison card renders rent-day-cap pill');
        assert.equal(
          seatedCapPill.getAttribute('title'),
          'Bilt Rent Day 2x bonus caps at 1,000 bonus pts ($333.33 spend).'
        );
        assert.doesNotMatch(cardsInGrid[0].textContent ?? '', /Stale terms/);

        // Card 2 (inKind): offer-cap renders with title, stale-terms excluded
        const inKindCapPill = Array.from(cardsInGrid[1].querySelectorAll('span')).find(
          (el) => el.textContent === 'Max $50 reward'
        );
        assert.ok(inKindCapPill, 'inKind comparison card renders offer-cap pill');
        assert.equal(inKindCapPill.getAttribute('title'), 'Offer capped at $50 back per visit.');
        assert.doesNotMatch(cardsInGrid[1].textContent ?? '', /Stale terms/);

        // Card 3 (Bilt): both rent-day-cap and unverified-proxy render with title
        const biltCapPill = Array.from(cardsInGrid[2].querySelectorAll('span')).find(
          (el) => el.textContent === '1,000 pt cap ($333 max)'
        );
        const biltProxyPill = Array.from(cardsInGrid[2].querySelectorAll('span')).find(
          (el) => el.textContent === 'Unverified Bilt proxy'
        );
        assert.ok(biltCapPill, 'Bilt comparison card renders rent-day-cap pill');
        assert.ok(biltProxyPill, 'Bilt comparison card renders unverified-proxy pill');
        assert.equal(
          biltProxyPill.getAttribute('title'),
          'Confirm active Bilt Dining enrollment in the Bilt app before paying.'
        );
      }
    );

    // Real calculateRankedStacks on Rent Day also shows rent-day-cap on comparison cards
    await withMounted(
      <VenueDetailModal
        venue={swagatVenue}
        userCards={cards}
        isRentDay
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const compareSection = container.querySelector('section[aria-label="Compare all programs"]');
        assert.ok(compareSection, 'Compare all programs section renders for multi-program venue');
        const capPills = Array.from(compareSection.querySelectorAll('article span')).filter(
          (el) => el.textContent === '1,000 pt cap ($333 max)'
        );
        assert.ok(capPills.length >= 2, 'Rent Day cap pills render on every Bilt-card comparison card');
        for (const pill of capPills) {
          assert.ok((pill.getAttribute('title') ?? '').length > 0, 'cap pill exposes detail via title attribute');
        }
      }
    );

    // Hidden freshness continues to withhold all percentages and comparison cards
    await withMounted(
      <VenueDetailModal
        venue={swagatVenue}
        userCards={cards}
        isRentDay
        rankedStacks={rankedStacks}
        onClose={() => {}}
        asOf="2026-10-15"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        assert.equal(
          container.querySelector('section[aria-label="Compare all programs"]'),
          null,
          'Compare all programs grid is withheld when freshness is hidden'
        );
        assert.doesNotMatch(container.textContent ?? '', /%/, 'no percentages leak when freshness is hidden');
      }
    );
  });

  it('invokes onRelaxFilter("includeUnverifiedHours") from EmptyStateRecovery and keeps VenueCard labeled Hours unverified', async () => {
    const relaxed: RelaxableFilterKind[] = [];
    await withMounted(
      <EmptyStateRecovery
        recovery={{
          heading: 'No spots match your filters',
          diagnostic:
            'No spots in Upper West Side have verified open hours right now, but 128 matching spots have unverified hours.',
          hiddenMatchCount: 0,
          hiddenMatchIds: [],
          unverifiedHoursMatchCount: 128,
          hasFilterConstraint: true,
          actions: [
            {
              kind: 'includeUnverifiedHours',
              label: 'Include unverified hours (128 spots)',
              count: 128,
            },
          ],
        }}
        onRelaxFilter={(kind) => relaxed.push(kind)}
        onUnhideMatching={() => {}}
        onOpenHiddenModal={() => {}}
        onResetAllFilters={() => {}}
      />,
      async (container) => {
        const btn = Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Include unverified hours (128 spots)')
        ) as HTMLButtonElement | undefined;
        assert.ok(btn, 'renders Include unverified hours recovery button');
        await act(async () => btn.click());
        assert.deepEqual(relaxed, ['includeUnverifiedHours']);
      }
    );

    // VenueCard for an estimated-hours venue never labels it Open Now
    await withMounted(
      <VenueCard
        venue={swagatVenue}
        userCards={cards}
        isRentDay={false}
        isOpen={false}
        onHideVenue={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T19:30:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /Hours unverified/);
        assert.doesNotMatch(text, /Open Now/);
      }
    );
  });

  it('recovers Upper West Side unverified-hours spots in App via EmptyStateRecovery, persists across storage events, and resets cleanly', async () => {
    clearAppStorage();
    const uwsUnverifiedCount = VENUES.filter(
      (v) => normalizeNeighborhood(v.neighborhood) === 'Upper West Side' && hasEstimatedHours(v)
    ).length;
    assert.ok(uwsUnverifiedCount > 0, 'Upper West Side has unverified-hours venues in catalog');

    try {
      await withMounted(<App />, async (container) => {
        const neighborhoodSelect = container.querySelector<HTMLSelectElement>(
          'select[aria-label="Neighborhood"]'
        )!;
        const openBtn = Array.from(container.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Open'
        ) as HTMLButtonElement;
        assert.ok(neighborhoodSelect && openBtn, 'Neighborhood select and Open button render');

        // Filter to Upper West Side and turn on Open
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(
            window.HTMLSelectElement.prototype,
            'value'
          )!.set!;
          setter.call(neighborhoodSelect, 'Upper West Side');
          neighborhoodSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        await act(async () => openBtn.click());

        // FilterBar reports exact excluded count and EmptyStateRecovery renders honest copy
        const filterStatus = container.querySelector('search p[role="status"]');
        assert.ok(filterStatus, 'FilterBar renders unverified-hours status text');
        assert.match(
          filterStatus.textContent ?? '',
          new RegExp(`Verified hours only\\. ${uwsUnverifiedCount.toLocaleString()} matching spots with unverified hours are hidden\\.`)
        );

        const emptyStateBtn = Array.from(
          container.querySelectorAll('[data-empty-state-actions] button')
        ).find((b) =>
          b.textContent?.includes(`Include unverified hours (${uwsUnverifiedCount} spots)`)
        ) as HTMLButtonElement | undefined;
        assert.ok(emptyStateBtn, 'EmptyStateRecovery renders Include unverified hours button with exact count');
        assert.match(
          container.querySelector('main')?.textContent ?? '',
          new RegExp(`No spots in Upper West Side have verified open hours right now, but ${uwsUnverifiedCount.toLocaleString()} matching spots have unverified hours\\.`)
        );

        // Click Include unverified hours from EmptyStateRecovery
        await act(async () => emptyStateBtn.click());

        assert.equal(
          container.querySelector('[data-empty-state-actions]'),
          null,
          'empty state disappears once unverified-hours venues are included'
        );
        const cardsRendered = container.querySelectorAll('main article');
        assert.ok(cardsRendered.length > 0, 'unverified-hours Upper West Side venues render');
        assert.match(cardsRendered[0].textContent ?? '', /Hours unverified/);
        assert.doesNotMatch(cardsRendered[0].textContent ?? '', /Open Now/);

        const savedAfterInclude = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
        assert.equal(savedAfterInclude.openNowOnly, true);
        assert.equal(savedAfterInclude.includeUnverifiedHours, true);

        // Cross-tab storage event switching includeUnverifiedHours back to false syncs state
        localStorage.setItem(
          VIEW_STATE_KEY,
          JSON.stringify({
            ...savedAfterInclude,
            includeUnverifiedHours: false,
          })
        );
        await act(async () => {
          window.dispatchEvent(new window.StorageEvent('storage', { key: VIEW_STATE_KEY }));
        });
        assert.ok(
          container.querySelector('[data-empty-state-actions]'),
          'cross-tab storage event returns to strict verified-only empty state'
        );

        // Turn back on via FilterBar inline toggle, then Reset filters
        const filterToggleBtn = Array.from(container.querySelectorAll('search button')).find((b) =>
          b.textContent?.includes('Include unverified hours')
        ) as HTMLButtonElement | undefined;
        assert.ok(filterToggleBtn, 'FilterBar inline toggle renders');
        await act(async () => filterToggleBtn.click());
        assert.equal(
          JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}').includeUnverifiedHours,
          true
        );

        const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]')!;
        assert.ok(resetBtn, 'Reset button renders');
        await act(async () => resetBtn.click());

        const savedAfterReset = JSON.parse(localStorage.getItem(VIEW_STATE_KEY) || '{}');
        assert.equal(savedAfterReset.openNowOnly, false);
        assert.equal(savedAfterReset.includeUnverifiedHours, false);
      });
    } finally {
      clearAppStorage();
    }
  });

  it('forwards inKindCreditDiscountPct into Next actions copy in VenueDetailModal', async () => {
    const inKindOnly: Venue = {
      ...swagatVenue,
      seated: undefined,
      bilt: undefined,
      inKind: { available: true, bonusPercentage: 20 },
    };

    await withMounted(
      <VenueDetailModal
        venue={inKindOnly}
        userCards={cards}
        isRentDay={false}
        inKindCreditDiscountPct={25}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /20% back in bonus credit \+ 25% user credit discount on food and beverage only/);
      }
    );

    await withMounted(
      <VenueDetailModal
        venue={inKindOnly}
        userCards={cards}
        isRentDay={false}
        inKindCreditDiscountPct={0}
        onClose={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        const text = container.textContent ?? '';
        assert.match(text, /20% back in bonus credit on food and beverage only/);
        assert.doesNotMatch(text, /user credit discount/);
      }
    );
  });

  it('renders RewardAlertPills with default vs compact variant spacing and optional className', async () => {
    const samplePills = [
      { key: 'cap-0', label: '1,000 pt cap ($333 max)', kind: 'cap' as const },
      { key: 'conflict-inkind', label: 'Conflict: inKind forfeits Bilt', kind: 'inkind-conflict' as const },
    ];

    await withMounted(<RewardAlertPills pills={[]} />, (container) => {
      assert.equal(container.innerHTML, '', 'renders nothing when pills array is empty');
    });

    await withMounted(<RewardAlertPills pills={samplePills} />, (container) => {
      const wrapper = container.firstElementChild as HTMLElement;
      assert.ok(wrapper.className.includes('gap-1.5'), 'default variant uses gap-1.5');
      const spans = Array.from(wrapper.querySelectorAll('span'));
      assert.equal(spans.length, 2);
      assert.ok(spans[0].className.includes('px-2'), 'default variant uses px-2');
      assert.ok(spans[0].className.includes('text-[11px]'), 'default variant uses text-[11px]');
    });

    await withMounted(
      <RewardAlertPills pills={samplePills} variant="compact" className="mt-1" />,
      (container) => {
        const wrapper = container.firstElementChild as HTMLElement;
        assert.ok(wrapper.className.includes('gap-1'), 'compact variant uses gap-1');
        assert.ok(!wrapper.className.includes('gap-1.5'), 'compact variant does not use gap-1.5');
        assert.ok(wrapper.className.includes('mt-1'), 'forwards optional className');
        const spans = Array.from(wrapper.querySelectorAll('span'));
        assert.equal(spans.length, 2);
        assert.ok(spans[0].className.includes('px-1.5'), 'compact variant uses px-1.5');
        assert.ok(spans[0].className.includes('text-[10px]'), 'compact variant uses text-[10px]');
      }
    );
  });

  it('renders StackPills with data/span tags, ariaLabel, className, separators, and all 5 tone branches', async () => {
    const components: StackComponent[] = [
      { kind: 'card', label: 'Bilt Card 6x Rent Day', rentDay: true },
      { kind: 'bonus', label: '~Bilt 3x', unverified: true },
      { kind: 'platform', label: 'Seated 20%' },
      { kind: 'bonus', label: 'Bilt 3x' },
      { kind: 'card', label: 'Amex Gold 4x' },
    ];

    await withMounted(<StackPills components={[]} />, (container) => {
      assert.equal(container.innerHTML, '', 'renders nothing when components array is empty');
    });

    await withMounted(
      <StackPills components={components} as="data" ariaLabel="Stack breakdown" className="pt-0.5" />,
      (container) => {
        const root = container.querySelector('[data-stack-pills="true"]') as HTMLElement;
        assert.ok(root, 'renders data-stack-pills container');
        assert.equal(root.getAttribute('aria-label'), 'Stack breakdown');
        assert.ok(root.className.includes('pt-0.5'), 'forwards optional className');

        const dataPills = Array.from(root.querySelectorAll('data'));
        assert.equal(dataPills.length, 5, 'renders <data> elements when as="data"');
        assert.ok(dataPills[0].className.includes('bg-amber-500/20'), 'rentDay tone');
        assert.ok(dataPills[1].className.includes('bg-amber-950/40'), 'unverified tone');
        assert.ok(dataPills[2].className.includes('bg-emerald-500/10'), 'platform tone');
        assert.ok(dataPills[3].className.includes('bg-sky-500/10'), 'bonus tone');
        assert.ok(dataPills[4].className.includes('bg-slate-800/90'), 'default card tone');

        const plusSeparators = Array.from(root.querySelectorAll('span[aria-hidden="true"]'));
        assert.equal(plusSeparators.length, 4, 'renders + separators between pills');
        assert.ok(plusSeparators.every((el) => el.textContent === '+'));
      }
    );

    await withMounted(<StackPills components={components.slice(0, 2)} as="span" />, (container) => {
      const root = container.querySelector('[data-stack-pills="true"]') as HTMLElement;
      assert.ok(root);
      assert.equal(root.getAttribute('aria-label'), null, 'omits aria-label when not provided');
      assert.equal(root.querySelectorAll('data').length, 0, 'does not render <data> when as="span"');
      const nonSeparatorSpans = Array.from(root.querySelectorAll('span:not([aria-hidden="true"])'));
      assert.equal(nonSeparatorSpans.length, 2, 'renders <span> elements when as="span"');
    });
  });

  it('computes payment mechanic labels consistently via getPaymentMechanicLabel including unavailable Bilt fail-closed', () => {
    assert.equal(getPaymentMechanicLabel({ primaryPlatform: 'inKind' }, {}), 'Pay In-App at Table');
    assert.equal(
      getPaymentMechanicLabel({ primaryPlatform: 'Seated' }, { seated: { available: true, rewardPercentage: 20, bookingRequired: true } }),
      'Book in Seated + Linked Card'
    );
    assert.equal(
      getPaymentMechanicLabel({ primaryPlatform: 'Seated' }, { seated: { available: true, rewardPercentage: 20, bookingRequired: false } }),
      'Activate Monthly + Linked Card'
    );
    assert.equal(
      getPaymentMechanicLabel(
        { primaryPlatform: 'Bilt' },
        { bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true } }
      ),
      'Swipe Any Linked Card'
    );
    assert.equal(
      getPaymentMechanicLabel(
        { primaryPlatform: 'Bilt' },
        { bilt: { available: false, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true } }
      ),
      'Confirm in Bilt App + Linked Card'
    );
    assert.equal(
      getPaymentMechanicLabel(
        { primaryPlatform: 'Bilt' },
        { bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false } }
      ),
      'Confirm in Bilt App + Linked Card'
    );
    assert.equal(
      getPaymentMechanicLabel(
        { primaryPlatform: 'Bilt' },
        { bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } }
      ),
      'Confirm in Bilt App + Linked Card'
    );
    assert.equal(getPaymentMechanicLabel({ primaryPlatform: 'Blackbird' }, {}), 'NFC Puck Tap / In-App Pay');
    assert.equal(getPaymentMechanicLabel({ primaryPlatform: 'Resy Rewards' }, {}), 'Book in Resy Rewards Tab');
    assert.equal(getPaymentMechanicLabel({ primaryPlatform: 'Direct Card' }, {}), 'Pay Directly with Card');
  });

  it('uses canonical Lucide TriangleAlert and Tailwind v4 outline-hidden across FilterBar, VenueCard, VenueCompareTable, MapErrorBoundary, and VenueMapView', async () => {
    const assertNoOutlineNone = (root: ParentNode, label: string) => {
      const offenders = Array.from(root.querySelectorAll('*')).filter((el) => {
        const cls = el.getAttribute('class') ?? '';
        return /(?:^|\s)(?:[a-z-]+:)*outline-none(?:\s|$)/.test(cls);
      });
      assert.equal(offenders.length, 0, `${label} must not use deprecated Tailwind v3 outline-none`);
    };

    const swagatStack = calculateBestStack(swagatVenue, cards, false, {
      asOf: '2026-12-06',
      now: new Date('2026-12-11T12:00:00Z'),
    });

    // 1. FilterBar: TriangleAlert on unverified Bilt toggle + outline-hidden on List/Map view buttons
    await withMounted(
      <FilterBar
        {...createFilterBarProps()}
        includeUnverifiedBilt={false}
        onToggleIncludeUnverifiedBilt={() => {}}
        displayMode="list"
        onDisplayModeChange={() => {}}
      />,
      (container) => {
        assertNoOutlineNone(container, 'FilterBar');
        const warningIcon = container.querySelector('svg.lucide-triangle-alert');
        assert.ok(warningIcon, 'FilterBar renders canonical TriangleAlert icon on unverified Bilt toggle');
        assert.equal(warningIcon.getAttribute('aria-hidden'), 'true', 'FilterBar TriangleAlert preserves aria-hidden="true"');

        const viewButtons = Array.from(container.querySelectorAll('[aria-label="View mode"] button'));
        assert.equal(viewButtons.length, 2, 'FilterBar renders List and Map view buttons');
        for (const btn of viewButtons) {
          assert.ok(
            btn.className.includes('focus-visible:outline-hidden'),
            `FilterBar view button "${btn.textContent?.trim()}" uses focus-visible:outline-hidden`
          );
          assert.ok(
            btn.className.includes('focus-visible:ring-2'),
            `FilterBar view button "${btn.textContent?.trim()}" preserves focus-visible:ring-2`
          );
        }
      }
    );

    // 2. VenueCard: outline-hidden on card container
    await withMounted(
      <VenueCard
        venue={swagatVenue}
        userCards={cards}
        isRentDay={false}
        stack={swagatStack}
        onHideVenue={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      (container) => {
        assertNoOutlineNone(container, 'VenueCard');
        const article = container.querySelector('article[data-venue-item="swagat"]');
        assert.ok(article, 'VenueCard article renders');
        assert.ok(article.className.includes('focus:outline-hidden'), 'VenueCard article uses focus:outline-hidden');
        assert.ok(article.className.includes('focus:ring-2'), 'VenueCard article preserves focus:ring-2');
      }
    );

    // 3. VenueCompareTable: outline-hidden on region, row, venue link, and action buttons
    await withMounted(
      <VenueCompareTable
        items={[{ venue: swagatVenue, distance: 0.3, stack: swagatStack, isOpen: true }]}
        onShowDetails={() => {}}
        onHideVenue={() => {}}
      />,
      (container) => {
        assertNoOutlineNone(container, 'VenueCompareTable');
        const region = container.querySelector('[role="region"]');
        assert.ok(region?.className.includes('focus-visible:outline-hidden'), 'VenueCompareTable region uses focus-visible:outline-hidden');
        const row = container.querySelector('tr[data-venue-item="swagat"]');
        assert.ok(row?.className.includes('focus:outline-hidden'), 'VenueCompareTable row uses focus:outline-hidden');
        const primaryLink = container.querySelector('a[data-venue-primary-link="swagat"]');
        assert.ok(primaryLink?.className.includes('focus-visible:outline-hidden'), 'VenueCompareTable venue link uses focus-visible:outline-hidden');
        const actionButtons = Array.from(container.querySelectorAll('tbody button'));
        assert.equal(actionButtons.length, 2, 'VenueCompareTable renders All programs and Hide buttons');
        for (const btn of actionButtons) {
          assert.ok(btn.className.includes('focus-visible:outline-hidden'), 'VenueCompareTable action button uses focus-visible:outline-hidden');
        }
      }
    );

    // 4. MapErrorBoundary: TriangleAlert + outline-hidden on fallback buttons
    function ThrowingMapChild(): React.ReactElement {
      throw new Error('Synthetic map failure');
    }
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      await withMounted(
        <MapErrorBoundary onReturnToList={() => {}} onReload={() => {}}>
          <ThrowingMapChild />
        </MapErrorBoundary>,
        (container) => {
          assertNoOutlineNone(container, 'MapErrorBoundary');
          const warningIcon = container.querySelector('svg.lucide-triangle-alert');
          assert.ok(warningIcon, 'MapErrorBoundary renders canonical TriangleAlert icon');
          assert.equal(warningIcon.getAttribute('aria-hidden'), 'true', 'MapErrorBoundary TriangleAlert preserves aria-hidden="true"');
          const buttons = Array.from(container.querySelectorAll('button'));
          assert.equal(buttons.length, 2, 'MapErrorBoundary renders Return to List and Reload buttons');
          for (const btn of buttons) {
            assert.ok(btn.className.includes('focus-visible:outline-hidden'), 'MapErrorBoundary button uses focus-visible:outline-hidden');
            assert.ok(btn.className.includes('focus-visible:ring-2'), 'MapErrorBoundary button preserves focus-visible:ring-2');
          }
        }
      );
    } finally {
      console.error = originalConsoleError;
    }

    // 5. VenueMapView: outline-hidden on map canvas, zoom controls, FOCUS_RING buttons + TriangleAlert in tile error banner
    await withMounted(
      <VenueMapView
        venues={[{ venue: swagatVenue, distance: 0.3, stack: swagatStack, isOpen: true }]}
        totalCatalogCount={1}
        userLocation={null}
        userCards={cards}
        isRentDay={false}
        filterKey="api-migration-check"
        onHideVenue={() => {}}
        onFlagVenue={() => {}}
        onShowDetails={() => {}}
        onSwitchToList={() => {}}
        asOf="2026-12-06"
        now={new Date('2026-12-11T12:00:00Z')}
      />,
      async (container) => {
        const canvas = container.querySelector('[role="region"]');
        assert.ok(canvas, 'VenueMapView canvas renders');
        assert.ok(canvas.className.includes('focus:outline-hidden'), 'VenueMapView canvas uses focus:outline-hidden');

        const tileImgs = Array.from(container.querySelectorAll('.dining-map-tiles img'));
        assert.ok(tileImgs.length >= 3, 'VenueMapView renders tile images');
        await act(async () => {
          for (const img of tileImgs.slice(0, 3)) {
            img.dispatchEvent(new window.Event('error'));
          }
        });

        assertNoOutlineNone(container, 'VenueMapView');
        const alertBanner = container.querySelector('[role="alert"]');
        assert.ok(alertBanner, 'VenueMapView renders tile error banner after 3 tile errors');
        const warningIcon = alertBanner.querySelector('svg.lucide-triangle-alert');
        assert.ok(warningIcon, 'VenueMapView tile error banner renders canonical TriangleAlert icon');
        assert.equal(warningIcon.getAttribute('aria-hidden'), 'true', 'VenueMapView TriangleAlert preserves aria-hidden="true"');
        const switchToListBtn = alertBanner.querySelector('button');
        assert.ok(
          switchToListBtn?.className.includes('focus-visible:outline-hidden'),
          'VenueMapView FOCUS_RING button uses focus-visible:outline-hidden'
        );
        const zoomInBtn = container.querySelector('button[aria-label="Zoom in"]');
        assert.ok(
          zoomInBtn?.className.includes('focus-visible:outline-hidden'),
          'VenueMapView zoom button uses focus-visible:outline-hidden'
        );
      }
    );
  });
});
