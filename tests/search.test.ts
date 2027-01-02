import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenueSearchText,
  compareSearchRankedVenues,
  compareVenuesForSortMode,
  createSearchSuggestionIndex,
  createVenueSearchIndex,
  formatFeedStatusSortPhrase,
  getGroupedSearchSuggestions,
  getVenueSearchMatchContext,
  getVenueSearchRelevanceTier,
  matchesSearchTokens,
  normalizeSearchQuery,
  normalizeSearchText,
  SEARCH_RELEVANCE_TIER,
  tokenizeSearchQuery,
  type SearchableVenue,
} from '../src/utils/search';
import { isTemplateEchoDescription } from '../src/utils/description';
import {
  compareClosestVenues,
  hasReliableCoordinates,
  PLACEHOLDER_COORDINATES,
} from '../src/utils/location';
import { VENUES, USER_CARDS } from '../src/data/venues';
import { calculateBestStack } from '../src/utils/calculator';
import { calculateDistance } from '../src/utils/calculator';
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

  // NUL field delimiter prevents false single-token matches spanning adjacent fields
  assert.equal(sparseText.includes('balthazar french'), false);
  assert.equal(matchesSearchTokens(sparseText, ['balthazar french']), false);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('balthazarfrench')), false);
  // Multi-token queries match across separate fields, while rejecting missing tokens
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('balthazar french')), true);
  assert.equal(matchesSearchTokens(sparseText, tokenizeSearchQuery('balthazar sushi')), false);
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

test('normalizeSearchQuery and matchesSearchTokens fold apostrophe variants, dashes, and punctuation-only queries', () => {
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
    const tokens = tokenizeSearchQuery(query);
    assert.equal(
      matchesSearchTokens(buildVenueSearchText(xianVenue), tokens),
      true,
      `Expected match for ${JSON.stringify(query)}`
    );
    assert.equal(
      matchesSearchTokens(precomputed, tokens),
      true,
      `Expected precomputed match for ${JSON.stringify(query)}`
    );
  }

  // Punctuation-only queries match all venues instead of zero
  for (const punctQuery of ["'", '\u2019', '-', '\u2013', " ' \u2013 - "]) {
    const punctTokens = tokenizeSearchQuery(punctQuery);
    assert.deepEqual(punctTokens, [], `Expected ${JSON.stringify(punctQuery)} to tokenize to []`);
    assert.equal(
      matchesSearchTokens(buildVenueSearchText(xianVenue), punctTokens),
      true,
      `Expected ${JSON.stringify(punctQuery)} to match`
    );
    assert.equal(
      matchesSearchTokens(precomputed, punctTokens),
      true,
      `Expected precomputed ${JSON.stringify(punctQuery)} to match`
    );
  }

  // Direct caller passing normalized text without buildVenueSearchText still matches omitted apostrophes
  const directHaystack = normalizeSearchQuery("Joe\u2019s Pizza");
  assert.equal(matchesSearchTokens(directHaystack, tokenizeSearchQuery('Joes Pizza')), true);
  assert.equal(matchesSearchTokens(directHaystack, tokenizeSearchQuery("Joe's Pizza")), true);
  assert.equal(matchesSearchTokens(directHaystack, tokenizeSearchQuery("Joe\u2019s Pizza")), true);

  // Relevance tiers remain consistent across straight, curly, and omitted apostrophes and dashes
  for (const query of ["Xi'an Famous Foods", "Xi\u2019an Famous Foods", 'Xian Famous Foods']) {
    const normalized = normalizeSearchQuery(query);
    const tokens = tokenizeSearchQuery(query);
    assert.equal(
      getVenueSearchRelevanceTier(xianVenue, query),
      SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START
    );
    assert.equal(
      getVenueSearchRelevanceTier(xianVenue, normalized, tokens, precomputed, true),
      SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START
    );
  }
  const joesVenue: SearchableVenue = {
    name: "Joe\u2019s Pizza",
    cuisine: 'Pizza',
    neighborhood: 'Greenwich Village',
    tags: [],
    description: 'Classic NYC slice shop.',
  };
  const joesPrecomputed = buildVenueSearchText(joesVenue);
  for (const query of ["Joe's Pizza", "Joe\u2019s Pizza", 'Joes Pizza']) {
    assert.equal(getVenueSearchRelevanceTier(joesVenue, query), SEARCH_RELEVANCE_TIER.EXACT_NAME);
    assert.equal(
      getVenueSearchRelevanceTier(
        joesVenue,
        normalizeSearchQuery(query),
        tokenizeSearchQuery(query),
        joesPrecomputed,
        true
      ),
      SEARCH_RELEVANCE_TIER.EXACT_NAME
    );
  }
});

test('matchesSearchTokens achieves catalog parity across apostrophe and dash variants', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const searchIds = (query: string) => {
    const tokens = tokenizeSearchQuery(query);
    return VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens)).map((v) => v.id);
  };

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

test('getVenueSearchRelevanceTier assigns ordered tiers across exact name, prefix/word-start, partial name, structured fields, and editorial description', () => {
  const mk = (overrides: Partial<SearchableVenue>): SearchableVenue => ({
    name: 'Spot', cuisine: 'American', neighborhood: 'SoHo', address: '100 Spring St, New York, NY 10012', tags: [], description: 'Cozy spot.', ...overrides,
  });

  assert.equal(getVenueSearchRelevanceTier(mk({ name: 'Bar' }), 'bar'), SEARCH_RELEVANCE_TIER.EXACT_NAME);
  assert.equal(getVenueSearchRelevanceTier(mk({ name: 'Bar Italia' }), 'bar'), SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START);
  assert.equal(getVenueSearchRelevanceTier(mk({ name: 'Oyster Bar' }), 'bar'), SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START);
  assert.equal(getVenueSearchRelevanceTier(mk({ name: 'Sandbar' }), 'bar'), SEARCH_RELEVANCE_TIER.PARTIAL_NAME);
  assert.equal(getVenueSearchRelevanceTier(mk({ name: 'Dante', cuisine: 'Cocktails & Bar' }), 'bar'), SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD);
  const descOnly = mk({ name: 'Balthazar', cuisine: 'French', description: 'Bustling Parisian brasserie with a lively raw bar.' });
  assert.equal(getVenueSearchRelevanceTier(descOnly, 'bar'), SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION);

  // Empty or whitespace-only queries return tier 0 so callers preserve default sort order
  assert.equal(getVenueSearchRelevanceTier(descOnly, ''), 0);
  assert.equal(getVenueSearchRelevanceTier(descOnly, '   '), 0);
});

