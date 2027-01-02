import { Neighborhood, NeighborhoodOptionGroup, OutsideNycRegion, Venue } from '../types';
import { normalizeNeighborhood } from './sharedHelpers.cjs';

export { normalizeNeighborhood };

export const OUTSIDE_NYC_REGIONS: readonly OutsideNycRegion[] = [
  'New Jersey', 'Westchester & Rockland', 'Long Island', 'Connecticut',
];

const BOROUGH_LOOKUP: Record<string, 'Brooklyn' | 'Queens' | 'The Bronx' | 'Staten Island'> = {
  Brooklyn: 'Brooklyn', Bushwick: 'Brooklyn', 'DUMBO & Heights': 'Brooklyn',
  Greenpoint: 'Brooklyn', 'Park Slope & Boerum Hill': 'Brooklyn', Williamsburg: 'Brooklyn',
  Astoria: 'Queens', 'Long Island City': 'Queens', Queens: 'Queens',
  'The Bronx': 'The Bronx', 'Staten Island': 'Staten Island',
};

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

const TIMES_SQUARE_PLACEHOLDER_LAT = 40.758;
const TIMES_SQUARE_PLACEHOLDER_LNG = -73.9855;

export function inferStateCode(state?: string | null, zip?: string | null): string {
  const cleanedState = (state ?? '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(cleanedState)) {
    return cleanedState;
  }
  const zipMatch = String(zip ?? '').match(/\b(\d{5})\b/);
  if (zipMatch) {
    const zip5 = zipMatch[1];
    if (zip5 === '06390') return 'NY';
    const prefix = zip5.slice(0, 2);
    if (prefix === '07' || prefix === '08') return 'NJ';
    if (prefix === '06') return 'CT';
    if (prefix >= '10' && prefix <= '14') return 'NY';
  }
  return 'NY';
}

export function repairAddressState(address: string): string {
  if (!address) return address;
  return address.replace(/,\s*NY\s+(0[678]\d{3})\b/g, (_match, zip: string) => {
    const state = inferStateCode(undefined, zip);
    return `, ${state} ${zip}`;
  });
}

export function formatApproximateAddress(neighborhood: string): string {
  const normalized = normalizeNeighborhood(neighborhood);
  if (!normalized || normalized === 'Area unknown') {
    return 'New York, NY';
  }
  return `${normalized}, New York, NY`;
}

export function stripLeadingVenueName(name: string, address: string): string {
  const trimmedName = (name ?? '').trim();
  const trimmedAddress = (address ?? '').trim();
  if (!trimmedName || !trimmedAddress) return trimmedAddress;
  const prefix = `${trimmedName},`;
  if (trimmedAddress.toLowerCase().startsWith(prefix.toLowerCase())) {
    return trimmedAddress.slice(prefix.length).trim();
  }
  return trimmedAddress;
}

export function buildVenueMapsUrl(venue: Pick<Venue, 'name' | 'address'>): string {
  const name = (venue.name ?? '').trim();
  const address = stripLeadingVenueName(name, venue.address ?? '');
  const query = [name, address].filter(Boolean).join(' ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function isPlaceholderCoordinates(lat: number, lng: number): boolean {
  return lat === TIMES_SQUARE_PLACEHOLDER_LAT && lng === TIMES_SQUARE_PLACEHOLDER_LNG;
}

export function normalizeCatalogVenue(venue: Venue): Venue {
  const normalizedNeighborhood = normalizeNeighborhood(venue.neighborhood) as Neighborhood;
  const isApprox =
    venue.approximateLocation === true || isPlaceholderCoordinates(venue.lat, venue.lng);

  let nextAddress = repairAddressState(venue.address ?? '');
  if (isApprox) {
    const stripped = stripLeadingVenueName(venue.name, nextAddress);
    const hasStreet = /^\d+\s/.test(stripped);
    nextAddress = hasStreet ? stripped : formatApproximateAddress(normalizedNeighborhood);
  }

  const neighborhoodChanged = normalizedNeighborhood !== venue.neighborhood;
  const addressChanged = nextAddress !== venue.address;
  const approxChanged = isApprox && venue.approximateLocation !== true;

  if (!neighborhoodChanged && !addressChanged && !approxChanged) {
    return venue;
  }

  const updated: Venue = {
    ...venue,
    neighborhood: normalizedNeighborhood || venue.neighborhood,
    address: nextAddress,
    ...(isApprox ? { approximateLocation: true } : {}),
  };

  if (addressChanged || isApprox) {
    updated.mapsUrl = buildVenueMapsUrl(updated);
  }

  return updated;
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
