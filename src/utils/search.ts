import type { CuisineType, Neighborhood, SortMode, Venue } from '../types';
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

type SearchRelevanceTier =
  (typeof SEARCH_RELEVANCE_TIER)[keyof typeof SEARCH_RELEVANCE_TIER];

interface SearchRankComparable {
  relevanceTier: number;
  distance: number | undefined;
  stack: { rawPercentValue: number };
}

export interface IndexedVenueSuggestion {
  venue: Venue;
  canonicalNeighborhood: string;
  normalizedName: string;
  normalizedNeighborhood: string;
  normalizedCuisine: string;
  normalizedTags: string[];
  combinedTokensText: string;
}

export interface IndexedLabelSuggestion<T extends string = string> {
  value: T;
  label: string;
  normalized: string;
}

export interface SearchSuggestionIndex {
  venues: IndexedVenueSuggestion[];
  neighborhoods: IndexedLabelSuggestion<Neighborhood>[];
  cuisines: IndexedLabelSuggestion<CuisineType>[];
  tags: IndexedLabelSuggestion<string>[];
}

export interface VenueSuggestion {
  kind: 'venue';
  id: string;
  venue: Venue;
  neighborhood: string;
  cuisine: string;
  rewardLabel?: string;
  rewardPct?: number;
}

export interface NeighborhoodSuggestion {
  kind: 'neighborhood';
  value: Neighborhood;
  label: string;
}

export interface CuisineSuggestion {
  kind: 'cuisine';
  value: CuisineType;
  label: string;
}

export interface TagSuggestion {
  kind: 'tag';
  value: string;
  label: string;
}

export interface GroupedSearchSuggestions {
  venues: VenueSuggestion[];
  neighborhoods: NeighborhoodSuggestion[];
  cuisines: CuisineSuggestion[];
  tags: TagSuggestion[];
}

export interface VenueRewardSummary {
  effectiveValue: string;
  rawPercentValue: number;
}

export interface GroupedSearchSuggestionsOptions {
  hiddenIdSet?: ReadonlySet<string>;
  getVenueReward?: (venueId: string) => VenueRewardSummary | undefined;
  maxVenues?: number;
  maxNeighborhoods?: number;
  maxCuisines?: number;
  maxTags?: number;
}

export const EMPTY_GROUPED_SUGGESTIONS: GroupedSearchSuggestions = {
  venues: [],
  neighborhoods: [],
  cuisines: [],
  tags: [],
};