test('exact name queries outrank description-only and partial matches in the real catalog', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const stackById = new Map(VENUES.map((v) => [v.id, calculateBestStack(v, USER_CARDS, false)]));

  for (const query of ['Al Di La', 'Bar Italia', 'The Modern', 'The Good Good', 'Manhatta']) {
    const tokens = tokenizeSearchQuery(query);
    const normalizedQuery = normalizeSearchQuery(query);
    const ranked = VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens))
      .map((venue) => ({
        venue,
        distance: undefined,
        stack: stackById.get(venue.id)!,
        relevanceTier: getVenueSearchRelevanceTier(venue, normalizedQuery, tokens),
      }))
      .sort((a, b) => compareSearchRankedVenues(a, b, 'top-reward', true));

    assert.ok(ranked.length > 0, `Expected catalog matches for ${JSON.stringify(query)}`);
    assert.equal(normalizeSearchQuery(ranked[0].venue.name), normalizedQuery);
    assert.equal(ranked[0].relevanceTier, SEARCH_RELEVANCE_TIER.EXACT_NAME);
    for (const entry of ranked.filter((e) => e.relevanceTier === SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION)) {
      assert.ok(ranked.indexOf(entry) > 0, `Expected description-only match ${entry.venue.name} below ${query}`);
    }
  }
});

test('compareSearchRankedVenues sorts by rawPercentValue in top-reward mode and by distance in closest mode within the same tier', () => {
  const items = [
    { id: 'exact-low-far', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 3.5, stack: { rawPercentValue: 10 } },
    { id: 'exact-high-near', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 1.2, stack: { rawPercentValue: 25 } },
    { id: 'desc-highest-nearest', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 0.2, stack: { rawPercentValue: 40 } },
    { id: 'struct-mid-a', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 2.0, stack: { rawPercentValue: 15 } },
    { id: 'struct-mid-b', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.8, stack: { rawPercentValue: 30 } },
  ];
  const sortIds = (list: typeof items, mode: 'top-reward' | 'closest', active: boolean) =>
    [...list].sort((a, b) => compareSearchRankedVenues(a, b, mode, active)).map((x) => x.id);

  assert.deepEqual(sortIds(items, 'top-reward', true), ['exact-high-near', 'exact-low-far', 'struct-mid-b', 'struct-mid-a', 'desc-highest-nearest']);
  assert.deepEqual(sortIds(items, 'closest', true), ['exact-high-near', 'exact-low-far', 'struct-mid-b', 'struct-mid-a', 'desc-highest-nearest']);

  const sameTier = [
    { id: 'higher-reward-farther', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 4.0, stack: { rawPercentValue: 32 } },
    { id: 'lower-reward-closer', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.5, stack: { rawPercentValue: 12 } },
  ];
  assert.deepEqual(sortIds(sameTier, 'top-reward', true), ['higher-reward-farther', 'lower-reward-closer']);
  assert.deepEqual(sortIds(sameTier, 'closest', true), ['lower-reward-closer', 'higher-reward-farther']);

  // Empty search (hasActiveSearch = false) preserves raw sortMode order without tier reordering
  assert.deepEqual(sortIds(items, 'top-reward', false), ['desc-highest-nearest', 'struct-mid-b', 'exact-high-near', 'struct-mid-a', 'exact-low-far']);
  assert.deepEqual(sortIds(items, 'closest', false), ['desc-highest-nearest', 'struct-mid-b', 'exact-high-near', 'struct-mid-a', 'exact-low-far']);
});

test('compareVenuesForSortMode sorts by distance first in closest mode and by relevanceTier then rawPercentValue in top-reward mode', () => {
  const items = [
    { id: 'exact-low-far', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 3.5, stack: { rawPercentValue: 10 } },
    { id: 'exact-high-near', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 1.2, stack: { rawPercentValue: 25 } },
    { id: 'desc-highest-nearest', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 0.2, stack: { rawPercentValue: 40 } },
    { id: 'struct-mid-a', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 2.0, stack: { rawPercentValue: 15 } },
    { id: 'struct-mid-b', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.8, stack: { rawPercentValue: 30 } },
  ];
  const sortIds = (list: typeof items, mode: 'top-reward' | 'closest', active: boolean) =>
    [...list].sort((a, b) => compareVenuesForSortMode(a, b, mode, active)).map((x) => x.id);

  assert.deepEqual(sortIds(items, 'top-reward', true), ['exact-high-near', 'exact-low-far', 'struct-mid-b', 'struct-mid-a', 'desc-highest-nearest']);
  assert.deepEqual(sortIds(items, 'closest', true), ['desc-highest-nearest', 'struct-mid-b', 'exact-high-near', 'struct-mid-a', 'exact-low-far']);
  assert.deepEqual(sortIds(items, 'top-reward', false), ['desc-highest-nearest', 'struct-mid-b', 'exact-high-near', 'struct-mid-a', 'exact-low-far']);
  assert.deepEqual(sortIds(items, 'closest', false), ['desc-highest-nearest', 'struct-mid-b', 'exact-high-near', 'struct-mid-a', 'exact-low-far']);
});

