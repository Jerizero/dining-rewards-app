// JER-788 piece 2: Near Me never invents a position. A denied, unavailable or failed
// lookup keeps the full list and the current sort, and the UI says so - no silent
// fallback point, no 0-of-0.

import type { SortMode, Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export type LocationAnchor =
  | { kind: 'gps'; lat: number; lng: number }
  | { kind: 'manual'; lat: number; lng: number; label: string; anchorType: 'neighborhood' | 'zip' };

export interface LocationCatalog {
  neighborhoods: Map<string, { lat: number; lng: number }>;
  neighborhoodNames: string[];
  zips: Map<string, { lat: number; lng: number }>;
}

const NYC_BOUNDS = { minLat: 40.47, maxLat: 40.92, minLng: -74.26, maxLng: -73.7 };
const ZIP_END_RE = /\b(\d{5})(?:-\d{4})?(?:\s*,?\s*USA)?\s*$/i;
const ZIP_STATE_RE = /\b(?:NY|NJ)\s+(\d{5})\b/i;

function isWithinNycBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= NYC_BOUNDS.minLat &&
    lat <= NYC_BOUNDS.maxLat &&
    lng >= NYC_BOUNDS.minLng &&
    lng <= NYC_BOUNDS.maxLng
  );
}

export function extractAddressZip(address: string | undefined): string | null {
  if (!address) return null;
  const m = address.match(ZIP_END_RE) ?? address.match(ZIP_STATE_RE);
  return m ? m[1] : null;
}

export function buildLocationAnchors(
  venues: readonly Pick<Venue, 'neighborhood' | 'address' | 'lat' | 'lng'>[]
): LocationCatalog {
  const hoodAcc = new Map<string, { lat: number; lng: number; count: number }>();
  const zipAcc = new Map<string, { lat: number; lng: number; count: number }>();

  const add = (map: Map<string, { lat: number; lng: number; count: number }>, key: string, lat: number, lng: number) => {
    const prev = map.get(key);
    if (prev) {
      prev.lat += lat;
      prev.lng += lng;
      prev.count += 1;
    } else {
      map.set(key, { lat, lng, count: 1 });
    }
  };

  for (const v of venues) {
    if (!isWithinNycBounds(v.lat, v.lng)) continue;
    const hood = normalizeNeighborhood(v.neighborhood);
    if (hood && hood !== 'All') add(hoodAcc, hood, v.lat, v.lng);
    const zip = extractAddressZip(v.address);
    if (zip) add(zipAcc, zip, v.lat, v.lng);
  }

  const toCentroids = (acc: Map<string, { lat: number; lng: number; count: number }>) => {
    const out = new Map<string, { lat: number; lng: number }>();
    for (const [k, { lat, lng, count }] of acc) out.set(k, { lat: lat / count, lng: lng / count });
    return out;
  };

  const neighborhoods = toCentroids(hoodAcc);
  const neighborhoodNames = Array.from(neighborhoods.keys()).sort((a, b) => a.localeCompare(b));
  return { neighborhoods, neighborhoodNames, zips: toCentroids(zipAcc) };
}

export function resolveManualAnchor(
  input: { anchorType: 'neighborhood' | 'zip'; value: string } | null | undefined,
  catalog: LocationCatalog
): LocationAnchor | null {
  if (!input) return null;
  if (input.anchorType === 'neighborhood') {
    const normalized = normalizeNeighborhood(input.value);
    const coords = normalized ? catalog.neighborhoods.get(normalized) : undefined;
    return coords ? { kind: 'manual', ...coords, label: normalized, anchorType: 'neighborhood' } : null;
  }
  const zip = input.value.trim();
  if (!/^\d{5}$/.test(zip)) return null;
  const coords = catalog.zips.get(zip);
  return coords ? { kind: 'manual', ...coords, label: zip, anchorType: 'zip' } : null;
}

export function validateLocationQuery(
  raw: string,
  catalog: LocationCatalog
): { anchor: LocationAnchor; error: null } | { anchor: null; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { anchor: null, error: 'Enter a 5-digit NYC ZIP code or choose a neighborhood.' };
  if (/^\d+$/.test(trimmed)) {
    if (trimmed.length !== 5) return { anchor: null, error: 'Enter a 5-digit NYC ZIP code (e.g. 10014).' };
    const anchor = resolveManualAnchor({ anchorType: 'zip', value: trimmed }, catalog);
    return anchor
      ? { anchor, error: null }
      : { anchor: null, error: `ZIP ${trimmed} is not in our NYC catalog. Try another NYC ZIP or pick a neighborhood.` };
  }
  const lower = trimmed.toLowerCase();
  const exact = catalog.neighborhoodNames.find((n) => n.toLowerCase() === lower);
  const matches = exact ? [exact] : catalog.neighborhoodNames.filter((n) => n.toLowerCase().includes(lower));
  if (matches.length === 1) {
    const anchor = resolveManualAnchor({ anchorType: 'neighborhood', value: matches[0] }, catalog)!;
    return { anchor, error: null };
  }
  return { anchor: null, error: 'Enter a 5-digit NYC ZIP (e.g. 10014) or pick a neighborhood below.' };
}

