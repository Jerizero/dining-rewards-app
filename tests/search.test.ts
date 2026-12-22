import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenueSearchText,
  matchesSearchTokens,
  normalizeSearchQuery,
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

test('matchesSearchTokens matches across all five venue fields with whitespace and case normalization', () => {
  const precomputed = buildVenueSearchText(sampleVenue);

  for (const query of [
    '  Via Carota  ',
    'via   carota',
    '  ITALIAN ',
    ' west   village ',
    '  handmade   pasta ',
    '  TUSCAN  TRATTORIA ',
  ]) {
    const tokens = tokenizeSearchQuery(query);
    assert.equal(
      matchesSearchTokens(buildVenueSearchText(sampleVenue), tokens),
      true,
      `Expected match for ${JSON.stringify(query)}`
    );
    assert.equal(
      matchesSearchTokens(precomputed, tokens),
      true,
      `Expected precomputed match for ${JSON.stringify(query)}`
    );
  }

  const ramenTokens = tokenizeSearchQuery('ramen');
  assert.equal(matchesSearchTokens(buildVenueSearchText(sampleVenue), ramenTokens), false);
  assert.equal(matchesSearchTokens(precomputed, ramenTokens), false);
});

test('buildVenueSearchText and matchesSearchTokens handle whitespace-only queries, undefined tags, empty descriptions, and field boundaries', () => {
  const sparseVenue: SearchableVenue = {
    name: 'Balthazar',
    cuisine: 'French',
    neighborhood: 'SoHo',
    tags: undefined,
    description: '',
  };
  const sparseText = buildVenueSearchText(sparseVenue);

  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('')), true);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('   \t\n  ')), true);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('  balthazar  ')), true);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery(' soho ')), true);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('french ')), true);

  // NUL field delimiter prevents false substring matches spanning adjacent fields
  assert.equal(sparseText.includes('balthazar french'), false);
});

test('tokenizeSearchQuery and matchesSearchTokens preserve real catalog match counts under leading, trailing, and repeated spaces', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const countMatches = (q: string) => {
    const tokens = tokenizeSearchQuery(q);
    if (tokens.length === 0) return VENUES.length;
    return VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens)).length;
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
