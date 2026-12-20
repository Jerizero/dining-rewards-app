import { Neighborhood, NeighborhoodOptionGroup, OutsideNycRegion, Venue } from '../types';

export const OUTSIDE_NYC_REGIONS: readonly OutsideNycRegion[] = [
  'New Jersey', 'Westchester & Rockland', 'Long Island', 'Connecticut',
];

const BOROUGH_LOOKUP: Record<string, 'Brooklyn' | 'Queens' | 'The Bronx' | 'Staten Island'> = {
  Brooklyn: 'Brooklyn', Bushwick: 'Brooklyn', 'DUMBO & Heights': 'Brooklyn',
  Greenpoint: 'Brooklyn', 'Park Slope & Boerum Hill': 'Brooklyn', Williamsburg: 'Brooklyn',
  Astoria: 'Queens', 'Long Island City': 'Queens', Queens: 'Queens',
  'The Bronx': 'The Bronx', 'Staten Island': 'Staten Island',
};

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

export function isOutsideNycSelection(area: string): boolean {
  return area === 'Outside NYC' || (OUTSIDE_NYC_REGIONS as readonly string[]).includes(area);
}

/** Classify an Outside NYC address into NJ, Westchester & Rockland, Long Island, or CT. */
export function classifyOutsideNycRegion(address: string): OutsideNycRegion | null {
  const text = (address ?? '').trim();
  if (!text) return null;
  const stateZip = text.match(/\b(NJ|NY|CT)\s+(\d{5})(?:-\d{4})?\b/i);
  const state = (stateZip?.[1] ?? text.match(/,\s*(NJ|NY|CT)\b/i)?.[1] ?? '').toUpperCase();
  const zip = stateZip?.[2] ?? text.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? '';

  if (zip.startsWith('07') || zip.startsWith('08') || state === 'NJ') return 'New Jersey';
  if (zip.startsWith('06') || state === 'CT') return 'Connecticut';
  const zipNum = zip ? Number.parseInt(zip, 10) : NaN;
  if (zipNum >= 10500 && zipNum <= 10999) return 'Westchester & Rockland';
  if (zipNum >= 11000 && zipNum <= 11999) return 'Long Island';
  return null;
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

export function buildGroupedNeighborhoodOptions(
  venues: readonly Pick<Venue, 'neighborhood' | 'address'>[]
): NeighborhoodOptionGroup[] {
  const boroughOrder = ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island'] as const;
  const buckets = new Map<string, Set<string>>(boroughOrder.map((b) => [b, new Set<string>()]));
  let hasOutsideNyc = false;
  const presentRegions = new Set<OutsideNycRegion>();

  for (const venue of venues) {
    const normalized = normalizeNeighborhood(venue.neighborhood);
    if (!normalized || normalized === 'All' || normalized === 'All NYC') continue;
    if (normalized === 'Outside NYC') {
      hasOutsideNyc = true;
      const region = classifyOutsideNycRegion(venue.address);
      if (region) presentRegions.add(region);
    } else {
      buckets.get(BOROUGH_LOOKUP[normalized] ?? 'Manhattan')!.add(normalized);
    }
  }

  const groups: NeighborhoodOptionGroup[] = [];
  for (const label of boroughOrder) {
    const areas = Array.from(buckets.get(label)!).sort((a, b) => a.localeCompare(b));
    if (areas.length > 0) {
      groups.push({ label, options: areas.map((a) => ({ value: a as Neighborhood, label: a })) });
    }
  }
  if (hasOutsideNyc) {
    groups.push({
      label: 'Outside NYC',
      options: [
        { value: 'Outside NYC', label: 'All Outside NYC' },
        ...OUTSIDE_NYC_REGIONS.filter((r) => presentRegions.has(r)).map((r) => ({ value: r as Neighborhood, label: r })),
      ],
    });
  }
  return groups;
}

export function getSelectableNeighborhoodValues(groups: readonly NeighborhoodOptionGroup[]): Neighborhood[] {
  return ['All', 'All NYC', ...groups.flatMap((g) => g.options.map((o) => o.value))];
}

export function matchesNeighborhoodFilter(
  venue: Pick<Venue, 'neighborhood' | 'address'>,
  selectedNeighborhood: Neighborhood,
  includeOutsideNyc: boolean
): boolean {
  const normalized = normalizeNeighborhood(venue.neighborhood);
  const isOutside = normalized === 'Outside NYC';
  if (selectedNeighborhood === 'All') return includeOutsideNyc || !isOutside;
  if (selectedNeighborhood === 'All NYC') return !isOutside;
  if (selectedNeighborhood === 'Outside NYC') return isOutside;
  if ((OUTSIDE_NYC_REGIONS as readonly string[]).includes(selectedNeighborhood)) {
    return isOutside && classifyOutsideNycRegion(venue.address) === selectedNeighborhood;
  }
  return normalized === selectedNeighborhood;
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
