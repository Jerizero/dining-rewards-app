import type { Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
>;

export type IndexableVenue = SearchableVenue & Pick<Venue, 'id'>;

export interface VenueSearchIndex {
  get(venue: IndexableVenue): string;
  size(): number;
}

const NON_ASCII_RE = /[^\x00-\x7f]/;

/**
 * Folds Unicode diacritics via NFD decomposition and lowercases the text
 * so ASCII queries match accented venue names and descriptions.
 */
export function normalizeSearchText(text: string): string {
  const raw = text ?? '';
  if (!NON_ASCII_RE.test(raw)) {
    return raw.toLowerCase();
  }
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Trims outer whitespace, collapses internal whitespace runs to a single space,
 * folds diacritics, and lowercases the query for case- and spacing-insensitive matching.
 */
export function normalizeSearchQuery(query: string): string {
  return normalizeSearchText((query ?? '').trim().replace(/\s+/g, ' '));
}

/**
 * Normalizes, trims, and splits a search query on whitespace into non-empty tokens.
 */
export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query).trim();
  if (!normalized) return [];
  return normalized.split(/\s+/);
}

/**
 * Builds a normalized, NUL-delimited search string across a venue's searchable fields,
 * including its canonical neighborhood name. Using NUL ('\0') as the field delimiter
 * prevents accidental single-token matches across field boundaries.
 */
export function buildVenueSearchText(venue: SearchableVenue): string {
  return [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    normalizeNeighborhood(venue.neighborhood),
    ...(venue.tags ?? []),
    venue.description || '',
  ]
    // normalizeSearchQuery folds diacritics, lowercases, and collapses whitespace per field.
    .map((field) => normalizeSearchQuery(field))
    .join('\0');
}

/**
 * Creates a lazily populated per-venue search text cache.
 * Starts empty so browse-only loads skip indexing until the first search lookup.
 */
export function createVenueSearchIndex(): VenueSearchIndex {
  const cache = new Map<string, string>();
  return {
    get(venue: IndexableVenue): string {
      let cached = cache.get(venue.id);
      if (cached === undefined) {
        cached = buildVenueSearchText(venue);
        cache.set(venue.id, cached);
      }
      return cached;
    },
    size(): number {
      return cache.size;
    },
  };
}

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

function matchesSearchToken(normalizedHaystack: string, token: string): boolean {
  if (token.length !== 1) {
    return normalizedHaystack.includes(token);
  }
  let idx = normalizedHaystack.indexOf(token);
  while (idx !== -1) {
    if (idx === 0 || !WORD_CHAR_RE.test(normalizedHaystack[idx - 1])) {
      return true;
    }
    idx = normalizedHaystack.indexOf(token, idx + 1);
  }
  return false;
}

/**
 * Returns true when tokens is empty or every normalized token appears in the
 * pre-normalized haystack (e.g. from buildVenueSearchText or normalizeSearchText).
 * Single-character tokens must match at a word-start boundary (start of string or
 * after whitespace/delimiter/punctuation) to avoid noisy mid-word matches while
 * preserving prefix matching as users type.
 */
export function matchesSearchTokens(
  normalizedHaystack: string,
  tokens: readonly string[]
): boolean {
  if (tokens.length === 0) return true;
  return tokens.every((token) => matchesSearchToken(normalizedHaystack, token));
}

/**
 * Returns true if the venue matches the given search query across name, cuisine,
 * neighborhood, tags, or description using case-, whitespace-, and diacritic-folded
 * phrase matching (via normalizeSearchQuery and buildVenueSearchText). Empty or
 * whitespace-only queries match all venues. If precomputedSearchText is provided,
 * it should be the normalized output of buildVenueSearchText(venue).
 */
export function matchesVenueSearch(
  venue: SearchableVenue,
  query: string,
  precomputedSearchText?: string
): boolean {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return true;
  const haystack = precomputedSearchText ?? buildVenueSearchText(venue);
  return haystack.includes(normalizedQuery);
}