test('compareVenuesForSortMode breaks equal-distance ties by relevanceTier then rawPercentValue in closest mode', () => {
  const equalDistanceItems = [
    { id: 'desc-high-reward', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 0.5, stack: { rawPercentValue: 35 } },
    { id: 'struct-low-reward', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.5, stack: { rawPercentValue: 15 } },
    { id: 'struct-high-reward', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.5, stack: { rawPercentValue: 28 } },
    { id: 'exact-low-reward', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 0.5, stack: { rawPercentValue: 10 } },
    { id: 'closer-desc', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 0.1, stack: { rawPercentValue: 5 } },
  ];

  const activeOrder = [...equalDistanceItems]
    .sort((a, b) => compareVenuesForSortMode(a, b, 'closest', true))
    .map((x) => x.id);
  assert.deepEqual(activeOrder, [
    'closer-desc',
    'exact-low-reward',
    'struct-high-reward',
    'struct-low-reward',
    'desc-high-reward',
  ]);

  // When search is inactive, equal-distance ties break directly by rawPercentValue descending
  const inactiveOrder = [...equalDistanceItems]
    .sort((a, b) => compareVenuesForSortMode(a, b, 'closest', false))
    .map((x) => x.id);
  assert.deepEqual(inactiveOrder, [
    'closer-desc',
    'desc-high-reward',
    'struct-high-reward',
    'struct-low-reward',
    'exact-low-reward',
  ]);
});

test('compareVenuesForSortMode ranks defined distances ahead of undefined in closest mode and preserves top-reward tier precedence', () => {
  const mixedDistances = [
    { id: 'undef-exact-high', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: undefined, stack: { rawPercentValue: 40 } },
    { id: 'far-desc-low', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 5.0, stack: { rawPercentValue: 8 } },
    { id: 'undef-struct-higher', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: undefined, stack: { rawPercentValue: 30 } },
    { id: 'undef-struct-lower', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: undefined, stack: { rawPercentValue: 12 } },
    { id: 'zero-dist-desc', relevanceTier: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION, distance: 0, stack: { rawPercentValue: 5 } },
  ];

  const closestActive = [...mixedDistances]
    .sort((a, b) => compareVenuesForSortMode(a, b, 'closest', true))
    .map((x) => x.id);
  assert.deepEqual(closestActive, [
    'zero-dist-desc',
    'far-desc-low',
    'undef-exact-high',
    'undef-struct-higher',
    'undef-struct-lower',
  ]);

  // top-reward ignores distance and preserves relevanceTier precedence even when distances are defined
  const topRewardActive = [...mixedDistances]
    .sort((a, b) => compareVenuesForSortMode(a, b, 'top-reward', true))
    .map((x) => x.id);
  assert.deepEqual(topRewardActive, [
    'undef-exact-high',
    'undef-struct-higher',
    'undef-struct-lower',
    'far-desc-low',
    'zero-dist-desc',
  ]);
});

test('real catalog Closest search queries sort strictly by distance ascending from Bryant Park', () => {
  const bryantPark = { lat: 40.7536, lng: -73.9832 };
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const stackById = new Map(VENUES.map((v) => [v.id, calculateBestStack(v, USER_CARDS, false)]));

  for (const query of ['italian', 'sushi', 'tacos', 'midtown']) {
    const tokens = tokenizeSearchQuery(query);
    const normalizedQuery = normalizeSearchQuery(query);
    const ranked = VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens))
      .map((venue) => ({
        venue,
        distance: calculateDistance(bryantPark.lat, bryantPark.lng, venue.lat, venue.lng),
        stack: stackById.get(venue.id)!,
        relevanceTier: getVenueSearchRelevanceTier(venue, normalizedQuery, tokens),
      }))
      .sort((a, b) => compareVenuesForSortMode(a, b, 'closest', true));

    assert.ok(ranked.length > 5, `Expected multiple catalog matches for ${JSON.stringify(query)}`);

    // Every result must be in monotonic non-decreasing distance order
    for (let i = 1; i < ranked.length; i++) {
      assert.ok(
        ranked[i].distance >= ranked[i - 1].distance,
        `Expected ${JSON.stringify(query)} result #${i} (${ranked[i].venue.name}, ${ranked[i].distance.toFixed(2)} mi) >= #${i - 1} (${ranked[i - 1].venue.name}, ${ranked[i - 1].distance.toFixed(2)} mi)`
      );
    }

    // Closest match must be within 0.5 miles of Bryant Park, never buried behind distant name matches
    assert.ok(
      ranked[0].distance < 0.5,
      `Expected closest ${JSON.stringify(query)} result to be < 0.5 mi from Bryant Park, got ${ranked[0].venue.name} at ${ranked[0].distance.toFixed(2)} mi`
    );
  }
});

test('venue.address is indexed so Brooklyn, Broadway, and 10012 match every catalog venue with those terms in address', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));

  for (const term of ['Brooklyn', 'Broadway', '10012']) {
    const tokens = tokenizeSearchQuery(term);
    const normalizedTerm = normalizeSearchQuery(term);
    const matchedIds = new Set(VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokens)).map((v) => v.id));
    const addressVenues = VENUES.filter((v) => normalizeSearchQuery(v.address || '').includes(normalizedTerm));
    assert.ok(addressVenues.length > 0, `Expected catalog venues with ${term} in address`);
    for (const venue of addressVenues) {
      assert.ok(matchedIds.has(venue.id), `Expected ${JSON.stringify(term)} to match ${venue.name} (${venue.address})`);
    }
  }

  const brooklynMatches = new Set(
    VENUES.filter((v) => matchesSearchTokens(index.get(v.id) ?? '', tokenizeSearchQuery('Brooklyn'))).map((v) => v.name.toLowerCase())
  );
  assert.ok(brooklynMatches.has('lilia'), 'Expected "Brooklyn" to match Lilia via address');
  assert.ok(brooklynMatches.has('misi'), 'Expected "Brooklyn" to match Misi via address');
});

