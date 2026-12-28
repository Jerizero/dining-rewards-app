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
  // Unify Flatiron / NoMad splits and clean up non-neighborhood Blackbird labels.
  Flatiron: 'Flatiron & NoMad',
  NoMad: 'Flatiron & NoMad',
  'The Hugh': 'Midtown',
  Manhatto: 'Area unknown',
};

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
