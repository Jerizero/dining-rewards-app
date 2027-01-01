import type { Recommendation } from '../types';

export interface MapBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface MapCenter {
  lat: number;
  lng: number;
}

export interface MapTileDescriptor {
  z: number;
  x: number;
  y: number;
  left: number;
  top: number;
  key: string;
}

export interface ClusterableVenueItem {
  venue: { id: string; lat: number; lng: number };
  stack?: { rawPercentValue: number };
  score?: number;
}

function getClusterItemPercent(item: ClusterableVenueItem): number {
  return item.stack ? item.stack.rawPercentValue : (item.score ?? 0);
}

export type MapClusterItem<T extends ClusterableVenueItem> =
  | { type: 'point'; id: string; lat: number; lng: number; item: T; maxPercent: number }
  | { type: 'cluster'; id: string; lat: number; lng: number; count: number; items: T[]; maxPercent: number; bounds: MapBounds };

const MAX_MERCATOR_LAT = 85.05112878;
const SINGLE_POINT_PAD = 0.004;

export function isWithinBounds(lat: number, lng: number, bounds: MapBounds): boolean {
  return lat >= bounds.south && lat <= bounds.north && lng >= bounds.west && lng <= bounds.east;
}

export function filterItemsByBounds<T extends { venue: { lat: number; lng: number } }>(
  items: readonly T[],
  bounds: MapBounds | null
): T[] {
  return bounds ? items.filter((item) => isWithinBounds(item.venue.lat, item.venue.lng, bounds)) : [...items];
}

export function computeBounds(points: ReadonlyArray<{ lat: number; lng: number }>): MapBounds | null {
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

export function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = 256 * Math.pow(2, zoom);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale,
  };
}

export function worldPxToLatLng(x: number, y: number, zoom: number): MapCenter {
  const scale = 256 * Math.pow(2, zoom);
  const wrappedX = ((x % scale) + scale) % scale;
  const clampedY = Math.max(0, Math.min(scale, y));
  const n = Math.PI - (2 * Math.PI * clampedY) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)),
    lng: (wrappedX / scale) * 360 - 180,
  };
}

export function computeViewportBounds(
  center: MapCenter,
  zoom: number,
  width: number,
  height: number,
  padRatio = 0
): MapBounds {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const centerPx = latLngToWorldPx(center.lat, center.lng, zoom);
  const padX = safeW * padRatio;
  const padY = safeH * padRatio;
  const sw = worldPxToLatLng(centerPx.x - safeW / 2 - padX, centerPx.y + safeH / 2 + padY, zoom);
  const ne = worldPxToLatLng(centerPx.x + safeW / 2 + padX, centerPx.y - safeH / 2 - padY, zoom);
  return { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng };
}

export function computeFitView(
  bounds: MapBounds,
  width: number,
  height: number,
  options?: { padding?: number; minZoom?: number; maxZoom?: number }
): { center: MapCenter; zoom: number } {
  const padding = options?.padding ?? 48;
  const minZoom = options?.minZoom ?? 10;
  const maxZoom = options?.maxZoom ?? 16;
  const availW = Math.max(64, width - padding * 2);
  const availH = Math.max(64, height - padding * 2);

  let chosenZoom = minZoom;
  for (let z = maxZoom; z >= minZoom; z -= 1) {
    const sw = latLngToWorldPx(bounds.south, bounds.west, z);
    const ne = latLngToWorldPx(bounds.north, bounds.east, z);
    if (Math.abs(ne.x - sw.x) <= availW && Math.abs(sw.y - ne.y) <= availH) {
      chosenZoom = z;
      break;
    }
  }

  const swPx = latLngToWorldPx(bounds.south, bounds.west, chosenZoom);
  const nePx = latLngToWorldPx(bounds.north, bounds.east, chosenZoom);
  return {
    center: worldPxToLatLng((swPx.x + nePx.x) / 2, (swPx.y + nePx.y) / 2, chosenZoom),
    zoom: chosenZoom,
  };
}

export function computeVisibleTiles(
  center: MapCenter,
  zoom: number,
  width: number,
  height: number
): MapTileDescriptor[] {
  const z = Math.round(zoom);
  const maxIndex = Math.pow(2, z);
  const centerPx = latLngToWorldPx(center.lat, center.lng, z);
  const originX = centerPx.x - width / 2;
  const originY = centerPx.y - height / 2;
  const minTx = Math.floor(originX / 256) - 1;
  const maxTx = Math.floor((originX + width) / 256) + 1;
  const minTy = Math.max(0, Math.floor(originY / 256) - 1);
  const maxTy = Math.min(maxIndex - 1, Math.floor((originY + height) / 256) + 1);

  const tiles: MapTileDescriptor[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) {
    const wrappedX = ((tx % maxIndex) + maxIndex) % maxIndex;
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      tiles.push({ z, x: wrappedX, y: ty, left: tx * 256 - originX, top: ty * 256 - originY, key: `${z}/${tx}/${ty}` });
    }
  }
  return tiles;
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
  const toPoint = (item: T): MapClusterItem<T> => ({
    type: 'point', id: item.venue.id, lat: item.venue.lat, lng: item.venue.lng, item, maxPercent: getClusterItemPercent(item),
  });

  const buckets = new Map<string, T[]>();
  const standalone: MapClusterItem<T>[] = [];
  const exactOnly = zoom >= unclusterZoom;

  for (const item of items) {
    if (selectedVenueId && item.venue.id === selectedVenueId) {
      standalone.push(toPoint(item));
      continue;
    }
    let key: string;
    if (exactOnly) {
      key = `${item.venue.lat.toFixed(6)},${item.venue.lng.toFixed(6)}`;
    } else {
      const { x, y } = latLngToWorldPx(item.venue.lat, item.venue.lng, zoom);
      key = `${Math.floor(x / cellSizePx)}:${Math.floor(y / cellSizePx)}`;
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }

  const result: MapClusterItem<T>[] = [];
  for (const [key, bucket] of buckets) {
    if (bucket.length === 1) {
      result.push(toPoint(bucket[0]));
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
      const entryPct = getClusterItemPercent(entry);
      if (entryPct > maxPercent) maxPercent = entryPct;
    }
    result.push({
      type: 'cluster', id: `cluster-${zoom}-${key}`,
      lat: sumLat / bucket.length, lng: sumLng / bucket.length,
      count: bucket.length, items: bucket, maxPercent,
      bounds: { south, west, north, east },
    });
  }

  return [...result, ...standalone];
}

export function formatPinPercent(
  stackOrScore: Pick<Recommendation, 'rawPercentValue' | 'freshness'> | number,
  variant: 'pin' | 'row' = 'pin'
): string {
  if (typeof stackOrScore !== 'number') {
    if (stackOrScore.freshness === 'hidden') {
      return variant === 'row' ? 'Re-verify' : '?';
    }
    return `${Math.max(0, Math.round(stackOrScore.rawPercentValue))}%`;
  }
  return `${Math.max(0, Math.round(stackOrScore))}%`;
}
