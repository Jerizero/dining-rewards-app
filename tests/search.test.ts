import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenueSearchText,
  createVenueSearchIndex,
  matchesSearchTokens,
  matchesVenueSearch,
  normalizeSearchQuery,
  normalizeSearchText,
  tokenizeSearchQuery,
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

test('normalizeSearchText ASCII fast path preserves exact NFD folding for ASCII, accented, and combining-mark inputs', () => {
  const samples = [
    '',
    'Via Carota',
    'SOHO 123 !@#',
    'Rezdôra',
    'OLIO E PIÙ',
    'Café Cluny',
    '\u0301',
    'e\u0301',
    '  Mixed   Case\t\n ',
  ];
  for (const sample of samples) {
    const expected = sample.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    assert.equal(normalizeSearchText(sample), expected, `Mismatch for ${JSON.stringify(sample)}`);
  }
});

test('createVenueSearchIndex starts empty, caches lazily, and matches eager buildVenueSearchText across catalog', () => {
  const lazyIndex = createVenueSearchIndex();
  assert.equal(lazyIndex.size(), 0);

  const firstVenue = VENUES[0];
  const firstText = lazyIndex.get(firstVenue);
  assert.equal(lazyIndex.size(), 1);
  assert.equal(firstText, buildVenueSearchText(firstVenue));
  // Repeated lookup hits cache without growing size
  assert.equal(lazyIndex.get(firstVenue), firstText);
  assert.equal(lazyIndex.size(), 1);

  // Full catalog parity between lazy index and eager buildVenueSearchText
  for (const venue of VENUES) {
    assert.equal(lazyIndex.get(venue), buildVenueSearchText(venue), `Mismatch for venue ${venue.id}`);
  }
  assert.equal(lazyIndex.size(), VENUES.length);

  // Query parity across diacritics, multi-token, aliased neighborhood, and single-char boundary
  for (const query of [
    'rezdora',
    'Rezdôra',
    'olio e piu',
    'Olio e Più',
    'cafe cluny',
    'italian soho',
    'soho italian',
    'spygold hudson yards',
    'italian w',
    'italian s',
  ]) {
    const tokens = tokenizeSearchQuery(query);
    const lazyMatches = VENUES.filter((v) => matchesSearchTokens(lazyIndex.get(v), tokens)).map((v) => v.id);
    const eagerMatches = VENUES.filter((v) => matchesSearchTokens(buildVenueSearchText(v), tokens)).map((v) => v.id);
    assert.deepEqual(lazyMatches, eagerMatches, `Query mismatch for ${JSON.stringify(query)}`);
  }
});