test('boilerplate descriptions detected by isTemplateEchoDescription are excluded from search matching', () => {
  const boilerplateDescription = 'Pasta Place in SoHo offering signature Italian fare. Rated 4.6 stars on Google.';
  assert.equal(isTemplateEchoDescription(boilerplateDescription), true);

  const boilerplateVenue: SearchableVenue = {
    name: 'Pasta Place', cuisine: 'Italian', neighborhood: 'SoHo', address: '100 Spring St, New York, NY 10012', tags: ['Dinner'], description: boilerplateDescription,
  };
  const searchText = buildVenueSearchText(boilerplateVenue);
  assert.equal(matchesSearchTokens(searchText, tokenizeSearchQuery('offering signature')), false);
  assert.equal(matchesSearchTokens(searchText, tokenizeSearchQuery('rated 4.6')), false);
  assert.equal(searchText.includes(normalizeSearchQuery('offering signature')), false);
  assert.equal(matchesSearchTokens(searchText, tokenizeSearchQuery('pasta place')), true);
  assert.equal(matchesSearchTokens(searchText, tokenizeSearchQuery('10012')), true);

  const boilerplateCatalogVenues = VENUES.filter((v) => isTemplateEchoDescription(v.description));
  assert.ok(boilerplateCatalogVenues.length > 0, 'Expected boilerplate venues in catalog');
  const tokens = tokenizeSearchQuery('offering signature');
  for (const venue of boilerplateCatalogVenues) {
    assert.equal(matchesSearchTokens(buildVenueSearchText(venue), tokens), false);
  }
});

test('formatFeedStatusSortPhrase distinguishes active search relevance ranking from default browsing sort', () => {
  assert.equal(formatFeedStatusSortPhrase('top-reward', 'all', false), 'sorted by highest reward');
  assert.equal(formatFeedStatusSortPhrase('top-reward', 'inKind', false), 'sorted by highest inKind reward');
  assert.equal(formatFeedStatusSortPhrase('top-reward', 'Bilt', false), 'sorted by highest Bilt Dining reward');
  assert.equal(formatFeedStatusSortPhrase('closest', 'all', false), 'sorted by proximity');
  assert.equal(formatFeedStatusSortPhrase('closest', 'inKind', false), 'sorted by proximity');

  assert.equal(formatFeedStatusSortPhrase('top-reward', 'all', true), 'ranked by relevance, then highest reward');
  assert.equal(
    formatFeedStatusSortPhrase('top-reward', 'inKind', true),
    'ranked by relevance, then highest inKind reward'
  );
  assert.equal(
    formatFeedStatusSortPhrase('top-reward', 'Bilt', true),
    'ranked by relevance, then highest Bilt Dining reward'
  );
  assert.equal(formatFeedStatusSortPhrase('closest', 'all', true), 'sorted by proximity, then relevance');
  assert.equal(formatFeedStatusSortPhrase('closest', 'inKind', true), 'sorted by proximity, then relevance');
});

