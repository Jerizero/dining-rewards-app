import type { SortMode, Venue } from '../types';
import { getEditorialDescription } from './description';
import { compareClosestVenues } from './location';
import { normalizeNeighborhood } from './neighborhoods';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
> &
  Partial<Pick<Venue, 'address'>>;

export const SEARCH_RELEVANCE_TIER = {
  EXACT_NAME: 0,
  NAME_PREFIX_OR_WORD_START: 1,
  PARTIAL_NAME: 2,
  STRUCTURED_FIELD: 3,
  EDITORIAL_DESCRIPTION: 4,
} as const;

export type SearchRelevanceTier =
  (typeof SEARCH_RELEVANCE_TIER)[keyof typeof SEARCH_RELEVANCE_TIER];

export type SearchRankComparable = {
  relevanceTier: number;
  distance: number | undefined;
} & (
  | { stack: { rawPercentValue: number }; score?: number }
  | { score: number; stack?: { rawPercentValue: number } }
);

function getComparableScore(item: SearchRankComparable): number {
  return item.score ?? item.stack!.rawPercentValue;
}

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

function buildStructuredSearchText(venue: SearchableVenue): string {
  return [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    normalizeNeighborhood(venue.neighborhood),
    venue.address || '',
    ...(venue.tags ?? []),
  ]
    // normalizeSearchQuery folds diacritics, lowercases, and collapses whitespace per field.
    .map((field) => normalizeSearchQuery(field))
    .join('\0');
}

/**
 * Builds a normalized, NUL-delimited search string across a venue's searchable fields,
 * including its canonical neighborhood name, street address, and editorial description
 * (excluding boilerplate template echoes). Using NUL ('\0') as the field delimiter
 * prevents accidental single-token matches across field boundaries.
 */