export const PLACEHOLDER_COORDINATES = {
  lat: 40.758,
  lng: -73.9855,
} as const;

export function hasReliableCoordinates(
  venue: Pick<Venue, 'lat' | 'lng' | 'coordinatesApproximate' | 'approximateLocation'>
): boolean {
  if (venue.coordinatesApproximate === true || venue.approximateLocation === true) return false;
  if (!Number.isFinite(venue.lat) || !Number.isFinite(venue.lng)) return false;
  if (
    venue.lat === PLACEHOLDER_COORDINATES.lat &&
    venue.lng === PLACEHOLDER_COORDINATES.lng
  ) {
    return false;
  }
  return true;
}

interface ClosestComparable {
  distance: number | undefined;
  stack: { rawPercentValue: number };
}

export function compareClosestVenues(
  a: ClosestComparable,
  b: ClosestComparable
): number {
  const aHasDistance = a.distance !== undefined && Number.isFinite(a.distance);
  const bHasDistance = b.distance !== undefined && Number.isFinite(b.distance);
  if (aHasDistance && bHasDistance) {
    if (a.distance! !== b.distance!) {
      return a.distance! - b.distance!;
    }
    return b.stack.rawPercentValue - a.stack.rawPercentValue;
  }
  if (aHasDistance) return -1;
  if (bHasDistance) return 1;
  return b.stack.rawPercentValue - a.stack.rawPercentValue;
}

type LocationResult =
  | { kind: 'granted'; lat: number; lng: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' }
  | { kind: 'timeout' }
  | { kind: 'error' };

export function resolveEffectiveSortMode(
  sortMode: SortMode,
  userLocation: { lat: number; lng: number } | null
): SortMode {
  return sortMode === 'closest' && userLocation !== null ? 'closest' : 'top-reward';
}

interface LocationOutcome {
  userLocation: { lat: number; lng: number } | null;
  notice: string | null;
  canRetry: boolean;
}

export const LOCATION_OFF_NOTICE =
  'Location is off - the full list stays in its current order. Allow location access and try again to sort by what is nearest.';

export function toGpsAnchor(coords: { lat: number; lng: number }): LocationAnchor {
  return { kind: 'gps', lat: coords.lat, lng: coords.lng };
}

export const LOCATION_UNAVAILABLE_NOTICE =
  'Location is not supported in this browser - the full list stays in its current order.';

export const LOCATION_TIMEOUT_NOTICE =
  'Location lookup timed out - the full list stays in its current order. Try again to sort by what is nearest.';

export const LOCATION_ERROR_NOTICE =
  'Could not determine your location - the full list stays in its current order. Try again to sort by what is nearest.';

export function locationOutcome(result: LocationResult): LocationOutcome {
  switch (result.kind) {
    case 'granted':
      return {
        userLocation: { lat: result.lat, lng: result.lng },
        notice: null,
        canRetry: false,
      };
    case 'denied':
      return {
        userLocation: null,
        notice: LOCATION_OFF_NOTICE,
        canRetry: true,
      };
    case 'unavailable':
      return {
        userLocation: null,
        notice: LOCATION_UNAVAILABLE_NOTICE,
        canRetry: false,
      };
    case 'timeout':
      return {
        userLocation: null,
        notice: LOCATION_TIMEOUT_NOTICE,
        canRetry: true,
      };
    case 'error':
      return {
        userLocation: null,
        notice: LOCATION_ERROR_NOTICE,
        canRetry: true,
      };
  }
}

interface GeoLike {
  getCurrentPosition(
    ok: (pos: { coords: { latitude: number; longitude: number } }) => void,
    err: (e: { code: number; PERMISSION_DENIED: number; TIMEOUT?: number }) => void,
    opts: { timeout: number; enableHighAccuracy: boolean }
  ): void;
}

type GeolocationPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

interface PermissionsLike {
  query(descriptor: { name: 'geolocation' }): Promise<{ state: string }>;
}

export async function queryGeolocationPermission(
  permissions?: PermissionsLike
): Promise<GeolocationPermissionState> {
  try {
    const perms = permissions ?? (typeof navigator !== 'undefined' ? (navigator.permissions as PermissionsLike | undefined) : undefined);
    if (!perms || typeof perms.query !== 'function') return 'unsupported';
    const { state } = await perms.query({ name: 'geolocation' });
    return state === 'granted' || state === 'prompt' || state === 'denied' ? state : 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function requestLocation(geo: GeoLike | undefined, timeoutMs = 8000): Promise<LocationResult> {
  if (!geo) return Promise.resolve({ kind: 'unavailable' });
  return new Promise((resolve) => {
    geo.getCurrentPosition(
      (pos) => resolve({ kind: 'granted', lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          resolve({ kind: 'denied' });
        } else if (e.code === (e.TIMEOUT ?? 3)) {
          resolve({ kind: 'timeout' });
        } else {
          resolve({ kind: 'error' });
        }
      },
      { timeout: timeoutMs, enableHighAccuracy: true }
    );
  });
}
