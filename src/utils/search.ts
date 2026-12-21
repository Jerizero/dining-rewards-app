import type { Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export type SearchableVenue = Pick<
  Venue,
  'name' | 'cuisine' | 'neighborhood' | 'tags' | 'description'
>;

const APOSTROPHE_VARIANT_RE = /[\u2018\u2019`\u02bc\u2032\uff07]/g;
const DASH_VARIANT_RE = /[-\u2010-\u2015\u2212]/g;

function stripApostrophes(text: string): string {
  return text.replace(/'/g, '');
}

/**
 * Folds Unicode diacritics via NFD decomposition, maps Unicode apostrophe
 * variants to ASCII `'`, replaces hyphens and Unicode dashes with spaces,
 * and lowercases the text so punctuation and accent variants match uniformly.
 */
export function normalizeSearchText(text: string): string {
  return (text ?? '')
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

/**
 * Builds a normalized, NUL-delimited search string across a venue's searchable fields,
 * including its canonical neighborhood name and apostrophe-stripped copies of fields
 * containing apostrophes. Using NUL ('\0') as the field delimiter prevents accidental
 * single-token matches across field boundaries.
 */
export function buildVenueSearchText(venue: SearchableVenue): string {
  const fields = [
    venue.name || '',
    venue.cuisine || '',
    venue.neighborhood || '',
    normalizeNeighborhood(venue.neighborhood),
    ...(venue.tags ?? []),
    venue.description || '',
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
 * Returns true if the venue matches the given search query across name, cuisine,
 * neighborhood, tags, or description using case-, whitespace-, diacritic-,
 * apostrophe-, and dash-folded phrase matching (via normalizeSearchQuery and
 * buildVenueSearchText). Empty, whitespace-only, or punctuation-only queries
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