export function buildVenueSearchText(venue: SearchableVenue): string {
  const editorialDescription = getEditorialDescription(venue.description);
  return `${buildStructuredSearchText(venue)}\0${normalizeSearchQuery(editorialDescription)}`;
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

function matchesAtWordStart(normalizedHaystack: string, needle: string): boolean {
  if (!needle) return false;
  let idx = normalizedHaystack.indexOf(needle);
  while (idx !== -1) {
    if (idx === 0 || !WORD_CHAR_RE.test(normalizedHaystack[idx - 1])) {
      return true;
    }
    idx = normalizedHaystack.indexOf(needle, idx + 1);
  }
  return false;
}

function matchesSearchToken(normalizedHaystack: string, token: string): boolean {
  if (token.length !== 1) {
    return normalizedHaystack.includes(token);
  }
  return matchesAtWordStart(normalizedHaystack, token);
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
 * Returns a deterministic relevance tier (lower is better) for a venue against an
 * active search query:
 *   0: Exact normalized name match
 *   1: Name prefix or word-start match
 *   2: Partial name match
 *   3: Structured field match (cuisine, neighborhood, address, tags, or cross-field)
 *   4: Editorial description match
 * Returns 0 when the query is empty or whitespace-only so callers preserve default order.
 *
 * When `precomputedSearchText` (from `buildVenueSearchText(venue)`) is provided and valid,
 * its NUL-delimited segments are sliced to avoid re-normalizing `venue.name` and rebuilding
 * structured search text. When `isQueryNormalized` is true, `query` is assumed to already be
 * normalized via `normalizeSearchQuery(query)`.
 */
export function getVenueSearchRelevanceTier(
  venue: SearchableVenue,
  query: string,
  precomputedTokens?: readonly string[],
  precomputedSearchText?: string,
  isQueryNormalized = false
): SearchRelevanceTier {
  const normalizedQuery = isQueryNormalized ? query : normalizeSearchQuery(query);
  const tokens = precomputedTokens ?? tokenizeSearchQuery(normalizedQuery);
  if (!normalizedQuery || tokens.length === 0) {
    return SEARCH_RELEVANCE_TIER.EXACT_NAME;
  }

  let hasValidPrecomputed = false;
  let firstSep = -1;
  let lastSep = -1;
  if (precomputedSearchText !== undefined) {
    firstSep = precomputedSearchText.indexOf('\0');
    if (firstSep !== -1) {
      lastSep = precomputedSearchText.lastIndexOf('\0');
      hasValidPrecomputed = lastSep > firstSep;
    }
  }

  const normalizedName = hasValidPrecomputed
    ? precomputedSearchText!.slice(0, firstSep)
    : normalizeSearchQuery(venue.name || '');
  if (normalizedName === normalizedQuery) {
    return SEARCH_RELEVANCE_TIER.EXACT_NAME;
  }

  if (
    normalizedName.startsWith(normalizedQuery) ||
    matchesAtWordStart(normalizedName, normalizedQuery) ||
    tokens.every((token) => matchesAtWordStart(normalizedName, token))
  ) {
    return SEARCH_RELEVANCE_TIER.NAME_PREFIX_OR_WORD_START;
  }

  if (matchesSearchTokens(normalizedName, tokens)) {
    return SEARCH_RELEVANCE_TIER.PARTIAL_NAME;
  }

  const structuredSearchText = hasValidPrecomputed
    ? precomputedSearchText!.slice(0, lastSep)
    : buildStructuredSearchText(venue);
  if (matchesSearchTokens(structuredSearchText, tokens)) {
    return SEARCH_RELEVANCE_TIER.STRUCTURED_FIELD;
  }

  return SEARCH_RELEVANCE_TIER.EDITORIAL_DESCRIPTION;
}

/**
 * Sorts matched venues by relevance tier when a search query is active,
 * falling back to the active sort mode (closest distance or highest reward yield)
 * as the tie-breaker within each tier or when search is empty.
 */
export function compareSearchRankedVenues(
  a: SearchRankComparable,
  b: SearchRankComparable,
  sortMode: SortMode,
  hasActiveSearch: boolean
): number {
  if (hasActiveSearch && a.relevanceTier !== b.relevanceTier) {
    return a.relevanceTier - b.relevanceTier;
  }
  if (sortMode === 'closest') {
    return compareClosestVenues(a, b);
  }
  return getComparableScore(b) - getComparableScore(a);
}

/**
 * Sorts matched venues according to the active sort mode:
 * - In `closest` mode, sorts by distance ascending first (venues with a defined
 *   distance ahead of those without), breaking ties by search relevance tier
 *   ascending (when a search query is active) and then highest reward yield.
 * - In `top-reward` mode, delegates to `compareSearchRankedVenues` (search
 *   relevance tier ascending when a search query is active, then highest reward
 *   yield descending).
 */
export function compareVenuesForSortMode(
  a: SearchRankComparable,
  b: SearchRankComparable,
  sortMode: SortMode,
  hasActiveSearch: boolean
): number {
  if (sortMode === 'closest') {
    const aHasDistance = a.distance !== undefined && Number.isFinite(a.distance);
    const bHasDistance = b.distance !== undefined && Number.isFinite(b.distance);
    if (aHasDistance && bHasDistance) {
      if (a.distance! !== b.distance!) {
        return a.distance! - b.distance!;
      }
    } else if (aHasDistance) {
      return -1;
    } else if (bHasDistance) {
      return 1;
    }
    return compareSearchRankedVenues(a, b, 'top-reward', hasActiveSearch);
  }
  return compareSearchRankedVenues(a, b, sortMode, hasActiveSearch);
}

/**
 * Returns true if the venue matches the given search query across name, cuisine,
 * neighborhood, address, tags, or editorial description using case-, whitespace-,
 * and diacritic-folded phrase matching (via normalizeSearchQuery and buildVenueSearchText).
 * Empty or whitespace-only queries match all venues. If precomputedSearchText is provided,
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
