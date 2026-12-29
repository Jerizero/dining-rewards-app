import type { SortMode, Venue } from '../types';
import { getPlatformDisplayName } from './calculator';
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

export interface SearchRankComparable {
  relevanceTier: number;
  distance: number | undefined;
  stack: { rawPercentValue: number };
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
  return b.stack.rawPercentValue - a.stack.rawPercentValue;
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
    if (a.distance !== undefined && b.distance !== undefined) {
      if (a.distance !== b.distance) {
        return a.distance - b.distance;
      }
    } else if (a.distance !== undefined) {
      return -1;
    } else if (b.distance !== undefined) {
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

export interface VenueSearchMatchContext {
  kind: 'address' | 'tag';
  label: 'Address match' | 'Tag match';
  value: string;
}

/**
 * Formats the feed status banner sort phrase, distinguishing active search
 * ordering (relevance-first in top-reward mode, proximity-first with relevance
 * tie-breaking in closest mode) from default browsing sort copy.
 */
export function formatFeedStatusSortPhrase(
  effectiveSortMode: SortMode,
  platformFilter: string,
  hasSearchQuery: boolean
): string {
  if (effectiveSortMode === 'closest') {
    return hasSearchQuery ? 'sorted by proximity, then relevance' : 'sorted by proximity';
  }
  if (hasSearchQuery) {
    if (platformFilter !== 'all') {
      return `ranked by relevance, then highest ${getPlatformDisplayName(platformFilter)} reward`;
    }
    return 'ranked by relevance, then highest reward';
  }
  if (platformFilter !== 'all') {
    return `sorted by highest ${getPlatformDisplayName(platformFilter)} reward`;
  }
  return 'sorted by highest reward';
}

const TRAILING_COUNTRY_RE = /,?\s*(?:USA|United States)$/i;
const TRAILING_STATE_ZIP_RE =
  /(?:,\s*(?!(?:ST|RD|DR|LN|CT|PL)\b)[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?|,?\s*\d{5}(?:-\d{4})?)$/;
const TRAILING_CITY_RE =
  /,?\s*(?:New York City|New York|Manhattan|Brooklyn|Queens|Bronx|Staten Island|Long Island City|Astoria|Williamsburg|Hoboken|Jersey City)$/i;

function formatStreetAddressCue(address: string, matchedTokens: readonly string[]): string {
  const trimmed = address.trim().replace(/\s+,/g, ',').replace(/\s+/g, ' ');
  if (!trimmed) return '';

  let concise = trimmed.replace(TRAILING_COUNTRY_RE, '').trim();
  concise = concise.replace(TRAILING_STATE_ZIP_RE, '').trim();
  let prev = '';
  while (concise !== prev) {
    prev = concise;
    concise = concise.replace(TRAILING_CITY_RE, '').trim();
  }
  concise = concise.replace(/,+\s*$/, '').trim();

  if (concise) {
    const normalizedConcise = normalizeSearchQuery(concise);
    if (matchesSearchTokens(normalizedConcise, matchedTokens)) {
      return concise;
    }
  }

  return trimmed;
}

function formatTagCueLabel(tag: string): string {
  const trimmed = tag.trim();
  if (!trimmed) return '';
  if (trimmed === trimmed.toLowerCase()) {
    return trimmed.replace(/(^|[\s/-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return trimmed;
}

/**
 * Inspects active search tokens against a venue's visible VenueCard fields
 * (name, cuisine, neighborhood, editorial description) and hidden indexed fields
 * (address, tags). Returns a match cue only when the query is non-empty and at least
 * one token is absent from visible card fields but present in address or tags.
 */
export function getVenueSearchMatchContext(
  venue: SearchableVenue,
  query: string,
  precomputedTokens?: readonly string[]
): VenueSearchMatchContext | null {
  const tokens = precomputedTokens ?? tokenizeSearchQuery(query);
  if (tokens.length === 0) return null;

  const visibleText = [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    getEditorialDescription(venue.description),
  ]
    .map((field) => normalizeSearchQuery(field))
    .join('\0');

  const unmatchedTokens = tokens.filter((token) => !matchesSearchTokens(visibleText, [token]));
  if (unmatchedTokens.length === 0) return null;

  const rawAddress = (venue.address || '').trim();
  if (rawAddress) {
    const normalizedAddress = normalizeSearchQuery(rawAddress);
    const addressMatchedTokens = unmatchedTokens.filter((token) =>
      matchesSearchTokens(normalizedAddress, [token])
    );
    if (addressMatchedTokens.length > 0) {
      return {
        kind: 'address',
        label: 'Address match',
        value: formatStreetAddressCue(rawAddress, addressMatchedTokens),
      };
    }
  }

  const matchedTags: string[] = [];
  const seenNormalizedTags = new Set<string>();
  for (const rawTag of venue.tags ?? []) {
    const normalizedTag = normalizeSearchQuery(rawTag);
    if (!normalizedTag || seenNormalizedTags.has(normalizedTag)) continue;
    if (unmatchedTokens.some((token) => matchesSearchTokens(normalizedTag, [token]))) {
      const formatted = formatTagCueLabel(rawTag);
      if (formatted) {
        seenNormalizedTags.add(normalizedTag);
        matchedTags.push(formatted);
        if (matchedTags.length === 2) break;
      }
    }
  }

  if (matchedTags.length > 0) {
    return {
      kind: 'tag',
      label: 'Tag match',
      value: matchedTags.join(', '),
    };
  }

  return null;
}
