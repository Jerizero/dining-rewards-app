import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ChevronLeft, Clock, Crosshair, ExternalLink, EyeOff, Flag, Minus, Plus, Search, X,
} from 'lucide-react';
import type { CardProfile, FilteredVenueItem, Recommendation, ScoredVenueItem, Venue } from '../types';
import { calculateRankedStacks, formatDistance, getPlatformDisplayName } from '../utils/calculator';
import { evaluateVenueFreshness, venueFreshnessState } from '../utils/freshness';
import { CATALOG_AS_OF, CATALOG_CHANGED_AT } from '../data/venues';
import {
  clusterVenues, computeBounds, computeFitView, computeViewportBounds, computeVisibleTiles,
  filterItemsByBounds, formatPinPercent, isWithinBounds, latLngToWorldPx, worldPxToLatLng,
  type MapBounds, type MapCenter,
} from '../utils/mapCluster';
import { extractRewardAlerts } from '../utils/rewardAlerts';
import {
  buildVenueProgramBadges,
  formatVenueHoursLabel,
  resolveVenueHoursStatus,
} from '../utils/venueDisplay';
import { ProgramBadge } from './ProgramBadge';
import { RewardAlertPills } from './RewardAlerts';

export type MapVenueItem = FilteredVenueItem | ScoredVenueItem;

export interface ResolvedMapStack {
  stack: Recommendation;
  higherOverallStack?: Recommendation;
}

export interface VenueMapViewProps {
  venues: readonly MapVenueItem[];
  totalCatalogCount: number;
  hasActiveFilters?: boolean;
  userLocation: { lat: number; lng: number } | null;
  userCards: CardProfile[];
  isRentDay: boolean;
  filterKey: string;
  resolveStack?: (venue: Venue) => Recommendation | ResolvedMapStack;
  onAreaCountChange?: (count: number | null) => void;
  onHideVenue: (id: string) => void;
  onFlagVenue: (venue: Venue) => void;
  onShowDetails: (venue: Venue) => void;
  onSwitchToList: () => void;
  asOf?: string | Date;
  now?: Date;
}

const NYC_CENTER: MapCenter = { lat: 40.728, lng: -73.994 };
const DEFAULT_ZOOM = 12;
const MIN_ZOOM = 10;
const MAX_ZOOM = 18;
const DEFAULT_VIEWPORT = { width: 800, height: 540 };
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400';
const ZOOM_BTN_CLS =
  'w-8 h-8 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400';

function fitVenuesView(
  items: readonly MapVenueItem[],
  width: number,
  height: number,
  maxZoom = 15
): { center: MapCenter; zoom: number } | null {
  const bounds = computeBounds(items.map((item) => item.venue));
  if (!bounds) return null;
  return computeFitView(bounds, width, height, { padding: 48, minZoom: MIN_ZOOM, maxZoom });
}