test('getVenueSearchMatchContext returns cues only for hidden address or tag matches and prefers address', () => {
  const venue: SearchableVenue = {
    name: 'Grotta Azzurra',
    cuisine: 'Italian',
    neighborhood: 'Chinatown & Little Italy',
    address: '177 Mulberry St, New York, NY 10013',
    tags: ['italian', 'pizza', 'late night', 'wood-fired pizza', 'Pizza'],
    description: 'Historic Little Italy institution serving homemade pastas.',
  };

  // Empty / whitespace queries return null
  assert.equal(getVenueSearchMatchContext(venue, ''), null);
  assert.equal(getVenueSearchMatchContext(venue, '   '), null);

  // Visible card fields (name, cuisine, neighborhood, editorial description) return null
  assert.equal(getVenueSearchMatchContext(venue, 'grotta'), null);
  assert.equal(getVenueSearchMatchContext(venue, 'italian'), null);
  assert.equal(getVenueSearchMatchContext(venue, 'little italy'), null);
  assert.equal(getVenueSearchMatchContext(venue, 'homemade pastas'), null);

  // Apostrophe-folded queries match visible names, hidden addresses, and hidden tags consistently
  const apostropheVenue: SearchableVenue = {
    name: "L'Artusi",
    cuisine: 'Italian',
    neighborhood: 'West Village',
    address: "123 St. Mark's Pl, New York, NY 10003",
    tags: ["chef's table"],
    description: 'Bustling West Village Italian spot.',
  };
  assert.equal(getVenueSearchMatchContext(apostropheVenue, "l'artusi"), null);
  assert.equal(getVenueSearchMatchContext(apostropheVenue, 'lartusi'), null);
  assert.deepEqual(getVenueSearchMatchContext(apostropheVenue, "mark's"), {
    kind: 'address',
    label: 'Address match',
    value: "123 St. Mark's Pl",
  });
  assert.deepEqual(getVenueSearchMatchContext(apostropheVenue, 'marks'), {
    kind: 'address',
    label: 'Address match',
    value: "123 St. Mark's Pl",
  });
  assert.deepEqual(getVenueSearchMatchContext(apostropheVenue, "chef's table"), {
    kind: 'tag',
    label: 'Tag match',
    value: "Chef's Table",
  });
  assert.deepEqual(getVenueSearchMatchContext(apostropheVenue, 'chefs'), {
    kind: 'tag',
    label: 'Tag match',
    value: "Chef's Table",
  });

  // Address match strips trailing city/state/ZIP when street contains the matched token
  assert.deepEqual(getVenueSearchMatchContext(venue, 'mulberry'), {
    kind: 'address',
    label: 'Address match',
    value: '177 Mulberry St',
  });

  // ZIP code query preserves the full address because the matched token is in the suffix
  assert.deepEqual(getVenueSearchMatchContext(venue, '10013'), {
    kind: 'address',
    label: 'Address match',
    value: '177 Mulberry St, New York, NY 10013',
  });

  // Street-only addresses (with or without country suffix) preserve street suffixes like St/Rd/Dr/Ln/Ct/Pl
  for (const [address, query, expected] of [
    ['177 Mulberry St', 'mulberry', '177 Mulberry St'],
    ['177 Mulberry ST', 'mulberry', '177 Mulberry ST'],
    ['177 Mulberry St, USA', 'mulberry', '177 Mulberry St'],
    ['177 Mulberry ST, USA', 'mulberry', '177 Mulberry ST'],
    ['50 Mulberry Rd', 'mulberry', '50 Mulberry Rd'],
    ['50 Mulberry RD', 'mulberry', '50 Mulberry RD'],
    ['12 Mulberry Dr', 'mulberry', '12 Mulberry Dr'],
    ['12 Mulberry DR', 'mulberry', '12 Mulberry DR'],
    ['5 Mulberry Ln', 'mulberry', '5 Mulberry Ln'],
    ['5 Mulberry LN', 'mulberry', '5 Mulberry LN'],
    ['8 Mulberry Ct', 'mulberry', '8 Mulberry Ct'],
    ['8 Mulberry CT', 'mulberry', '8 Mulberry CT'],
    ['42 Mulberry Pl', 'mulberry', '42 Mulberry Pl'],
    ['42 Mulberry PL', 'mulberry', '42 Mulberry PL'],
    ['177 Mulberry ST 10013', 'mulberry', '177 Mulberry ST'],
    ['177 Mulberry ST 10013, USA', 'mulberry', '177 Mulberry ST'],
    ['50 Mulberry RD 12345', 'mulberry', '50 Mulberry RD'],
    ['50 Mulberry RD 12345-6789', 'mulberry', '50 Mulberry RD'],
    ['12 Mulberry DR 10013', 'mulberry', '12 Mulberry DR'],
    ['5 Mulberry LN 10013', 'mulberry', '5 Mulberry LN'],
    ['8 Mulberry CT 10013', 'mulberry', '8 Mulberry CT'],
    ['42 Mulberry PL 10013', 'mulberry', '42 Mulberry PL'],
    ['177 Mulberry, ST 10013', 'mulberry', '177 Mulberry, ST'],
    ['177 Mulberry St, NY 10013', 'mulberry', '177 Mulberry St'],
    ['177 Mulberry St, 10013', 'mulberry', '177 Mulberry St'],
    ['71 Mulberry Suite 1, New York, NY', 'mulberry', '71 Mulberry Suite 1'],
  ] as const) {
    assert.deepEqual(
      getVenueSearchMatchContext({ ...venue, address }, query),
      {
        kind: 'address',
        label: 'Address match',
        value: expected,
      },
      `Expected ${JSON.stringify(address)} to format as ${JSON.stringify(expected)}`
    );
  }

  // Address cue takes precedence when both address and tags match unmatched tokens
  assert.deepEqual(getVenueSearchMatchContext(venue, 'mulberry pizza'), {
    kind: 'address',
    label: 'Address match',
    value: '177 Mulberry St',
  });

  // Tag match deduplicates case-insensitively, title-cases lowercase tags, and caps at 2 tags
  assert.deepEqual(getVenueSearchMatchContext(venue, 'pizza'), {
    kind: 'tag',
    label: 'Tag match',
    value: 'Pizza, Wood-Fired Pizza',
  });

  // Boilerplate template-echo descriptions are treated as hidden (not visible on VenueCard)
  const boilerplateVenue: SearchableVenue = {
    name: 'Sushi By Bou - Nomad',
    cuisine: 'Japanese',
    neighborhood: 'Gramercy & Murray Hill',
    address: '32 E 32nd Street, New York, NY 10016',
    tags: ['Cocktails', 'Omakase', 'Seafood'],
    description: 'Sushi By Bou - Nomad in Gramercy & Murray Hill offering signature Japanese fare. Rated 4.6★.',
  };
  assert.deepEqual(getVenueSearchMatchContext(boilerplateVenue, 'omakase'), {
    kind: 'tag',
    label: 'Tag match',
    value: 'Omakase',
  });
});

test('getVenueSearchMatchContext matches real catalog expectations for mulberry, pizza, and omakase', () => {
  const byName = (name: string) => {
    const found = VENUES.find((v) => v.name === name);
    assert.ok(found, `Expected catalog venue ${name}`);
    return found;
  };

  assert.deepEqual(getVenueSearchMatchContext(byName('Grotta Azzurra'), 'mulberry'), {
    kind: 'address',
    label: 'Address match',
    value: '177 Mulberry St',
  });
  assert.equal(getVenueSearchMatchContext(byName("Regina's Grocery - Mulberry St."), 'mulberry'), null);
  assert.equal(getVenueSearchMatchContext(byName('The Mulberry'), 'mulberry'), null);

  assert.deepEqual(getVenueSearchMatchContext(byName('La Piazza'), 'pizza'), {
    kind: 'tag',
    label: 'Tag match',
    value: 'Pizza',
  });
  assert.equal(getVenueSearchMatchContext(byName('See No Evil Pizza'), 'pizza'), null);

  assert.deepEqual(getVenueSearchMatchContext(byName('Sushi By Bou - Nomad'), 'omakase'), {
    kind: 'tag',
    label: 'Tag match',
    value: 'Omakase',
  });
});

