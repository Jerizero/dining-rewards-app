import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Venue } from '../src/types';
import {
  computeEmptyStateRecovery,
  matchesVenueStaticFilters,
  truncateSearchLabel,
  type VenueFilterCriteria,
} from '../src/utils/emptyStateRecovery';
import { buildVenueSearchText, tokenizeSearchQuery } from '../src/utils/search';

const ALL_DAY_OPEN = [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }];
const DINNER_ONLY = [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 }];

function makeVenue(overrides: Partial<Venue> & { id: string; name: string }): Venue {
  return {
    neighborhood: 'West Village',
    address: '100 Bleecker St, New York, NY 10012',
    lat: 40.7282,
    lng: -73.9994,
    cuisine: 'Italian',
    priceRange: '$$$',
    description: 'Neighborhood favorite.',
    hours: ALL_DAY_OPEN,
    ...overrides,
  };
}

// Wednesday 13:00 America/New_York (18:00 UTC in December) -> ALL_DAY_OPEN is open, DINNER_ONLY is closed
const WEDNESDAY_1PM_NYC = new Date('2026-12-16T18:00:00Z');

describe('computeEmptyStateRecovery', () => {
  it('computes single-constraint counterfactual counts sorted descending', () => {
    const venues: Venue[] = [
      // Relaxing platformFilter ('Resy Rewards') alone matches 3 venues
      makeVenue({ id: 'v1', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian', inKind: { available: true, bonusPercentage: 20 } }),
      makeVenue({ id: 'v2', name: 'I Sodi', neighborhood: 'West Village', cuisine: 'Italian', bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } }),
      makeVenue({ id: 'v3', name: 'L Artusi', neighborhood: 'West Village', cuisine: 'Italian', seated: { available: true, rewardPercentage: 25, bookingRequired: false } }),
      // Relaxing neighborhood ('West Village') alone matches 2 venues
      makeVenue({ id: 'v4', name: 'Carbone SoHo', neighborhood: 'SoHo', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 } }),
      makeVenue({ id: 'v5', name: 'Torrisi', neighborhood: 'Nolita', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 } }),
      // Relaxing cuisine ('Italian') alone matches 1 venue
      makeVenue({ id: 'v6', name: 'Buvette', neighborhood: 'West Village', cuisine: 'French', resyRewards: { available: true, bonusMultiplier: 4 } }),
      // Fails two constraints (SoHo + French) -> should not count for any single relaxation
      makeVenue({ id: 'v7', name: 'Balthazar', neighborhood: 'SoHo', cuisine: 'French', resyRewards: { available: true, bonusMultiplier: 4 } }),
    ];

    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(),
      selectedCuisine: 'Italian',
      selectedNeighborhood: 'West Village',
      platformFilter: 'Resy Rewards',
      searchQuery: '',
      openNowOnly: false,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.equal(result.heading, 'No spots match your filters');
    assert.equal(
      result.diagnostic,
      'No Italian spots in West Village on Resy Rewards were found. Relax one filter to see matches:'
    );
    assert.deepEqual(result.actions, [
      { kind: 'platform', label: 'All programs (3 spots)', count: 3 },
      { kind: 'neighborhood', label: 'All areas (2 spots)', count: 2 },
      { kind: 'cuisine', label: 'All cuisines (1 spot)', count: 1 },
    ]);
    assert.equal(result.hiddenMatchCount, 0);
  });

  it('handles Open Now exclusion and only counts open venues toward relaxing other filters', () => {
    const venues: Venue[] = [
      // Matches all filters except Open Now (closed at 1pm)
      makeVenue({ id: 'closed-match-1', name: 'Don Angie', neighborhood: 'West Village', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 }, hours: DINNER_ONLY }),
      makeVenue({ id: 'closed-match-2', name: 'San Sabino', neighborhood: 'West Village', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 }, hours: DINNER_ONLY }),
      // Fails neighborhood AND Open Now -> must NOT count toward neighborhood relaxation
      makeVenue({ id: 'closed-soho', name: 'SoHo Dinner', neighborhood: 'SoHo', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 }, hours: DINNER_ONLY }),
      // Fails neighborhood ONLY (open at 1pm) -> counts toward neighborhood relaxation
      makeVenue({ id: 'open-soho', name: 'SoHo Lunch', neighborhood: 'SoHo', cuisine: 'Italian', resyRewards: { available: true, bonusMultiplier: 4 }, hours: ALL_DAY_OPEN }),
    ];

    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(),
      selectedCuisine: 'Italian',
      selectedNeighborhood: 'West Village',
      platformFilter: 'Resy Rewards',
      searchQuery: '',
      openNowOnly: true,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.equal(
      result.diagnostic,
      'No Italian spots in West Village on Resy Rewards are open right now. Relax one filter to see matches:'
    );
    assert.deepEqual(result.actions, [
      { kind: 'openNow', label: 'Turn off Open Now (2 spots)', count: 2 },
      { kind: 'neighborhood', label: 'All areas (1 spot)', count: 1 },
    ]);
  });

  it('counts hidden matches and produces hidden-specific copy when only hidden venues match', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'h1', name: 'Hidden Spot 1', neighborhood: 'West Village', cuisine: 'Italian' }),
      makeVenue({ id: 'h2', name: 'Hidden Spot 2', neighborhood: 'West Village', cuisine: 'Italian' }),
    ];

    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(['h1', 'h2']),
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      platformFilter: 'all',
      searchQuery: '',
      openNowOnly: false,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.equal(result.hiddenMatchCount, 2);
    assert.deepEqual(result.actions, [
      { kind: 'hidden', label: 'View 2 hidden matches', count: 2 },
    ]);
    assert.match(result.diagnostic, /All 2 matching spots are currently hidden/i);
  });

  it('omits empty relaxation chips on multi-constraint dead ends', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'v1', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian', inKind: { available: true, bonusPercentage: 20 } }),
    ];

    // Fails neighborhood ('SoHo'), cuisine ('Japanese'), and platform ('Seated')
    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(),
      selectedCuisine: 'Japanese',
      selectedNeighborhood: 'SoHo',
      platformFilter: 'Seated',
      searchQuery: '',
      openNowOnly: false,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.deepEqual(result.actions, []);
    assert.match(result.diagnostic, /relaxing any single filter still leaves no matches/i);
  });

  it('truncates long search queries in button labels and diagnostic copy', () => {
    const longQuery = '   extraordinarily long restaurant search query text   ';
    const truncated = truncateSearchLabel(longQuery);
    assert.ok(truncated.length <= 20, `expected truncated length <= 20, got ${truncated.length}`);
    assert.ok(truncated.endsWith('…'));

    const venues: Venue[] = [
      makeVenue({ id: 'v1', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian' }),
    ];
    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(),
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      platformFilter: 'all',
      searchQuery: longQuery,
      openNowOnly: false,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.equal(result.actions.length, 1);
    assert.equal(result.actions[0].kind, 'search');
    assert.equal(result.actions[0].label, `Clear "${truncated}" (1 spot)`);
    assert.ok(result.diagnostic.includes(`"${truncated}"`));
  });

  it('keeps matchesVenueStaticFilters aligned with neighborhood normalization and search tokens', () => {
    const venue = makeVenue({
      id: 'alias-1',
      name: 'Café Gramercy',
      neighborhood: 'Gramercy',
      cuisine: 'French',
      blackbird: { available: true, flyEarn: 100 },
    });
    const searchText = buildVenueSearchText(venue);
    const tokens = tokenizeSearchQuery('cafe gramercy');

    assert.equal(
      matchesVenueStaticFilters(
        venue,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'French',
          selectedNeighborhood: 'Gramercy & Murray Hill',
          platformFilter: 'Blackbird',
        },
        tokens,
        searchText
      ),
      true
    );
    assert.equal(
      matchesVenueStaticFilters(
        venue,
        {
          hiddenIdSet: new Set(['alias-1']),
          selectedCuisine: 'French',
          selectedNeighborhood: 'Gramercy & Murray Hill',
          platformFilter: 'Blackbird',
        },
        tokens,
        searchText
      ),
      false
    );
  });

  it('computes counterfactual recovery for selectedPlatforms (all/any) and stackableOnly', () => {
    const venues: Venue[] = [
      // Matches Seated + Bilt (stackable) only if neighborhood relaxed
      makeVenue({
        id: 'stackable-soho',
        name: 'SoHo Stackable',
        neighborhood: 'SoHo',
        seated: { available: true, rewardPercentage: 15, bookingRequired: false },
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
      }),
      // Matches West Village + Seated + Bilt? No, only inKind + Bilt (not stackable)
      makeVenue({
        id: 'nonstackable-wv',
        name: 'WV Conflict',
        neighborhood: 'West Village',
        inKind: { available: true, bonusPercentage: 20 },
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
      }),
      // Matches West Village + stackable (Resy Rewards + Bilt) if platform relaxed
      makeVenue({
        id: 'stackable-wv-other',
        name: 'WV Resy Bilt',
        neighborhood: 'West Village',
        resyRewards: { available: true, bonusMultiplier: 4 },
        bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
      }),
    ];

    const result = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'West Village',
        platformFilter: 'all',
        selectedPlatforms: ['Seated', 'Bilt'],
        platformMatchMode: 'all',
        stackableOnly: true,
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );

    assert.equal(
      result.diagnostic,
      'No stackable Italian spots in West Village on Seated + Bilt Dining were found. Relax one filter to see matches:'
    );
    assert.deepEqual(result.actions, [
      { kind: 'platform', label: 'All programs (1 spot)', count: 1 },
      { kind: 'neighborhood', label: 'All areas (1 spot)', count: 1 },
    ]);

    const stackableOnlyResult = computeEmptyStateRecovery(
      [venues[1]],
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'West Village',
        platformFilter: 'all',
        selectedPlatforms: ['inKind', 'Bilt'],
        platformMatchMode: 'any',
        stackableOnly: true,
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );

    assert.deepEqual(stackableOnlyResult.actions, [
      { kind: 'stackable', label: 'Turn off Stackable (2+) (1 spot)', count: 1 },
    ]);
  });
});
