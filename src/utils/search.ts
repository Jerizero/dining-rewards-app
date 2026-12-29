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

const APOSTROPHE_VARIANT_RE = /[\u2018\u2019`\u02bc\u2032\uff07]/g;
const DASH_VARIANT_RE = /[-\u2010-\u2015\u2212]/g;

function stripApostrophes(text: string): string {
  return text.replace(/'/g, '');
}

export type IndexableVenue = SearchableVenue & Pick<Venue, 'id'>;

export interface VenueSearchIndex {
  get(venue: IndexableVenue): string;
  size(): number;
}

const NON_ASCII_RE = /[^\x00-\x7f]/;
const ASCII_FOLD_RE = /[`-]/;

/**
 * Folds Unicode diacritics via NFD decomposition, maps Unicode apostrophe
 * variants to ASCII `'`, replaces hyphens and Unicode dashes with spaces,
 * and lowercases the text so punctuation and accent variants match uniformly.
 */
export function normalizeSearchText(text: string): string {
  const raw = text ?? '';
  if (!NON_ASCII_RE.test(raw)) {
    if (!ASCII_FOLD_RE.test(raw)) {
      return raw.toLowerCase();
    }
    return raw.replace(/`/g, "'").replace(/-/g, ' ').toLowerCase();
  }
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(APOSTROPHE_VARIANT_RE, "'")
    .replace(DASH_VARIANT_RE, ' ')
    .toLowerCase();
}

/**
 * Folds diacritics, apostrophe variants, and dashes, lowercases the query,
 * trims outer whitespace, and collapses internal whitespace runs to a single space.
 */
export function normalizeSearchQuery(query: string): string {
  return normalizeSearchText(query).trim().replace(/\s+/g, ' ');
}

/**
 * Normalizes, trims, splits a search query on whitespace, strips ASCII
 * apostrophes from each token, and drops empty tokens.
 */
export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query).trim();
  if (!normalized) return [];
  return normalized
    .split(/\s+/)
    .map((token) => stripApostrophes(token))
    .filter((token) => token.length > 0);
}

function buildStructuredSearchText(venue: SearchableVenue): string {
  const fields = [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    normalizeNeighborhood(venue.neighborhood),
    venue.address || '',
    ...(venue.tags ?? []),
  ]
    // normalizeSearchQuery folds diacritics, apostrophes, dashes, case, and whitespace per field.
    .map((field) => normalizeSearchQuery(field));

  const expanded: string[] = [];
  for (const field of fields) {
    expanded.push(field);
    if (field.includes("'")) {
      const stripped = stripApostrophes(field).trim().replace(/\s+/g, ' ');
      if (stripped) {
        expanded.push(stripped);
      }
    }
  }

  return expanded.join('\0');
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
  let strippedHaystack: string | undefined;
  return tokens.every((rawToken) => {
    const token = stripApostrophes(rawToken);
    if (!token) return true;
    if (matchesSearchToken(normalizedHaystack, token)) {
      return true;
    }
    if (normalizedHaystack.includes("'")) {
      strippedHaystack ??= stripApostrophes(normalizedHaystack);
      return matchesSearchToken(strippedHaystack, token);
    }
    return false;
  });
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
  const strippedQuery = stripApostrophes(normalizedQuery).trim().replace(/\s+/g, ' ');
  const strippedName = normalizedName.includes("'")
    ? stripApostrophes(normalizedName).trim().replace(/\s+/g, ' ')
    : normalizedName;
  if (
    normalizedName === normalizedQuery ||
    (strippedQuery !== '' && strippedName === strippedQuery)
  ) {
    return SEARCH_RELEVANCE_TIER.EXACT_NAME;
  }

  if (
    normalizedName.startsWith(normalizedQuery) ||
    matchesAtWordStart(normalizedName, normalizedQuery) ||
    tokens.every((token) => matchesAtWordStart(normalizedName, token)) ||
    (strippedQuery !== '' &&
      (strippedName.startsWith(strippedQuery) ||
        matchesAtWordStart(strippedName, strippedQuery) ||
        tokens.every((token) => matchesAtWordStart(strippedName, token))))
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
 * diacritic-, apostrophe-, and dash-folded phrase matching (via normalizeSearchQuery
 * and buildVenueSearchText). Empty, whitespace-only, or punctuation-only queries
 * match all venues. If precomputedSearchText is provided, it should be the
 * normalized output of buildVenueSearchText(venue).
 */
export function matchesVenueSearch(
  venue: SearchableVenue,
  query: string,
  precomputedSearchText?: string
): boolean {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return true;
  const strippedQuery = stripApostrophes(normalizedQuery).trim().replace(/\s+/g, ' ');
  if (!strippedQuery) return true;
  const haystack = precomputedSearchText ?? buildVenueSearchText(venue);
  if (haystack.includes(normalizedQuery) || haystack.includes(strippedQuery)) {
    return true;
  }
  if (haystack.includes("'")) {
    return stripApostrophes(haystack).includes(strippedQuery);
  }
  return false;
}
