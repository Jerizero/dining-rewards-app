import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { VenueCard } from './components/VenueCard';
import { VenueDetailModal } from './components/VenueDetailModal';
import { HiddenPlacesModal } from './components/HiddenPlacesModal';
import { WalletModal } from './components/WalletModal';
import { ImproveModal } from './components/ImproveModal';
import { UndoToast } from './components/UndoToast';
import { VENUES, USER_CARDS } from './data/venues';
import { CuisineType, Neighborhood, SortMode, CardProfile, Venue } from './types';
import { isOpenNow, calculateDistance, calculateBestStack } from './utils/calculator';
import { FEEDBACK_APP_ID } from './utils/feedback';
import { locationOutcome, requestLocation } from './utils/location';
import { buildNeighborhoodOptions, normalizeNeighborhood, resolveSavedNeighborhood } from './utils/neighborhoods';
import { HIDDEN_KEY, getHiddenVenueIds, hideVenue, unhideVenue, resetHiddenVenues, getSavedNeighborhood, saveNeighborhood } from './utils/storage';
import { Utensils, RotateCcw } from 'lucide-react';

const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';
const NEIGHBORHOOD_OPTIONS = buildNeighborhoodOptions(VENUES);

export const App: React.FC = () => {
  // State
  const [searchQuery, setSearchQuery] = useState('');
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
  const [sortMode, setSortMode] = useState<SortMode>('top-reward');
  
  // Rent Day calculation (1st of current month)
  const isActualRentDay = new Date().getDate() === 1;
  const [isRentDay, setIsRentDay] = useState(isActualRentDay);

  // Hidden places & Toast
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<Array<{ id: string; name: string; actionId: number }>>([]);
  const undoActionIdRef = useRef(0);
  const nearMeButtonRef = useRef<HTMLButtonElement>(null);

  // Wallet Customizer Modal
  const [cards, setCards] = useState<CardProfile[]>(() => {
    try {
      const saved = localStorage.getItem(CARDS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : USER_CARDS;
    } catch {
      return USER_CARDS;
    }
  });
  const [isWalletOpen, setIsWalletOpen] = useState(false);

  // Geolocation
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [detailVenue, setDetailVenue] = useState<Venue | null>(null);
  const [feedbackTarget, setFeedbackTarget] = useState<
    | { surface: 'header' }
    | { surface: 'venue-card'; venue: Venue }
    | null
  >(null);

  // Pagination / Virtual lazy slice for 1,300+ venues
  const [visibleCount, setVisibleCount] = useState(40);

  // Reset pagination on filter change
  useEffect(() => {
    setVisibleCount(40);
  }, [
    searchQuery,
    selectedCuisine,
    selectedNeighborhood,
    openNowOnly,
    platformFilter,
    sortMode,
    isRentDay,
  ]);

  // Load hidden IDs on mount and stay in sync with changes made in other tabs
  useEffect(() => {
    setHiddenIds(getHiddenVenueIds());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === HIDDEN_KEY) {
        const synced = getHiddenVenueIds();
        setHiddenIds(synced);
        setUndoStack((prev) => prev.filter((entry) => synced.includes(entry.id)));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Save cards to storage
  const handleToggleCard = (cardId: string) => {
    setCards((prev) => {
      const updated = prev.map((c) =>
        c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
      );
      try {
        localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
  };

  // Handle GPS location (JER-788): a denied or failed lookup keeps the full list and the
  // current sort and says so inline. Never invent a position.
  const handleLocateMe = async () => {
    setLocationLoading(true);
    const outcome = locationOutcome(await requestLocation(navigator.geolocation));
    setLocationLoading(false);
    if (outcome.userLocation) {
      setUserLocation(outcome.userLocation);
      setSortMode('closest');
      setLocationNotice(null);
    } else {
      setLocationNotice(outcome.notice);
    }
  };

  // Hide action with Undo toast
  const handleHideVenue = (id: string) => {
    const venue = VENUES.find((v) => v.id === id);
    setHiddenIds((prev) => hideVenue(id, prev));
    if (venue) {
      undoActionIdRef.current += 1;
      const actionId = undoActionIdRef.current;
      setUndoStack((prev) => [
        ...prev.filter((entry) => entry.id !== id),
        { id, name: venue.name, actionId },
      ]);
    }
  };

  // Undo hide action (LIFO)
  const handleUndoHide = () => {
    const top = undoStack[undoStack.length - 1];
    if (!top) return;
    setHiddenIds((prev) => unhideVenue(top.id, prev));
    setUndoStack((prev) => prev.filter((entry) => entry.actionId !== top.actionId));
  };

  const handleDismissUndo = useCallback(() => {
    setUndoStack([]);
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

  // Filtered & Sorted Venues
  const filteredVenues = useMemo(() => {
    const result = VENUES.filter((venue) => {
      // 1. Exclude hidden venues
      if (hiddenIds.includes(venue.id)) return false;

      // 2. Open now check
      if (openNowOnly && !isOpenNow(venue.hours)) return false;

      // 3. Cuisine filter
      if (selectedCuisine !== 'All' && venue.cuisine !== selectedCuisine) return false;

      // 4. Neighborhood filter
      if (
        selectedNeighborhood !== 'All' &&
        normalizeNeighborhood(venue.neighborhood) !== selectedNeighborhood
      ) {
        return false;
      }

      // 5. Platform filter
      if (platformFilter === 'inKind' && !venue.inKind?.available) return false;
      if (platformFilter === 'Seated' && !venue.seated?.available) return false;
      if (platformFilter === 'Bilt' && !venue.bilt?.available) return false;
      if (platformFilter === 'Blackbird' && !venue.blackbird?.available) return false;
      if (platformFilter === 'Resy Rewards' && !venue.resyRewards?.available) return false;

      // 6. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = venue.name.toLowerCase().includes(q);
        const matchesCuisine = venue.cuisine.toLowerCase().includes(q);
        const matchesArea = venue.neighborhood.toLowerCase().includes(q);
        const matchesTags = venue.tags?.some((t) => t.toLowerCase().includes(q));
        const matchesDesc = venue.description.toLowerCase().includes(q);
        if (!matchesName && !matchesCuisine && !matchesArea && !matchesTags && !matchesDesc) {
          return false;
        }
      }

      return true;
    }).map((venue) => {
      const dist = userLocation
        ? calculateDistance(userLocation.lat, userLocation.lng, venue.lat, venue.lng)
        : undefined;
      const stack = calculateBestStack(venue, cards, isRentDay);
      return { venue, distance: dist, stack };
    });

    // Sorting
    result.sort((a, b) => {
      if (sortMode === 'closest') {
        if (a.distance !== undefined && b.distance !== undefined) {
          return a.distance - b.distance;
        }
      } else if (sortMode === 'top-reward') {
        return b.stack.rawPercentValue - a.stack.rawPercentValue;
      }
      return 0;
    });

    return result;
  }, [
    hiddenIds,
    openNowOnly,
    selectedCuisine,
    selectedNeighborhood,
    platformFilter,
    searchQuery,
    userLocation,
    cards,
    isRentDay,
    sortMode,
  ]);

  const hiddenVenuesList = useMemo(() => {
    return VENUES.filter((v) => hiddenIds.includes(v.id));
  }, [hiddenIds]);

  const activeUndo = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;

  return (
    <div className="min-h-dvh bg-[#0B0E14] text-slate-100 flex flex-col font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3.5 focus:py-2 rounded-lg bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0B0E14]"
      >
        Skip to main content
      </a>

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
        nearMeButtonRef={nearMeButtonRef}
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
        sortMode={sortMode}
        onSortModeChange={setSortMode}
      />

      {/* Main Feed */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 p-4 max-w-2xl w-full mx-auto pb-24 scroll-mt-40 focus:outline-none"
      >
        <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1 flex-wrap gap-1">
          <span aria-live="polite" className="tabular-nums">
            Showing <strong className="text-zinc-200">{Math.min(visibleCount, filteredVenues.length)}</strong> of{' '}
            <strong className="text-zinc-200">{filteredVenues.length}</strong> spots
            {sortMode === 'closest' ? ' sorted by proximity' : ' sorted by highest reward'}
          </span>
          {locationNotice && (
            <div
              role="status"
              aria-live="polite"
              className="basis-full w-full text-[11px] text-amber-400/90 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5 mt-1.5 flex items-center justify-between gap-2"
            >
              <span className="text-pretty">{locationNotice}</span>
              <button
                type="button"
                onClick={handleLocateMe}
                className="shrink-0 font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Try again
              </button>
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
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCuisine('All');
                setSelectedNeighborhood('All');
                setOpenNowOnly(false);
                setPlatformFilter('all');
                setSortMode('top-reward');
              }}
              className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredVenues.slice(0, visibleCount).map(({ venue, distance }) => (
              <VenueCard
                key={venue.id}
                venue={venue}
                userCards={cards}
                isRentDay={isRentDay}
                distance={distance}
                onHideVenue={handleHideVenue}
                onFlagVenue={(v) => setFeedbackTarget({ surface: 'venue-card', venue: v })}
                onShowDetails={setDetailVenue}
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

      {/* Undo Toast */}
      {activeUndo && (
        <UndoToast
          message={`Hidden "${activeUndo.name}"`}
          onUndo={handleUndoHide}
          onDismiss={handleDismissUndo}
          resetKey={activeUndo.actionId}
        />
      )}

      {/* Hidden Places Management Bottom Sheet */}
      <VenueDetailModal
        venue={detailVenue}
        userCards={cards}
        isRentDay={isRentDay}
        onClose={() => setDetailVenue(null)}
      />
      <HiddenPlacesModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        hiddenVenues={hiddenVenuesList}
        onUnhide={handleUnhideVenue}
        onRestoreAll={handleRestoreAll}
        fallbackFocusRef={nearMeButtonRef}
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
