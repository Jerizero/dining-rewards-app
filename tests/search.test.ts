import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenueSearchText,
  createSearchSuggestionIndex,
  getGroupedSearchSuggestions,
  matchesVenueSearch,
  normalizeSearchQuery,
  type SearchableVenue,
} from '../src/utils/search';
import { VENUES } from '../src/data/venues';
import { buildNeighborhoodOptions } from '../src/utils/neighborhoods';
import { VALID_CUISINES } from '../src/utils/storage';
import type { Venue } from '../src/types';

const sampleVenue: SearchableVenue = {
  name: 'Via Carota',
  cuisine: 'Italian',
  neighborhood: 'West Village',
  tags: ['Handmade Pasta', 'Date Night'],
  description: 'Rustic Tuscan trattoria serving seasonal vegetables and grilled meats.',
};

test('normalizeSearchQuery trims outer spaces, collapses repeated whitespace, and lowercases', () => {
  assert.equal(normalizeSearchQuery('Via Carota'), 'via carota');
  assert.equal(normalizeSearchQuery('  Via Carota'), 'via carota');
  assert.equal(normalizeSearchQuery('Via Carota  '), 'via carota');
  assert.equal(normalizeSearchQuery('  Via   Carota  '), 'via carota');
  assert.equal(normalizeSearchQuery('\t Via\n\tCarota \r\n'), 'via carota');
  assert.equal(normalizeSearchQuery('SOHO'), 'soho');
  assert.equal(normalizeSearchQuery(''), '');
  assert.equal(normalizeSearchQuery('     '), '');
  assert.equal(normalizeSearchQuery(' \t\n '), '');
});

test('matchesVenueSearch matches across all five venue fields with whitespace and case normalization', () => {
  const precomputed = buildVenueSearchText(sampleVenue);

  for (const query of [
    '  Via Carota  ',
    'via   carota',
    '  ITALIAN ',
    ' west   village ',
    '  handmade   pasta ',
    '  TUSCAN  TRATTORIA ',
  ]) {
    assert.equal(matchesVenueSearch(sampleVenue, query), true, `Expected match for ${JSON.stringify(query)}`);
    assert.equal(
      matchesVenueSearch(sampleVenue, query, precomputed),
      true,
      `Expected precomputed match for ${JSON.stringify(query)}`
    );
  }

  assert.equal(matchesVenueSearch(sampleVenue, 'ramen'), false);
  assert.equal(matchesVenueSearch(sampleVenue, 'ramen', precomputed), false);
});

test('matchesVenueSearch handles whitespace-only queries, undefined tags, empty descriptions, and field boundaries', () => {
  const sparseVenue: SearchableVenue = {
    name: 'Balthazar',
    cuisine: 'French',
    neighborhood: 'SoHo',
    tags: undefined,
    description: '',
  };

  assert.equal(matchesVenueSearch(sparseVenue, ''), true);
  assert.equal(matchesVenueSearch(sparseVenue, '   \t\n  '), true);
  assert.equal(matchesVenueSearch(sparseVenue, '  balthazar  '), true);
  assert.equal(matchesVenueSearch(sparseVenue, ' soho '), true);
  assert.equal(matchesVenueSearch(sparseVenue, 'french '), true);

  // NUL field delimiter prevents false matches spanning adjacent fields
  assert.equal(matchesVenueSearch(sparseVenue, 'balthazar french'), false);
});

test('matchesVenueSearch preserves real catalog match counts under leading, trailing, and repeated spaces', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const countMatches = (q: string) => {
    const normalized = normalizeSearchQuery(q);
    if (!normalized) return VENUES.length;
    return VENUES.filter((v) => matchesVenueSearch(v, normalized, index.get(v.id))).length;
  };

  // Whitespace-only returns all venues
  assert.equal(countMatches('   '), VENUES.length);

  for (const [clean, variants] of [
    ['Via Carota', [' Via Carota', 'Via Carota ', '  Via   Carota  ', 'VIA CAROTA ']],
    ['Balthazar', [' Balthazar', 'Balthazar ', '  balthazar  ']],
    ['SoHo', [' SoHo', 'SoHo ', '  soho  ']],
    ['Pizza', [' Pizza', 'Pizza ', '  PIZZA  ']],
  ] as const) {
    const baseline = countMatches(clean);
    assert.ok(baseline > 0, `Expected at least one catalog match for ${clean}`);
    for (const variant of variants) {
      assert.equal(
        countMatches(variant),
        baseline,
        `Expected ${JSON.stringify(variant)} to match the same ${baseline} venues as ${JSON.stringify(clean)}`
      );
    }
  }
});

