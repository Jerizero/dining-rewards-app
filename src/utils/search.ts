import type { CuisineType, Neighborhood, Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
>;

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

/**
 * Folds Unicode diacritics via NFD decomposition and lowercases the text
 * so ASCII queries match accented venue names and descriptions.
 */
export function normalizeSearchText(text: string): string {
  return (text ?? '')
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
