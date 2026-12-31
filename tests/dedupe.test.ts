import test from 'node:test';
import assert from 'node:assert/strict';
import { VENUES, VENUE_DEDUPE_DROPS } from '../src/data/venues';
import { calculateDistance } from '../src/utils/calculator';
import {
  dedupeVenues,
  mergeVenues,
  normalizeStreetAddress,
  normalizeVenueName,
  richerVenue,
  type DedupeDrop,
} from '../src/utils/dedupe';
import {
  foldDiacritics,
  normalizeVenueName as baselineNormalizeVenueName,
} from '../src/utils/sharedHelpers.cjs';
import venuesJson from '../src/data/venues.json';
import type { Venue } from '../src/types';

const BASE_VENUE: Omit<Venue, 'id' | 'name' | 'address' | 'lat' | 'lng'> = {
  neighborhood: 'Midtown',
  cuisine: 'American',
  priceRange: '$$',
  description: 'desc',
  hours: [],
};

// Reference baseline implementation matching the pre-optimization algorithm
// so parity tests catch any behavioral drift across all 3,444 catalog rows.
const BASELINE_DUPLICATE_RADIUS_MILES = 300 / 1609.34;
const BASELINE_ADDRESS_DUPLICATE_RADIUS_MILES = 0.15;
const BASELINE_CENTROID_RADIUS_MILES = 2;

const BASELINE_TRAILING_DESCRIPTORS = new Set([
  'nyc', 'ny', 'new', 'york', 'brooklyn', 'bk', 'manhattan', 'queens', 'bronx', 'lic',
  'midtown', 'downtown', 'uptown', 'soho', 'noho', 'nolita', 'tribeca', 'chelsea',
  'flatiron', 'nomad', 'uws', 'ues', 'les', 'east', 'west', 'village', 'williamsburg',
  'greenpoint', 'harlem', 'inwood', 'astoria', 'restaurant', 'bar', 'lounge', 'bistro',
  'wine', 'cafe', 'rooftop', 'grill', 'and',
]);

const BASELINE_GENERIC_TOKENS = new Set([
  ...BASELINE_TRAILING_DESCRIPTORS,
  'the', 'of', 'at', 'in', 'on', 'by', 'kitchen', 'cocktail', 'room', 'club', 'house',
  'pizza', 'pizzeria', 'sushi', 'ramen', 'tacos', 'burger', 'coffee', 'bakery', 'market',
  'deli', 'tapas', 'taverna', 'ristorante', 'trattoria', 'steakhouse',
]);

function baselineHasStreetAddress(v: Venue): boolean {
  return /^\d+\s/.test(v.address.trim());
}

function baselineNormalizeStreetAddress(address: string): string {
  const street = foldDiacritics(address.split(',')[0] || '').trim().toLowerCase();
  if (!/^\d+(?:-\d+)?[a-z]?\s/i.test(street)) return '';
  return street
    .replace(/^(\d+)\s*-\s*(\d+)\b/, '$1$2')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\bwest\b/g, 'w')
    .replace(/\beast\b/g, 'e')
    .replace(/\bnorth\b/g, 'n')
    .replace(/\bsouth\b/g, 's')
    .replace(/\bstreet\b/g, 'st')
    .replace(/\bavenue\b/g, 'ave')
    .replace(/\bboulevard\b/g, 'blvd')
    .replace(/\broad\b/g, 'rd')
    .replace(/\bplace\b/g, 'pl')
    .replace(/\bplaza\b/g, 'plz')
    .replace(/\blane\b/g, 'ln')
    .replace(/\s+/g, ' ')
    .trim();
}

function baselineExtractBrandTokens(name: string): string[] {
  const primary = name.split(/\s+[-–—@]\s+|\s*[-–—]\s+/)[0];
  const cleaned = foldDiacritics(primary)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[&+]/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the\s+/, '')
    .replace(/\s+the$/, '');

  const tokens = cleaned ? cleaned.split(' ') : [];
  while (tokens.length > 1 && BASELINE_TRAILING_DESCRIPTORS.has(tokens[tokens.length - 1])) {
    const remaining = tokens.slice(0, -1);
    if (!remaining.some((t) => /[a-z]/.test(t))) break;
    tokens.pop();
  }
  return tokens;
}

function baselineBrandsMatch(nameA: string, nameB: string): boolean {
  const tokensA = baselineExtractBrandTokens(nameA);
  const tokensB = baselineExtractBrandTokens(nameB);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  if (tokensA.join(' ') === tokensB.join(' ')) return true;
  const [shorter, longer] = tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const longerSet = new Set(longer);
  if (!shorter.every((t) => longerSet.has(t))) return false;
  return shorter.some((t) => /[a-z]/.test(t) && !BASELINE_GENERIC_TOKENS.has(t));
}

function baselineAddToIndex(index: Map<string, number[]>, key: string, idx: number): void {
  if (!key) return;
  const bucket = index.get(key);
  if (bucket) {
    if (!bucket.includes(idx)) bucket.push(idx);
  } else {
    index.set(key, [idx]);
  }
}