test('compareSearchRankedVenues ranks verified-distance venues ahead of approximateLocation (undefined distance) venues in closest mode', () => {
  const mixed = [
    { id: 'approx-high-reward', relevanceTier: 0, distance: undefined, stack: { rawPercentValue: 45 } },
    { id: 'verified-far', relevanceTier: 0, distance: 5.2, stack: { rawPercentValue: 8 } },
    { id: 'approx-mid-reward', relevanceTier: 0, distance: undefined, stack: { rawPercentValue: 20 } },
    { id: 'verified-near', relevanceTier: 0, distance: 0.4, stack: { rawPercentValue: 12 } },
  ];

  const closestOrder = [...mixed]
    .sort((a, b) => compareSearchRankedVenues(a, b, 'closest', false))
    .map((x) => x.id);
  assert.deepEqual(closestOrder, ['verified-near', 'verified-far', 'approx-high-reward', 'approx-mid-reward']);

  const topRewardOrder = [...mixed]
    .sort((a, b) => compareSearchRankedVenues(a, b, 'top-reward', false))
    .map((x) => x.id);
  assert.deepEqual(topRewardOrder, ['approx-high-reward', 'approx-mid-reward', 'verified-near', 'verified-far']);
});

test('hasReliableCoordinates rejects approximate flag, Times Square placeholder, and non-finite coordinates', () => {
  assert.equal(hasReliableCoordinates({ lat: 40.7591, lng: -73.9862 }), true);
  assert.equal(hasReliableCoordinates({ lat: 40.758018493652344, lng: -73.9855 }), true);
  assert.equal(hasReliableCoordinates({ lat: 40.758, lng: -73.9855, coordinatesApproximate: false }), false);
  assert.equal(
    hasReliableCoordinates({ lat: PLACEHOLDER_COORDINATES.lat, lng: PLACEHOLDER_COORDINATES.lng }),
    false
  );
  assert.equal(
    hasReliableCoordinates({ lat: 40.7447, lng: -73.9485, coordinatesApproximate: true }),
    false
  );
  assert.equal(
    hasReliableCoordinates({ lat: 40.7447, lng: -73.9485, approximateLocation: true }),
    false
  );
  assert.equal(hasReliableCoordinates({ lat: Number.NaN, lng: -73.9855 }), false);
  assert.equal(hasReliableCoordinates({ lat: 40.7581, lng: Number.POSITIVE_INFINITY }), false);
  assert.equal(hasReliableCoordinates({ lat: Number.NEGATIVE_INFINITY, lng: -73.9855 }), false);
});

test('compareClosestVenues ranks defined distances before undefined and breaks ties by descending rawPercentValue', () => {
  const entries = [
    { id: 'unknown-low', relevanceTier: 0, distance: undefined, stack: { rawPercentValue: 12 } },
    { id: 'same-dist-low', relevanceTier: 0, distance: 0.3, stack: { rawPercentValue: 18 } },
    { id: 'unknown-high', relevanceTier: 0, distance: undefined, stack: { rawPercentValue: 35 } },
    { id: 'nearest', relevanceTier: 0, distance: 0.1, stack: { rawPercentValue: 8 } },
    { id: 'same-dist-high', relevanceTier: 0, distance: 0.3, stack: { rawPercentValue: 28 } },
    { id: 'farther', relevanceTier: 0, distance: 1.4, stack: { rawPercentValue: 40 } },
  ];

  const sortedDirect = [...entries].sort(compareClosestVenues).map((e) => e.id);
  assert.deepEqual(sortedDirect, [
    'nearest',
    'same-dist-high',
    'same-dist-low',
    'farther',
    'unknown-high',
    'unknown-low',
  ]);

  const sortedViaSearch = [...entries]
    .sort((a, b) => compareSearchRankedVenues(a, b, 'closest', false))
    .map((e) => e.id);
  assert.deepEqual(sortedViaSearch, sortedDirect);

  // When search is active, relevanceTier still takes precedence over closest distance
  const tiered = [
    { id: 'struct-known', relevanceTier: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD, distance: 0.1, stack: { rawPercentValue: 30 } },
    { id: 'exact-unknown-low', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: undefined, stack: { rawPercentValue: 10 } },
    { id: 'exact-unknown-high', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: undefined, stack: { rawPercentValue: 25 } },
    { id: 'exact-known', relevanceTier: SEARCH_RELEVANCE_TIER.EXACT_NAME, distance: 2.0, stack: { rawPercentValue: 5 } },
  ];
  const sortedTiered = [...tiered]
    .sort((a, b) => compareSearchRankedVenues(a, b, 'closest', true))
    .map((e) => e.id);
  assert.deepEqual(sortedTiered, ['exact-known', 'exact-unknown-high', 'exact-unknown-low', 'struct-known']);
});

test('getVenueSearchRelevanceTier with precomputedSearchText matches direct calls across the full 3,300-venue catalog', () => {
  const index = new Map(VENUES.map((v) => [v.id, buildVenueSearchText(v)]));
  const queries = [
    // Broad queries
    'ny',
    'a',
    'e',
    'new york',
    's',
    'st',
    // Exact name queries
    'Al Di La',
    'Bar Italia',
    'Via Carota',
    // Diacritic queries
    'café',
    'cafe',
    'crème',
    // Address queries
    'Brooklyn',
    'Broadway',
    '10012',
    // Description-only / thematic queries
    'brasserie',
    'omakase',
    'rooftop',
  ];

  for (const query of queries) {
    const normalizedQuery = normalizeSearchQuery(query);
    const tokens = tokenizeSearchQuery(query);
    for (const venue of VENUES) {
      const searchText = index.get(venue.id) ?? '';
      if (!matchesSearchTokens(searchText, tokens)) continue;

      const directTier = getVenueSearchRelevanceTier(venue, query);
      const precomputedTier = getVenueSearchRelevanceTier(
        venue,
        normalizedQuery,
        tokens,
        searchText,
        true
      );
      assert.equal(
        precomputedTier,
        directTier,
        `Tier mismatch for venue "${venue.name}" (${venue.id}) on query ${JSON.stringify(query)}`
      );
    }
  }
});

