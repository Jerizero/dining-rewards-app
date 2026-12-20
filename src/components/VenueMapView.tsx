import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  EyeOff,
  Flag,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { CardProfile, FilteredVenueItem, Venue } from '../types';
import { formatDistance } from '../utils/calculator';
import { offerFreshnessState, venueFreshnessState } from '../utils/freshness';
import { CATALOG_AS_OF } from '../data/venues';
import {
  clusterVenues,
  computeBounds,
  filterItemsByBounds,
  formatPinPercent,
  isWithinBounds,
  type MapBounds,
} from '../utils/mapCluster';

export interface VenueMapViewProps {
  venues: readonly FilteredVenueItem[];
  totalCatalogCount: number;
  userLocation: { lat: number; lng: number } | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  filterKey: string;
  onHideVenue: (id: string) => void;
  onFlagVenue: (venue: Venue) => void;
  onShowDetails: (venue: Venue) => void;
  onSwitchToList: () => void;
}

const NYC_CENTER: [number, number] = [40.728, -73.994];
const DEFAULT_ZOOM = 12;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function leafletBoundsToMapBounds(bounds: L.LatLngBounds, padRatio = 0): MapBounds {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const latPad = (ne.lat - sw.lat) * padRatio;
  const lngPad = (ne.lng - sw.lng) * padRatio;
  return {
    south: sw.lat - latPad,
    west: sw.lng - lngPad,
    north: ne.lat + latPad,
    east: ne.lng + lngPad,
  };
}