function baselineDedupeVenues(venues: Venue[]): { venues: Venue[]; dropped: DedupeDrop[] } {
  const kept: Venue[] = [];
  const dropped: DedupeDrop[] = [];
  const byNormalizedName = new Map<string, number[]>();
  const byStreetAddress = new Map<string, number[]>();

  for (const v of venues) {
    const norm = baselineNormalizeVenueName(v.name);
    const streetKey = baselineNormalizeStreetAddress(v.address);
    const bucket = byNormalizedName.get(norm);
    const vHasStreet = baselineHasStreetAddress(v);

    let twinIndex = -1;
    if (bucket) {
      for (const idx of bucket) {
        const k = kept[idx];
        const miles = calculateDistance(k.lat, k.lng, v.lat, v.lng);
        if (
          miles <= BASELINE_DUPLICATE_RADIUS_MILES ||
          ((!baselineHasStreetAddress(k) || !vHasStreet) && miles <= BASELINE_CENTROID_RADIUS_MILES)
        ) {
          twinIndex = idx;
          break;
        }
      }
    }

    if (twinIndex === -1 && streetKey) {
      const addressBucket = byStreetAddress.get(streetKey);
      if (addressBucket) {
        for (const idx of addressBucket) {
          const k = kept[idx];
          const miles = calculateDistance(k.lat, k.lng, v.lat, v.lng);
          if (miles <= BASELINE_ADDRESS_DUPLICATE_RADIUS_MILES && baselineBrandsMatch(k.name, v.name)) {
            twinIndex = idx;
            break;
          }
        }
      }
    }

    if (twinIndex === -1) {
      const nextIndex = kept.length;
      kept.push(v);
      baselineAddToIndex(byNormalizedName, norm, nextIndex);
      baselineAddToIndex(byStreetAddress, streetKey, nextIndex);
      continue;
    }

    const winner = richerVenue(kept[twinIndex], v);
    const loser = winner === kept[twinIndex] ? v : kept[twinIndex];
    kept[twinIndex] = mergeVenues(winner, loser);
    baselineAddToIndex(byNormalizedName, norm, twinIndex);
    baselineAddToIndex(byStreetAddress, streetKey, twinIndex);
    dropped.push({ keptId: winner.id, droppedId: loser.id, name: winner.name });
  }
  return { venues: kept, dropped };
}

test('dedupeVenues achieves 100% output parity with baseline across all 3,444 catalog venues', () => {
  const catalog = venuesJson as Venue[];
  assert.equal(catalog.length, 3444);

  const expected = baselineDedupeVenues(catalog);
  const actual = dedupeVenues(catalog);

  assert.equal(actual.venues.length, expected.venues.length);
  assert.equal(actual.dropped.length, expected.dropped.length);
  assert.deepEqual(actual.venues, expected.venues);
  assert.deepEqual(actual.dropped, expected.dropped);

  // Module-level VENUES and VENUE_DEDUPE_DROPS also match
  assert.deepEqual(VENUES, expected.venues);
  assert.deepEqual(VENUE_DEDUPE_DROPS, expected.dropped);

  // Spot-check every row's normalizeVenueName and normalizeStreetAddress against baseline
  for (const v of catalog) {
    assert.equal(normalizeVenueName(v.name), baselineNormalizeVenueName(v.name));
    assert.equal(normalizeStreetAddress(v.address), baselineNormalizeStreetAddress(v.address));
  }
});

test('normalizeVenueName handles ASCII fast path and non-ASCII diacritics identically to baseline', () => {
  const cases: [string, string][] = [
    ['Ánimo!', 'animo'],
    ['Animo!', 'animo'],
    ['MáLà Project - East Village', 'mala project east village'],
    ['Café Cluny NYC', 'cafe cluny'],
    ['Crème & Crumb', 'creme crumb'],
    ['Pesce lulu Seafood Kitchen NYC', 'pesce lulu seafood kitchen'],
    ["L'Artusi", 'l artusi'],
    ['', ''],
  ];

  for (const [input, expected] of cases) {
    assert.equal(normalizeVenueName(input), expected);
    assert.equal(normalizeVenueName(input), baselineNormalizeVenueName(input));
  }
});