test('getVenueSearchRelevanceTier falls back safely on missing or malformed precomputedSearchText and handles query edge cases', () => {
  const venue: SearchableVenue = {
    name: 'Café Cluny',
    cuisine: 'French',
    neighborhood: 'West Village',
    address: '284 W 12th St, New York, NY 10014',
    tags: ['Brunch', 'Date Night'],
    description: 'Cozy neighborhood bistro known for crème brûlée.',
  };
  const validPrecomputed = buildVenueSearchText(venue);

  // Missing, empty, and malformed precomputedSearchText fall back to exact same tiers
  for (const query of ['cafe cluny', 'cafe', 'cluny', 'west village', '10014', 'creme']) {
    const expected = getVenueSearchRelevanceTier(venue, query);
    const normalizedQuery = normalizeSearchQuery(query);
    const tokens = tokenizeSearchQuery(query);
    for (const badPrecomputed of [undefined, '', 'no-delimiters-at-all', 'single\0delimiter']) {
      assert.equal(
        getVenueSearchRelevanceTier(venue, normalizedQuery, tokens, badPrecomputed, true),
        expected,
        `Expected fallback parity for ${JSON.stringify(badPrecomputed)} on query ${JSON.stringify(query)}`
      );
    }
  }

  // Unnormalized queries with isQueryNormalized=false (default) and precomputedSearchText
  assert.equal(
    getVenueSearchRelevanceTier(venue, '  CAFÉ   CLUNY  ', undefined, validPrecomputed),
    SEARCH_RELEVANCE_TIER.EXACT_NAME
  );
  assert.equal(
    getVenueSearchRelevanceTier(venue, '  WEST   VILLAGE ', undefined, validPrecomputed),
    SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD
  );
  assert.equal(
    getVenueSearchRelevanceTier(venue, '  CRÈME  ', undefined, validPrecomputed),
    SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION
  );

  // Empty and whitespace-only queries still return tier 0 with precomputedSearchText
  assert.equal(getVenueSearchRelevanceTier(venue, '', [], validPrecomputed, true), 0);
  assert.equal(getVenueSearchRelevanceTier(venue, '', undefined, validPrecomputed, true), 0);
  assert.equal(getVenueSearchRelevanceTier(venue, '   ', undefined, validPrecomputed, false), 0);
  assert.equal(getVenueSearchRelevanceTier(venue, '   ', undefined, validPrecomputed, true), 0);

  // Empty venue name produces firstSep === 0 in buildVenueSearchText and still matches structured/description tiers
  const unnamedVenue: SearchableVenue = {
    name: '',
    cuisine: 'Italian',
    neighborhood: 'SoHo',
    address: '100 Spring St',
    tags: ['Pasta'],
    description: 'Hidden gem with wood-fired oven.',
  };
  const unnamedPrecomputed = buildVenueSearchText(unnamedVenue);
  assert.equal(unnamedPrecomputed.indexOf('\0'), 0);
  assert.equal(
    getVenueSearchRelevanceTier(unnamedVenue, 'italian', ['italian'], unnamedPrecomputed, true),
    SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD
  );
  assert.equal(
    getVenueSearchRelevanceTier(unnamedVenue, 'wood-fired', ['wood-fired'], unnamedPrecomputed, true),
    SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION
  );
});

test('normalizeSearchQuery whitespace guard preserves exact collapse across single spaces, repeated spaces, tabs, newlines, and non-breaking spaces', () => {
  assert.equal(normalizeSearchQuery(''), '');
  assert.equal(normalizeSearchQuery('   \t\r\n\u00a0  '), '');
  // Fast path: already trimmed with only single ASCII spaces
  assert.equal(normalizeSearchQuery('Via Carota'), 'via carota');
  assert.equal(normalizeSearchQuery('West Village Italian'), 'west village italian');
  // Slow path: repeated spaces and non-space whitespace (tabs, newlines, NBSP)
  assert.equal(normalizeSearchQuery('Via  Carota'), 'via carota');
  assert.equal(normalizeSearchQuery('Via\tCarota'), 'via carota');
  assert.equal(normalizeSearchQuery('Via\nCarota'), 'via carota');
  assert.equal(normalizeSearchQuery('Via\u00a0Carota'), 'via carota');
  assert.equal(normalizeSearchQuery('  Café\u00a0\tCluny  —  SoHo  '), 'cafe cluny soho');
});

test('matchesSearchTokens single-character word-start boundaries match ASCII fast path and Unicode fallback', () => {
  // Underscore (_) is NOT a Unicode letter/number ([\p{L}\p{N}]), so it must remain a word-start boundary
  assert.equal(matchesSearchTokens('foo_pizza', ['p']), true);
  assert.equal(matchesSearchTokens('_p', ['p']), true);

  // Start of string and ASCII delimiters/punctuation are word-start boundaries
  assert.equal(matchesSearchTokens('pizza', ['p']), true);
  assert.equal(matchesSearchTokens('nyc pizza', ['p']), true);
  assert.equal(matchesSearchTokens('italian\0pizza', ['p']), true);
  assert.equal(matchesSearchTokens('(pizza)', ['p']), true);
  assert.equal(matchesSearchTokens('bar/pub', ['p']), true);

  // ASCII letters (a-z, A-Z) and digits (0-9) block word-start matching
  assert.equal(matchesSearchTokens('apple', ['p']), false);
  assert.equal(matchesSearchTokens('9pizza', ['p']), false);
  assert.equal(matchesSearchTokens('0p', ['p']), false);
  assert.equal(matchesSearchTokens('Zpizza', ['p']), false);
  assert.equal(matchesSearchTokens('Apizza', ['p']), false);

  // Non-ASCII Unicode letters/numbers (code >= 128) block word-start matching
  assert.equal(matchesSearchTokens('épizza', ['p']), false);
  assert.equal(matchesSearchTokens('ñpizza', ['p']), false);
  assert.equal(matchesSearchTokens('αpizza', ['p']), false);
  assert.equal(matchesSearchTokens('日pizza', ['p']), false);

  // Non-ASCII punctuation/symbols (code >= 128) remain word-start boundaries
  assert.equal(matchesSearchTokens('·pizza', ['p']), true);
  assert.equal(matchesSearchTokens('«pizza', ['p']), true);
  assert.equal(matchesSearchTokens('—pizza', ['p']), true);

  // Supplementary-plane Unicode letters/numbers (UTF-16 surrogate pairs) block word-start matching,
  // while supplementary-plane symbols/emoji remain word-start boundaries
  assert.equal(matchesSearchTokens('𠀀pizza', ['p']), false);
  assert.equal(matchesSearchTokens('𝐀pizza', ['p']), false);
  assert.equal(matchesSearchTokens('𝟏pizza', ['p']), false);
  assert.equal(matchesSearchTokens('🍕pizza', ['p']), true);
});

