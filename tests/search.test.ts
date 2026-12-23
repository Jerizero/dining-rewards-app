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

test('normalizeSearchQuery and matchesVenueSearch fold apostrophe variants, dashes, and punctuation-only queries', () => {
  // Apostrophe variants fold to ASCII '
  assert.equal(normalizeSearchQuery("Xi\u2019an Famous Foods"), "xi'an famous foods");
  assert.equal(normalizeSearchQuery("Xi\u2018an Famous Foods"), "xi'an famous foods");
  assert.equal(normalizeSearchQuery("Xi`an Famous Foods"), "xi'an famous foods");
  assert.equal(normalizeSearchQuery("Xi\u02bcan Famous Foods"), "xi'an famous foods");
  assert.equal(normalizeSearchQuery("Xi\u2032an Famous Foods"), "xi'an famous foods");
  assert.equal(normalizeSearchQuery("Xi\uff07an Famous Foods"), "xi'an famous foods");

  // ASCII hyphen and Unicode dashes collapse to single spaces
  for (const dash of ['-', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212']) {
    assert.equal(
      normalizeSearchQuery(`Xi\u2019an Famous Foods ${dash} Greenpoint`),
      "xi'an famous foods greenpoint",
      `Expected dash ${JSON.stringify(dash)} to collapse to a space`
    );
    assert.equal(
      normalizeSearchQuery(`Emilia${dash}Romagna`),
      'emilia romagna',
      `Expected inline dash ${JSON.stringify(dash)} to fold to a space`
    );
  }

  // Dash-only queries normalize to empty
  assert.equal(normalizeSearchQuery('-'), '');
  assert.equal(normalizeSearchQuery('\u2013'), '');
  assert.equal(normalizeSearchQuery(' - \u2014 '), '');

  const xianVenue: SearchableVenue = {
    name: "Xi\u2019an Famous Foods \u2013 Long Island City (Hunter's Point)",
    cuisine: 'Chinese',
    neighborhood: 'Long Island City',
    tags: ['Hand-Pulled Noodles'],
    description: 'Spicy cumin lamb noodles.',
  };
  const precomputed = buildVenueSearchText(xianVenue);

  for (const query of [
    "Xi'an Famous Foods",
    "Xi\u2019an Famous Foods",
    "Xi\u02bcan Famous Foods",
    'Xian Famous Foods',
    "Xi'an Famous Foods - Long Island City",
    "Xi\u2019an Famous Foods \u2013 Long Island City",
    'Xian Famous Foods Long Island City',
    "Hunter's Point",
    "Hunter\u2019s Point",
    'Hunters Point',
    'hand-pulled noodles',
    'hand\u2013pulled noodles',
    'hand pulled noodles',
  ]) {
    assert.equal(matchesVenueSearch(xianVenue, query), true, `Expected match for ${JSON.stringify(query)}`);
    assert.equal(
      matchesVenueSearch(xianVenue, query, precomputed),
      true,
      `Expected precomputed match for ${JSON.stringify(query)}`
    );
  }

  // Punctuation-only queries match all venues instead of zero
  for (const punctQuery of ["'", '\u2019', '-', '\u2013', " ' \u2013 - "]) {
    assert.equal(matchesVenueSearch(xianVenue, punctQuery), true, `Expected ${JSON.stringify(punctQuery)} to match`);
    assert.equal(
      matchesVenueSearch(xianVenue, punctQuery, precomputed),
      true,
      `Expected precomputed ${JSON.stringify(punctQuery)} to match`
    );
  }

  // Direct caller passing normalized text without buildVenueSearchText still matches omitted apostrophes
  const directHaystack = normalizeSearchQuery("Joe\u2019s Pizza");
  assert.equal(matchesVenueSearch(xianVenue, 'Joes Pizza', directHaystack), true);
  assert.equal(matchesVenueSearch(xianVenue, "Joe's Pizza", directHaystack), true);
  assert.equal(matchesVenueSearch(xianVenue, "Joe\u2019s Pizza", directHaystack), true);
});

test('matchesVenueSearch achieves catalog parity across apostrophe and dash variants', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const searchIds = (query: string) =>
    VENUES.filter((v) => matchesVenueSearch(v, query, index.get(v.id))).map((v) => v.id);

  // Punctuation-only queries return the full catalog
  for (const punctQuery of ["'", '\u2019', '-', '\u2013']) {
    assert.equal(searchIds(punctQuery).length, VENUES.length);
  }

  // Xi'an Famous Foods: all 19 spots across curly, straight, modifier, and omitted apostrophes
  const xianStraight = searchIds("Xi'an Famous Foods");
  assert.equal(xianStraight.length, 19);
  for (const variant of [
    "Xi\u2019an Famous Foods",
    "Xi\u02bcan Famous Foods",
    'Xian Famous Foods',
  ]) {
    assert.deepEqual(searchIds(variant), xianStraight, `Expected parity for ${JSON.stringify(variant)}`);
  }

  // Dash variants on Xi'an Famous Foods – Greenpoint
  const xianGreenpoint = searchIds("Xi'an Famous Foods - Greenpoint");
  assert.ok(xianGreenpoint.length > 0);
  assert.deepEqual(searchIds("Xi\u2019an Famous Foods \u2013 Greenpoint"), xianGreenpoint);
  assert.deepEqual(searchIds('Xian Famous Foods Greenpoint'), xianGreenpoint);

  // Additional catalog venues with straight or curly apostrophes
  for (const variants of [
    ["Joe's Pizza", "Joe\u2019s Pizza", 'Joes Pizza'],
    ["Duke's Ramen", "Duke\u2019s Ramen", 'Dukes Ramen'],
    ["Katz's", "Katz\u2019s", 'Katzs'],
    ["L'Artusi", "L\u2019Artusi", 'LArtusi'],
    ["gertrude's", "gertrude\u2019s", 'gertrudes'],
  ] as const) {
    const baseline = searchIds(variants[0]);
    assert.ok(baseline.length > 0, `Expected catalog match for ${variants[0]}`);
    for (const variant of variants.slice(1)) {
      assert.deepEqual(searchIds(variant), baseline, `Expected parity for ${JSON.stringify(variant)}`);
    }
  }
});
