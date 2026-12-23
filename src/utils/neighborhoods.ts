import { Neighborhood, Venue } from '../types';

const NEIGHBORHOOD_ALIASES: Record<string, Neighborhood> = {
  'Husdon Yards': 'Hudson Yards',
  'Hudon Yards': 'Hudson Yards',
  'Upper West Side 440': 'Upper West Side',
  'Upper West Side (Broadway)': 'Upper West Side',
  'Pera Mediterranean Brasserie - Bryant Park': 'Bryant Park',
  'Thai Pavilion NYC - Midtown West': 'Midtown',
  // Blackbird's free-text names for the Gramercy & Murray Hill polygon chip.
  Gramercy: 'Gramercy & Murray Hill',
  'Murray Hill': 'Gramercy & Murray Hill',
};

/**
 * Trim whitespace and map known catalog typos and venue-prefixed labels to
 * canonical neighborhood names. Returns an empty string for blank inputs.
 */
export function normalizeNeighborhood(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return NEIGHBORHOOD_ALIASES[trimmed] ?? trimmed;
}

/**
 * Derive the sorted, deduplicated list of selectable neighborhood options from
 * catalog venues, with 'All' prepended. Blank values are skipped.
 */
export function buildNeighborhoodOptions(
  venues: readonly Pick<Venue, 'neighborhood'>[]
): Neighborhood[] {
  const unique = new Set<string>();
  for (const venue of venues) {
    const normalized = normalizeNeighborhood(venue.neighborhood);
    if (normalized && normalized !== 'All') {
      unique.add(normalized);
    }
  }
  const sorted = Array.from(unique).sort((a, b) => a.localeCompare(b));
  return ['All', ...sorted] as Neighborhood[];
}

/**
 * Validate a persisted neighborhood string against the exact selectable options
 * list (after normalizing legacy aliases). Falls back to 'All' if unrecognized.
 */
export function resolveSavedNeighborhood(
  saved: string | null | undefined,
  options: readonly Neighborhood[]
): Neighborhood {
  if (!saved) return 'All';
  const normalized = normalizeNeighborhood(saved);
  if (!normalized) return 'All';
  return options.includes(normalized as Neighborhood)
    ? (normalized as Neighborhood)
    : 'All';
}

/**
 * Validate a persisted neighborhood string or string array against the catalog
 * options list (normalizing legacy aliases, dropping 'All'/invalid entries,
 * and deduplicating while preserving order). Empty array means all areas.
 */
export function resolveSavedNeighborhoods(
  saved: string | readonly string[] | null | undefined,
  options: readonly Neighborhood[]
): Neighborhood[] {
  if (!saved) return [];
  const entries = typeof saved === 'string' ? [saved] : saved;
  const valid = new Set<Neighborhood>(options.filter((opt) => opt !== 'All'));
  const resolved: Neighborhood[] = [];
  const seen = new Set<Neighborhood>();
  for (const entry of entries) {
    const normalized = normalizeNeighborhood(entry) as Neighborhood;
    if (normalized && normalized !== 'All' && valid.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      resolved.push(normalized);
    }
  }
  return resolved;
}
