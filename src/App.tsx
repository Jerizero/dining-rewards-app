import React, { useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { VenueCard } from './components/VenueCard';
import { VenueDetailModal } from './components/VenueDetailModal';
import { HiddenPlacesModal } from './components/HiddenPlacesModal';
import { WalletModal } from './components/WalletModal';
import { ImproveModal } from './components/ImproveModal';
import { UndoToast } from './components/UndoToast';
import { useStickyChromeOffset } from './hooks/useStickyChromeOffset';
import { VENUES } from './data/venues';
import { CuisineType, Neighborhood, SortMode, CardProfile, Venue, Recommendation } from './types';
import { isOpenNow, isNycRentDay, calculateDistance, calculateRankedStacks, selectScopedStack, getPlatformDisplayName } from './utils/calculator';
import { FEEDBACK_APP_ID } from './utils/feedback';
import {
  buildLocationAnchors,
  LocationAnchor,
  locationOutcome,
  requestLocation,
  resolveEffectiveSortMode,
  resolveManualAnchor,
  toGpsAnchor,
} from './utils/location';
import { buildNeighborhoodOptions, normalizeNeighborhood, resolveSavedNeighborhood } from './utils/neighborhoods';
import { buildVenueSearchText, matchesSearchTokens, tokenizeSearchQuery } from './utils/search';
import {
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  resetHiddenVenues,
  getSavedNeighborhood,
  saveNeighborhood,
  getSavedCards,
  saveCards,
  getSavedManualLocation,
  saveManualLocation,
  MANUAL_LOCATION_KEY,
} from './utils/storage';
import { Utensils, RotateCcw, X } from 'lucide-react';

const NEIGHBORHOOD_OPTIONS = buildNeighborhoodOptions(VENUES);
const LOCATION_CATALOG = buildLocationAnchors(VENUES);

const VENUE_SEARCH_TEXT = new Map<string, string>(
  VENUES.map((v) => [v.id, buildVenueSearchText(v)])
);

export const App: React.FC = () => {
  // State
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedCuisine, setSelectedCuisine] = useState<CuisineType>('All');
  // JER-788 piece 5: restore the neighborhood filter from the last visit, but only
  // when it resolves to an option actually rendered in the neighborhood dropdown.
  const [selectedNeighborhood, setSelectedNeighborhoodState] = useState<Neighborhood>(() =>
    resolveSavedNeighborhood(getSavedNeighborhood(), NEIGHBORHOOD_OPTIONS)
  );
  const setSelectedNeighborhood = (n: Neighborhood) => {
    setSelectedNeighborhoodState(n);
    saveNeighborhood(n);
  };
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [platformFilter, setPlatformFilter] = useState('all');
  const [userLocation, setUserLocation] = useState<LocationAnchor | null>(() =>
    resolveManualAnchor(getSavedManualLocation(), LOCATION_CATALOG)
  );
  const [sortMode, setSortMode] = useState<SortMode>(() => (userLocation ? 'closest' : 'top-reward'));
  
  // Rent Day calculation (1st of current month in America/New_York)
  const isActualRentDay = isNycRentDay();
  const [isRentDay, setIsRentDay] = useState(isActualRentDay);

  // Hidden places & Toast
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<Array<{ id: string; name: string; actionId: number }>>([]);
  const undoActionIdRef = useRef(0);
  const [feedStatus, setFeedStatus] = useState<{ text: string; seq: number }>({
    text: '',
    seq: 0,
  });
  const announceFeedStatus = useCallback((text: string) => {
    setFeedStatus((prev) => ({ text, seq: prev.seq + 1 }));
  }, []);
  const [pendingFeedFocus, setPendingFeedFocus] = useState<
    | { type: 'index'; index: number }
    | { type: 'venue'; id: string }
    | null
  >(null);

  const mainRef = useRef<HTMLElement>(null);
  const resetFiltersButtonRef = useRef<HTMLButtonElement>(null);
  const improveButtonRef = useRef<HTMLButtonElement>(null);
  const visibleVenueIdsRef = useRef<string[]>([]);

  // Wallet Customizer Modal
  const [cards, setCards] = useState<CardProfile[]>(() => getSavedCards());
  const [isWalletOpen, setIsWalletOpen] = useState(false);

  // Geolocation & manual starting point
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const locationTriggerRef = useRef<HTMLButtonElement>(null);
  const isMountedRef = useRef(true);
  const locationInFlightRef = useRef(false);
  const locationRequestIdRef = useRef(0);
  const locationClearedRef = useRef(false);
  const effectiveSortMode = resolveEffectiveSortMode(sortMode, userLocation);
  const [detailVenue, setDetailVenue] = useState<Venue | null>(null);
  const [feedbackTarget, setFeedbackTarget] = useState<
    | { surface: 'header' }
    | { surface: 'venue-card'; venue: Venue }
    | null
  >(null);

  // Pagination / Virtual lazy slice for 1,300+ venues
  const [visibleCount, setVisibleCount] = useState(40);
  const [now, setNow] = useState(() => new Date());

  // Keep open/closed status fresh every minute and when returning to the tab
  useEffect(() => {
    const refreshNow = () => setNow(new Date());
    const intervalId = window.setInterval(refreshNow, 60_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Reset pagination on filter change
  useEffect(() => {
    setVisibleCount(40);
  }, [
    searchQuery,
    selectedCuisine,
    selectedNeighborhood,
    openNowOnly,
    platformFilter,
    effectiveSortMode,
    isRentDay,
  ]);

  // Track mount status to avoid state updates after unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load hidden IDs on mount & sync manual location across browser tabs
  useEffect(() => {
    setHiddenIds(getHiddenVenueIds());
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== MANUAL_LOCATION_KEY) return;
      const next = resolveManualAnchor(getSavedManualLocation(), LOCATION_CATALOG);
      setUserLocation((prev) => {
        if (next) return next;
        return prev?.kind === 'manual' ? null : prev;
      });
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Save cards to storage
  const handleToggleCard = (cardId: string) => {
    setCards((prev) => {
      const updated = prev.map((c) =>
        c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
      );
      saveCards(updated);
      return updated;
    });
  };

  // Handle GPS location (JER-788): a denied or failed lookup keeps the full list and the
  // current sort and says so inline. Never invent a position.
  const handleLocateMe = async () => {
    if (locationInFlightRef.current) return;
    locationInFlightRef.current = true;
    locationClearedRef.current = false;
    const requestId = ++locationRequestIdRef.current;
    setLocationLoading(true);
    setIsLocationPickerOpen(false);
    try {
      const outcome = locationOutcome(await requestLocation(navigator.geolocation));
      if (!isMountedRef.current) {
        return;
      }
      const isCurrent = requestId === locationRequestIdRef.current;
      if (outcome.userLocation) {
        const gpsAnchor = toGpsAnchor(outcome.userLocation);
        if (isCurrent) {
          setUserLocation(gpsAnchor);
          setSortMode('closest');
          setLocationNotice(null);
          saveManualLocation(null);
        } else {
          setUserLocation((prev) => (prev === null && !locationClearedRef.current ? gpsAnchor : prev));
        }
      } else if (isCurrent) {
        setLocationNotice(outcome.notice);
      }
    } finally {
      locationInFlightRef.current = false;
      if (isMountedRef.current) {
        setLocationLoading(false);
      }
    }
  };

  const handleSelectManualAnchor = useCallback((anchor: LocationAnchor) => {
    locationRequestIdRef.current += 1;
    locationClearedRef.current = false;
    setUserLocation(anchor);
    setSortMode('closest');
    setLocationNotice(null);
    setIsLocationPickerOpen(false);
    if (anchor.kind === 'manual') {
      saveManualLocation({ anchorType: anchor.anchorType, value: anchor.label });
    }
  }, []);

  const handleClearLocation = useCallback(() => {
    locationRequestIdRef.current += 1;
    locationClearedRef.current = true;
    setUserLocation(null);
    setSortMode('top-reward');
    setLocationNotice(null);
    setIsLocationPickerOpen(false);
    saveManualLocation(null);
  }, []);

  const handleSortModeChange = (nextMode: SortMode) => {
    if (nextMode === 'closest' && userLocation === null) {
      void handleLocateMe();
      return;
    }
    setSortMode(nextMode);
  };

  const handleResetFilters = () => {
    locationRequestIdRef.current += 1;
    setSearchQuery('');
    setSelectedCuisine('All');
    setSelectedNeighborhood('All');
    setOpenNowOnly(false);
    setPlatformFilter('all');
    setSortMode('top-reward');
    setLocationNotice(null);
  };

  // Hide action with Undo toast
  const handleHideVenue = useCallback((id: string) => {
    const hiddenIndex = visibleVenueIdsRef.current.indexOf(id);
    const venue = VENUES.find((v) => v.id === id);
    setHiddenIds((prev) => hideVenue(id, prev));
    if (hiddenIndex !== -1) {
      setPendingFeedFocus({ type: 'index', index: hiddenIndex });
    }
    if (venue) {
      undoActionIdRef.current += 1;
      const actionId = undoActionIdRef.current;
      setUndoStack((prev) => [
        ...prev.filter((entry) => entry.id !== id),
        { id, name: venue.name, actionId },
      ]);
      announceFeedStatus(`Hidden "${venue.name}"`);
    }
  }, [announceFeedStatus]);

  const handleFlagVenue = useCallback((venue: Venue) => {
    setFeedbackTarget({ surface: 'venue-card', venue });
  }, []);

  const handleShowDetails = useCallback((venue: Venue) => {
    setDetailVenue(venue);
  }, []);

  // Undo hide action (LIFO)
  const handleUndoHide = () => {
    const top = undoStack[undoStack.length - 1];
    if (!top) return;
    setHiddenIds((prev) => unhideVenue(top.id, prev));
    setUndoStack((prev) => prev.filter((entry) => entry.actionId !== top.actionId));
    announceFeedStatus(`Restored "${top.name}"`);
    setPendingFeedFocus({ type: 'venue', id: top.id });
  };

  const handleDismissUndo = useCallback(() => {
    setUndoStack([]);
    setFeedStatus((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));
  }, []);

  // Unhide action
  const handleUnhideVenue = (id: string) => {
    setHiddenIds((prev) => unhideVenue(id, prev));
    setUndoStack((prev) => prev.filter((entry) => entry.id !== id));
  };

  // Restore all hidden action
  const handleRestoreAll = () => {
    const updated = resetHiddenVenues();
    setHiddenIds(updated);
    setUndoStack([]);
    setIsModalOpen(false);
  };

  const hiddenIdSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const venueRankedStacks = useMemo(() => {
    const stacks = new Map<string, Recommendation[]>();
    for (const venue of VENUES) {
      stacks.set(venue.id, calculateRankedStacks(venue, cards, isRentDay));
    }
    return stacks;
  }, [cards, isRentDay]);

  // Filtered & Sorted Venues
  const filteredVenues = useMemo(() => {
    const searchTokens = tokenizeSearchQuery(deferredSearchQuery);
    const result: Array<{
      venue: Venue;
      distance: number | undefined;
      stack: Recommendation;
      higherOverallStack?: Recommendation;
      isOpen: boolean;
    }> = [];

    for (const venue of VENUES) {
      // 1. Exclude hidden venues
      if (hiddenIdSet.has(venue.id)) continue;

      // 2. Cuisine filter
      if (selectedCuisine !== 'All' && venue.cuisine !== selectedCuisine) continue;

      // 3. Neighborhood filter
      if (
        selectedNeighborhood !== 'All' &&
        normalizeNeighborhood(venue.neighborhood) !== selectedNeighborhood
      ) {
        continue;
      }

      // 4. Platform filter
      if (platformFilter === 'inKind' && !venue.inKind?.available) continue;
      if (platformFilter === 'Seated' && !venue.seated?.available) continue;
      if (platformFilter === 'Bilt' && !venue.bilt?.available) continue;
      if (platformFilter === 'Blackbird' && !venue.blackbird?.available) continue;
      if (platformFilter === 'Resy Rewards' && !venue.resyRewards?.available) continue;

      // 5. Search query
      if (
        searchTokens.length > 0 &&
        !matchesSearchTokens(VENUE_SEARCH_TEXT.get(venue.id) ?? '', searchTokens)
      ) {
        continue;
      }

      // 6. Open now check (single Date per filter pass)
      const isOpen = isOpenNow(venue.hours, now);
      if (openNowOnly && !isOpen) continue;

      const distance = userLocation
        ? calculateDistance(userLocation.lat, userLocation.lng, venue.lat, venue.lng)
        : undefined;
      const rankedStacks = venueRankedStacks.get(venue.id)!;
      const { stack, higherOverallStack } = selectScopedStack(rankedStacks, platformFilter);
      result.push({ venue, distance, stack, higherOverallStack, isOpen });
    }

    // Sorting
    result.sort((a, b) => {
      if (effectiveSortMode === 'closest') {
        if (a.distance !== undefined && b.distance !== undefined) {
          return a.distance - b.distance;
        }
      }
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
    });

    return result;
  }, [
    hiddenIdSet,
    openNowOnly,
    selectedCuisine,
    selectedNeighborhood,
    platformFilter,
    deferredSearchQuery,
    userLocation,
    venueRankedStacks,
    effectiveSortMode,
    now,
  ]);

  const visibleVenues = useMemo(
    () => filteredVenues.slice(0, visibleCount),
    [filteredVenues, visibleCount]
  );
  visibleVenueIdsRef.current = visibleVenues.map(({ venue }) => venue.id);

  useEffect(() => {
    if (!pendingFeedFocus) return;

    const findVenuePrimaryLink = (venueId: string): HTMLElement | null => {
      const links = mainRef.current?.querySelectorAll<HTMLElement>('a[data-venue-primary-link]');
      if (!links) return null;
      for (const link of links) {
        if (link.getAttribute('data-venue-primary-link') === venueId) {
          return link;
        }
      }
      return null;
    };

    if (pendingFeedFocus.type === 'venue') {
      const link = findVenuePrimaryLink(pendingFeedFocus.id);
      if (link?.isConnected) {
        link.focus();
      } else if (mainRef.current?.isConnected) {
        mainRef.current.focus();
      }
      setPendingFeedFocus(null);
      return;
    }

    const currentVisibleIds = visibleVenueIdsRef.current;
    if (currentVisibleIds.length === 0) {
      if (resetFiltersButtonRef.current?.isConnected) {
        resetFiltersButtonRef.current.focus();
      } else if (mainRef.current?.isConnected) {
        mainRef.current.focus();
      }
      setPendingFeedFocus(null);
      return;
    }

    const targetIndex = Math.min(pendingFeedFocus.index, currentVisibleIds.length - 1);
    const targetLink = findVenuePrimaryLink(currentVisibleIds[targetIndex]);
    if (targetLink?.isConnected) {
      targetLink.focus();
    } else if (mainRef.current?.isConnected) {
      mainRef.current.focus();
    }
    setPendingFeedFocus(null);
  }, [pendingFeedFocus, visibleVenues]);

  const hiddenVenuesList = useMemo(() => {
    return VENUES.filter((v) => hiddenIdSet.has(v.id));
  }, [hiddenIdSet]);

  const activeUndo = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
  const stickyChromeRef = useRef<HTMLDivElement>(null);
  useStickyChromeOffset(stickyChromeRef);

  return (
    <div className="min-h-dvh bg-[#0B0E14] text-slate-100 flex flex-col font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3.5 focus:py-2 rounded-lg bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0B0E14]"
      >
        Skip to main content
      </a>

      <div ref={stickyChromeRef} className="sm:sticky sm:top-0 z-40">
        {/* Top Header */}
        <Header
          userLocation={userLocation}
          locationLoading={locationLoading}
          onLocateMe={handleLocateMe}
          isRentDay={isRentDay}
          onToggleRentDay={() => setIsRentDay(!isRentDay)}
          hiddenCount={hiddenIds.length}
          onOpenHiddenModal={() => setIsModalOpen(true)}
          onOpenWalletModal={() => setIsWalletOpen(true)}
          onOpenImprove={() => setFeedbackTarget({ surface: 'header' })}
          improveButtonRef={improveButtonRef}
          isLocationPickerOpen={isLocationPickerOpen}
          onToggleLocationPicker={() => {
            if (locationInFlightRef.current) return;
            setIsLocationPickerOpen((prev) => !prev);
          }}
          onCloseLocationPicker={() => setIsLocationPickerOpen(false)}
          onSelectManualAnchor={handleSelectManualAnchor}
          onClearLocation={handleClearLocation}
          locationCatalog={LOCATION_CATALOG}
          locationTriggerRef={locationTriggerRef}
        />

        {/* Smart Filters Sticky Bar */}
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedCuisine={selectedCuisine}
          onCuisineChange={setSelectedCuisine}
          selectedNeighborhood={selectedNeighborhood}
          onNeighborhoodChange={setSelectedNeighborhood}
          neighborhoods={NEIGHBORHOOD_OPTIONS}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly(!openNowOnly)}
          platformFilter={platformFilter}
          onPlatformFilterChange={setPlatformFilter}
          sortMode={effectiveSortMode}
          onSortModeChange={handleSortModeChange}
          locationLoading={locationLoading}
          onResetFilters={handleResetFilters}
        />
      </div>

      {/* Main Feed */}
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        className="flex-1 p-4 max-w-2xl w-full mx-auto pb-24 focus:outline-none"
      >
        <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1 flex-wrap gap-1">
          <span aria-live="polite" className="tabular-nums">
            Showing <strong className="text-zinc-200">{Math.min(visibleCount, filteredVenues.length)}</strong> of{' '}
            <strong className="text-zinc-200">{filteredVenues.length}</strong> spots
            {effectiveSortMode === 'closest'
              ? userLocation?.kind === 'manual'
                ? ` sorted by proximity to ${userLocation.label}`
                : ' sorted by proximity'
              : platformFilter !== 'all'
                ? ` sorted by highest ${getPlatformDisplayName(platformFilter)} reward`
                : ' sorted by highest reward'}
          </span>
          {locationNotice && (
            <div
              role="status"
              aria-live="polite"
              className="basis-full w-full text-[11px] text-amber-400/90 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5 mt-1.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2"
            >
              <span className="min-w-0 text-pretty">{locationNotice}</span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleLocateMe}
                  disabled={locationLoading}
                  aria-busy={locationLoading}
                  className="shrink-0 whitespace-nowrap font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2 rounded disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={() => setIsLocationPickerOpen(true)}
                  className="shrink-0 whitespace-nowrap font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  Start somewhere else
                </button>
                <button
                  type="button"
                  onClick={() => setLocationNotice(null)}
                  aria-label="Dismiss location notice"
                  className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-amber-300/80 hover:text-amber-200 hover:bg-amber-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
          {openNowOnly && (
            <span className="text-emerald-400 font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              Open Now
            </span>
          )}
        </div>

        {filteredVenues.length === 0 ? (
          <div className="text-center py-16 px-4 bg-zinc-900/50 border border-zinc-800 rounded-2xl mt-4">
            <Utensils className="w-8 h-8 text-zinc-600 mx-auto mb-3" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white text-balance">No spots match your filters</h2>
            <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto text-pretty">
              Try toggling off "Open Now", clearing your search, or unhiding spots.
            </p>
            <button
              ref={resetFiltersButtonRef}
              type="button"
              onClick={() => {
                mainRef.current?.focus();
                handleResetFilters();
              }}
              className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleVenues.map(({ venue, distance, stack, higherOverallStack, isOpen }) => (
              <VenueCard
                key={venue.id}
                venue={venue}
                userCards={cards}
                isRentDay={isRentDay}
                distance={distance}
                stack={stack}
                higherOverallStack={higherOverallStack}
                isOpen={isOpen}
                onHideVenue={handleHideVenue}
                onFlagVenue={handleFlagVenue}
                onShowDetails={handleShowDetails}
              />
            ))}

            {filteredVenues.length > visibleCount && (
              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => Math.min(prev + 40, filteredVenues.length))}
                  className="w-full py-3.5 bg-[#141417] hover:bg-zinc-800 border border-white/[0.08] text-xs font-semibold tracking-wide uppercase text-zinc-300 hover:text-white rounded-xl transition-[color,background-color,transform] duration-150 motion-safe:active:scale-[0.99] shadow-sm flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
                >
                  <span>
                    Load 40 More Spots ({Math.min(visibleCount, filteredVenues.length)} of {filteredVenues.length})
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Persistent polite live region for hide/undo status updates */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {feedStatus.text ? <span key={feedStatus.seq}>{feedStatus.text}</span> : null}
      </div>

      {/* Undo Toast */}
      {activeUndo && (
        <UndoToast
          message={`Hidden "${activeUndo.name}"`}
          onUndo={handleUndoHide}
          onDismiss={handleDismissUndo}
          resetKey={activeUndo.actionId}
          announce={false}
        />
      )}

      {/* Hidden Places Management Bottom Sheet */}
      <VenueDetailModal
        venue={detailVenue}
        userCards={cards}
        isRentDay={isRentDay}
        activePlatformFilter={platformFilter}
        onClose={() => setDetailVenue(null)}
      />
      <HiddenPlacesModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        hiddenVenues={hiddenVenuesList}
        onUnhide={handleUnhideVenue}
        onRestoreAll={handleRestoreAll}
        fallbackFocusRef={improveButtonRef}
      />

      {/* Wallet Settings Modal */}
      <WalletModal
        isOpen={isWalletOpen}
        onClose={() => setIsWalletOpen(false)}
        cards={cards}
        onToggleCard={handleToggleCard}
      />

      {/* Improve / Flag Feedback Modal */}
      <ImproveModal
        isOpen={feedbackTarget !== null}
        onClose={() => setFeedbackTarget(null)}
        app={FEEDBACK_APP_ID}
        surface={feedbackTarget?.surface ?? 'header'}
        itemId={
          feedbackTarget?.surface === 'venue-card'
            ? feedbackTarget.venue.id || feedbackTarget.venue.name
            : 'global'
        }
        itemLabel={
          feedbackTarget?.surface === 'venue-card' ? feedbackTarget.venue.name : undefined
        }
        itemMeta={
          feedbackTarget?.surface === 'venue-card'
            ? `${feedbackTarget.venue.neighborhood} · ${feedbackTarget.venue.cuisine}`
            : undefined
        }
      />
    </div>
  );
};
