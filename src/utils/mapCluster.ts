import type { Recommendation } from '../types';

export interface MapBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ClusterableVenueItem {
  venue: {
    id: string;
    lat: number;
    lng: number;
  };
  stack: {
    rawPercentValue: number;
  };
}

export type MapClusterItem<T extends ClusterableVenueItem> =
  | {
      type: 'point';
      id: string;
      lat: number;
      lng: number;
      item: T;
      maxPercent: number;
    }
  | {
      type: 'cluster';
      id: string;
      lat: number;
      lng: number;
      count: number;
      items: T[];
      maxPercent: number;
      bounds: MapBounds;
    };

const MAX_MERCATOR_LAT = 85.05112878;
const SINGLE_POINT_PAD = 0.004;

export function isWithinBounds(lat: number, lng: number, bounds: MapBounds): boolean {
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lng >= bounds.west &&
    lng <= bounds.east
  );
}

export function filterItemsByBounds<T extends { venue: { lat: number; lng: number } }>(
  items: readonly T[],
  bounds: MapBounds | null
): T[] {
  if (!bounds) return [...items];
  return items.filter((item) => isWithinBounds(item.venue.lat, item.venue.lng, bounds));
}

export function computeBounds(
  points: ReadonlyArray<{ lat: number; lng: number }>
): MapBounds | null {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  let count = 0;

  for (const pt of points) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    if (pt.lat < south) south = pt.lat;
    if (pt.lat > north) north = pt.lat;
    if (pt.lng < west) west = pt.lng;
    if (pt.lng > east) east = pt.lng;
    count += 1;
  }

  if (count === 0) return null;
  if (south === north && west === east) {
    return {
      south: south - SINGLE_POINT_PAD,
      west: west - SINGLE_POINT_PAD,
      north: north + SINGLE_POINT_PAD,
      east: east + SINGLE_POINT_PAD,
    };
  }
  return { south, west, north, east };
}

function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Groups nearby venues into pixel-grid clusters at the given Web Mercator zoom.
 * Always preserves exact total venue count across returned clusters and points.
 */
export function clusterVenues<T extends ClusterableVenueItem>(
  items: readonly T[],
  zoom: number,
  options?: { cellSizePx?: number; unclusterZoom?: number; selectedVenueId?: string | null }
): MapClusterItem<T>[] {
  if (items.length === 0) return [];
  const cellSizePx = options?.cellSizePx ?? 64;
  const unclusterZoom = options?.unclusterZoom ?? 16;
  const selectedVenueId = options?.selectedVenueId ?? null;

  if (zoom >= unclusterZoom) {
    return items.map((item) => ({
      type: 'point',
      id: item.venue.id,
      lat: item.venue.lat,
      lng: item.venue.lng,
      item,
      maxPercent: item.stack.rawPercentValue,
    }));
  }

  const buckets = new Map<string, T[]>();
  const standalone: MapClusterItem<T>[] = [];

  for (const item of items) {
    if (selectedVenueId && item.venue.id === selectedVenueId) {
      standalone.push({
        type: 'point',
        id: item.venue.id,
        lat: item.venue.lat,
        lng: item.venue.lng,
        item,
        maxPercent: item.stack.rawPercentValue,
      });
      continue;
    }
    const { x, y } = latLngToWorldPx(item.venue.lat, item.venue.lng, zoom);
    const key = `${Math.floor(x / cellSizePx)}:${Math.floor(y / cellSizePx)}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  const result: MapClusterItem<T>[] = [];

  for (const [key, bucket] of buckets) {
    if (bucket.length === 1) {
      const only = bucket[0];
      result.push({
        type: 'point',
        id: only.venue.id,
        lat: only.venue.lat,
        lng: only.venue.lng,
        item: only,
        maxPercent: only.stack.rawPercentValue,
      });
      continue;
    }

    let sumLat = 0;
    let sumLng = 0;
    let south = Infinity;
    let west = Infinity;
    let north = -Infinity;
    let east = -Infinity;
    let maxPercent = 0;

    for (const entry of bucket) {
      const { lat, lng } = entry.venue;
      sumLat += lat;
      sumLng += lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (entry.stack.rawPercentValue > maxPercent) {
        maxPercent = entry.stack.rawPercentValue;
      }
    }

    result.push({
      type: 'cluster',
      id: `cluster-${zoom}-${key}`,
      lat: sumLat / bucket.length,
      lng: sumLng / bucket.length,
      count: bucket.length,
      items: bucket,
      maxPercent,
      bounds: { south, west, north, east },
    });
  }

  return [...result, ...standalone];
}

export function formatPinPercent(stack: Pick<Recommendation, 'rawPercentValue'>): string {
  const rounded = Math.round(stack.rawPercentValue);
  return `${Math.max(0, rounded)}%`;
}
