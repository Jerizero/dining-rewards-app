import { Neighborhood, Venue } from '../types';
import { normalizeNeighborhood } from './sharedHelpers.cjs';

export { normalizeNeighborhood };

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
