import type { Venue } from '../types';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
>;

/**
 * Trims outer whitespace, collapses internal whitespace runs to a single space,
 * and lowercases the query for case- and spacing-insensitive matching.
 */
export function normalizeSearchQuery(query: string): string {
  return (query ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Builds a normalized, NUL-delimited search string across a venue's searchable fields.
 * Using NUL ('\0') as the field delimiter prevents cross-field substring false positives.
 */
export function buildVenueSearchText(venue: SearchableVenue): string {
  return [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    ...(venue.tags ?? []),
    venue.description || '',
  ]
    .map((field) => normalizeSearchQuery(field))
    .join('\0');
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
