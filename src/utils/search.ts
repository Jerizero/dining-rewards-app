import type { Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
>;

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

/**
 * Returns true when tokens is empty or every normalized token appears in the
 * pre-normalized haystack (e.g. from buildVenueSearchText or normalizeSearchText).
 */
export function matchesSearchTokens(
  normalizedHaystack: string,
  tokens: readonly string[]
): boolean {
  if (tokens.length === 0) return true;
  return tokens.every((token) => normalizedHaystack.includes(token));
}

/**
 * Returns true if the venue matches the given search query across name, cuisine,
 * neighborhood, tags, or description. Empty or whitespace-only queries match all venues.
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
