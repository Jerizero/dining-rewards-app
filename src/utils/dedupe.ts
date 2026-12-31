// JER-788 piece 3: collapse duplicate venue records in the data layer.
// Two rows are the same place when their normalized names match and either they sit
// within 300m of each other, or one of them has no street address (a name-as-address
// row is a geocoded centroid and carries no location value) within 2 miles - chains
// keep separate records because real locations have real street addresses.
// The richer record wins: a real street address beats a name-as-address row, then
// more reward programs, then the longer description. venues.json stays untouched
// (the generator owns it); the dropped rows are reported, never silently lost.

import { Venue } from '../types';
import { calculateDistance } from './calculator';
import { foldDiacritics } from './sharedHelpers.cjs';

const DUPLICATE_RADIUS_MILES = 300 / 1609.34;
const ADDRESS_DUPLICATE_RADIUS_MILES = 0.15;
const CENTROID_RADIUS_MILES = 2;

const NON_ASCII_RE = /[^\x00-\x7f]/;
const HAS_STREET_ADDR_RE = /^\d+\s/;
const LEADING_STREET_NUM_RE = /^\d+(?:-\d+)?[a-z]?\s/;
const HYPHEN_HOUSE_NUM_RE = /^(\d+)\s*-\s*(\d+)\b/;
const NON_ALNUM_SPACE_RE = /[^a-z0-9 ]/g;
const ORDINAL_RE = /\b(\d+)(?:st|nd|rd|th)\b/g;
const MULTI_SPACE_RE = /\s+/g;
const TRAILING_NYC_RE = / nyc$/;

const STREET_ABBREV_MAP: Record<string, string> = {
  west: 'w',
  east: 'e',
  north: 'n',
  south: 's',
  street: 'st',
  avenue: 'ave',
  boulevard: 'blvd',
  road: 'rd',
  place: 'pl',
  plaza: 'plz',
  lane: 'ln',
};
const STREET_ABBREV_RE = /\b(?:west|east|north|south|street|avenue|boulevard|road|place|plaza|lane)\b/g;