test('buildVenueSearchText handles more than 1,024 unique categorical field values accurately with bounded cache', () => {
  const uniqueCount = 1200;
  for (let i = 0; i < uniqueCount; i++) {
    const tag = i % 2 === 0 ? `  Café\u2013Tag   #${i}  ` : `Chef\u2019s\tPick ${i}`;
    const venue: SearchableVenue = {
      name: `Spot ${i}`,
      cuisine: `Cuisine-${i}`,
      neighborhood: `Area ${i}`,
      address: `${i} Main St`,
      tags: [tag],
      description: 'Editorial note.',
    };
    const searchText = buildVenueSearchText(venue);
    const expectedTag = normalizeSearchQuery(tag);
    assert.equal(
      matchesSearchTokens(searchText, tokenizeSearchQuery(expectedTag)),
      true,
      `Expected normalized tag match for index ${i}`
    );
    assert.equal(
      matchesSearchTokens(searchText, tokenizeSearchQuery(`cuisine ${i}`)),
      true,
      `Expected normalized cuisine match for index ${i}`
    );
    // firstSep still isolates venue.name and lastSep still isolates editorialDescription
    const firstSep = searchText.indexOf('\0');
    const lastSep = searchText.lastIndexOf('\0');
    assert.equal(searchText.slice(0, firstSep), `spot ${i}`);
    assert.ok(lastSep > firstSep);
    assert.equal(searchText.slice(lastSep + 1), 'editorial note.');
  }
});

test('getVenueSearchRelevanceTier handles alternating apostrophe and non-apostrophe queries without stale query-strip cache state', () => {
  const apostropheVenue: SearchableVenue = {
    name: "Joe\u2019s Pizza",
    cuisine: 'Pizza',
    neighborhood: 'Greenwich Village',
    address: '7 Carmine St',
    tags: ['Slice'],
    description: 'Classic NYC slice.',
  };
  const plainVenue: SearchableVenue = {
    name: 'Joes Pizza',
    cuisine: 'Pizza',
    neighborhood: 'Greenwich Village',
    address: '7 Carmine St',
    tags: ['Slice'],
    description: 'Classic NYC slice.',
  };
  const apostropheText = buildVenueSearchText(apostropheVenue);
  const plainText = buildVenueSearchText(plainVenue);

  const sequence: Array<{ query: string; venue: SearchableVenue; text: string; expected: number }> = [
    { query: 'p', venue: plainVenue, text: plainText, expected: SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START },
    { query: "joe's pizza", venue: plainVenue, text: plainText, expected: SEARCH_RELEVANCE_TIER.EXACT_NAME },
    { query: 'joes pizza', venue: apostropheVenue, text: apostropheText, expected: SEARCH_RELEVANCE_TIER.EXACT_NAME },
    { query: 'p', venue: apostropheVenue, text: apostropheText, expected: SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START },
    { query: "joe's", venue: plainVenue, text: plainText, expected: SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START },
    { query: 'joes', venue: apostropheVenue, text: apostropheText, expected: SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START },
    { query: 'slice', venue: plainVenue, text: plainText, expected: SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD },
    { query: 'classic', venue: apostropheVenue, text: apostropheText, expected: SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION },
  ];

  for (const { query, venue, text, expected } of sequence) {
    const normalized = normalizeSearchQuery(query);
    const tokens = tokenizeSearchQuery(query);
    assert.equal(getVenueSearchRelevanceTier(venue, query), expected, `Direct mismatch for ${query}`);
    assert.equal(
      getVenueSearchRelevanceTier(venue, normalized, tokens, text, true),
      expected,
      `Precomputed mismatch for ${query}`
    );
  }
});

test('full 3,300-venue catalog maintains exact match and relevance tier parity across single-char, apostrophe, dash, diacritic, address, and editorial queries', () => {
  const lazyIndex = createVenueSearchIndex();
  const queries = [
    'p',
    'a',
    's',
    'z',
    "Joe's Pizza",
    'Joes Pizza',
    "Xi'an Famous Foods",
    "Xi'an Famous Foods - Greenpoint",
    'Rezdôra',
    'rezdora',
    'Brooklyn',
    '10012',
    'brasserie',
    'omakase',
  ];

  for (const query of queries) {
    const normalizedQuery = normalizeSearchQuery(query);
    const tokens = tokenizeSearchQuery(query);
    let matched = 0;
    for (const venue of VENUES) {
      const text = lazyIndex.get(venue);
      if (!matchesSearchTokens(text, tokens)) continue;
      matched++;
      const directTier = getVenueSearchRelevanceTier(venue, query);
      const precomputedTier = getVenueSearchRelevanceTier(
        venue,
        normalizedQuery,
        tokens,
        text,
        true
      );
      assert.equal(
        precomputedTier,
        directTier,
        `Tier mismatch for "${venue.name}" (${venue.id}) on query ${JSON.stringify(query)}`
      );
    }
    assert.ok(matched > 0, `Expected at least one catalog match for ${JSON.stringify(query)}`);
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
