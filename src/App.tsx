import React, { useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { VenueCard } from './components/VenueCard';
import { VenueDetailModal } from './components/VenueDetailModal';
import { HiddenPlacesModal } from './components/HiddenPlacesModal';
import { WalletModal } from './components/WalletModal';
import { WalletOnboardingBanner } from './components/WalletOnboardingBanner';
import { ImproveModal } from './components/ImproveModal';
import { UndoToast } from './components/UndoToast';
import { useStickyChromeOffset } from './hooks/useStickyChromeOffset';
import { USER_CARDS } from './data/catalogMeta';
import { getCachedVenueCatalog, loadVenueCatalog } from './data/catalogLoader';
import { CuisineType, Neighborhood, SortMode, CardProfile, Venue, Recommendation, PointValuations } from './types';
import { isOpenNow, isNycRentDay, calculateDistance, calculateRankedStacks, selectScopedStack, getPlatformDisplayName } from './utils/calculator';
import { FEEDBACK_APP_ID } from './utils/feedback';
import { locationOutcome, requestLocation, resolveEffectiveSortMode } from './utils/location';
import { buildNeighborhoodOptions, normalizeNeighborhood } from './utils/neighborhoods';
import { buildVenueSearchText, matchesSearchTokens, tokenizeSearchQuery } from './utils/search';
import {
  CARDS_STORAGE_KEY,
  CARDS_V2_KEY,
  VALUATIONS_KEY,
  WALLET_CONFIRMED_KEY,
  HIDDEN_KEY,
  VIEW_STATE_KEY,
  type PersistedViewState,
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  resetHiddenVenues,
  loadViewState,
  saveViewState,
  getLocalDateKey,
  loadWalletCards,
  saveWalletCards,
  loadPointValuations,
  savePointValuations,
  isWalletConfirmed,
  markWalletConfirmed,
} from './utils/storage';
import { Utensils, RotateCcw, X } from 'lucide-react';

const EMPTY_VENUES: Venue[] = [];

type ViewStateField = keyof PersistedViewState;

const RESETTABLE_VIEW_FIELDS: readonly ViewStateField[] = [
  'searchQuery',
  'selectedCuisine',
  'selectedNeighborhood',
  'openNowOnly',
  'platformFilter',
  'sortMode',
];

function readRawViewState(): string | null {
  try {
    return localStorage.getItem(VIEW_STATE_KEY);
  } catch {
    return null;
  }
}

export interface AppProps {
  loadCatalog?: () => Promise<Venue[]>;
}

export const App: React.FC<AppProps> = ({ loadCatalog }) => {
  // Rent Day default calculation (1st of current month in America/New_York)
  const [initialDate] = useState(() => new Date());
  const isActualRentDay = isNycRentDay(initialDate);

  // Async venue catalog state
  const [venues, setVenues] = useState<Venue[] | null>(() => (loadCatalog ? null : getCachedVenueCatalog()));
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogReloadSeq, setCatalogReloadSeq] = useState(0);
  const resolvedVenues = venues ?? EMPTY_VENUES;
  const isCatalogLoading = venues === null && catalogError === null;
  const neighborhoodOptions = useMemo(() => buildNeighborhoodOptions(resolvedVenues), [resolvedVenues]);
  const knownVenueIds = useMemo(() => (venues ? new Set<string>(venues.map((v) => v.id)) : undefined), [venues]);
  const venueSearchText = useMemo(
    () => new Map<string, string>(resolvedVenues.map((v) => [v.id, buildVenueSearchText(v)])),
    [resolvedVenues]
  );

  // Lazily hydrate unified view state once before first render
  const [initialViewState] = useState(() =>
    loadViewState(neighborhoodOptions, isActualRentDay, initialDate)
  );
  const [initialViewStateRaw] = useState(() => readRawViewState());
  const dirtyViewFieldsRef = useRef<Set<ViewStateField>>(new Set());
  const lastKnownViewStateRawRef = useRef<string | null>(initialViewStateRaw);
  const userChangedNeighborhoodRef = useRef(false);
  const hasRestoredNeighborhoodRef = useRef(venues !== null);

  // State
  const [searchQuery, setSearchQuery] = useState(initialViewState.searchQuery);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedCuisine, setSelectedCuisine] = useState<CuisineType>(
    initialViewState.selectedCuisine
  );
  const [selectedNeighborhood, setSelectedNeighborhood] = useState<Neighborhood>(
    initialViewState.selectedNeighborhood
  );
  const [openNowOnly, setOpenNowOnly] = useState(initialViewState.openNowOnly);
  const [platformFilter, setPlatformFilter] = useState(initialViewState.platformFilter);
  const [sortMode, setSortMode] = useState<SortMode>(initialViewState.sortMode);
  const [isRentDay, setIsRentDay] = useState(initialViewState.isRentDay);

  // Hidden places & Toast (initialized synchronously to prevent initial-render flicker)
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => getHiddenVenueIds(knownVenueIds));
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

  // Wallet Customizer Modal & First-Visit Banner
  const [cards, setCards] = useState<CardProfile[]>(() => loadWalletCards(USER_CARDS));
  const [valuations, setValuations] = useState<PointValuations>(() => loadPointValuations());
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [walletConfirmed, setWalletConfirmed] = useState<boolean>(() => isWalletConfirmed());

  const activeCardCount = useMemo(
    () => cards.filter((c) => c.enabled !== false).length,
    [cards]
  );
  const hasBiltCard = useMemo(
    () => cards.some((c) => c.enabled !== false && Boolean(c.rentDayMultiplier)),
    [cards]
  );

  useEffect(() => {
    if (!hasBiltCard && isRentDay) {
      setIsRentDay(false);
    }
  }, [hasBiltCard, isRentDay]);

  // Geolocation
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationNotice, setLocationNotice] = useState<{ message: string; canRetry: boolean } | null>(null);
  const isMountedRef = useRef(true);
  const locationInFlightRef = useRef(false);
  const locationRequestIdRef = useRef(0);
  const clearLocationEpochRef = useRef(0);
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

  const catalogLoader = loadCatalog ?? loadVenueCatalog;
  useEffect(() => {
    if (venues !== null) return;
    let cancelled = false;
    setCatalogError(null);
    catalogLoader()
      .then((loaded) => { if (!cancelled && isMountedRef.current) { setVenues(loaded); setCatalogError(null); } })
      .catch((err: unknown) => {
        if (cancelled || !isMountedRef.current) return;
        setCatalogError(err instanceof Error && err.message.trim() ? err.message : 'Unable to load the NYC dining catalog. Check your connection and try again.');
      });
    return () => { cancelled = true; };
  }, [venues, catalogReloadSeq, catalogLoader]);

  useEffect(() => {
    if (venues === null || hasRestoredNeighborhoodRef.current) return;
    hasRestoredNeighborhoodRef.current = true;
    if (knownVenueIds) setHiddenIds(getHiddenVenueIds(knownVenueIds));
    if (userChangedNeighborhoodRef.current) return;
    const restored = loadViewState(neighborhoodOptions, isActualRentDay, initialDate);
    if (restored.selectedNeighborhood !== 'All') setSelectedNeighborhood(restored.selectedNeighborhood);
  }, [venues, knownVenueIds, neighborhoodOptions, isActualRentDay, initialDate]);

  const handleRetryCatalog = useCallback(() => {
    setCatalogError(null);
    setCatalogReloadSeq((seq) => seq + 1);
  }, []);

  const applyViewStateFromStorage = useCallback(
    (options?: { exclude?: readonly ViewStateField[]; forceAll?: boolean }) => {
      const syncDate = new Date();
      const synced = loadViewState(neighborhoodOptions, isNycRentDay(syncDate), syncDate);
      const exclude = new Set<ViewStateField>(options?.exclude ?? []);
      const forceAll = options?.forceAll === true;
      const shouldApply = (field: ViewStateField) =>
        !exclude.has(field) && (forceAll || !dirtyViewFieldsRef.current.has(field));

      if (shouldApply('searchQuery')) setSearchQuery(synced.searchQuery);
      if (shouldApply('selectedCuisine')) setSelectedCuisine(synced.selectedCuisine);
      if (shouldApply('selectedNeighborhood')) setSelectedNeighborhood(synced.selectedNeighborhood);
      if (shouldApply('openNowOnly')) setOpenNowOnly(synced.openNowOnly);
      if (shouldApply('platformFilter')) setPlatformFilter(synced.platformFilter);
      if (shouldApply('sortMode')) setSortMode(synced.sortMode);
      if (shouldApply('isRentDay')) setIsRentDay(synced.isRentDay);

      lastKnownViewStateRawRef.current = readRawViewState();
    },
    [neighborhoodOptions]
  );

  const syncStaleViewStateBeforeWrite = useCallback(
    (exclude: readonly ViewStateField[]) => {
      if (readRawViewState() !== lastKnownViewStateRawRef.current) {
        applyViewStateFromStorage({ exclude });
      }
    },
    [applyViewStateFromStorage]
  );

  const persistViewDelta = useCallback(
    (fields: readonly ViewStateField[], delta: Parameters<typeof saveViewState>[0]) => {
      for (const field of fields) {
        dirtyViewFieldsRef.current.add(field);
      }
      if (saveViewState(delta)) {
        for (const field of fields) {
          dirtyViewFieldsRef.current.delete(field);
        }
      }
      lastKnownViewStateRawRef.current = readRawViewState();
    },
    []
  );

  // Sync hidden venues, view state, and wallet state across tabs when another tab updates or clears storage
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.storageArea && e.storageArea !== window.localStorage) return;
      if (e.key === HIDDEN_KEY || e.key === null) {
        setHiddenIds(getHiddenVenueIds(knownVenueIds));
      }
      if (e.key === null) {
        dirtyViewFieldsRef.current.clear();
        applyViewStateFromStorage({ forceAll: true });
      } else if (e.key === VIEW_STATE_KEY) {
        applyViewStateFromStorage();
      }
      if (
        e.key === null ||
        e.key === CARDS_STORAGE_KEY ||
        e.key === CARDS_V2_KEY ||
        e.key === WALLET_CONFIRMED_KEY
      ) {
        setCards(loadWalletCards(USER_CARDS));
        setWalletConfirmed(isWalletConfirmed());
      }
      if (e.key === null || e.key === VALUATIONS_KEY) {
        setValuations(loadPointValuations());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [applyViewStateFromStorage, knownVenueIds]);

  const handleSearchChange = (value: string) => {
    syncStaleViewStateBeforeWrite(['searchQuery']);
    setSearchQuery(value);
    persistViewDelta(['searchQuery'], { searchQuery: value });
  };

  const handleCuisineChange = (value: CuisineType) => {
    syncStaleViewStateBeforeWrite(['selectedCuisine']);
    setSelectedCuisine(value);
    persistViewDelta(['selectedCuisine'], { selectedCuisine: value });
  };

  const handleNeighborhoodChange = (value: Neighborhood) => {
    userChangedNeighborhoodRef.current = true;
    syncStaleViewStateBeforeWrite(['selectedNeighborhood']);
    setSelectedNeighborhood(value);
    persistViewDelta(['selectedNeighborhood'], { selectedNeighborhood: value });
  };

  const handleToggleOpenNow = () => {
    syncStaleViewStateBeforeWrite(['openNowOnly']);
    const next = !openNowOnly;
    setOpenNowOnly(next);
    persistViewDelta(['openNowOnly'], { openNowOnly: next });
  };

  const handlePlatformFilterChange = (value: string) => {
    syncStaleViewStateBeforeWrite(['platformFilter']);
    setPlatformFilter(value);
    persistViewDelta(['platformFilter'], { platformFilter: value });
  };

  const handleToggleRentDay = () => {
    const dateKey = getLocalDateKey();
    syncStaleViewStateBeforeWrite(['isRentDay']);
    const next = !isRentDay;
    setIsRentDay(next);
    persistViewDelta(['isRentDay'], { isRentDay: next, rentDayDate: dateKey });
  };

  // Save cards to storage
  const handleToggleCard = (cardId: string) => {
    setCards((prev) => {
      const updated = prev.map((c) =>
        c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
      );
      saveWalletCards(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  const handleUpdateCardMultiplier = (cardId: string, multiplier: number) => {
    setCards((prev) => {
      const updated = prev.map((c) =>
        c.id === cardId ? { ...c, diningMultiplier: multiplier } : c
      );
      saveWalletCards(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  const handleAddCustomCard = (card: CardProfile) => {
    setCards((prev) => {
      const updated = [...prev, card];
      saveWalletCards(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  const handleDeleteCustomCard = (cardId: string) => {
    setCards((prev) => {
      const updated = prev.filter((c) => c.id !== cardId);
      saveWalletCards(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  const handleUpdateValuations = (next: PointValuations) => {
    setValuations(next);
    savePointValuations(next);
  };

  const handleConfirmWalletDefaults = useCallback(() => {
    markWalletConfirmed();
    setWalletConfirmed(true);
    mainRef.current?.focus();
  }, []);

  const handleCloseWallet = useCallback(() => {
    markWalletConfirmed();
    setWalletConfirmed(true);
    setIsWalletOpen(false);
  }, []);

  // Handle GPS location (JER-788): a denied or failed lookup keeps the full list and the
  // current sort and says so inline. Never invent a position.
  const handleLocateMe = async () => {
    if (locationInFlightRef.current) return;
    locationInFlightRef.current = true;
    const requestId = ++locationRequestIdRef.current;
    const clearEpoch = clearLocationEpochRef.current;
    setLocationLoading(true);
    try {
      const result = await requestLocation(navigator.geolocation);
      const outcome = locationOutcome(result);
      if (!isMountedRef.current) {
        return;
      }
      const isCurrent = requestId === locationRequestIdRef.current;
      const wasCleared = clearEpoch !== clearLocationEpochRef.current;
      if (outcome.userLocation) {
        if (!wasCleared) {
          setUserLocation(outcome.userLocation);
        }
        if (isCurrent) {
          syncStaleViewStateBeforeWrite(['sortMode']);
          setSortMode('closest');
          persistViewDelta(['sortMode'], { sortMode: 'closest' });
          setLocationNotice(null);
        }
      } else if (isCurrent) {
        if (result.kind === 'denied' || result.kind === 'unavailable') {
          setUserLocation(null);
          syncStaleViewStateBeforeWrite(['sortMode']);
          setSortMode('top-reward');
          persistViewDelta(['sortMode'], { sortMode: 'top-reward' });
        }
        setLocationNotice(
          outcome.notice ? { message: outcome.notice, canRetry: outcome.canRetry } : null
        );
      }
    } finally {
      locationInFlightRef.current = false;
      if (isMountedRef.current) {
        setLocationLoading(false);
      }
    }
  };

  const handleClearLocation = () => {
    locationRequestIdRef.current += 1;
    clearLocationEpochRef.current += 1;
    setUserLocation(null);
    syncStaleViewStateBeforeWrite(['sortMode']);
    setSortMode('top-reward');
    persistViewDelta(['sortMode'], { sortMode: 'top-reward' });
    setLocationNotice(null);
  };

  const handleNearMeClick = () => {
    if (effectiveSortMode === 'closest') {
      handleClearLocation();
      return;
    }
    if (userLocation !== null) {
      syncStaleViewStateBeforeWrite(['sortMode']);
      setSortMode('closest');
      persistViewDelta(['sortMode'], { sortMode: 'closest' });
      setLocationNotice(null);
      return;
    }
    void handleLocateMe();
  };

  const handleSortModeChange = (nextMode: SortMode) => {
    if (nextMode === 'closest' && userLocation === null) {
      void handleLocateMe();
      return;
    }
    if (nextMode === 'closest') {
      setLocationNotice(null);
    }
    syncStaleViewStateBeforeWrite(['sortMode']);
    setSortMode(nextMode);
    persistViewDelta(['sortMode'], { sortMode: nextMode });
  };

  const handleResetFilters = () => {
    userChangedNeighborhoodRef.current = true;
    locationRequestIdRef.current += 1;
    syncStaleViewStateBeforeWrite(RESETTABLE_VIEW_FIELDS);
    setSearchQuery('');
    setSelectedCuisine('All');
    setSelectedNeighborhood('All');
    setOpenNowOnly(false);
    setPlatformFilter('all');
    setSortMode('top-reward');
    setLocationNotice(null);
    persistViewDelta(RESETTABLE_VIEW_FIELDS, {
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
    });
  };

  // Hide action with Undo toast
  const handleHideVenue = useCallback((id: string) => {
    const hiddenIndex = visibleVenueIdsRef.current.indexOf(id);
    const venue = resolvedVenues.find((v) => v.id === id);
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
  }, [announceFeedStatus, resolvedVenues]);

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
    for (const venue of resolvedVenues) {
      stacks.set(venue.id, calculateRankedStacks(venue, cards, isRentDay, valuations));
    }
    return stacks;
  }, [resolvedVenues, cards, isRentDay, valuations]);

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

    for (const venue of resolvedVenues) {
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
        !matchesSearchTokens(venueSearchText.get(venue.id) ?? '', searchTokens)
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
    resolvedVenues,
    venueSearchText,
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
    return resolvedVenues.filter((v) => hiddenIdSet.has(v.id));
  }, [resolvedVenues, hiddenIdSet]);

  const detailRankedStacks = useMemo(() => {
    if (!detailVenue) return undefined;
    return venueRankedStacks.get(detailVenue.id);
  }, [detailVenue, venueRankedStacks]);

  const activeUndo = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
  const stickyChromeRef = useRef<HTMLDivElement>(null);
  useStickyChromeOffset(stickyChromeRef);

  return (
    <div className="min-h-dvh bg-[#0B0E14] text-slate-100 flex flex-col font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3.5 focus:py-2 rounded-lg bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg focus:outline-hidden focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0B0E14]"
      >
        Skip to main content
      </a>

      <div ref={stickyChromeRef} className="sm:sticky sm:top-0 z-40">
        {/* Top Header */}
        <Header
          userLocation={userLocation}
          isNearMeActive={effectiveSortMode === 'closest'}
          locationLoading={locationLoading}
          onLocateMe={handleNearMeClick}
          isRentDay={isRentDay}
          onToggleRentDay={handleToggleRentDay}
          hiddenCount={hiddenVenuesList.length}
          onOpenHiddenModal={() => setIsModalOpen(true)}
          onOpenWalletModal={() => setIsWalletOpen(true)}
          onOpenImprove={() => setFeedbackTarget({ surface: 'header' })}
          activeCardCount={activeCardCount}
          hasBiltCard={hasBiltCard}
          improveButtonRef={improveButtonRef}
        />

        {/* Smart Filters Sticky Bar */}
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          selectedCuisine={selectedCuisine}
          onCuisineChange={handleCuisineChange}
          selectedNeighborhood={selectedNeighborhood}
          onNeighborhoodChange={handleNeighborhoodChange}
          neighborhoods={neighborhoodOptions}
          openNowOnly={openNowOnly}
          onToggleOpenNow={handleToggleOpenNow}
          platformFilter={platformFilter}
          onPlatformFilterChange={handlePlatformFilterChange}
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
        {!walletConfirmed && (
          <WalletOnboardingBanner
            onCustomize={() => setIsWalletOpen(true)}
            onConfirmDefaults={handleConfirmWalletDefaults}
          />
        )}
        <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1 flex-wrap gap-1">
          <span role="status" aria-live="polite" aria-atomic="true" className="tabular-nums">
            {isCatalogLoading ? 'Loading NYC dining spots…' : catalogError ? 'Could not load dining spots' : (
              <>
            Showing <strong className="text-zinc-200">{Math.min(visibleCount, filteredVenues.length)}</strong> of{' '}
            <strong className="text-zinc-200">{filteredVenues.length}</strong> spots
            {effectiveSortMode === 'closest'
              ? ' sorted by proximity'
              : platformFilter !== 'all'
                ? ` sorted by highest ${getPlatformDisplayName(platformFilter)} reward`
                : ' sorted by highest reward'}
              </>
            )}
          </span>
          {(userLocation || openNowOnly) && (
            <div className="flex items-center gap-2.5 flex-wrap">
              {userLocation && (
                <button
                  type="button"
                  onClick={handleClearLocation}
                  className="inline-flex items-center gap-1 min-h-6 px-1.5 py-0.5 rounded text-xs text-slate-400 hover:text-slate-200 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                  <span>Clear location</span>
                </button>
              )}
              {openNowOnly && (
                <span className="text-emerald-400 font-bold flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  Open Now
                </span>
              )}
            </div>
          )}
          {locationNotice && (
            <div
              role="status"
              aria-live="polite"
              className="basis-full w-full text-[11px] text-amber-400/90 bg-amber-950/30 border border-amber-800/40 rounded-lg px-2.5 py-1.5 mt-1.5 flex items-center justify-between gap-2"
            >
              <span className="min-w-0 text-pretty">{locationNotice.message}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {locationNotice.canRetry && (
                  <button
                    type="button"
                    onClick={handleLocateMe}
                    disabled={locationLoading}
                    aria-busy={locationLoading}
                    className="shrink-0 whitespace-nowrap font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2 rounded disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLocationNotice(null)}
                  aria-label="Dismiss location notice"
                  className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-amber-300/80 hover:text-amber-200 hover:bg-amber-900/40 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>

        {isCatalogLoading ? (
          <div role="status" aria-live="polite" className="text-center py-14 px-4 bg-zinc-900/50 border border-zinc-800 rounded-2xl mt-4">
            <Utensils className="w-7 h-7 text-emerald-400/70 mx-auto mb-3 motion-safe:animate-pulse" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-zinc-100">Loading NYC dining catalog…</h2>
            <p className="text-xs text-zinc-400 mt-1">Fetching reward rates across NYC restaurants.</p>
          </div>
        ) : catalogError ? (
          <div role="alert" className="text-center py-14 px-4 bg-zinc-900/50 border border-red-900/50 rounded-2xl mt-4">
            <Utensils className="w-8 h-8 text-red-400/80 mx-auto mb-3" aria-hidden="true" />
            <h2 className="text-base font-semibold text-white text-balance">Could not load dining spots</h2>
            <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto text-pretty">{catalogError}</p>
            <button
              type="button"
              onClick={handleRetryCatalog}
              className="mt-4 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E14]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : filteredVenues.length === 0 ? (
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
              className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
                valuations={valuations}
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
                  className="w-full py-3.5 bg-[#141417] hover:bg-zinc-800 border border-white/[0.08] text-xs font-semibold tracking-wide uppercase text-zinc-300 hover:text-white rounded-xl transition-[color,background-color,transform] duration-150 motion-safe:active:scale-[0.99] shadow-sm flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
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
          fallbackFocusRef={mainRef}
        />
      )}

      {/* Hidden Places Management Bottom Sheet */}
      <VenueDetailModal
        venue={detailVenue}
        userCards={cards}
        isRentDay={isRentDay}
        valuations={valuations}
        rankedStacks={detailRankedStacks}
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
        onClose={handleCloseWallet}
        cards={cards}
        valuations={valuations}
        onToggleCard={handleToggleCard}
        onUpdateCardMultiplier={handleUpdateCardMultiplier}
        onAddCustomCard={handleAddCustomCard}
        onDeleteCustomCard={handleDeleteCustomCard}
        onUpdateValuations={handleUpdateValuations}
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