test('normalizeStreetAddress handles hyphenated numbers, ordinals, all 11 abbreviations, non-ASCII, and missing commas', () => {
  const cases: [string, string][] = [
    // Hyphenated house numbers
    ['12-34 Queens Boulevard, Queens, NY 11101', '1234 queens blvd'],
    ['12 - 34 Queens Boulevard, Queens, NY 11101', '1234 queens blvd'],
    ['45-02a Northern Boulevard, Queens, NY', '45 02a northern blvd'],
    // Ordinals (1st, 2nd, 3rd, 4th, 23rd, 53rd)
    ['100 1st Avenue, New York, NY', '100 1 ave'],
    ['200 2nd Street, New York, NY', '200 2 st'],
    ['300 3rd Place, Brooklyn, NY', '300 3 pl'],
    ['400 East 4th Street, New York, NY', '400 e 4 st'],
    ['500 West 23rd Street, New York, NY', '500 w 23 st'],
    ['157 East 53rd Street, New York, NY', '157 e 53 st'],
    // All 11 street/direction abbreviations
    ['10 West Street, New York, NY', '10 w st'],
    ['20 East Avenue, New York, NY', '20 e ave'],
    ['30 North Boulevard, New York, NY', '30 n blvd'],
    ['40 South Road, New York, NY', '40 s rd'],
    ['50 Park Place, New York, NY', '50 park pl'],
    ['60 Herald Plaza, New York, NY', '60 herald plz'],
    ['70 Maiden Lane, New York, NY', '70 maiden ln'],
    // Missing commas
    ['305 West 48th Street', '305 w 48 st'],
    ['157 E 53rd St', '157 e 53 st'],
    // Non-ASCII street address
    ['100 Café Avenue, New York, NY', '100 cafe ave'],
    ['25 Rue Élysée Street, New York, NY', '25 rue elysee st'],
    // Non-street / centroid addresses return empty string
    ['Pesce Lulu, Midtown East', ''],
    ['Midtown Manhattan', ''],
    ['', ''],
  ];

  for (const [input, expected] of cases) {
    assert.equal(normalizeStreetAddress(input), expected, `Failed for input: ${JSON.stringify(input)}`);
    assert.equal(normalizeStreetAddress(input), baselineNormalizeStreetAddress(input));
  }
});

test('dedupeVenues invalidates keptHasStreet cache when a street-address twin replaces a centroid record', () => {
  // v1 is a centroid row (no street address)
  const v1: Venue = {
    ...BASE_VENUE,
    id: 'chain-centroid',
    name: 'Cache Bistro',
    address: 'Cache Bistro, Midtown',
    lat: 40.750,
    lng: -73.980,
    inKind: { available: true, bonusPercentage: 15 },
  };
  // v2 has a real street address within 2 miles of v1, so it merges and replaces v1 as winner.
  // keptHasStreet[0] MUST update from false -> true.
  const v2: Venue = {
    ...BASE_VENUE,
    id: 'chain-branch-1',
    name: 'Cache Bistro',
    address: '100 West 34th Street, New York, NY 10001',
    lat: 40.7505,
    lng: -73.9805,
    seated: { available: true, rewardPercentage: 20, bookingRequired: false },
  };
  // v3 is a second real street-address branch ~0.7 miles away (> 300m, < 2 miles).
  // Because kept[0] now has a real street address, v3 must NOT merge with kept[0].
  const v3: Venue = {
    ...BASE_VENUE,
    id: 'chain-branch-2',
    name: 'Cache Bistro',
    address: '500 East 45th Street, New York, NY 10017',
    lat: 40.760,
    lng: -73.975,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };

  const res = dedupeVenues([v1, v2, v3]);
  const expected = baselineDedupeVenues([v1, v2, v3]);
  assert.deepEqual(res, expected);
  assert.deepEqual(res.venues.map((v) => v.id), ['chain-branch-1', 'chain-branch-2']);
  assert.deepEqual(res.dropped, [
    { keptId: 'chain-branch-1', droppedId: 'chain-centroid', name: 'Cache Bistro' },
  ]);
});

test('dedupeVenues invalidates keptBrandTokens cache on three-way same-address merge when winner changes', () => {
  // v1 has broad tokens ['amelie', 'bistro']
  const v1: Venue = {
    ...BASE_VENUE,
    id: 'amelie-1',
    name: 'Amelie Bistro & Wine Bar - Upper West Side',
    address: '566 Amsterdam Avenue, New York, NY 10024',
    lat: 40.7888,
    lng: -73.9746,
    inKind: { available: true, bonusPercentage: 20 },
  };
  // v2 has tokens ['amelie'] (trailing 'wine', 'bar' stripped) and MORE programs so it replaces v1.
  // keptBrandTokens[0] MUST update to ['amelie'].
  const v2: Venue = {
    ...BASE_VENUE,
    id: 'amelie-2',
    name: 'Amelie Wine Bar',
    address: '566 Amsterdam Ave, New York, NY 10024',
    lat: 40.7887,
    lng: -73.9745,
    seated: { available: true, rewardPercentage: 18, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  };
  // v3 has tokens ['amelie', 'kitchen'] — matches ['amelie'] (subset) but would NOT match stale ['amelie', 'bistro'].
  const v3: Venue = {
    ...BASE_VENUE,
    id: 'amelie-3',
    name: 'Amelie Kitchen',
    address: '566 Amsterdam Ave, New York, NY 10024',
    lat: 40.7886,
    lng: -73.9744,
    blackbird: { available: true, flyEarn: 150 },
  };

  const res = dedupeVenues([v1, v2, v3]);
  const expected = baselineDedupeVenues([v1, v2, v3]);
  assert.deepEqual(res, expected);
  assert.equal(res.venues.length, 1);
  assert.equal(res.venues[0].id, 'amelie-2');
  assert.equal(res.venues[0].inKind?.available, true);
  assert.equal(res.venues[0].seated?.available, true);
  assert.equal(res.venues[0].bilt?.available, true);
  assert.equal(res.venues[0].blackbird?.available, true);
  assert.equal(res.dropped.length, 2);
});