const APOSTROPHE_VARIANT_RE = /[\u2018\u2019`\u02bc\u2032\uff07]/g;
const DASH_VARIANT_RE = /[-\u2010-\u2015\u2212]/g;

function stripApostrophes(text: string): string {
  return text.includes("'") ? text.replace(/'/g, '') : text;
}

type IndexableVenue = SearchableVenue & Pick<Venue, 'id'>;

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

const COLLAPSIBLE_WHITESPACE_RE = /\s{2,}|[^\S ]/;

/**
 * Folds diacritics, apostrophe variants, and dashes, lowercases the query,
 * trims outer whitespace, and collapses internal whitespace runs to a single space.
 */
export function normalizeSearchQuery(query: string): string {
  if (!query) return '';
  const trimmed = normalizeSearchText(query).trim();
  if (!trimmed) return '';
  return COLLAPSIBLE_WHITESPACE_RE.test(trimmed)
    ? trimmed.replace(/\s+/g, ' ')
    : trimmed;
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

const FIELD_NORMALIZATION_CACHE_MAX = 1024;
const fieldNormalizationCache = new Map<string, string>();

function normalizeCachedField(raw: string): string {
  if (!raw) return '';
  const cached = fieldNormalizationCache.get(raw);
  if (cached !== undefined) {
    return cached;
  }
  const normalized = normalizeSearchQuery(raw);
  if (fieldNormalizationCache.size < FIELD_NORMALIZATION_CACHE_MAX) {
    fieldNormalizationCache.set(raw, normalized);
  }
  return normalized;
}

function pushNormalizedField(expanded: string[], normalized: string): void {
  expanded.push(normalized);
  if (normalized.includes("'")) {
    const stripped = stripApostrophes(normalized).trim().replace(/\s+/g, ' ');
    if (stripped) {
      expanded.push(stripped);
    }
  }
}

function buildStructuredSearchText(venue: SearchableVenue): string {
  const expanded: string[] = [];
  // Keep venue.name first so precomputedSearchText.slice(0, firstSep) stays invariant.
  pushNormalizedField(expanded, normalizeSearchQuery(venue.name || ''));
  pushNormalizedField(expanded, normalizeCachedField(venue.cuisine || ''));

  const rawNeighborhood = venue.neighborhood || '';
  pushNormalizedField(expanded, normalizeCachedField(rawNeighborhood));
  const canonicalNeighborhood = normalizeNeighborhood(venue.neighborhood);
  if (canonicalNeighborhood !== rawNeighborhood) {
    pushNormalizedField(expanded, normalizeCachedField(canonicalNeighborhood));
  }

  pushNormalizedField(expanded, normalizeSearchQuery(venue.address || ''));

  const tags = venue.tags;
  if (tags) {
    for (let i = 0; i < tags.length; i++) {
      pushNormalizedField(expanded, normalizeCachedField(tags[i]));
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

function isWordChar(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  if (code < 128) {
    return (
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90)
    );
  }
  if (code >= 0xdc00 && code <= 0xdfff && index > 0) {
    const high = text.charCodeAt(index - 1);
    if (high >= 0xd800 && high <= 0xdbff) {
      return WORD_CHAR_RE.test(text.slice(index - 1, index + 1));
    }
  }
  return WORD_CHAR_RE.test(text[index]);
}

function matchesAtWordStart(normalizedHaystack: string, needle: string): boolean {
  if (!needle) return false;
  let idx = normalizedHaystack.indexOf(needle);
  while (idx !== -1) {
    if (idx === 0 || !isWordChar(normalizedHaystack, idx - 1)) {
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

function stripQueryApostrophes(normalizedQuery: string): string {
  return normalizedQuery.includes("'")
    ? stripApostrophes(normalizedQuery).trim().replace(/\s+/g, ' ')
    : normalizedQuery;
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
  const strippedQuery = stripQueryApostrophes(normalizedQuery);
  const strippedName = normalizedName.includes("'")
    ? stripApostrophes(normalizedName).trim().replace(/\s+/g, ' ')
    : normalizedName;
  const hasApostropheVariant =
    strippedQuery !== normalizedQuery || strippedName !== normalizedName;
  if (
    normalizedName === normalizedQuery ||
    (hasApostropheVariant && strippedQuery !== '' && strippedName === strippedQuery)
  ) {
    return SEARCH_RELEVANCE_TIER.EXACT_NAME;
  }

  if (
    normalizedName.startsWith(normalizedQuery) ||
    matchesAtWordStart(normalizedName, normalizedQuery) ||
    tokens.every((token) => matchesAtWordStart(normalizedName, token)) ||
    (hasApostropheVariant &&
      strippedQuery !== '' &&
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

/**
 * Returns a match rank for a pre-normalized target string against a pre-normalized query:
 *   0 = exact match
 *   1 = prefix match
 *   2 = word-start match (immediately after a non-word character)
 *   3 = substring match
 *  -1 = no match
 */
function getMatchRank(normalizedTarget: string, normalizedQuery: string): number {
  if (!normalizedTarget || !normalizedQuery) return -1;
  if (normalizedTarget === normalizedQuery) return 0;
  if (normalizedTarget.startsWith(normalizedQuery)) return 1;

  let idx = normalizedTarget.indexOf(normalizedQuery);
  if (idx === -1) return -1;

  while (idx !== -1) {
    if (idx === 0 || !WORD_CHAR_RE.test(normalizedTarget[idx - 1])) {
      return 2;
    }
    idx = normalizedTarget.indexOf(normalizedQuery, idx + 1);
  }
  return 3;
}

/**
 * Builds a lightweight, reusable search suggestion index across venues, canonical
 * neighborhoods, cuisines, and deduplicated tags.
 */
export function createSearchSuggestionIndex(
  venues: readonly Venue[],
  neighborhoods: readonly Neighborhood[],
  cuisines: readonly CuisineType[]
): SearchSuggestionIndex {
  const tagCounts = new Map<string, { label: string; count: number }>();
  const indexedVenues: IndexedVenueSuggestion[] = [];

  for (const venue of venues) {
    const canonicalNeighborhood = normalizeNeighborhood(venue.neighborhood) || venue.neighborhood;
    const normalizedName = normalizeSearchQuery(venue.name);
    const normalizedNeighborhood = normalizeSearchQuery(canonicalNeighborhood);
    const normalizedCuisine = normalizeSearchQuery(venue.cuisine);
    const normalizedTags: string[] = [];

    for (const rawTag of venue.tags ?? []) {
      const cleaned = rawTag.trim();
      if (!cleaned) continue;
      const norm = normalizeSearchQuery(cleaned);
      if (!norm) continue;
      normalizedTags.push(norm);
      const existing = tagCounts.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        tagCounts.set(norm, { label: cleaned, count: 1 });
      }
    }

    indexedVenues.push({
      venue,
      canonicalNeighborhood,
      normalizedName,
      normalizedNeighborhood,
      normalizedCuisine,
      normalizedTags,
      combinedTokensText: [
        normalizedName,
        normalizedNeighborhood,
        normalizedCuisine,
        ...normalizedTags,
      ].join('\0'),
    });
  }

  const indexedNeighborhoods: IndexedLabelSuggestion<Neighborhood>[] = [];
  const seenNeighborhoods = new Set<string>();
  for (const area of neighborhoods) {
    if (!area || area === 'All') continue;
    const normalized = normalizeSearchQuery(area);
    if (!normalized || seenNeighborhoods.has(normalized)) continue;
    seenNeighborhoods.add(normalized);
    indexedNeighborhoods.push({ value: area, label: area, normalized });
  }

  const indexedCuisines: IndexedLabelSuggestion<CuisineType>[] = [];
  const seenCuisines = new Set<string>();
  for (const cuisine of cuisines) {
    if (!cuisine || cuisine === 'All') continue;
    const normalized = normalizeSearchQuery(cuisine);
    if (!normalized || seenCuisines.has(normalized)) continue;
    seenCuisines.add(normalized);
    indexedCuisines.push({ value: cuisine, label: cuisine, normalized });
  }

  const indexedTags: IndexedLabelSuggestion<string>[] = Array.from(tagCounts.entries())
    .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label))
    .map(([normalized, { label }]) => ({ value: label, label, normalized }));

  return {
    venues: indexedVenues,
    neighborhoods: indexedNeighborhoods,
    cuisines: indexedCuisines,
    tags: indexedTags,
  };
}

function rankLabelSuggestions<T extends string>(
  entries: readonly IndexedLabelSuggestion<T>[],
  normalizedQuery: string,
  limit: number
): IndexedLabelSuggestion<T>[] {
  if (limit <= 0) return [];
  const matches: Array<{ entry: IndexedLabelSuggestion<T>; rank: number }> = [];
  for (const entry of entries) {
    const rank = getMatchRank(entry.normalized, normalizedQuery);
    if (rank !== -1) {
      matches.push({ entry, rank });
    }
  }
  matches.sort((a, b) => a.rank - b.rank || a.entry.label.localeCompare(b.entry.label));
  return matches.slice(0, limit).map((m) => m.entry);
}

/**
 * Returns prefix-prioritized grouped suggestions across venues, neighborhoods,
 * cuisines, and tags. Hidden venues in hiddenIdSet are excluded.
 */
export function getGroupedSearchSuggestions(
  index: SearchSuggestionIndex,
  query: string,
  options: GroupedSearchSuggestionsOptions = {}
): GroupedSearchSuggestions {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return EMPTY_GROUPED_SUGGESTIONS;

  const {
    hiddenIdSet,
    getVenueReward,
    maxVenues = 5,
    maxNeighborhoods = 3,
    maxCuisines = 3,
    maxTags = 3,
  } = options;

  const tokens = normalizedQuery.includes(' ') ? normalizedQuery.split(' ') : null;
  const venueMatches: Array<{
    entry: IndexedVenueSuggestion;
    rank: number;
    rewardLabel?: string;
    rewardPct: number;
  }> = [];

  for (const entry of index.venues) {
    if (hiddenIdSet?.has(entry.venue.id)) continue;

    let rank = getMatchRank(entry.normalizedName, normalizedQuery);
    if (rank === -1) {
      const areaRank = getMatchRank(entry.normalizedNeighborhood, normalizedQuery);
      const cuisineRank = getMatchRank(entry.normalizedCuisine, normalizedQuery);
      let tagRank = -1;
      for (const tag of entry.normalizedTags) {
        const candidate = getMatchRank(tag, normalizedQuery);
        if (candidate !== -1 && (tagRank === -1 || candidate < tagRank)) {
          tagRank = candidate;
        }
      }
      const secondaryRanks = [areaRank, cuisineRank, tagRank].filter((r) => r !== -1);
      if (secondaryRanks.length > 0) {
        rank = Math.min(...secondaryRanks) + 4;
      } else if (tokens && matchesSearchTokens(entry.combinedTokensText, tokens)) {
        rank = 8;
      }
    }

    if (rank !== -1) {
      const reward = getVenueReward?.(entry.venue.id);
      venueMatches.push({
        entry,
        rank,
        rewardLabel: reward?.effectiveValue,
        rewardPct: reward?.rawPercentValue ?? -1,
      });
    }
  }

  venueMatches.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.rewardPct - a.rewardPct ||
      a.entry.venue.name.localeCompare(b.entry.venue.name)
  );

  const venues: VenueSuggestion[] = venueMatches.slice(0, maxVenues).map((m) => ({
    kind: 'venue',
    id: m.entry.venue.id,
    venue: m.entry.venue,
    neighborhood: m.entry.canonicalNeighborhood,
    cuisine: m.entry.venue.cuisine,
    rewardLabel: m.rewardLabel,
    rewardPct: m.rewardPct >= 0 ? m.rewardPct : undefined,
  }));

  const neighborhoods: NeighborhoodSuggestion[] = rankLabelSuggestions(
    index.neighborhoods,
    normalizedQuery,
    maxNeighborhoods
  ).map((entry) => ({
    kind: 'neighborhood',
    value: entry.value,
    label: entry.label,
  }));

  const cuisines: CuisineSuggestion[] = rankLabelSuggestions(
    index.cuisines,
    normalizedQuery,
    maxCuisines
  ).map((entry) => ({
    kind: 'cuisine',
    value: entry.value,
    label: entry.label,
  }));

  const tags: TagSuggestion[] = rankLabelSuggestions(
    index.tags,
    normalizedQuery,
    maxTags
  ).map((entry) => ({
    kind: 'tag',
    value: entry.value,
    label: entry.label,
  }));

  return { venues, neighborhoods, cuisines, tags };
}