const BRAND_SPLIT_RE = /\s+[-–—@]\s+|\s*[-–—]\s+/;
const APOSTROPHE_RE = /['’`]/g;
const AMP_PLUS_RE = /[&+]/g;
const LEADING_THE_RE = /^the\s+/;
const TRAILING_THE_RE = /\s+the$/;
const HAS_ALPHA_RE = /[a-z]/;

function foldDiacriticsFast(value: string): string {
  if (!value) return '';
  return NON_ASCII_RE.test(value) ? foldDiacritics(value) : value;
}

export function normalizeVenueName(name: string): string {
  return foldDiacriticsFast(name)
    .toLowerCase()
    .replace(NON_ALNUM_SPACE_RE, ' ')
    .replace(MULTI_SPACE_RE, ' ')
    .trim()
    .replace(TRAILING_NYC_RE, '');
}

const TRAILING_BRAND_DESCRIPTORS = new Set([
  'nyc',
  'ny',
  'new',
  'york',
  'brooklyn',
  'bk',
  'manhattan',
  'queens',
  'bronx',
  'lic',
  'midtown',
  'downtown',
  'uptown',
  'soho',
  'noho',
  'nolita',
  'tribeca',
  'chelsea',
  'flatiron',
  'nomad',
  'uws',
  'ues',
  'les',
  'east',
  'west',
  'village',
  'williamsburg',
  'greenpoint',
  'harlem',
  'inwood',
  'astoria',
  'restaurant',
  'bar',
  'lounge',
  'bistro',
  'wine',
  'cafe',
  'rooftop',
  'grill',
  'and',
]);

const GENERIC_BRAND_TOKENS = new Set([
  ...TRAILING_BRAND_DESCRIPTORS,
  'the',
  'of',
  'at',
  'in',
  'on',
  'by',
  'kitchen',
  'cocktail',
  'room',
  'club',
  'house',
  'pizza',
  'pizzeria',
  'sushi',
  'ramen',
  'tacos',
  'burger',
  'coffee',
  'bakery',
  'market',
  'deli',
  'tapas',
  'taverna',
  'ristorante',
  'trattoria',
  'steakhouse',
]);

function hasStreetAddress(v: Venue): boolean {
  return HAS_STREET_ADDR_RE.test(v.address.trim());
}

export function normalizeStreetAddress(address: string): string {
  if (!address) return '';
  const commaIdx = address.indexOf(',');
  const rawStreet = commaIdx === -1 ? address : address.slice(0, commaIdx);
  const street = foldDiacriticsFast(rawStreet).trim().toLowerCase();
  if (!LEADING_STREET_NUM_RE.test(street)) return '';
  const normalized = street.indexOf('-') !== -1
    ? street.replace(HYPHEN_HOUSE_NUM_RE, '$1$2')
    : street;
  return normalized
    .replace(NON_ALNUM_SPACE_RE, ' ')
    .replace(ORDINAL_RE, '$1')
    .replace(STREET_ABBREV_RE, (word) => STREET_ABBREV_MAP[word])
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
}

function extractCanonicalBrandTokens(name: string): string[] {
  const primary = name.split(BRAND_SPLIT_RE)[0];
  const cleaned = foldDiacriticsFast(primary)
    .toLowerCase()
    .replace(APOSTROPHE_RE, '')
    .replace(AMP_PLUS_RE, ' and ')
    .replace(NON_ALNUM_SPACE_RE, ' ')
    .replace(MULTI_SPACE_RE, ' ')
    .trim()
    .replace(LEADING_THE_RE, '')
    .replace(TRAILING_THE_RE, '');

  const tokens = cleaned ? cleaned.split(' ') : [];
  while (tokens.length > 1 && TRAILING_BRAND_DESCRIPTORS.has(tokens[tokens.length - 1])) {
    const remaining = tokens.slice(0, -1);
    if (!remaining.some((t) => HAS_ALPHA_RE.test(t))) break;
    tokens.pop();
  }
  return tokens;
}

function brandTokensMatch(tokensA: string[], tokensB: string[]): boolean {
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  if (tokensA.length === tokensB.length) {
    let exact = true;
    for (let i = 0; i < tokensA.length; i++) {
      if (tokensA[i] !== tokensB[i]) {
        exact = false;
        break;
      }
    }
    if (exact) return true;
  }

  const [shorter, longer] = tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const longerSet = new Set(longer);
  if (!shorter.every((t) => longerSet.has(t))) return false;
  return shorter.some((t) => HAS_ALPHA_RE.test(t) && !GENERIC_BRAND_TOKENS.has(t));
}

function addToIndex(index: Map<string, number[]>, key: string, idx: number): void {
  if (!key) return;
  const bucket = index.get(key);
  if (bucket) {
    if (!bucket.includes(idx)) bucket.push(idx);
  } else {
    index.set(key, [idx]);
  }
}

function programCount(v: Venue): number {
  return [v.inKind, v.seated, v.bilt, v.blackbird, v.resyRewards].filter((p) => p?.available).length;
}

function mergeProgram<T extends { available: boolean }>(winnerVal?: T, loserVal?: T): T | undefined {
  if (winnerVal?.available) return winnerVal;
  if (loserVal?.available) return loserVal;
  return winnerVal;
}

export function mergeVenues(winner: Venue, loser: Venue): Venue {
  const merged: Venue = { ...winner };

  const inKind = mergeProgram(winner.inKind, loser.inKind);
  if (inKind !== undefined) merged.inKind = inKind;

  const seated = mergeProgram(winner.seated, loser.seated);
  if (seated !== undefined) merged.seated = seated;

  const bilt = mergeProgram(winner.bilt, loser.bilt);
  if (bilt !== undefined) merged.bilt = bilt;

  const blackbird = mergeProgram(winner.blackbird, loser.blackbird);
  if (blackbird !== undefined) merged.blackbird = blackbird;

  const resyRewards = mergeProgram(winner.resyRewards, loser.resyRewards);
  if (resyRewards !== undefined) merged.resyRewards = resyRewards;

  if (!merged.bookingUrl && loser.bookingUrl) {
    merged.bookingUrl = loser.bookingUrl;
  }
  if (merged.rating === undefined && loser.rating !== undefined) {
    merged.rating = loser.rating;
  }
  if (merged.reviewCount === undefined && loser.reviewCount !== undefined) {
    merged.reviewCount = loser.reviewCount;
  }
  if (winner.tags || loser.tags) {
    merged.tags = Array.from(new Set([...(winner.tags ?? []), ...(loser.tags ?? [])]));
  }

  return merged;
}

export function richerVenue(a: Venue, b: Venue): Venue {
  const street = Number(hasStreetAddress(b)) - Number(hasStreetAddress(a));
  if (street !== 0) return street > 0 ? b : a;
  const programs = programCount(b) - programCount(a);
  if (programs !== 0) return programs > 0 ? b : a;
  return (b.description || '').length > (a.description || '').length ? b : a;
}

export interface DedupeDrop {
  keptId: string;
  droppedId: string;
  name: string;
}

export function dedupeVenues(venues: Venue[]): { venues: Venue[]; dropped: DedupeDrop[] } {
  const kept: Venue[] = [];
  const keptHasStreet: boolean[] = [];
  const keptBrandTokens: (string[] | undefined)[] = [];
  const dropped: DedupeDrop[] = [];
  const byNormalizedName = new Map<string, number[]>();
  const byStreetAddress = new Map<string, number[]>();

  for (const v of venues) {
    const norm = normalizeVenueName(v.name);
    const streetKey = normalizeStreetAddress(v.address);
    const bucket = byNormalizedName.get(norm);
    const vHasStreet = hasStreetAddress(v);
    let vBrandTokens: string[] | undefined;

    let twinIndex = -1;
    if (bucket) {
      for (const idx of bucket) {
        const k = kept[idx];
        const miles = calculateDistance(k.lat, k.lng, v.lat, v.lng);
        if (
          miles <= DUPLICATE_RADIUS_MILES ||
          ((!keptHasStreet[idx] || !vHasStreet) && miles <= CENTROID_RADIUS_MILES)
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
          if (miles <= ADDRESS_DUPLICATE_RADIUS_MILES) {
            if (vBrandTokens === undefined) {
              vBrandTokens = extractCanonicalBrandTokens(v.name);
            }
            let kBrandTokens = keptBrandTokens[idx];
            if (kBrandTokens === undefined) {
              kBrandTokens = extractCanonicalBrandTokens(k.name);
              keptBrandTokens[idx] = kBrandTokens;
            }
            if (brandTokensMatch(kBrandTokens, vBrandTokens)) {
              twinIndex = idx;
              break;
            }
          }
        }
      }
    }

    if (twinIndex === -1) {
      const nextIndex = kept.length;
      kept.push(v);
      keptHasStreet.push(vHasStreet);
      keptBrandTokens.push(vBrandTokens);
      addToIndex(byNormalizedName, norm, nextIndex);
      addToIndex(byStreetAddress, streetKey, nextIndex);
      continue;
    }

    const winner = richerVenue(kept[twinIndex], v);
    const loser = winner === kept[twinIndex] ? v : kept[twinIndex];
    kept[twinIndex] = mergeVenues(winner, loser);
    if (winner === v) {
      keptHasStreet[twinIndex] = vHasStreet;
      keptBrandTokens[twinIndex] = vBrandTokens;
    }
    addToIndex(byNormalizedName, norm, twinIndex);
    addToIndex(byStreetAddress, streetKey, twinIndex);
    dropped.push({ keptId: winner.id, droppedId: loser.id, name: winner.name });
  }
  return { venues: kept, dropped };
}