const VenueMapView: React.FC<VenueMapViewProps> = ({
  venues,
  totalCatalogCount,
  userLocation,
  userCards,
  isRentDay,
  filterKey,
  onHideVenue,
  onFlagVenue,
  onShowDetails,
  onSwitchToList,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const programmaticMoveRef = useRef(false);
  const prevUserLocKeyRef = useRef<string | null>(null);
  const prevFilterKeyRef = useRef<string>(filterKey);

  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [viewportBounds, setViewportBounds] = useState<MapBounds | null>(null);
  const [areaBounds, setAreaBounds] = useState<MapBounds | null>(null);
  const [showSearchArea, setShowSearchArea] = useState(false);
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [tileError, setTileError] = useState(false);

  const displayedVenues = useMemo(
    () => filterItemsByBounds(venues, areaBounds),
    [venues, areaBounds]
  );

  const selectedEntry = useMemo(
    () => venues.find((entry) => entry.venue.id === selectedVenueId) ?? null,
    [venues, selectedVenueId]
  );

  // Clear selection if selected venue is hidden or filtered out
  useEffect(() => {
    if (selectedVenueId && !selectedEntry) {
      setSelectedVenueId(null);
    }
  }, [selectedVenueId, selectedEntry]);

  // Escape dismisses selected pin preview card when no modal dialog is open
  useEffect(() => {
    if (!selectedVenueId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        setSelectedVenueId(null);
        mapContainerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedVenueId]);

  // Initialize Leaflet map instance and clean up completely on unmount
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const initialCenter: [number, number] = userLocation
      ? [userLocation.lat, userLocation.lng]
      : NYC_CENTER;
    const initialZoom = userLocation ? 14 : DEFAULT_ZOOM;

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: false,
      preferCanvas: true,
    });

    let tileErrors = 0;
    let tileLoaded = false;

    const tileLayer = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });

    const handleTileError = () => {
      tileErrors += 1;
      if (!tileLoaded && tileErrors >= 3) {
        setTileError(true);
      }
    };

    const handleTileLoad = () => {
      tileLoaded = true;
      setTileError(false);
    };

    tileLayer.on('tileerror', handleTileError);
    tileLayer.on('tileload', handleTileLoad);
    tileLayer.addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = markersLayer;

    const syncView = () => {
      setZoom(map.getZoom());
      setViewportBounds(leafletBoundsToMapBounds(map.getBounds(), 0.2));
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false;
      } else {
        setShowSearchArea(true);
      }
    };

    const handleMapClick = () => {
      setSelectedVenueId(null);
    };

    map.on('moveend', syncView);
    map.on('zoomend', syncView);
    map.on('click', handleMapClick);

    setZoom(map.getZoom());
    setViewportBounds(leafletBoundsToMapBounds(map.getBounds(), 0.2));

    // Fit filtered subset on initial mount if filters are already narrowed
    if (venues.length > 0 && venues.length < totalCatalogCount && !userLocation) {
      const initialBounds = computeBounds(venues.map((item) => item.venue));
      if (initialBounds) {
        programmaticMoveRef.current = true;
        map.fitBounds(
          [
            [initialBounds.south, initialBounds.west],
            [initialBounds.north, initialBounds.east],
          ],
          { padding: [48, 48], maxZoom: 15 }
        );
      }
    }

    return () => {
      tileLayer.off('tileerror', handleTileError);
      tileLayer.off('tileload', handleTileLoad);
      map.off('moveend', syncView);
      map.off('zoomend', syncView);
      map.off('click', handleMapClick);
      markersLayer.clearLayers();
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      markersLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Auto-fit bounds when active filters change
  useEffect(() => {
    if (prevFilterKeyRef.current === filterKey) return;
    prevFilterKeyRef.current = filterKey;
    setAreaBounds(null);
    setShowSearchArea(false);

    const map = mapRef.current;
    if (!map || venues.length === 0) return;

    if (venues.length < totalCatalogCount) {
      const bounds = computeBounds(venues.map((item) => item.venue));
      if (bounds) {
        programmaticMoveRef.current = true;
        map.fitBounds(
          [
            [bounds.south, bounds.west],
            [bounds.north, bounds.east],
          ],
          { padding: [48, 48], maxZoom: 15 }
        );
      }
    }
  }, [filterKey, venues, totalCatalogCount]);

  // Render and center on userLocation when available (never invent fallback GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    userMarkerRef.current?.remove();
    userMarkerRef.current = null;

    if (!userLocation) {
      prevUserLocKeyRef.current = null;
      return;
    }

    const icon = L.divIcon({
      className: 'leaflet-div-icon',
      html: '<div class="relative flex items-center justify-center w-7 h-7"><span class="map-user-halo absolute w-7 h-7 rounded-full bg-sky-400/40"></span><span class="relative w-3 h-3 rounded-full bg-sky-400 border-2 border-white shadow-md"></span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], {
      icon,
      interactive: false,
      zIndexOffset: 900,
    }).addTo(map);

    const locKey = `${userLocation.lat.toFixed(5)},${userLocation.lng.toFixed(5)}`;
    if (prevUserLocKeyRef.current !== locKey) {
      prevUserLocKeyRef.current = locKey;
      programmaticMoveRef.current = true;
      map.setView([userLocation.lat, userLocation.lng], Math.max(map.getZoom(), 14));
    }
  }, [userLocation]);

  // Cluster and render markers
  const clusteredItems = useMemo(
    () => clusterVenues(displayedVenues, zoom, { selectedVenueId }),
    [displayedVenues, zoom, selectedVenueId]
  );

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    for (const entry of clusteredItems) {
      // Only mount DOM markers near the visible viewport for smooth pan/zoom
      if (
        viewportBounds &&
        entry.id !== selectedVenueId &&
        !isWithinBounds(entry.lat, entry.lng, viewportBounds)
      ) {
        continue;
      }

      if (entry.type === 'cluster') {
        const size = entry.count >= 100 ? 40 : entry.count >= 20 ? 36 : 32;
        const icon = L.divIcon({
          className: 'leaflet-div-icon',
          html: `<div class="flex items-center justify-center rounded-full bg-[#161d2b]/95 border border-slate-500 hover:border-emerald-400 text-xs font-bold text-slate-100 shadow-lg tabular-nums transition-colors" style="width:${size}px;height:${size}px">${entry.count}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const marker = L.marker([entry.lat, entry.lng], {
          icon,
          alt: `Cluster of ${entry.count} spots`,
          title: `${entry.count} spots — click to zoom in`,
        });

        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          const nextZoom = Math.min(map.getZoom() + 2, 16);
          if (
            entry.bounds.south === entry.bounds.north &&
            entry.bounds.west === entry.bounds.east
          ) {
            programmaticMoveRef.current = true;
            map.setView([entry.lat, entry.lng], 16);
          } else {
            programmaticMoveRef.current = true;
            map.fitBounds(
              [
                [entry.bounds.south, entry.bounds.west],
                [entry.bounds.north, entry.bounds.east],
              ],
              { padding: [56, 56], maxZoom: nextZoom }
            );
          }
        });

        marker.addTo(layer);
      } else {
        const isSelected = entry.item.venue.id === selectedVenueId;
        const pctLabel = formatPinPercent(entry.item.stack);
        const width = isSelected ? 52 : 44;
        const height = isSelected ? 28 : 24;
        const pillClasses = isSelected
          ? 'w-full h-full rounded-full bg-emerald-950/95 border-2 border-emerald-400 text-xs font-bold text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.45)]'
          : 'w-full h-full rounded-full bg-[#141923]/95 border border-slate-600/90 hover:border-emerald-400/70 text-[11px] font-semibold text-emerald-400 shadow-md';

        const icon = L.divIcon({
          className: 'leaflet-div-icon',
          html: `<div class="flex items-center justify-center whitespace-nowrap tabular-nums transition-transform ${pillClasses}">${pctLabel}</div>`,
          iconSize: [width, height],
          iconAnchor: [width / 2, height / 2],
        });

        const marker = L.marker([entry.lat, entry.lng], {
          icon,
          alt: `${entry.item.venue.name}, ${pctLabel} back`,
          title: `${entry.item.venue.name} (${pctLabel})`,
          zIndexOffset: isSelected ? 1000 : Math.round(entry.maxPercent),
        });

        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          setSelectedVenueId(entry.item.venue.id);
        });

        marker.addTo(layer);
      }
    }
  }, [clusteredItems, zoom, viewportBounds, selectedVenueId]);

  const handleSearchThisArea = () => {
    const map = mapRef.current;
    if (!map) return;
    setAreaBounds(leafletBoundsToMapBounds(map.getBounds()));
    setShowSearchArea(false);
  };

  const handleClearAreaFilter = () => {
    setAreaBounds(null);
    setShowSearchArea(false);
  };

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (userLocation) {
      programmaticMoveRef.current = true;
      map.setView([userLocation.lat, userLocation.lng], 14);
      return;
    }
    const bounds = computeBounds(displayedVenues.map((item) => item.venue));
    if (bounds && displayedVenues.length < totalCatalogCount) {
      programmaticMoveRef.current = true;
      map.fitBounds(
        [
          [bounds.south, bounds.west],
          [bounds.north, bounds.east],
        ],
        { padding: [48, 48], maxZoom: 15 }
      );
    } else {
      programmaticMoveRef.current = true;
      map.setView(NYC_CENTER, DEFAULT_ZOOM);
    }
  };

  const biltCard = userCards.find((c) => c.id === 'bilt' && c.enabled !== false);
  const showBiltRentDay = Boolean(biltCard) && isRentDay;

  return (
    <section
      aria-label="Interactive restaurant rewards map"
      className="relative w-full h-[calc(100dvh-14.5rem)] min-h-[460px] sm:min-h-[540px] rounded-xl border border-slate-800 bg-[#0b111c] overflow-hidden shadow-2xl"
    >
      <div
        ref={mapContainerRef}
        tabIndex={-1}
        className="dining-leaflet-map w-full h-full focus:outline-none"
      />

      {/* Tile Load Error Banner */}
      {tileError && (
        <div
          role="alert"
          className="absolute top-3 left-3 right-14 z-[450] flex items-center justify-between gap-2 rounded-lg bg-amber-950/95 border border-amber-700/70 px-3 py-2 text-xs text-amber-200 shadow-lg backdrop-blur-md"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="truncate">Map tiles failed to load. Pins remain interactive.</span>
          </span>
          <button
            type="button"
            onClick={onSwitchToList}
            className="shrink-0 px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Switch to List
          </button>
        </div>
      )}

      {/* Top-Center Floating Pill: Search this area / Clear area filter */}
      {(showSearchArea || areaBounds) && !tileError && (
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-[420] flex items-center gap-1.5">
          {showSearchArea && (
            <button
              type="button"
              onClick={handleSearchThisArea}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-8 rounded-full bg-[#111622]/95 hover:bg-[#161d2b] border border-slate-700 text-xs font-medium text-slate-100 shadow-lg backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Search this area</span>
            </button>
          )}
          {areaBounds && (
            <button
              type="button"
              onClick={handleClearAreaFilter}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-8 rounded-full bg-emerald-950/95 hover:bg-emerald-900/95 border border-emerald-500/50 text-xs font-medium text-emerald-200 shadow-lg backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 whitespace-nowrap tabular-nums"
            >
              <span>{displayedVenues.length} in area</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">Clear area filter</span>
            </button>
          )}
        </div>
      )}

      {/* Top-Right Stacked Zoom & Recenter Controls */}
      <div className="absolute top-3.5 right-3.5 z-[420] flex flex-col rounded-lg bg-[#111622]/95 border border-slate-700/90 shadow-lg backdrop-blur-md overflow-hidden">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => mapRef.current?.zoomIn()}
          className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 transition-colors border-b border-slate-700/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => mapRef.current?.zoomOut()}
          className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 transition-colors border-b border-slate-700/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Recenter map"
          onClick={handleRecenter}
          className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-emerald-400 hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
        >
          <Crosshair className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Floating Selected Venue Preview Card */}
      {selectedEntry && (() => {
        const { venue, distance, stack, isOpen } = selectedEntry;
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
        const freshness = venueFreshnessState(venue, CATALOG_AS_OF);
        const inKindVisible =
          Boolean(venue.inKind?.available) &&
          offerFreshnessState(venue.inKind, CATALOG_AS_OF) !== 'hidden';
        const seatedVisible =
          Boolean(venue.seated?.available) &&
          offerFreshnessState(venue.seated, CATALOG_AS_OF) !== 'hidden';
        const biltVisible =
          Boolean(venue.bilt?.available) &&
          offerFreshnessState(venue.bilt, CATALOG_AS_OF) !== 'hidden';
        const blackbirdVisible =
          Boolean(venue.blackbird?.available) &&
          offerFreshnessState(venue.blackbird, CATALOG_AS_OF) !== 'hidden';
        const resyVisible =
          Boolean(venue.resyRewards?.available) &&
          offerFreshnessState(venue.resyRewards, CATALOG_AS_OF) !== 'hidden';

        return (
          <article
            aria-label={`Selected spot: ${venue.name}`}
            className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-auto z-[430] sm:w-[360px] rounded-xl bg-[#111622]/95 backdrop-blur-md border border-slate-700/90 p-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <h2 className="font-display text-xl text-slate-100 leading-tight text-balance">
                  {venue.name}
                </h2>
                <span className="text-xs text-slate-400 font-mono">{venue.priceRange}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-semibold tracking-wide uppercase text-slate-200">
                  {venue.cuisine}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {venue.rating && (
                  <span className="text-xs font-mono font-semibold text-amber-400 tabular-nums">
                    ★ {venue.rating.toFixed(1)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedVenueId(null)}
                  aria-label="Close venue preview"
                  className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 flex-wrap">
              {venue.neighborhood && <span>{venue.neighborhood}</span>}
              {distance !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                    {formatDistance(distance)}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className={`inline-flex items-center gap-1 font-medium ${isOpen ? 'text-emerald-400' : 'text-slate-400'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-emerald-400' : 'bg-zinc-600'}`} aria-hidden="true" />
                {isOpen ? 'Open Now' : 'Closed'}
              </span>
            </div>

            {freshness !== 'hidden' && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {inKindVisible && venue.inKind && (
                  <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-[11px] font-medium text-slate-200">
                    inKind {venue.inKind.bonusPercentage}%
                  </span>
                )}
                {seatedVisible && venue.seated && (
                  <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-[11px] font-medium text-slate-200">
                    Seated {venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage}%
                  </span>
                )}
                {biltVisible && venue.bilt && (
                  <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-[11px] font-medium text-slate-200">
                    Bilt{' '}
                    {showBiltRentDay
                      ? `${venue.bilt.baseMultiplier + (biltCard?.rentDayMultiplier ?? 6)}x`
                      : biltCard
                        ? `${venue.bilt.baseMultiplier + (biltCard.diningMultiplier ?? 3)}x`
                        : `+${venue.bilt.baseMultiplier}x`}
                  </span>
                )}
                {blackbirdVisible && venue.blackbird && (
                  <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-[11px] font-medium text-slate-200">
                    Blackbird {venue.blackbird.flyEarn} $FLY
                  </span>
                )}
                {resyVisible && venue.resyRewards && (
                  <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-[11px] font-medium text-slate-200">
                    Resy +{venue.resyRewards.bonusMultiplier}x
                  </span>
                )}
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-slate-800 flex items-start gap-2">
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-mono font-semibold text-emerald-300 shrink-0 tabular-nums">
                {stack.effectiveValue}
              </span>
              <p className="text-[11px] leading-relaxed text-slate-200 line-clamp-2 text-pretty">
                {stack.directive}
              </p>
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onShowDetails(venue)}
                className="flex-1 py-1.5 px-3 min-h-8 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-semibold text-emerald-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                View Details
              </button>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-1.5 px-3 min-h-8 rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>Directions</span>
                <ExternalLink className="w-3 h-3 text-slate-400" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => onFlagVenue(venue)}
                aria-label={`Flag ${venue.name}`}
                title="Flag wrong data or improve"
                className="min-w-8 min-h-8 inline-flex items-center justify-center rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-300 hover:text-amber-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onHideVenue(venue.id)}
                aria-label={`Hide ${venue.name}`}
                title="Hide this place"
                className="min-w-8 min-h-8 inline-flex items-center justify-center rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>
        );
      })()}
    </section>
  );
};

export default VenueMapView;