function makeVenueFixture(overrides: Partial<Venue> & Pick<Venue, 'id' | 'name'>): Venue {
  return {
    neighborhood: 'West Village',
    address: '100 Bleecker St',
    lat: 40.73,
    lng: -74.0,
    cuisine: 'Italian',
    priceRange: '$$$',
    description: 'Neighborhood dining room.',
    hours: [],
    tags: [],
    ...overrides,
  };
}

test('getGroupedSearchSuggestions ranks prefix matches ahead of word-start and substring matches', () => {
  const venues: Venue[] = [
    makeVenueFixture({ id: 'v-sub', name: 'Ascaris Bistro', neighborhood: 'SoHo', cuisine: 'French' }),
    makeVenueFixture({ id: 'v-word', name: 'Via Carota', neighborhood: 'West Village', cuisine: 'Italian' }),
    makeVenueFixture({ id: 'v-prefix-low', name: 'Carnegie Diner', neighborhood: 'Midtown', cuisine: 'American' }),
    makeVenueFixture({ id: 'v-prefix-high', name: 'Carbone', neighborhood: 'Greenwich Village', cuisine: 'Italian' }),
  ];
  const index = createSearchSuggestionIndex(
    venues,
    ['All', 'Carroll Gardens', 'West Village', 'Midtown'],
    ['All', 'Italian', 'French', 'American']
  );

  const rewardMap: Record<string, { effectiveValue: string; rawPercentValue: number }> = {
    'v-prefix-high': { effectiveValue: '~31% back', rawPercentValue: 31 },
    'v-prefix-low': { effectiveValue: '~22% back', rawPercentValue: 22 },
    'v-word': { effectiveValue: '~28% back', rawPercentValue: 28 },
    'v-sub': { effectiveValue: '~35% back', rawPercentValue: 35 },
  };

  const result = getGroupedSearchSuggestions(index, 'Car', {
    getVenueReward: (id) => rewardMap[id],
  });

  assert.deepEqual(
    result.venues.map((v) => v.venue.name),
    ['Carbone', 'Carnegie Diner', 'Via Carota', 'Ascaris Bistro']
  );
  assert.equal(result.venues[0].rewardLabel, '~31% back');
  assert.deepEqual(
    result.neighborhoods.map((n) => n.label),
    ['Carroll Gardens']
  );
});

test('getGroupedSearchSuggestions excludes hidden venues and enforces 5/3/3/3 group caps', () => {
  const venues: Venue[] = Array.from({ length: 8 }, (_, i) =>
    makeVenueFixture({
      id: `v-${i}`,
      name: `West Spot ${i}`,
      neighborhood: 'West Village',
      cuisine: 'Italian',
      tags: ['West Brunch', 'West Patio', 'West Wine', 'West Omakase'],
    })
  );
  const index = createSearchSuggestionIndex(
    venues,
    ['All', 'West Village', 'West Harlem', 'West Chelsea', 'Westwood'],
    ['All', 'Italian', 'Japanese', 'American', 'Indian']
  );

  const result = getGroupedSearchSuggestions(index, 'West', {
    hiddenIdSet: new Set(['v-0', 'v-1']),
  });

  assert.equal(result.venues.length, 5);
  assert.ok(result.venues.every((v) => v.id !== 'v-0' && v.id !== 'v-1'));
  assert.equal(result.neighborhoods.length, 3);
  assert.equal(result.tags.length, 3);

  const cuisineResult = getGroupedSearchSuggestions(index, 'a');
  assert.ok(cuisineResult.cuisines.length <= 3);
});

test('getGroupedSearchSuggestions returns empty groups for blank queries and matches across real catalog', () => {
  const index = createSearchSuggestionIndex(VENUES, buildNeighborhoodOptions(VENUES), VALID_CUISINES);

  const blank = getGroupedSearchSuggestions(index, '   ');
  assert.deepEqual(blank, { venues: [], neighborhoods: [], cuisines: [], tags: [] });

  const west = getGroupedSearchSuggestions(index, 'West');
  assert.ok(west.venues.length > 0 && west.venues.length <= 5);
  assert.ok(west.neighborhoods.some((n) => n.label === 'West Village'));
  assert.equal(west.neighborhoods[0].label.toLowerCase().startsWith('west'), true);
});