const VenueMapView: React.FC<VenueMapViewProps> = ({
  venues, totalCatalogCount, hasActiveFilters, userLocation, userCards, isRentDay, filterKey,
  resolveStack, onAreaCountChange, onHideVenue, onFlagVenue, onShowDetails, onSwitchToList,
  asOf = CATALOG_AS_OF, now,
}) => {
  const filtersActive = hasActiveFilters ?? (venues.length > 0 && venues.length < totalCatalogCount);
  const canvasRef = useRef<HTMLDivElement>(null);
  const prevUserLocKeyRef = useRef<string | null>(
    userLocation ? `${userLocation.lat.toFixed(5)},${userLocation.lng.toFixed(5)}` : null
  );
  const prevFilterKeyRef = useRef<string>(filterKey);
  const needsInitialFitRef = useRef<boolean>(filtersActive && venues.length > 0);
  const userMovedRef = useRef<boolean>(false);
  const venuesRef = useRef(venues);
  venuesRef.current = venues;
  const tileErrorsRef = useRef(0);
  const tileLoadedRef = useRef(false);
  const lastWheelZoomAtRef = useRef(0);
  const dragRef = useRef<{
    pointerId: number; startX: number; startY: number;
    startCenterPx: { x: number; y: number }; zoom: number; moved: boolean;
  } | null>(null);

  const [size, setSize] = useState(DEFAULT_VIEWPORT);
  const [view, setView] = useState<{ center: MapCenter; zoom: number }>(() => {
    if (filtersActive && venues.length > 0) {
      const fitted = fitVenuesView(venues, DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height);
      if (fitted) return fitted;
    }
    if (userLocation) return { center: { lat: userLocation.lat, lng: userLocation.lng }, zoom: 14 };
    return { center: NYC_CENTER, zoom: DEFAULT_ZOOM };
  });
  const [areaBounds, setAreaBounds] = useState<MapBounds | null>(null);
  const [showSearchArea, setShowSearchArea] = useState(false);
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [clusterVenueIds, setClusterVenueIds] = useState<string[] | null>(null);
  const [tileError, setTileError] = useState(false);

  const viewRef = useRef(view);
  viewRef.current = view;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const markUserMoved = useCallback(() => {
    userMovedRef.current = true;
    needsInitialFitRef.current = false;
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
        if (needsInitialFitRef.current && !userMovedRef.current) {
          needsInitialFitRef.current = false;
          const fitted = fitVenuesView(venuesRef.current, w, h);
          if (fitted) {
            setView((prev) =>
              prev.zoom === fitted.zoom &&
              Math.abs(prev.center.lat - fitted.center.lat) < 1e-7 &&
              Math.abs(prev.center.lng - fitted.center.lng) < 1e-7
                ? prev
                : fitted
            );
          }
        }
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const displayedVenues = useMemo(() => filterItemsByBounds(venues, areaBounds), [venues, areaBounds]);
  const selectedEntry = useMemo(
    () => venues.find((entry) => entry.venue.id === selectedVenueId) ?? null,
    [venues, selectedVenueId]
  );
  const selectedResolved = useMemo<ResolvedMapStack | null>(() => {
    if (!selectedEntry) return null;
    if ('stack' in selectedEntry) {
      return {
        stack: selectedEntry.stack,
        higherOverallStack: selectedEntry.higherOverallStack,
      };
    }
    if (resolveStack) {
      const resolved = resolveStack(selectedEntry.venue);
      return 'stack' in resolved ? resolved : { stack: resolved };
    }
    return {
      stack: calculateRankedStacks(selectedEntry.venue, userCards, isRentDay, { asOf, now })[0],
    };
  }, [selectedEntry, resolveStack, userCards, isRentDay, asOf, now]);
  const clusterEntries = useMemo(() => {
    if (!clusterVenueIds || clusterVenueIds.length === 0) return [];
    const idSet = new Set(clusterVenueIds);
    return displayedVenues.filter((entry) => idSet.has(entry.venue.id));
  }, [displayedVenues, clusterVenueIds]);

  useEffect(() => {
    if (selectedVenueId && !selectedEntry) setSelectedVenueId(null);
  }, [selectedVenueId, selectedEntry]);

  useEffect(() => {
    if (clusterVenueIds && clusterEntries.length === 0) setClusterVenueIds(null);
  }, [clusterVenueIds, clusterEntries.length]);

  useEffect(() => {
    onAreaCountChange?.(areaBounds ? displayedVenues.length : null);
  }, [areaBounds, displayedVenues.length, onAreaCountChange]);

  useEffect(() => {
    return () => {
      onAreaCountChange?.(null);
    };
  }, [onAreaCountChange]);

  // Escape dismisses selected pin preview card or co-located list when no modal dialog is open
  useEffect(() => {
    if (!selectedVenueId && !clusterVenueIds) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        if (selectedVenueId) {
          setSelectedVenueId(null);
          if (!clusterVenueIds) canvasRef.current?.focus();
        } else if (clusterVenueIds) {
          setClusterVenueIds(null);
          canvasRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedVenueId, clusterVenueIds]);

  // Auto-fit bounds when active filters change
  useEffect(() => {
    if (prevFilterKeyRef.current === filterKey) return;
    prevFilterKeyRef.current = filterKey;
    needsInitialFitRef.current = false;
    setAreaBounds(null);
    setShowSearchArea(false);
    setClusterVenueIds(null);
    if (filtersActive && venues.length > 0) {
      const fitted = fitVenuesView(venues, sizeRef.current.width, sizeRef.current.height);
      if (fitted) setView(fitted);
    }
  }, [filterKey, venues, filtersActive]);

  // Center on userLocation when newly granted (never invent fallback GPS)
  useEffect(() => {
    if (!userLocation) {
      prevUserLocKeyRef.current = null;
      return;
    }
    const locKey = `${userLocation.lat.toFixed(5)},${userLocation.lng.toFixed(5)}`;
    if (prevUserLocKeyRef.current !== locKey) {
      prevUserLocKeyRef.current = locKey;
      needsInitialFitRef.current = false;
      setView((prev) => ({
        center: { lat: userLocation.lat, lng: userLocation.lng },
        zoom: Math.max(prev.zoom, 14),
      }));
    }
  }, [userLocation]);

  const zoomAtPoint = useCallback((delta: number, clientX?: number, clientY?: number) => {
    markUserMoved();
    const el = canvasRef.current;
    setView((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom + delta));
      if (nextZoom === prev.zoom) return prev;
      if (el && clientX !== undefined && clientY !== undefined) {
        const rect = el.getBoundingClientRect();
        const offsetX = clientX - rect.left - rect.width / 2;
        const offsetY = clientY - rect.top - rect.height / 2;
        const prevCenterPx = latLngToWorldPx(prev.center.lat, prev.center.lng, prev.zoom);
        const focusGeo = worldPxToLatLng(prevCenterPx.x + offsetX, prevCenterPx.y + offsetY, prev.zoom);
        const nextFocusPx = latLngToWorldPx(focusGeo.lat, focusGeo.lng, nextZoom);
        return {
          center: worldPxToLatLng(nextFocusPx.x - offsetX, nextFocusPx.y - offsetY, nextZoom),
          zoom: nextZoom,
        };
      }
      return { center: prev.center, zoom: nextZoom };
    });
    setShowSearchArea(true);
  }, [markUserMoved]);

  // Non-passive wheel zoom so scrolling the map does not scroll the page
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelZoomAtRef.current < 120 || Math.abs(e.deltaY) < 4) return;
      lastWheelZoomAtRef.current = now;
      zoomAtPoint(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [zoomAtPoint]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button, a, article, [data-map-overlay]')) return;
    const current = viewRef.current;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCenterPx: latLngToWorldPx(current.center.lat, current.center.lng, current.zoom),
      zoom: current.zoom,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.buttons === 0) {
      dragRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch { /* ignore */ }
      return;
    }
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      markUserMoved();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (drag.moved) {
      const nextCenter = worldPxToLatLng(drag.startCenterPx.x - dx, drag.startCenterPx.y - dy, drag.zoom);
      setView((prev) => ({ ...prev, center: nextCenter }));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      setShowSearchArea(true);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }
    } else {
      setSelectedVenueId(null);
      setClusterVenueIds(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest('button, a, article, [data-map-overlay]')) return;
    zoomAtPoint(1, e.clientX, e.clientY);
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== canvasRef.current) return;
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomAtPoint(1);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomAtPoint(-1);
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      markUserMoved();
      const dx = e.key === 'ArrowLeft' ? -80 : e.key === 'ArrowRight' ? 80 : 0;
      const dy = e.key === 'ArrowUp' ? -80 : e.key === 'ArrowDown' ? 80 : 0;
      setView((prev) => {
        const px = latLngToWorldPx(prev.center.lat, prev.center.lng, prev.zoom);
        return { ...prev, center: worldPxToLatLng(px.x + dx, px.y + dy, prev.zoom) };
      });
      setShowSearchArea(true);
    }
  };

  const handleSearchThisArea = () => {
    setAreaBounds(computeViewportBounds(view.center, view.zoom, size.width, size.height));
    setShowSearchArea(false);
  };

  const handleRecenter = () => {
    markUserMoved();
    if (userLocation) {
      setView({ center: { lat: userLocation.lat, lng: userLocation.lng }, zoom: 14 });
    } else if (filtersActive && venues.length > 0) {
      setView(fitVenuesView(venues, size.width, size.height) ?? { center: NYC_CENTER, zoom: DEFAULT_ZOOM });
    } else {
      setView({ center: NYC_CENTER, zoom: DEFAULT_ZOOM });
    }
    setAreaBounds(null);
    setShowSearchArea(false);
  };

  const tiles = useMemo(
    () => computeVisibleTiles(view.center, view.zoom, size.width, size.height),
    [view.center, view.zoom, size.width, size.height]
  );
  const viewportBounds = useMemo(
    () => computeViewportBounds(view.center, view.zoom, size.width, size.height, 0.2),
    [view.center, view.zoom, size.width, size.height]
  );
  const clusteredItems = useMemo(
    () => clusterVenues(displayedVenues, view.zoom, { selectedVenueId }),
    [displayedVenues, view.zoom, selectedVenueId]
  );
  const visibleMarkers = useMemo(
    () => clusteredItems.filter((e) => e.id === selectedVenueId || isWithinBounds(e.lat, e.lng, viewportBounds)),
    [clusteredItems, selectedVenueId, viewportBounds]
  );

  const centerPx = useMemo(
    () => latLngToWorldPx(view.center.lat, view.center.lng, view.zoom),
    [view.center, view.zoom]
  );
  const originX = centerPx.x - size.width / 2;
  const originY = centerPx.y - size.height / 2;

  const userLocationPos = useMemo(() => {
    if (!userLocation) return null;
    const px = latLngToWorldPx(userLocation.lat, userLocation.lng, view.zoom);
    return { left: px.x - originX, top: px.y - originY };
  }, [userLocation, view.zoom, originX, originY]);

  return (
    <section
      aria-label="Interactive restaurant rewards map"
      className="relative isolate z-0 w-full h-[calc(100dvh-14.5rem)] min-h-[460px] sm:min-h-[540px] rounded-xl border border-slate-800 bg-[#0b111c] overflow-hidden shadow-2xl"
    >
      <div
        ref={canvasRef}
        tabIndex={0}
        role="region"
        aria-label="NYC dining map canvas. Drag to pan, scroll or press plus and minus to zoom."
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleCanvasKeyDown}
        className="relative w-full h-full touch-none select-none cursor-grab active:cursor-grabbing overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
      >
        {/* Dark-styled OpenStreetMap Tile Layer */}
        <div className="dining-map-tiles absolute inset-0 z-0 pointer-events-none select-none">
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={`https://tile.openstreetmap.org/${tile.z}/${tile.x}/${tile.y}.png`}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              width={256}
              height={256}
              onLoad={() => {
                tileLoadedRef.current = true;
                setTileError(false);
              }}
              onError={() => {
                tileErrorsRef.current += 1;
                if (!tileLoadedRef.current && tileErrorsRef.current >= 3) setTileError(true);
              }}
              style={{
                position: 'absolute', left: `${tile.left}px`, top: `${tile.top}px`,
                width: '256px', height: '256px', maxWidth: 'none',
              }}
            />
          ))}
        </div>

        {/* Markers & Clusters Layer */}
        <div className="absolute inset-0 z-10 pointer-events-none">
          {visibleMarkers.map((entry) => {
            const px = latLngToWorldPx(entry.lat, entry.lng, view.zoom);
            const left = px.x - originX;
            const top = px.y - originY;

            if (entry.type === 'cluster') {
              const diameter = entry.count >= 100 ? 40 : entry.count >= 20 ? 36 : 32;
              const isSamePoint =
                Math.abs(entry.bounds.north - entry.bounds.south) < 1e-6 &&
                Math.abs(entry.bounds.east - entry.bounds.west) < 1e-6;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-label={`Cluster of ${entry.count} spots`}
                  title={isSamePoint ? `${entry.count} spots at this location — click to choose` : `${entry.count} spots — click to zoom in`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    markUserMoved();
                    if (isSamePoint) {
                      setView((prev) => ({ center: { lat: entry.lat, lng: entry.lng }, zoom: Math.max(prev.zoom, 16) }));
                      setSelectedVenueId(null);
                      setClusterVenueIds(entry.items.map((it) => it.venue.id));
                    } else {
                      setClusterVenueIds(null);
                      const nextZoom = Math.min(view.zoom + 2, 16);
                      setView(computeFitView(entry.bounds, size.width, size.height, { padding: 56, minZoom: MIN_ZOOM, maxZoom: nextZoom }));
                    }
                  }}
                  style={{ left: `${left}px`, top: `${top}px`, width: `${diameter}px`, height: `${diameter}px` }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full bg-[#161d2b]/95 border border-slate-500 hover:border-emerald-400 text-xs font-bold text-slate-100 shadow-lg tabular-nums transition-colors cursor-pointer ${FOCUS_RING}`}
                >
                  {entry.count}
                </button>
              );
            }

            const isSelected = entry.item.venue.id === selectedVenueId;
            const pinStack = 'stack' in entry.item
              ? entry.item.stack
              : {
                  rawPercentValue: entry.item.score,
                  freshness: venueFreshnessState(entry.item.venue, asOf, now),
                };
            const isHiddenFreshness = pinStack.freshness === 'hidden';
            const pctLabel = formatPinPercent(pinStack, 'pin');
            const pinAriaLabel = isHiddenFreshness
              ? `${entry.item.venue.name}, Re-verify reward terms`
              : `${entry.item.venue.name}, ${pctLabel} back`;
            const pinTitle = isHiddenFreshness
              ? `${entry.item.venue.name} (Re-verify)`
              : `${entry.item.venue.name} (${pctLabel})`;
            return (
              <button
                key={entry.id}
                type="button"
                aria-label={pinAriaLabel}
                aria-pressed={isSelected}
                title={pinTitle}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setClusterVenueIds(null);
                  setSelectedVenueId(entry.item.venue.id);
                }}
                style={{
                  left: `${left}px`, top: `${top}px`,
                  zIndex: isSelected ? 30 : Math.min(25, Math.max(1, Math.round(entry.maxPercent / 4))),
                }}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center whitespace-nowrap tabular-nums rounded-full transition-transform cursor-pointer ${FOCUS_RING} ${
                  isSelected
                    ? isHiddenFreshness
                      ? 'w-[52px] h-[28px] bg-amber-950/95 border-2 border-amber-400 text-xs font-bold text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.45)]'
                      : 'w-[52px] h-[28px] bg-emerald-950/95 border-2 border-emerald-400 text-xs font-bold text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.45)]'
                    : isHiddenFreshness
                      ? 'w-[44px] h-[24px] bg-[#141923]/95 border border-amber-500/60 hover:border-amber-400 text-[11px] font-semibold text-amber-300 shadow-md'
                      : 'w-[44px] h-[24px] bg-[#141923]/95 border border-slate-600/90 hover:border-emerald-400/70 text-[11px] font-semibold text-emerald-400 shadow-md'
                }`}
              >
                {pctLabel}
              </button>
            );
          })}

          {userLocationPos && (
            <div
              aria-label="Your location"
              style={{ left: `${userLocationPos.left}px`, top: `${userLocationPos.top}px` }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-[28] flex items-center justify-center w-7 h-7"
            >
              <span className="map-user-halo absolute w-7 h-7 rounded-full bg-sky-400/40" />
              <span className="relative w-3 h-3 rounded-full bg-sky-400 border-2 border-white shadow-md" />
            </div>
          )}
        </div>

        <div className="absolute bottom-1.5 right-2 z-10 rounded bg-[#0b0e14]/80 px-1.5 py-0.5 text-[10px] text-slate-400">
          &copy;{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            className="text-slate-300 hover:underline"
          >
            OpenStreetMap contributors
          </a>
        </div>
      </div>

      {/* Tile Load Error Banner */}
      {tileError && (
        <div
          role="alert"
          className="absolute top-3 left-3 right-14 z-30 flex items-center justify-between gap-2 rounded-lg bg-amber-950/95 border border-amber-700/70 px-3 py-2 text-xs text-amber-200 shadow-lg backdrop-blur-md"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="truncate">Map tiles failed to load. Pins remain interactive.</span>
          </span>
          <button
            type="button"
            onClick={onSwitchToList}
            className={`shrink-0 px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-semibold transition-colors ${FOCUS_RING}`}
          >
            Switch to List
          </button>
        </div>
      )}

      {/* Top-Center Floating Pill: Search this area / Clear area filter */}
      {(showSearchArea || areaBounds) && !tileError && (
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
          {showSearchArea && (
            <button
              type="button"
              onClick={handleSearchThisArea}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-8 rounded-full bg-[#111622]/95 hover:bg-[#161d2b] border border-slate-700 text-xs font-medium text-slate-100 shadow-lg backdrop-blur-md transition-colors whitespace-nowrap ${FOCUS_RING}`}
            >
              <Search className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Search this area</span>
            </button>
          )}
          {areaBounds && (
            <button
              type="button"
              onClick={() => { setAreaBounds(null); setShowSearchArea(false); }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-8 rounded-full bg-emerald-950/95 hover:bg-emerald-900/95 border border-emerald-500/50 text-xs font-medium text-emerald-200 shadow-lg backdrop-blur-md transition-colors whitespace-nowrap tabular-nums ${FOCUS_RING}`}
            >
              <span>{displayedVenues.length} in area</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">Clear area filter</span>
            </button>
          )}
        </div>
      )}

      {/* Top-Right Stacked Zoom & Recenter Controls */}
      <div className="absolute top-3.5 right-3.5 z-20 flex flex-col rounded-lg bg-[#111622]/95 border border-slate-700/90 shadow-lg backdrop-blur-md overflow-hidden">
        <button type="button" aria-label="Zoom in" onClick={() => zoomAtPoint(1)} disabled={view.zoom >= MAX_ZOOM} className={`${ZOOM_BTN_CLS} border-b border-slate-700/80`}>
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomAtPoint(-1)} disabled={view.zoom <= MIN_ZOOM} className={`${ZOOM_BTN_CLS} border-b border-slate-700/80`}>
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" aria-label="Recenter map" onClick={handleRecenter} className={`${ZOOM_BTN_CLS} hover:text-emerald-400`}>
          <Crosshair className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Floating Co-located Venues Picker Card */}
      {!selectedEntry && clusterEntries.length > 0 && (
        <div
          data-map-overlay="cluster-list"
          role="region"
          aria-label={`${clusterEntries.length} spots at this location`}
          className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-auto z-30 sm:w-[360px] rounded-xl bg-[#111622]/95 backdrop-blur-md border border-slate-700/90 p-3.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-200 tabular-nums">
              {clusterEntries.length} spots at this location
            </h2>
            <button
              type="button"
              onClick={() => setClusterVenueIds(null)}
              aria-label="Close location list"
              className={`min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <ul className="mt-1.5 max-h-[220px] overflow-y-auto divide-y divide-slate-800/80">
            {clusterEntries.map((entry) => {
              const hoursStatus = resolveVenueHoursStatus(entry.venue, entry.isOpen, now);
              const rowStack = 'stack' in entry
                ? entry.stack
                : {
                    rawPercentValue: entry.score,
                    freshness: venueFreshnessState(entry.venue, asOf, now),
                  };
              const isHiddenFreshness = rowStack.freshness === 'hidden';
              return (
                <li key={entry.venue.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedVenueId(entry.venue.id)}
                    className={`w-full py-2 px-1.5 flex items-center justify-between gap-2 text-left rounded-md hover:bg-slate-800/70 transition-colors ${FOCUS_RING}`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-100 truncate">{entry.venue.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {entry.venue.cuisine} · {entry.venue.priceRange} · {formatVenueHoursLabel(hoursStatus)}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full border text-[11px] font-mono font-semibold tabular-nums ${
                        isHiddenFreshness
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      {formatPinPercent(rowStack, 'row')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Floating Selected Venue Preview Card */}
      {selectedEntry && selectedResolved && (() => {
        const { venue, distance, isOpen } = selectedEntry;
        const { stack, higherOverallStack } = selectedResolved;
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.name} ${venue.address}`)}`;
        const freshnessEval = evaluateVenueFreshness(
          venue,
          asOf,
          now,
          asOf === CATALOG_AS_OF ? CATALOG_CHANGED_AT : undefined
        );
        const effectiveFreshness = stack.freshness === 'hidden' ? 'hidden' : freshnessEval.freshness;
        const badges = effectiveFreshness === 'hidden'
          ? []
          : buildVenueProgramBadges({
              venue,
              userCards,
              stack,
              isRentDay,
              freshnessEval,
              asOf,
              now,
            });
        const alerts = effectiveFreshness === 'hidden' ? null : extractRewardAlerts(stack);
        const hoursStatus = resolveVenueHoursStatus(venue, isOpen, now);

        return (
          <article
            data-map-overlay="venue-preview"
            aria-label={`Selected spot: ${venue.name}`}
            className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-auto z-30 sm:w-[360px] max-h-[calc(100%-1.5rem)] sm:max-h-[calc(100%-2rem)] overflow-y-auto rounded-xl bg-[#111622]/95 backdrop-blur-md border border-slate-700/90 p-4 shadow-2xl"
          >
            {clusterEntries.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedVenueId(null)}
                className={`mb-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 rounded ${FOCUS_RING}`}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to {clusterEntries.length} spots here</span>
              </button>
            )}
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <h2 className="font-display text-xl text-slate-100 leading-tight text-balance">{venue.name}</h2>
                <span className="text-xs text-slate-400 font-mono">{venue.priceRange}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-semibold tracking-wide uppercase text-slate-200">
                  {venue.cuisine}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {venue.rating && <span className="text-xs font-mono font-semibold text-amber-400 tabular-nums">★ {venue.rating.toFixed(1)}</span>}
                <button
                  type="button"
                  onClick={() => { setSelectedVenueId(null); setClusterVenueIds(null); }}
                  aria-label="Close venue preview"
                  className={`min-w-6 min-h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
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
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums">{formatDistance(distance)}</span>
                </>
              )}
              {(venue.neighborhood || distance !== undefined) && <span aria-hidden="true">·</span>}
              {hoursStatus === 'unverified' ? (
                <span className="inline-flex items-center gap-1 font-medium text-slate-400">
                  <Clock className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                  Hours unverified
                </span>
              ) : (
                <span className={`inline-flex items-center gap-1 font-medium ${hoursStatus === 'open' ? 'text-emerald-400' : 'text-slate-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hoursStatus === 'open' ? 'bg-emerald-400' : 'bg-zinc-600'}`} aria-hidden="true" />
                  {formatVenueHoursLabel(hoursStatus)}
                </span>
              )}
            </div>

            {effectiveFreshness !== 'hidden' && badges.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {badges.map((badge, index) => (
                  <ProgramBadge
                    key={`${badge.program}-${index}`}
                    program={badge.program}
                    label={badge.label}
                    tone={badge.tone}
                    title={badge.title}
                  />
                ))}
              </div>
            )}

            {effectiveFreshness === 'hidden' ? (
              <div className="mt-3 pt-2.5 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] font-mono font-semibold text-amber-300 shrink-0">
                    Re-verify
                  </span>
                  <span className="text-xs font-medium text-slate-300 italic">
                    Reward terms withheld — re-verify before paying
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400 italic text-pretty">
                  {freshnessEval.termsLine}
                </p>
              </div>
            ) : (
              <>
                <div className="mt-3 pt-2.5 border-t border-slate-800 space-y-2">
                  <div className="flex items-start gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold shrink-0 tabular-nums ${
                        effectiveFreshness === 'muted'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      {stack.effectiveValue}
                    </span>
                    <p className="text-[11px] leading-relaxed text-slate-200 line-clamp-2 text-pretty">{stack.directive}</p>
                  </div>
                  {alerts && alerts.pills.length > 0 && (
                    <RewardAlertPills pills={alerts.pills} />
                  )}
                </div>

                {higherOverallStack && (
                  <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                    <span className={effectiveFreshness === 'muted' ? 'text-amber-300/80' : 'text-slate-400'}>
                      Higher offer:{' '}
                      <strong className={effectiveFreshness === 'muted' ? 'text-amber-200 font-semibold' : 'text-emerald-300 font-semibold'}>
                        {getPlatformDisplayName(higherOverallStack.primaryPlatform)} ({higherOverallStack.effectiveValue})
                      </strong>
                    </span>
                  </div>
                )}
              </>
            )}

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onShowDetails(venue)}
                className={`flex-1 py-1.5 px-3 min-h-8 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-semibold text-emerald-300 transition-colors ${FOCUS_RING}`}
              >
                View Details
              </button>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex-1 py-1.5 px-3 min-h-8 rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1 transition-colors ${FOCUS_RING}`}
              >
                <span>Directions</span>
                <ExternalLink className="w-3 h-3 text-slate-400" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => onFlagVenue(venue)}
                aria-label={`Flag ${venue.name}`}
                title="Flag wrong data or improve"
                className={`min-w-8 min-h-8 inline-flex items-center justify-center rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-300 hover:text-amber-300 transition-colors ${FOCUS_RING}`}
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onHideVenue(venue.id)}
                aria-label={`Hide ${venue.name}`}
                title="Hide this place"
                className={`min-w-8 min-h-8 inline-flex items-center justify-center rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-300 hover:text-white transition-colors ${FOCUS_RING}`}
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
