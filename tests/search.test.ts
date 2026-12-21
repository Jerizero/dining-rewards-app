import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenueSearchText,
  matchesVenueSearch,
  normalizeSearchQuery,
  type SearchableVenue,
} from '../src/utils/search';
import { VENUES } from '../src/data/venues';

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
