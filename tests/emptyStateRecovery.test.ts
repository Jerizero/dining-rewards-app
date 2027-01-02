import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Venue } from '../src/types';
import {
  computeEmptyStateRecovery,
  matchesPlatformFilter,
  matchesVenueStaticFilters,
  truncateSearchLabel,
  type VenueFilterCriteria,
} from '../src/utils/emptyStateRecovery';
import { buildVenueSearchText, createVenueSearchIndex, tokenizeSearchQuery } from '../src/utils/search';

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
    assert.equal(result.heading, 'All spots are hidden');
    assert.equal(result.hiddenMatchCount, 2);
    assert.deepEqual(result.hiddenMatchIds, ['h1', 'h2']);
    assert.equal(result.hasFilterConstraint, false);
    assert.deepEqual(result.actions, [
      { kind: 'hidden', label: 'View 2 hidden matches', count: 2 },
    ]);
    assert.match(result.diagnostic, /All 2 matching spots are currently hidden/i);
  });

  it('emits singular grammar and exact hiddenMatchIds for a single filtered hidden match', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'carbone-1', name: 'Carbone', neighborhood: 'Greenwich Village', cuisine: 'Italian' }),
      makeVenue({ id: 'other-hidden', name: 'Balthazar', neighborhood: 'SoHo', cuisine: 'French' }),
      makeVenue({ id: 'visible-other', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian' }),
    ];

    const criteria: VenueFilterCriteria = {
      hiddenIdSet: new Set(['carbone-1', 'other-hidden']),
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      platformFilter: 'all',
      searchQuery: 'Carbone',
      openNowOnly: false,
    };

    const result = computeEmptyStateRecovery(venues, criteria, WEDNESDAY_1PM_NYC);
    assert.equal(result.heading, '1 matching spot is hidden');
    assert.equal(result.hiddenMatchCount, 1);
    assert.deepEqual(result.hiddenMatchIds, ['carbone-1']);
    assert.equal(result.hasFilterConstraint, true);
    assert.equal(
      result.diagnostic,
      '1 spot matching "Carbone" is currently hidden. Unhide it to see it.'
    );
  });

  it('emits plural grammar for multiple filtered hidden matches and singular grammar for 1 unfiltered hidden match', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'c1', name: 'Carbone', neighborhood: 'West Village', cuisine: 'Italian' }),
      makeVenue({ id: 'c2', name: 'Carbone Bar', neighborhood: 'West Village', cuisine: 'Italian' }),
    ];

    const filteredPlural = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(['c1', 'c2']),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: 'Carbone',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(filteredPlural.heading, '2 matching spots are hidden');
    assert.deepEqual(filteredPlural.hiddenMatchIds, ['c1', 'c2']);
    assert.equal(filteredPlural.hasFilterConstraint, true);
    assert.equal(
      filteredPlural.diagnostic,
      '2 Italian spots matching "Carbone" are currently hidden. Unhide them to see them.'
    );

    const unfilteredSingular = computeEmptyStateRecovery(
      [venues[0]],
      {
        hiddenIdSet: new Set(['c1']),
        selectedCuisine: 'All',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(unfilteredSingular.heading, 'All spots are hidden');
    assert.deepEqual(unfilteredSingular.hiddenMatchIds, ['c1']);
    assert.equal(unfilteredSingular.hasFilterConstraint, false);
    assert.equal(
      unfilteredSingular.diagnostic,
      'All 1 matching spot is currently hidden. Unhide it to restore your list.'
    );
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

  it('uses lazy VenueSearchIndex only when search tokens are active and earlier filters pass', () => {
    const frenchVenue = makeVenue({
      id: 'lazy-1',
      name: 'Café Cluny',
      neighborhood: 'West Village',
      cuisine: 'French',
      inKind: { available: true, bonusPercentage: 20 },
    });
    const italianVenue = makeVenue({
      id: 'lazy-2',
      name: 'Rezdôra',
      neighborhood: 'Flatiron',
      cuisine: 'Italian',
      inKind: { available: true, bonusPercentage: 20 },
    });

    const index = createVenueSearchIndex();
    assert.equal(index.size(), 0);

    // Empty search tokens should never populate the index
    assert.equal(
      matchesVenueStaticFilters(
        frenchVenue,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'All',
          selectedNeighborhood: 'All',
          platformFilter: 'all',
        },
        [],
        index
      ),
      true
    );
    assert.equal(index.size(), 0);

    // Non-matching cuisine should short-circuit before indexing
    assert.equal(
      matchesVenueStaticFilters(
        italianVenue,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'French',
          selectedNeighborhood: 'All',
          platformFilter: 'all',
        },
        tokenizeSearchQuery('rezdora'),
        index
      ),
      false
    );
    assert.equal(index.size(), 0);

    // Matching earlier filters + active search populates only that venue
    assert.equal(
      matchesVenueStaticFilters(
        frenchVenue,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'French',
          selectedNeighborhood: 'All',
          platformFilter: 'all',
        },
        tokenizeSearchQuery('cafe cluny'),
        index
      ),
      true
    );
    assert.equal(index.size(), 1);

    // computeEmptyStateRecovery reuses and lazily populates VenueSearchIndex
    const recovery = computeEmptyStateRecovery(
      [frenchVenue, italianVenue],
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: 'cafe cluny',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC,
      index
    );
    assert.equal(index.size(), 2);
    assert.deepEqual(recovery.actions, [
      { kind: 'cuisine', label: 'All cuisines (1 spot)', count: 1 },
      { kind: 'search', label: 'Clear "cafe cluny" (1 spot)', count: 1 },
    ]);
  });

  it('reflects address indexing and boilerplate description exclusion in counterfactual recovery counts', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'williamsburg-italian', name: 'Lilia', neighborhood: 'Williamsburg', address: '567 Union Ave, Brooklyn, NY 11222', cuisine: 'Italian', description: 'Wood-fired seafood and handmade pasta.' }),
      makeVenue({ id: 'boilerplate-spot', name: 'Plain Bistro', neighborhood: 'SoHo', address: '200 Spring St, New York, NY 10012', cuisine: 'French', description: 'Plain Bistro in SoHo offering signature Modern Italian fare. Rated 4.5 stars.' }),
    ];

    const brooklynRecovery = computeEmptyStateRecovery(
      venues,
      { hiddenIdSet: new Set(), selectedCuisine: 'Japanese', selectedNeighborhood: 'All', platformFilter: 'all', searchQuery: 'Brooklyn', openNowOnly: false },
      WEDNESDAY_1PM_NYC
    );
    assert.deepEqual(brooklynRecovery.actions, [{ kind: 'cuisine', label: 'All cuisines (1 spot)', count: 1 }]);

    const boilerplateRecovery = computeEmptyStateRecovery(
      venues,
      { hiddenIdSet: new Set(), selectedCuisine: 'All', selectedNeighborhood: 'All', platformFilter: 'all', searchQuery: 'offering signature', openNowOnly: false },
      WEDNESDAY_1PM_NYC
    );
    assert.deepEqual(boilerplateRecovery.actions, [{ kind: 'search', label: 'Clear "offering signature" (2 spots)', count: 2 }]);
  });

  it('excludes unverified Bilt venues from Bilt filter and recovery counts by default and includes them when includeUnverifiedBilt is true', () => {
    const verifiedBilt = makeVenue({
      id: 'bilt-verified',
      name: 'Charlie Bird',
      neighborhood: 'SoHo',
      cuisine: 'Italian',
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    });
    const unverifiedBilt = makeVenue({
      id: 'bilt-unverified',
      name: 'Proxy Pasta',
      neighborhood: 'West Village',
      cuisine: 'Italian',
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
    });
    const missingVerifiedBilt = makeVenue({
      id: 'bilt-missing-flag',
      name: 'Legacy Proxy',
      neighborhood: 'West Village',
      cuisine: 'Italian',
      bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    });

    // Direct matchesPlatformFilter check (default fails closed, opt-in includes all)
    assert.equal(matchesPlatformFilter(verifiedBilt, 'Bilt'), true);
    assert.equal(matchesPlatformFilter(unverifiedBilt, 'Bilt'), false);
    assert.equal(matchesPlatformFilter(missingVerifiedBilt, 'Bilt'), false);
    assert.equal(matchesPlatformFilter(unverifiedBilt, 'Bilt', true), true);
    assert.equal(matchesPlatformFilter(missingVerifiedBilt, 'Bilt', true), true);

    // matchesVenueStaticFilters honors includeUnverifiedBilt
    assert.equal(
      matchesVenueStaticFilters(
        unverifiedBilt,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'All',
          selectedNeighborhood: 'All',
          platformFilter: 'Bilt',
          includeUnverifiedBilt: false,
        },
        [],
        buildVenueSearchText(unverifiedBilt)
      ),
      false
    );
    assert.equal(
      matchesVenueStaticFilters(
        unverifiedBilt,
        {
          hiddenIdSet: new Set(),
          selectedCuisine: 'All',
          selectedNeighborhood: 'All',
          platformFilter: 'Bilt',
          includeUnverifiedBilt: true,
        },
        [],
        buildVenueSearchText(unverifiedBilt)
      ),
      true
    );

    // Empty-state recovery when filtering by Bilt in West Village:
    // Default mode: offers "Include unverified Bilt" (2 spots), "All programs" (2 spots), and "All areas" (1 verified SoHo spot).
    const venues = [verifiedBilt, unverifiedBilt, missingVerifiedBilt];
    const defaultRecovery = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'West Village',
        platformFilter: 'Bilt',
        searchQuery: '',
        openNowOnly: false,
        includeUnverifiedBilt: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.match(defaultRecovery.diagnostic, /on verified Bilt Dining/);
    assert.deepEqual(defaultRecovery.actions, [
      { kind: 'unverifiedBilt', label: 'Include unverified Bilt (2 spots)', count: 2 },
      { kind: 'platform', label: 'All programs (2 spots)', count: 2 },
      { kind: 'neighborhood', label: 'All areas (1 spot)', count: 1 },
    ]);

    // Opt-in mode with cuisine mismatch (French): relaxing cuisine finds the 2 West Village proxy venues
    const optInRecovery = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'French',
        selectedNeighborhood: 'West Village',
        platformFilter: 'Bilt',
        searchQuery: '',
        openNowOnly: false,
        includeUnverifiedBilt: true,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.deepEqual(optInRecovery.actions, [
      { kind: 'cuisine', label: 'All cuisines (2 spots)', count: 2 },
    ]);
  });

  it('returns accurate context-aware headings across all four hiddenMatchCount and hasFilterConstraint combinations', () => {
    const venues: Venue[] = [
      makeVenue({ id: 'v1', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian' }),
      makeVenue({ id: 'v2', name: 'I Sodi', neighborhood: 'West Village', cuisine: 'Italian' }),
    ];

    // 1. hiddenMatchCount > 0, hasFilterConstraint = false -> "All spots are hidden"
    const allHidden = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(['v1', 'v2']),
        selectedCuisine: 'All',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(allHidden.heading, 'All spots are hidden');

    // 2. hiddenMatchCount > 0, hasFilterConstraint = true (singular & plural)
    const oneFilteredHidden = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(['v1']),
        selectedCuisine: 'All',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: 'Via Carota',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(oneFilteredHidden.heading, '1 matching spot is hidden');

    const multiFilteredHidden = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(['v1', 'v2']),
        selectedCuisine: 'Italian',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(multiFilteredHidden.heading, '2 matching spots are hidden');

    // 3. hiddenMatchCount === 0, hasFilterConstraint = false -> "No spots available"
    const noSpotsAvailable = computeEmptyStateRecovery(
      [],
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'All',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(noSpotsAvailable.heading, 'No spots available');
    assert.equal(noSpotsAvailable.diagnostic, 'No spots are available right now.');

    // 4. hiddenMatchCount === 0, hasFilterConstraint = true -> "No spots match your filters"
    const noSpotsMatch = computeEmptyStateRecovery(
      venues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Japanese',
        selectedNeighborhood: 'All',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(noSpotsMatch.heading, 'No spots match your filters');
  });

  it('reports unverified-hours matches separately with honest diagnostic copy and includeUnverifiedHours action', () => {
    const uwsVenues: Venue[] = [
      makeVenue({
        id: 'uws-1',
        name: 'Swagat',
        neighborhood: 'Upper West Side',
        cuisine: 'Indian',
        hours: ALL_DAY_OPEN, // 11-23 7-day placeholder -> hasEstimatedHours === true
      }),
      makeVenue({
        id: 'uws-2',
        name: 'Barney Greengrass',
        neighborhood: 'Upper West Side',
        cuisine: 'American',
        hours: ALL_DAY_OPEN,
      }),
    ];

    const strictResult = computeEmptyStateRecovery(
      uwsVenues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'All',
        selectedNeighborhood: 'Upper West Side',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: true,
        includeUnverifiedHours: false,
      },
      WEDNESDAY_1PM_NYC,
      undefined,
      (venue, currentNow) => venue.hours !== ALL_DAY_OPEN && currentNow.getTime() > 0
    );

    assert.equal(strictResult.unverifiedHoursMatchCount, 2);
    assert.equal(
      strictResult.diagnostic,
      'No spots in Upper West Side have verified open hours right now, but 2 matching spots have unverified hours.'
    );
    assert.doesNotMatch(strictResult.diagnostic, /are open right now/);
    assert.deepEqual(strictResult.actions, [
      { kind: 'includeUnverifiedHours', label: 'Include unverified hours (2 spots)', count: 2 },
    ]);

    // Singular grammar when 1 matching spot has unverified hours
    const singleResult = computeEmptyStateRecovery(
      [uwsVenues[0]],
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'Indian',
        selectedNeighborhood: 'Upper West Side',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: true,
        includeUnverifiedHours: false,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(singleResult.unverifiedHoursMatchCount, 1);
    assert.equal(
      singleResult.diagnostic,
      'No Indian spots in Upper West Side have verified open hours right now, but 1 matching spot has unverified hours.'
    );
    assert.deepEqual(singleResult.actions, [
      { kind: 'includeUnverifiedHours', label: 'Include unverified hours (1 spot)', count: 1 },
    ]);
  });

  it('keeps Turn off Open Now alongside Include unverified hours when verified-closed matches also exist', () => {
    const mixedVenues: Venue[] = [
      makeVenue({
        id: 'unverified-1',
        name: 'Placeholder Bistro',
        neighborhood: 'SoHo',
        cuisine: 'French',
        hours: ALL_DAY_OPEN, // unverified placeholder
      }),
      makeVenue({
        id: 'unverified-2',
        name: 'Placeholder Cafe',
        neighborhood: 'SoHo',
        cuisine: 'French',
        hours: ALL_DAY_OPEN,
      }),
      makeVenue({
        id: 'verified-closed-1',
        name: 'Dinner Only SoHo',
        neighborhood: 'SoHo',
        cuisine: 'French',
        hours: DINNER_ONLY, // verified closed at 1pm
      }),
    ];

    const strictMixed = computeEmptyStateRecovery(
      mixedVenues,
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'French',
        selectedNeighborhood: 'SoHo',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: true,
        includeUnverifiedHours: false,
      },
      WEDNESDAY_1PM_NYC
    );

    assert.equal(strictMixed.unverifiedHoursMatchCount, 2);
    assert.equal(
      strictMixed.diagnostic,
      'No French spots in SoHo have verified open hours right now, but 2 matching spots have unverified hours.'
    );
    assert.deepEqual(strictMixed.actions, [
      { kind: 'openNow', label: 'Turn off Open Now (3 spots)', count: 3 },
      { kind: 'includeUnverifiedHours', label: 'Include unverified hours (2 spots)', count: 2 },
    ]);

    // When includeUnverifiedHours is already true and only verified-closed spots remain
    const relaxedOnlyClosed = computeEmptyStateRecovery(
      [mixedVenues[2]],
      {
        hiddenIdSet: new Set(),
        selectedCuisine: 'French',
        selectedNeighborhood: 'SoHo',
        platformFilter: 'all',
        searchQuery: '',
        openNowOnly: true,
        includeUnverifiedHours: true,
      },
      WEDNESDAY_1PM_NYC
    );
    assert.equal(relaxedOnlyClosed.unverifiedHoursMatchCount, 0);
    assert.equal(
      relaxedOnlyClosed.diagnostic,
      'No French spots in SoHo are open right now. Relax one filter to see matches:'
    );
    assert.deepEqual(relaxedOnlyClosed.actions, [
      { kind: 'openNow', label: 'Turn off Open Now (1 spot)', count: 1 },
    ]);
  });
});
