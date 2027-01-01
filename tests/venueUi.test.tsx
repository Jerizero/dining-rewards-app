import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VenueCard } from '../src/components/VenueCard';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { EmptyStateRecovery, type RelaxableFilterKind } from '../src/components/EmptyStateRecovery';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { hasEstimatedHours } from '../src/utils/calculator';
import { normalizeNeighborhood } from '../src/utils/neighborhoods';
import { VIEW_STATE_KEY, clearAppStorage } from '../src/utils/storage';
import { extractRewardAlerts } from '../src/utils/rewardAlerts';
import type { CardProfile, ProgramConflict, Recommendation, Venue } from '../src/types';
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
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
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
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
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
      assert.match(text, /tap Blackbird puck at arrival/i);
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
      assert.match(checkInText, /200 \$FLY/);

      // Verify Check-in appears after Mutually exclusive box
      assert.ok(
        headings.indexOf(exclusiveHeading) < headings.indexOf(checkInHeading),
        'Check-in section should appear after Mutually exclusive box'
      );
    };

    await withMounted(
      <VenueDetailModal venue={sottoLaLuna} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
      (container) => assertCheckInSection(container, ['Bilt'])
    );

    await withMounted(
      <VenueDetailModal venue={davidBurkeTavern} userCards={cards} isRentDay={false} onClose={() => {}} asOf="2026-12-06" now={new Date('2026-12-11T12:00:00Z')} />,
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
});
