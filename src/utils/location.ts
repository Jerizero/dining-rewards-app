// JER-788 piece 2: Near Me never invents a position. A denied, unavailable or failed
// lookup keeps the full list and the current sort, and the UI says so - no silent
// fallback point, no 0-of-0.

import type { SortMode } from '../types';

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

export type GeolocationPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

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
