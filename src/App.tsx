import React, { Suspense, useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { VenueCard } from './components/VenueCard';
import { VenueCompareTable } from './components/VenueCompareTable';
import { VenueDetailModal } from './components/VenueDetailModal';
import { HiddenPlacesModal } from './components/HiddenPlacesModal';
import { WalletModal } from './components/WalletModal';
import { WalletOnboardingBanner } from './components/WalletOnboardingBanner';
import { ImproveModal } from './components/ImproveModal';
import { QuickStackCheckModal } from './components/QuickStackCheckModal';
import type { QuickStackTarget } from './utils/quickStackVenue';
import { UndoToast } from './components/UndoToast';
import { BackToTopButton } from './components/BackToTopButton';
import { EmptyStateRecovery, RelaxableFilterKind } from './components/EmptyStateRecovery';
import { MapErrorBoundary } from './components/MapErrorBoundary';
import { LiveRegionAnnouncer } from './components/LiveRegionAnnouncer';
import { useLiveAnnouncer } from './hooks/useLiveAnnouncer';
import { useStickyChromeOffset } from './hooks/useStickyChromeOffset';
import { useFeedKeyboardNav } from './hooks/useFeedKeyboardNav';
import { USER_CARDS, CATALOG_AS_OF } from './data/catalogMeta';
import { getCachedVenueCatalog, loadVenueCatalog } from './data/catalogLoader';
import { CuisineType, DisplayMode, Neighborhood, SortMode, ViewMode, CardProfile, DiningProgram, Venue, Recommendation, FilteredVenueItem, PointValuations } from './types';
import { isOpenNow, hasEstimatedHours, isNycRentDay, calculateDistance, calculateRankedStacks, prepareWalletContext, selectScopedStack, getPlatformDisplayName, isVerifiedBilt, clampMultiplier, clampInKindDiscount, clampTipPercent } from './utils/calculator';
import { isBiltRentDayDoubleActive } from './data/programRules';
import { computeEmptyStateRecovery, matchesVenueStaticFilters } from './utils/emptyStateRecovery';
import { FEEDBACK_APP_ID } from './utils/feedback';
import { restoreFocusWithFallback } from './utils/focusRestoration';
import { hasReliableCoordinates, locationOutcome, queryGeolocationPermission, requestLocation, resolveEffectiveSortMode } from './utils/location';
import { buildNeighborhoodOptions, normalizeNeighborhood } from './utils/neighborhoods';
import {
  compareVenuesForSortMode,
  createSearchSuggestionIndex,
  createVenueSearchIndex,
  getGroupedSearchSuggestions,
  getVenueSearchRelevanceTier,
  normalizeSearchQuery,
  tokenizeSearchQuery,
} from './utils/search';
import {
  ALL_DINING_PROGRAMS,
  CARDS_STORAGE_KEY,
  CARDS_V2_KEY,
  VALUATIONS_KEY,
  PROGRAMS_STORAGE_KEY,
  INKIND_DISCOUNT_KEY,
  TIP_PERCENT_KEY,
  WALLET_CONFIRMED_KEY,
  HIDDEN_KEY,
  SAVED_VENUES_STORAGE_KEY,
  VIEW_STATE_KEY,
  RECENT_SEARCHES_KEY,
  VALID_CUISINES,
  VIEW_MODE_KEY,
  KEYBOARD_SHORTCUTS_KEY,
  type PersistedViewState,
  getHiddenVenueIds,
  hideVenue,
  unhideVenue,
  unhideVenues,
  restoreHiddenVenues,
  resetHiddenVenues,
  getSavedVenueIds,
  toggleSavedVenue,
  loadViewState,
  saveViewState,
  loadViewMode,
  saveViewMode,
  loadKeyboardShortcutsEnabled,
  saveKeyboardShortcutsEnabled,
  getLocalDateKey,
  loadWalletCards,
  saveWalletCards,
  loadPointValuations,
  savePointValuations,
  getSavedPrograms,
  savePrograms,
  loadInKindCreditDiscount,
  saveInKindCreditDiscount,
  loadTipPercent,
  saveTipPercent,
  isWalletConfirmed,
  markWalletConfirmed,
  loadRecentSearches,
  recordRecentSearchWithStatus,
  removeRecentSearchWithStatus,
  clearRecentSearchesWithStatus,
  loadSessionLocation,
  saveSessionLocation,
  clearSessionLocation,
} from './utils/storage';
import { CheckCircle2, Utensils, RotateCcw, X, Bookmark, MessageSquarePlus, Keyboard } from 'lucide-react';

const VenueMapView = React.lazy(() => import('./components/VenueMapView'));

const EMPTY_VENUES: Venue[] = [];
const venueSearchIndex = createVenueSearchIndex();

type ViewStateField = keyof PersistedViewState;

type UndoEntry =
  | {
      kind: 'hide';
      id: string;
      name: string;
      actionId: number;
    }
  | {
      kind: 'unhide-single';
      id: string;
      name: string;
      actionId: number;
    }
  | {
      kind: 'unhide-batch';
      ids: string[];
      source: 'empty-state' | 'restore-all';
      actionId: number;
    };

function formatRestoredPlacesMessage(count: number): string {
  return `Restored ${count} hidden ${count === 1 ? 'place' : 'places'}`;
}

const RESETTABLE_VIEW_FIELDS: readonly ViewStateField[] = [
  'searchQuery',
  'selectedCuisine',
  'selectedNeighborhood',
  'openNowOnly',
  'includeUnverifiedHours',
  'platformFilter',
  'sortMode',
  'includeUnverifiedBilt',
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
  const searchSuggestionIndex = useMemo(
    () => createSearchSuggestionIndex(resolvedVenues, neighborhoodOptions, VALID_CUISINES),
    [resolvedVenues, neighborhoodOptions]
  );
  const knownVenueIds = useMemo(() => (venues ? new Set<string>(venues.map((v) => v.id)) : undefined), [venues]);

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
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const recentSearchesRef = useRef(recentSearches);
  recentSearchesRef.current = recentSearches;
  const recentSearchesDirtyRef = useRef(false);
  const [selectedCuisine, setSelectedCuisine] = useState<CuisineType>(
    initialViewState.selectedCuisine
  );
  const [selectedNeighborhood, setSelectedNeighborhood] = useState<Neighborhood>(
    initialViewState.selectedNeighborhood
  );
  const [openNowOnly, setOpenNowOnly] = useState(initialViewState.openNowOnly);
  const [includeUnverifiedHours, setIncludeUnverifiedHours] = useState(
    initialViewState.includeUnverifiedHours
  );
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(() => getSavedVenueIds());
  const [platformFilter, setPlatformFilter] = useState(initialViewState.platformFilter);
  const [sortMode, setSortMode] = useState<SortMode>(initialViewState.sortMode);
  const [displayMode, setDisplayMode] = useState<DisplayMode>('list');
  const [mapAreaCount, setMapAreaCount] = useState<number | null>(null);
  const [isRentDay, setIsRentDay] = useState(initialViewState.isRentDay);
  const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(
    initialViewState.includeUnverifiedBilt
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [characterShortcutsEnabled, setCharacterShortcutsEnabled] = useState<boolean>(() =>
    loadKeyboardShortcutsEnabled()
  );
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(min-width: 1024px)').matches;
    }
    return window.innerWidth >= 1024;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  // Hidden places & Toast (initialized synchronously to prevent initial-render flicker)
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => getHiddenVenueIds(knownVenueIds));
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [hiddenModalMatchingIds, setHiddenModalMatchingIds] = useState<string[] | undefined>(undefined);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const undoActionIdRef = useRef(0);
  const lastUndoneActionIdRef = useRef<number | null>(null);
  const {
    announcement: feedStatus,
    announce: announceFeedStatus,
    clear: clearFeedStatus,
  } = useLiveAnnouncer();
  const [pendingFeedFocus, setPendingFeedFocus] = useState<
    | { type: 'index'; index: number }
    | { type: 'venue'; id: string }
    | { type: 'first-of'; ids: string[] }
    | null
  >(null);

  const mainRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const primaryRecoveryActionRef = useRef<HTMLButtonElement>(null);
  const resetFiltersButtonRef = useRef<HTMLButtonElement>(null);
  const improveButtonRef = useRef<HTMLButtonElement>(null);
  const visibleVenueIdsRef = useRef<string[]>([]);

  // Wallet Customizer Modal & First-Visit Banner
  const [cards, setCards] = useState<CardProfile[]>(() => loadWalletCards(USER_CARDS));
  const [valuations, setValuations] = useState<PointValuations>(() => loadPointValuations());
  const [enabledPrograms, setEnabledPrograms] = useState<DiningProgram[]>(() => getSavedPrograms());
  const enabledProgramSet = useMemo(() => new Set<DiningProgram>(enabledPrograms), [enabledPrograms]);
  const [inKindCreditDiscountPct, setInKindCreditDiscountPct] = useState<number>(() =>
    loadInKindCreditDiscount()
  );
  const [tipPercent, setTipPercent] = useState<number>(() => loadTipPercent());
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [quickStackTarget, setQuickStackTarget] = useState<QuickStackTarget | null>(null);
  const [walletConfirmed, setWalletConfirmed] = useState<boolean>(() => isWalletConfirmed());

  const activeCards = useMemo(
    () => cards.filter((c) => c.enabled !== false),
    [cards]
  );
  const activeCardCount = activeCards.length;
  const hasBiltCard = useMemo(
    () =>
      cards.some(
        (c) =>
          c.enabled !== false &&
          Boolean(c.rentDayMultiplier) &&
          clampMultiplier(c.rentDayMultiplier as number) > clampMultiplier(c.diningMultiplier)
      ),
    [cards]
  );

  // Geolocation
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(() =>
    initialViewState.sortMode === 'closest' ? loadSessionLocation() : null
  );
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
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
    | { surface: 'venue-detail'; venue: Venue }
    | null
  >(null);

  // Pagination / Virtual lazy slice for 1,300+ venues
  const [visibleCount, setVisibleCount] = useState(40);
  const [now, setNow] = useState(() => new Date());
  const hasMountedFilterEffectRef = useRef(false);
  const pendingFilterScrollResetRef = useRef(false);
  const currentRawSortModeRef = useRef<SortMode>(sortMode);
  currentRawSortModeRef.current = sortMode;
  const currentFilterValuesRef = useRef<PersistedViewState>({
    searchQuery,
    selectedCuisine,
    selectedNeighborhood,
    openNowOnly,
    includeUnverifiedHours,
    platformFilter,
    sortMode: effectiveSortMode,
    isRentDay,
    includeUnverifiedBilt,
  });
  currentFilterValuesRef.current = {
    searchQuery,
    selectedCuisine,
    selectedNeighborhood,
    openNowOnly,
    includeUnverifiedHours,
    platformFilter,
    sortMode: effectiveSortMode,
    isRentDay,
    includeUnverifiedBilt,
  };
  const rentDayOfferLive = isBiltRentDayDoubleActive(now);
  const canUseRentDay = hasBiltCard && rentDayOfferLive;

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

  // Reset pagination and scroll to top on user-driven filter changes
  useEffect(() => {
    if (!hasMountedFilterEffectRef.current) {
      hasMountedFilterEffectRef.current = true;
      pendingFilterScrollResetRef.current = false;
      return;
    }

    setVisibleCount(40);

    if (!pendingFilterScrollResetRef.current) {
      return;
    }
    pendingFilterScrollResetRef.current = false;

    if (
      typeof window !== 'undefined' &&
      typeof window.scrollTo === 'function' &&
      window.scrollY > 0
    ) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [
    searchQuery,
    selectedCuisine,
    selectedNeighborhood,
    openNowOnly,
    includeUnverifiedHours,
    savedOnly,
    platformFilter,
    effectiveSortMode,
    isRentDay,
    includeUnverifiedBilt,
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

  // Restore saved neighborhood once catalog options load; saveViewState merges partial deltas,
  // so changing other filters while loading preserves selectedNeighborhood in localStorage.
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
      pendingFilterScrollResetRef.current = false;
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
      if (shouldApply('includeUnverifiedHours')) {
        setIncludeUnverifiedHours(synced.includeUnverifiedHours);
      }
      if (shouldApply('platformFilter')) setPlatformFilter(synced.platformFilter);
      if (shouldApply('sortMode')) {
        setSortMode(synced.sortMode);
        if (synced.sortMode !== 'closest') {
          locationRequestIdRef.current += 1;
        }
      }
      if (shouldApply('isRentDay')) setIsRentDay(synced.isRentDay);
      if (shouldApply('includeUnverifiedBilt')) {
        setIncludeUnverifiedBilt(synced.includeUnverifiedBilt);
      }

      lastKnownViewStateRawRef.current = readRawViewState();
      return { synced, appliedSortMode: shouldApply('sortMode') };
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

  useEffect(() => {
    if (!canUseRentDay && isRentDay) {
      pendingFilterScrollResetRef.current = false;
      syncStaleViewStateBeforeWrite(['isRentDay']);
      setIsRentDay(false);
      persistViewDelta(['isRentDay'], { isRentDay: false, rentDayDate: getLocalDateKey() });
    }
  }, [canUseRentDay, isRentDay, syncStaleViewStateBeforeWrite, persistViewDelta]);

  const reconcileSortModeToTopReward = useCallback(() => {
    syncStaleViewStateBeforeWrite(['sortMode']);
    setSortMode('top-reward');
    persistViewDelta(['sortMode'], { sortMode: 'top-reward' });
  }, [syncStaleViewStateBeforeWrite, persistViewDelta]);

  const resumeClosestLocation = useCallback(
    async (hasCachedLocation: boolean) => {
      const requestId = ++locationRequestIdRef.current;
      const clearEpoch = clearLocationEpochRef.current;
      const isStale = () =>
        !isMountedRef.current || requestId !== locationRequestIdRef.current || clearEpoch !== clearLocationEpochRef.current;
      const clearAndReconcile = () => {
        clearSessionLocation();
        userLocationRef.current = null;
        setUserLocation(null);
        reconcileSortModeToTopReward();
      };

      const permission = await queryGeolocationPermission();
      if (isStale()) return;
      if (permission === 'denied') return clearAndReconcile();
      if (permission !== 'granted') {
        if (!hasCachedLocation) reconcileSortModeToTopReward();
        return;
      }

      const result = await requestLocation(navigator.geolocation);
      if (isStale()) return;
      if (result.kind === 'granted') {
        const coords = { lat: result.lat, lng: result.lng };
        userLocationRef.current = coords;
        setUserLocation(coords);
        saveSessionLocation(coords);
        setSortMode('closest');
        setLocationNotice(null);
      } else if (result.kind === 'denied' || result.kind === 'unavailable') {
        clearAndReconcile();
      } else if (!hasCachedLocation) {
        reconcileSortModeToTopReward();
      }
    },
    [reconcileSortModeToTopReward]
  );

  // Auto-resume granted geolocation or reconcile persisted closest sort on mount
  useEffect(() => {
    if (initialViewState.sortMode !== 'closest') return;
    void resumeClosestLocation(userLocationRef.current !== null);
    return () => {
      locationRequestIdRef.current += 1;
    };
  }, [initialViewState.sortMode, resumeClosestLocation]);

  // Sync hidden venues, saved bookmarks, view state, and wallet state across tabs when another tab updates or clears storage
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.storageArea && e.storageArea !== window.localStorage) return;
      if (e.key === HIDDEN_KEY || e.key === null) {
        const nextHiddenIds = getHiddenVenueIds(knownVenueIds);
        const nextHiddenIdSet = new Set(nextHiddenIds);
        setHiddenIds(nextHiddenIds);
        const currentUndoStack = undoStackRef.current;
        const prevTop = currentUndoStack[currentUndoStack.length - 1];
        const prunedTopOrEmptied =
          prevTop !== undefined &&
          (prevTop.kind !== 'hide' || !nextHiddenIdSet.has(prevTop.id));
        setUndoStack((prev) => {
          const next = prev.filter(
            (entry) => entry.kind === 'hide' && nextHiddenIdSet.has(entry.id)
          );
          return next.length === prev.length ? prev : next;
        });
        if (prunedTopOrEmptied) {
          clearFeedStatus();
        }
      }
      if (e.key === SAVED_VENUES_STORAGE_KEY || e.key === null) {
        setSavedIds(getSavedVenueIds());
      }
      if (e.key === null) {
        dirtyViewFieldsRef.current.clear();
        applyViewStateFromStorage({ forceAll: true });
      } else if (e.key === VIEW_STATE_KEY) {
        const { synced, appliedSortMode } = applyViewStateFromStorage();
        if (appliedSortMode && synced.sortMode === 'closest' && userLocationRef.current === null) {
          const cached = loadSessionLocation();
          if (cached) {
            userLocationRef.current = cached;
            setUserLocation(cached);
          }
          void resumeClosestLocation(cached !== null);
        }
      }
      if (e.key === PROGRAMS_STORAGE_KEY || e.key === null) {
        setEnabledPrograms(getSavedPrograms());
        setWalletConfirmed(isWalletConfirmed());
      }
      if (e.key === null || e.key === VIEW_MODE_KEY) {
        setViewMode(loadViewMode());
      }
      if (e.key === null || e.key === KEYBOARD_SHORTCUTS_KEY) {
        setCharacterShortcutsEnabled(loadKeyboardShortcutsEnabled());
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
      if (e.key === null || e.key === INKIND_DISCOUNT_KEY) {
        setInKindCreditDiscountPct(loadInKindCreditDiscount());
      }
      if (e.key === null || e.key === TIP_PERCENT_KEY) {
        setTipPercent(loadTipPercent());
      }
      if (e.key === null) {
        recentSearchesDirtyRef.current = false;
        const syncedRecent = loadRecentSearches();
        recentSearchesRef.current = syncedRecent;
        setRecentSearches(syncedRecent);
      } else if (e.key === RECENT_SEARCHES_KEY && !recentSearchesDirtyRef.current) {
        const syncedRecent = loadRecentSearches();
        recentSearchesRef.current = syncedRecent;
        setRecentSearches(syncedRecent);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [applyViewStateFromStorage, clearFeedStatus, knownVenueIds, resumeClosestLocation]);

  const updateViewField = <K extends ViewStateField>(
    field: K,
    setter: (value: PersistedViewState[K]) => void,
    value: PersistedViewState[K],
    extraDelta?: Parameters<typeof saveViewState>[0],
    options?: { scrollToTop?: boolean }
  ) => {
    syncStaleViewStateBeforeWrite([field]);
    if (options?.scrollToTop === false) {
      pendingFilterScrollResetRef.current = false;
    } else {
      const nextEffectiveValue =
        field === 'sortMode'
          ? resolveEffectiveSortMode(value as SortMode, userLocationRef.current)
          : value;
      const didSortRequestChange =
        field === 'sortMode' &&
        value === 'closest' &&
        currentRawSortModeRef.current !== value;
      if (currentFilterValuesRef.current[field] !== nextEffectiveValue || didSortRequestChange) {
        pendingFilterScrollResetRef.current = true;
      }
    }
    setter(value);
    persistViewDelta([field], {
      ...extraDelta,
      [field]: value,
    } as Parameters<typeof saveViewState>[0]);
  };

  const handleSearchChange = (value: string) => {
    updateViewField('searchQuery', setSearchQuery, value);
  };

  const handleRecordRecentSearch = useCallback((term: string) => {
    const { searches, persisted } = recordRecentSearchWithStatus(term, recentSearchesRef.current);
    recentSearchesRef.current = searches;
    if (persisted !== null) {
      recentSearchesDirtyRef.current = !persisted;
    }
    setRecentSearches(searches);
  }, []);

  const handleRemoveRecentSearch = useCallback((term: string) => {
    const { searches, persisted } = removeRecentSearchWithStatus(term, recentSearchesRef.current);
    recentSearchesRef.current = searches;
    recentSearchesDirtyRef.current = !persisted;
    setRecentSearches(searches);
  }, []);

  const handleClearRecentSearches = useCallback(() => {
    const { searches, persisted } = clearRecentSearchesWithStatus();
    recentSearchesRef.current = searches;
    recentSearchesDirtyRef.current = !persisted;
    setRecentSearches(searches);
  }, []);

  const handleSelectNeighborhoodSuggestion = (neighborhood: Neighborhood) => {
    handleRecordRecentSearch(neighborhood);
    syncStaleViewStateBeforeWrite(['selectedNeighborhood', 'searchQuery']);
    pendingFilterScrollResetRef.current = true;
    setSelectedNeighborhood(neighborhood);
    setSearchQuery('');
    persistViewDelta(['selectedNeighborhood', 'searchQuery'], {
      selectedNeighborhood: neighborhood,
      searchQuery: '',
    });
  };

  const handleSelectCuisineSuggestion = (cuisine: CuisineType) => {
    handleRecordRecentSearch(cuisine);
    syncStaleViewStateBeforeWrite(['selectedCuisine', 'searchQuery']);
    pendingFilterScrollResetRef.current = true;
    setSelectedCuisine(cuisine);
    setSearchQuery('');
    persistViewDelta(['selectedCuisine', 'searchQuery'], {
      selectedCuisine: cuisine,
      searchQuery: '',
    });
  };

  const handleSelectTagOrRecentSearch = (term: string) => {
    handleRecordRecentSearch(term);
    handleSearchChange(term);
  };

  const handleCuisineChange = (value: CuisineType) => {
    updateViewField('selectedCuisine', setSelectedCuisine, value);
  };

  const handleNeighborhoodChange = (value: Neighborhood) => {
    userChangedNeighborhoodRef.current = true;
    updateViewField('selectedNeighborhood', setSelectedNeighborhood, value);
  };

  const handleToggleOpenNow = () => {
    updateViewField('openNowOnly', setOpenNowOnly, !openNowOnly);
  };

  const handleToggleIncludeUnverifiedHours = () => {
    updateViewField(
      'includeUnverifiedHours',
      setIncludeUnverifiedHours,
      !includeUnverifiedHours
    );
  };

  const handlePlatformFilterChange = (value: string) => {
    updateViewField('platformFilter', setPlatformFilter, value);
  };

  const handleToggleRentDay = () => {
    updateViewField('isRentDay', setIsRentDay, !isRentDay, {
      rentDayDate: getLocalDateKey(),
    });
  };

  const handleViewModeChange = (nextMode: ViewMode) => {
    setViewMode(nextMode);
    saveViewMode(nextMode);
    setDisplayMode('list');
  };

  const handleToggleIncludeUnverifiedBilt = () => {
    updateViewField(
      'includeUnverifiedBilt',
      setIncludeUnverifiedBilt,
      !includeUnverifiedBilt
    );
  };

  // Save cards to storage
  const updateWalletCards = (transform: (prev: CardProfile[]) => CardProfile[]) => {
    setCards((prev) => {
      const updated = transform(prev);
      saveWalletCards(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  // Save dining program memberships to storage
  const handleToggleProgram = (program: DiningProgram) => {
    setEnabledPrograms((prev) => {
      const updated = prev.includes(program)
        ? prev.filter((p) => p !== program)
        : ALL_DINING_PROGRAMS.filter((p) => p === program || prev.includes(p));
      savePrograms(updated);
      return updated;
    });
    markWalletConfirmed();
    setWalletConfirmed(true);
  };

  const handleToggleCard = (cardId: string) => {
    updateWalletCards((prev) =>
      prev.map((c) =>
        c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
      )
    );
  };

  const handleUpdateCardMultiplier = (cardId: string, multiplier: number) => {
    const clamped = clampMultiplier(multiplier);
    updateWalletCards((prev) =>
      prev.map((c) => {
        if (c.id !== cardId) return c;
        const next: CardProfile = { ...c, diningMultiplier: clamped };
        if (c.id === 'bilt' && typeof c.rentDayMultiplier === 'number') {
          next.rentDayMultiplier = clampMultiplier(clamped * 2);
        }
        return next;
      })
    );
  };

  const handleAddCustomCard = (card: CardProfile) => {
    updateWalletCards((prev) => [...prev, card]);
  };

  const handleDeleteCustomCard = (cardId: string) => {
    updateWalletCards((prev) => prev.filter((c) => c.id !== cardId));
  };

  const handleClearAllCards = () => {
    updateWalletCards((prev) => prev.map((c) => ({ ...c, enabled: false })));
  };

  const handleResetDefaultCards = () => {
    updateWalletCards((prev) => {
      const defaultCardIds = new Set(USER_CARDS.map((card) => card.id));
      const restoredDefaults = USER_CARDS.map((card) => ({
        ...card,
        enabled: card.enabled !== false,
      }));
      const customCards = prev.filter((card) => card.isCustom || !defaultCardIds.has(card.id));
      return [...restoredDefaults, ...customCards];
    });
  };

  const handleUpdateValuations = (next: PointValuations) => {
    setValuations(next);
    savePointValuations(next);
  };

  const handleUpdateInKindCreditDiscount = (next: number) => {
    const clamped = clampInKindDiscount(next);
    setInKindCreditDiscountPct(clamped);
    saveInKindCreditDiscount(clamped);
  };

  const handleUpdateTipPercent = (next: number) => {
    const clamped = clampTipPercent(next);
    setTipPercent(clamped);
    saveTipPercent(clamped);
  };

  const handleConfirmWalletDefaults = useCallback(() => {
    markWalletConfirmed();
    setWalletConfirmed(true);
    mainRef.current?.focus();
  }, []);

  const handleDismissWallet = useCallback(() => {
    setIsWalletOpen(false);
  }, []);

  const handleConfirmWallet = useCallback(() => {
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
          userLocationRef.current = outcome.userLocation;
          setUserLocation(outcome.userLocation);
          saveSessionLocation(outcome.userLocation);
        }
        if (isCurrent) {
          updateViewField('sortMode', setSortMode, 'closest');
          setLocationNotice(null);
        }
      } else if (isCurrent) {
        if (result.kind === 'denied' || result.kind === 'unavailable') {
          clearSessionLocation();
          userLocationRef.current = null;
          setUserLocation(null);
          updateViewField('sortMode', setSortMode, 'top-reward', undefined, {
            scrollToTop: false,
          });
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
    clearSessionLocation();
    userLocationRef.current = null;
    setUserLocation(null);
    updateViewField('sortMode', setSortMode, 'top-reward');
    setLocationNotice(null);
  };

  const handleNearMeClick = () => {
    if (effectiveSortMode === 'closest') {
      handleClearLocation();
      return;
    }
    if (userLocation !== null) {
      updateViewField('sortMode', setSortMode, 'closest');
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
    } else {
      locationRequestIdRef.current += 1;
    }
    updateViewField('sortMode', setSortMode, nextMode);
  };

  const handleResetFilters = () => {
    userChangedNeighborhoodRef.current = true;
    locationRequestIdRef.current += 1;
    syncStaleViewStateBeforeWrite(RESETTABLE_VIEW_FIELDS);
    const current = currentFilterValuesRef.current;
    // Mirrors RESETTABLE_VIEW_FIELDS: isRentDay is intentionally excluded because
    // handleResetFilters does not reset Rent Day, so checking it here would arm
    // pendingFilterScrollResetRef without re-running the filter effect.
    const hasResettableFilterChange =
      current.searchQuery !== '' ||
      current.selectedCuisine !== 'All' ||
      current.selectedNeighborhood !== 'All' ||
      current.openNowOnly !== false ||
      current.includeUnverifiedHours !== false ||
      current.platformFilter !== 'all' ||
      current.sortMode !== 'top-reward' ||
      current.includeUnverifiedBilt !== false;
    if (hasResettableFilterChange) {
      pendingFilterScrollResetRef.current = true;
    }
    setSearchQuery('');
    setSelectedCuisine('All');
    setSelectedNeighborhood('All');
    setOpenNowOnly(false);
    setIncludeUnverifiedHours(false);
    setSavedOnly(false);
    setPlatformFilter('all');
    setSortMode('top-reward');
    setIncludeUnverifiedBilt(false);
    setLocationNotice(null);
    persistViewDelta(RESETTABLE_VIEW_FIELDS, {
      searchQuery: '',
      selectedCuisine: 'All',
      selectedNeighborhood: 'All',
      openNowOnly: false,
      includeUnverifiedHours: false,
      platformFilter: 'all',
      sortMode: 'top-reward',
      includeUnverifiedBilt: false,
    });
  };

  const handleRelaxFilter = (kind: RelaxableFilterKind) => {
    mainRef.current?.focus();
    switch (kind) {
      case 'includeUnverifiedHours':
        updateViewField('includeUnverifiedHours', setIncludeUnverifiedHours, true);
        break;
      case 'openNow':
        updateViewField('openNowOnly', setOpenNowOnly, false);
        break;
      case 'unverifiedBilt':
        updateViewField('includeUnverifiedBilt', setIncludeUnverifiedBilt, true);
        break;
      case 'neighborhood':
        handleNeighborhoodChange('All');
        break;
      case 'cuisine':
        handleCuisineChange('All');
        break;
      case 'platform':
        handlePlatformFilterChange('all');
        break;
      case 'search':
        handleSearchChange('');
        break;
    }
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
        ...prev.filter(
          (entry) =>
            !((entry.kind === 'hide' || entry.kind === 'unhide-single') && entry.id === id)
        ),
        { kind: 'hide', id, name: venue.name, actionId },
      ]);
      announceFeedStatus(`Hidden "${venue.name}"`);
    }
  }, [announceFeedStatus, resolvedVenues]);

  const handleFlagVenue = useCallback((venue: Venue) => {
    setFeedbackTarget({ surface: 'venue-card', venue });
  }, []);

  const handleToggleSave = useCallback((id: string) => {
    setSavedIds((prev) => toggleSavedVenue(id, prev));
  }, []);

  const handleFlagVenueFromDetail = useCallback((venue: Venue) => {
    setDetailVenue(null);
    setFeedbackTarget({ surface: 'venue-detail', venue });
  }, []);

  const handleShowDetails = useCallback((venue: Venue) => {
    setDetailVenue(venue);
  }, []);

  const handleSelectVenueSuggestion = useCallback(
    (venue: Venue) => {
      handleRecordRecentSearch(venue.name);
      handleShowDetails(venue);
    },
    [handleRecordRecentSearch, handleShowDetails]
  );

  // Undo action (LIFO for single-venue hides, single unhides, and batch unhides)
  const handleUndo = () => {
    const top = undoStack[undoStack.length - 1];
    if (!top || lastUndoneActionIdRef.current === top.actionId) return;
    if (top.kind === 'hide' && !hiddenIdSet.has(top.id)) {
      setUndoStack((prev) => {
        const next = prev.filter(
          (entry) => entry.kind !== 'hide' || hiddenIdSet.has(entry.id)
        );
        return next.length === prev.length ? prev : next;
      });
      clearFeedStatus();
      return;
    }
    lastUndoneActionIdRef.current = top.actionId;
    setUndoStack((prev) => prev.filter((entry) => entry.actionId !== top.actionId));
    if (top.kind === 'hide') {
      setHiddenIds((prev) => unhideVenue(top.id, prev));
      announceFeedStatus(`Restored "${top.name}"`);
      setPendingFeedFocus({ type: 'venue', id: top.id });
    } else if (top.kind === 'unhide-single') {
      const hiddenIndex = visibleVenueIdsRef.current.indexOf(top.id);
      setHiddenIds((prev) => hideVenue(top.id, prev));
      announceFeedStatus(`Re-hid "${top.name}"`);
      setPendingFeedFocus({ type: 'index', index: hiddenIndex !== -1 ? hiddenIndex : 0 });
    } else {
      setHiddenIds((prev) => restoreHiddenVenues(top.ids, prev));
      announceFeedStatus(
        `Re-hid ${top.ids.length} ${top.ids.length === 1 ? 'place' : 'places'}`
      );
      setPendingFeedFocus({ type: 'index', index: 0 });
    }
  };

  const handleDismissUndo = useCallback(() => {
    setUndoStack([]);
    clearFeedStatus();
  }, [clearFeedStatus]);

  // Unhide action
  const handleUnhideVenue = (id: string) => {
    if (!hiddenIdSet.has(id)) return;
    const venue = resolvedVenues.find((v) => v.id === id);
    const remainingCount = hiddenIds.filter((hiddenId) => hiddenId !== id).length;
    setHiddenIds((prev) => unhideVenue(id, prev));
    if (venue) {
      undoActionIdRef.current += 1;
      const actionId = undoActionIdRef.current;
      setUndoStack((prev) => [
        ...prev.filter(
          (entry) =>
            !((entry.kind === 'hide' || entry.kind === 'unhide-single') && entry.id === id)
        ),
        { kind: 'unhide-single', id, name: venue.name, actionId },
      ]);
      announceFeedStatus(`Restored "${venue.name}"`);
    } else {
      setUndoStack((prev) =>
        prev.filter((entry) => !(entry.kind === 'hide' && entry.id === id))
      );
    }
    if (remainingCount === 0) {
      setIsModalOpen(false);
      setHiddenModalMatchingIds(undefined);
      setPendingFeedFocus({ type: 'venue', id });
    }
  };

  const handleUnhideMatchingVenues = (ids: string[]) => {
    const idsToUnhide = ids.filter((id) => hiddenIdSet.has(id));
    if (idsToUnhide.length === 0) return;
    const unhideSet = new Set(idsToUnhide);
    setHiddenIds((prev) => unhideVenues(idsToUnhide, prev));
    undoActionIdRef.current += 1;
    const actionId = undoActionIdRef.current;
    setUndoStack((prev) => [
      ...prev.filter((entry) => !(entry.kind === 'hide' && unhideSet.has(entry.id))),
      { kind: 'unhide-batch', ids: idsToUnhide, source: 'empty-state', actionId },
    ]);
    announceFeedStatus(formatRestoredPlacesMessage(idsToUnhide.length));
    setPendingFeedFocus({ type: 'first-of', ids: idsToUnhide });
  };

  const handleOpenHiddenModal = (matchingIds?: string[]) => {
    setHiddenModalMatchingIds(matchingIds && matchingIds.length > 0 ? matchingIds : undefined);
    setIsModalOpen(true);
  };

  const handleCloseHiddenModal = () => {
    setIsModalOpen(false);
    setHiddenModalMatchingIds(undefined);
  };

  // Restore all hidden action (undoable via UndoToast)
  const handleRestoreAll = () => {
    const idsToRestore = knownVenueIds
      ? hiddenIds.filter((id) => knownVenueIds.has(id))
      : [...hiddenIds];
    const updated = resetHiddenVenues();
    setHiddenIds(updated);
    setIsModalOpen(false);
    setHiddenModalMatchingIds(undefined);
    if (idsToRestore.length > 0) {
      undoActionIdRef.current += 1;
      const actionId = undoActionIdRef.current;
      setUndoStack((prev) => [
        ...prev.filter((entry) => entry.kind !== 'hide'),
        { kind: 'unhide-batch', ids: idsToRestore, source: 'restore-all', actionId },
      ]);
      announceFeedStatus(formatRestoredPlacesMessage(idsToRestore.length));
      setPendingFeedFocus({ type: 'first-of', ids: idsToRestore });
    } else {
      setUndoStack([]);
    }
  };

  const hiddenIdSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const savedIdSet = useMemo(() => new Set(savedIds), [savedIds]);
  const visibleSavedCount = useMemo(
    () => resolvedVenues.reduce((count, v) => count + (savedIdSet.has(v.id) && !hiddenIdSet.has(v.id) ? 1 : 0), 0),
    [resolvedVenues, savedIdSet, hiddenIdSet]
  );
  const hiddenSavedIds = useMemo(
    () => resolvedVenues.filter((v) => savedIdSet.has(v.id) && hiddenIdSet.has(v.id)).map((v) => v.id),
    [resolvedVenues, savedIdSet, hiddenIdSet]
  );

  const venueRankedStacks = useMemo(() => {
    const passNow = new Date();
    const walletContext = prepareWalletContext(cards, isRentDay, valuations, passNow);
    const options = {
      asOf: CATALOG_AS_OF,
      now: passNow,
      walletContext,
      includeUnverifiedBilt,
      tipPercent,
      inKindCreditDiscountPct,
      enabledPrograms: enabledProgramSet,
    };
    const stacks = new Map<string, Recommendation[]>();
    for (const venue of resolvedVenues) {
      stacks.set(venue.id, calculateRankedStacks(venue, cards, isRentDay, valuations, options));
    }
    return stacks;
  }, [resolvedVenues, cards, isRentDay, valuations, includeUnverifiedBilt, tipPercent, inKindCreditDiscountPct, enabledProgramSet]);

  const searchSuggestions = useMemo(() => {
    return getGroupedSearchSuggestions(searchSuggestionIndex, deferredSearchQuery, {
      hiddenIdSet,
      getVenueReward: (venueId) => {
        const ranked = venueRankedStacks.get(venueId);
        if (!ranked) return undefined;
        const { stack } = selectScopedStack(ranked, platformFilter);
        return {
          effectiveValue: stack.effectiveValue,
          rawPercentValue: stack.rawPercentValue,
        };
      },
    });
  }, [searchSuggestionIndex, deferredSearchQuery, hiddenIdSet, venueRankedStacks, platformFilter]);

  // Filtered & Sorted Venues
  const { filteredVenues, excludedUnverifiedHoursCount } = useMemo(() => {
    const searchTokens = tokenizeSearchQuery(deferredSearchQuery);
    const hasSearchQuery = searchTokens.length > 0;
    const normalizedSearchQuery = hasSearchQuery ? normalizeSearchQuery(deferredSearchQuery) : '';
    const staticCriteria = {
      hiddenIdSet,
      selectedCuisine,
      selectedNeighborhood,
      platformFilter,
      includeUnverifiedBilt,
    };
    const result: Array<FilteredVenueItem & { relevanceTier: number }> = [];
    let excludedUnverified = 0;

    for (const venue of resolvedVenues) {
      if (savedOnly && !savedIdSet.has(venue.id)) continue;
      if (
        !matchesVenueStaticFilters(
          venue,
          staticCriteria,
          searchTokens,
          venueSearchIndex
        )
      ) {
        continue;
      }

      // Open now check (single Date per filter pass; optionally include unverified placeholder hours)
      const estimatedHours = hasEstimatedHours(venue);
      const isOpen = !estimatedHours && isOpenNow(venue.hours, now);
      if (openNowOnly) {
        if (estimatedHours) {
          if (!includeUnverifiedHours) {
            excludedUnverified += 1;
            continue;
          }
        } else if (!isOpen) {
          continue;
        }
      }

      const distance =
        userLocation && hasReliableCoordinates(venue)
          ? calculateDistance(userLocation.lat, userLocation.lng, venue.lat, venue.lng)
          : undefined;
      const rankedStacks = venueRankedStacks.get(venue.id)!;
      const { stack, higherOverallStack } = selectScopedStack(rankedStacks, platformFilter);
      const relevanceTier = hasSearchQuery
        ? getVenueSearchRelevanceTier(
            venue,
            normalizedSearchQuery,
            searchTokens,
            venueSearchIndex.get(venue),
            true
          )
        : 0;
      result.push({ venue, distance, stack, higherOverallStack, isOpen, relevanceTier });
    }

    // Sorting
    result.sort((a, b) => compareVenuesForSortMode(a, b, effectiveSortMode, hasSearchQuery));

    return { filteredVenues: result, excludedUnverifiedHoursCount: excludedUnverified };
  }, [
    resolvedVenues,
    hiddenIdSet,
    savedIdSet,
    savedOnly,
    openNowOnly,
    includeUnverifiedHours,
    selectedCuisine,
    selectedNeighborhood,
    platformFilter,
    includeUnverifiedBilt,
    deferredSearchQuery,
    userLocation,
    venueRankedStacks,
    effectiveSortMode,
    now,
  ]);

  const biltScopeCounts = useMemo(() => {
    if (platformFilter !== 'Bilt') return null;
    const searchTokens = tokenizeSearchQuery(deferredSearchQuery);
    const staticCriteria = {
      hiddenIdSet,
      selectedCuisine,
      selectedNeighborhood,
      platformFilter: 'Bilt',
      includeUnverifiedBilt: true,
    };
    let verifiedCount = 0;
    let unverifiedCount = 0;
    for (const venue of resolvedVenues) {
      if (savedOnly && !savedIdSet.has(venue.id)) continue;
      if (
        !matchesVenueStaticFilters(
          venue,
          staticCriteria,
          searchTokens,
          venueSearchIndex
        )
      ) {
        continue;
      }
      if (openNowOnly) {
        const estimatedHours = hasEstimatedHours(venue);
        if (estimatedHours ? !includeUnverifiedHours : !isOpenNow(venue.hours, now)) {
          continue;
        }
      }
      if (isVerifiedBilt(venue.bilt)) {
        verifiedCount += 1;
      } else {
        unverifiedCount += 1;
      }
    }
    return { verifiedCount, unverifiedCount };
  }, [
    resolvedVenues,
    platformFilter,
    hiddenIdSet,
    savedIdSet,
    savedOnly,
    selectedCuisine,
    selectedNeighborhood,
    deferredSearchQuery,
    openNowOnly,
    includeUnverifiedHours,
    now,
  ]);

  const emptyStateRecovery = useMemo(() => {
    if (isCatalogLoading || catalogError || filteredVenues.length > 0 || savedOnly) return null;
    return computeEmptyStateRecovery(
      resolvedVenues,
      {
        hiddenIdSet,
        selectedCuisine,
        selectedNeighborhood,
        platformFilter,
        searchQuery: deferredSearchQuery,
        openNowOnly,
        includeUnverifiedHours,
        includeUnverifiedBilt,
      },
      now,
      venueSearchIndex,
      (venue, currentNow) => !hasEstimatedHours(venue) && isOpenNow(venue.hours, currentNow)
    );
  }, [
    isCatalogLoading,
    catalogError,
    resolvedVenues,
    filteredVenues.length,
    savedOnly,
    hiddenIdSet,
    selectedCuisine,
    selectedNeighborhood,
    platformFilter,
    includeUnverifiedBilt,
    deferredSearchQuery,
    openNowOnly,
    includeUnverifiedHours,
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
      const links = mainRef.current?.querySelectorAll<HTMLElement>('[data-venue-primary-link]');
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

    if (pendingFeedFocus.type === 'first-of') {
      const targetSet = new Set(pendingFeedFocus.ids);
      const currentVisibleIds = visibleVenueIdsRef.current;
      const matchedId = currentVisibleIds.find((id) => targetSet.has(id));
      const fallbackId = matchedId ?? currentVisibleIds[0];
      const link = fallbackId ? findVenuePrimaryLink(fallbackId) : null;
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
      if (primaryRecoveryActionRef.current?.isConnected) {
        primaryRecoveryActionRef.current.focus();
      } else if (resetFiltersButtonRef.current?.isConnected) {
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
  const isAnyModalOpen = Boolean(detailVenue || isModalOpen || isWalletOpen || feedbackTarget || quickStackTarget);
  const stickyChromeRef = useRef<HTMLDivElement>(null);
  const locationNoticeRef = useRef<HTMLDivElement>(null);
  const locationNoticePrevFocusRef = useRef<HTMLElement | null>(null);
  useStickyChromeOffset(stickyChromeRef);
  const mapFilterKey = `${deferredSearchQuery}|${selectedCuisine}|${selectedNeighborhood}|${platformFilter}|${openNowOnly}|${includeUnverifiedHours}|${savedOnly}`;
  const hasActiveMapFilters =
    deferredSearchQuery.trim() !== '' ||
    selectedCuisine !== 'All' ||
    selectedNeighborhood !== 'All' ||
    platformFilter !== 'all' ||
    openNowOnly ||
    savedOnly;

  const handleToggleCharacterShortcuts = () => {
    const next = !characterShortcutsEnabled;
    setCharacterShortcutsEnabled(next);
    saveKeyboardShortcutsEnabled(next);
  };

  const effectiveViewMode: ViewMode = isDesktop ? viewMode : 'cards';
  useFeedKeyboardNav({
    mainRef,
    searchInputRef,
    visibleVenues,
    isModalOpen: isAnyModalOpen,
    onOpenDetails: handleShowDetails,
    enableCharacterShortcuts: characterShortcutsEnabled,
  });

  const handleLocationNoticeFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const prevTarget = e.relatedTarget as HTMLElement | null;
    if (
      prevTarget &&
      typeof prevTarget.focus === 'function' &&
      !e.currentTarget.contains(prevTarget)
    ) {
      locationNoticePrevFocusRef.current = prevTarget;
    }
  };

  const handleDismissLocationNotice = () => {
    const noticeEl = locationNoticeRef.current;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const wasFocusedInside = Boolean(noticeEl && activeEl && noticeEl.contains(activeEl));
    const prevFocus = locationNoticePrevFocusRef.current;
    locationNoticePrevFocusRef.current = null;
    setLocationNotice(null);

    if (wasFocusedInside) {
      restoreFocusWithFallback([prevFocus, mainRef.current], {
        excludedContainer: noticeEl,
        preventScroll: true,
      });
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0E14] text-slate-100 flex flex-col font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3.5 focus:py-2 rounded-lg bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg focus:outline-hidden focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0B0E14]"
      >
        Skip to main content
      </a>

      <div ref={stickyChromeRef} data-sticky-chrome className="sm:sticky sm:top-0 z-40">
        {/* Top Header */}
        <Header
          isNearMeActive={effectiveSortMode === 'closest'}
          locationLoading={locationLoading}
          onLocateMe={handleNearMeClick}
          isRentDay={isRentDay}
          isBiltEnabled={canUseRentDay}
          activeCardCount={activeCardCount}
          hiddenCount={hiddenVenuesList.length}
          onOpenHiddenModal={() => handleOpenHiddenModal()}
          onOpenWalletModal={() => setIsWalletOpen(true)}
          onOpenQuickStack={() => setQuickStackTarget({})}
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
          includeUnverifiedHours={includeUnverifiedHours}
          onToggleIncludeUnverifiedHours={handleToggleIncludeUnverifiedHours}
          excludedUnverifiedHoursCount={excludedUnverifiedHoursCount}
          savedOnly={savedOnly}
          savedCount={visibleSavedCount}
          onToggleSavedOnly={() => setSavedOnly((prev) => !prev)}
          platformFilter={platformFilter}
          onPlatformFilterChange={handlePlatformFilterChange}
          sortMode={effectiveSortMode}
          onSortModeChange={handleSortModeChange}
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={
            platformFilter === 'Bilt' ? undefined : handleToggleIncludeUnverifiedBilt
          }
          locationLoading={locationLoading}
          onResetFilters={handleResetFilters}
          suggestions={searchSuggestions}
          recentSearches={recentSearches}
          onSelectVenueSuggestion={handleSelectVenueSuggestion}
          onSelectNeighborhoodSuggestion={handleSelectNeighborhoodSuggestion}
          onSelectCuisineSuggestion={handleSelectCuisineSuggestion}
          onSelectTagSuggestion={handleSelectTagOrRecentSearch}
          onSelectRecentSearch={handleSelectTagOrRecentSearch}
          onRemoveRecentSearch={handleRemoveRecentSearch}
          onClearRecentSearches={handleClearRecentSearches}
          onSubmitSearch={handleRecordRecentSearch}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          displayMode={displayMode}
          onDisplayModeChange={setDisplayMode}
          searchInputRef={searchInputRef}
          characterShortcutsEnabled={characterShortcutsEnabled}
        />

        {locationNotice && (
          <div className="px-4 py-2 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90">
            <div
              ref={locationNoticeRef}
              role="status"
              aria-live="polite"
              onFocus={handleLocationNoticeFocus}
              className="max-w-2xl mx-auto w-full text-xs text-amber-200/95 bg-amber-950/35 border border-amber-700/40 rounded-lg px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2"
            >
              <span className="min-w-0 leading-snug text-pretty">{locationNotice.message}</span>
              <div className="flex items-center gap-2 shrink-0">
                {locationNotice.canRetry && (
                  <button
                    type="button"
                    onClick={handleLocateMe}
                    disabled={locationLoading}
                    aria-busy={locationLoading}
                    className="shrink-0 whitespace-nowrap font-bold text-amber-200 hover:text-amber-100 underline underline-offset-2 rounded disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDismissLocationNotice}
                  aria-label="Dismiss location notice"
                  className="min-w-6 min-h-6 inline-flex items-center justify-center rounded text-amber-300/80 hover:text-amber-100 hover:bg-amber-900/40 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Feed */}
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        className={`flex-1 p-4 max-w-7xl w-full mx-auto focus:outline-none ${
          displayMode === 'map' ? 'pb-8' : 'pb-24'
        }`}
      >
        {!walletConfirmed && (
          <WalletOnboardingBanner
            cards={activeCards}
            onCustomize={() => setIsWalletOpen(true)}
            onConfirmDefaults={handleConfirmWalletDefaults}
          />
        )}
        {platformFilter === 'Bilt' && biltScopeCounts && (
          <div
            data-bilt-scope-bar
            className="mb-3 bg-[#111827] border border-slate-800/90 rounded-lg px-3.5 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="tabular-nums text-pretty">
                {includeUnverifiedBilt ? (
                  <>
                    Showing <strong className="font-semibold text-white">{biltScopeCounts.verifiedCount.toLocaleString()}</strong> verified +{' '}
                    <strong className="font-semibold text-amber-200">{biltScopeCounts.unverifiedCount.toLocaleString()}</strong> unverified Bilt Dining spots
                  </>
                ) : (
                  <>
                    Showing <strong className="font-semibold text-white">{biltScopeCounts.verifiedCount.toLocaleString()}</strong> verified Bilt Dining{' '}
                    {biltScopeCounts.verifiedCount === 1 ? 'spot' : 'spots'}
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              aria-pressed={includeUnverifiedBilt}
              onClick={handleToggleIncludeUnverifiedBilt}
              title="Also show unverified Bilt Dining listings that require checking enrollment in the Bilt app"
              className={`px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-7 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                includeUnverifiedBilt
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/25'
                  : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700/80 text-slate-300 hover:text-white'
              }`}
            >
              Include unverified Bilt
              {!includeUnverifiedBilt && biltScopeCounts.unverifiedCount > 0
                ? ` (+${biltScopeCounts.unverifiedCount.toLocaleString()})`
                : ''}
            </button>
          </div>
        )}
        <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1 flex-wrap gap-1">
          <span role="status" aria-live="polite" aria-atomic="true" className="tabular-nums">
            {isCatalogLoading ? 'Loading NYC dining spots…' : catalogError ? 'Could not load dining spots' : (
              <>
                {displayMode === 'map' ? (
                  mapAreaCount !== null ? (
                    <>
                      Showing <strong className="text-slate-200">{mapAreaCount.toLocaleString()}</strong> of{' '}
                      <strong className="text-slate-200">{filteredVenues.length.toLocaleString()}</strong>{' '}
                      {savedOnly ? 'saved spots' : 'spots'} in map area ·
                    </>
                  ) : (
                    <>
                      Showing <strong className="text-slate-200">{filteredVenues.length.toLocaleString()}</strong>{' '}
                      {savedOnly ? 'saved spots' : 'spots'} on map ·
                    </>
                  )
                ) : (
                  <>
                    Showing <strong className="text-slate-200">{Math.min(visibleCount, filteredVenues.length)}</strong> of{' '}
                    <strong className="text-slate-200">{filteredVenues.length}</strong> {savedOnly ? 'saved spots' : 'spots'}
                  </>
                )}
            {effectiveSortMode === 'closest'
              ? ' sorted by proximity'
              : platformFilter !== 'all'
                ? ` sorted by highest ${getPlatformDisplayName(platformFilter)} reward`
                : ' sorted by highest reward'}
              </>
            )}
          </span>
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
            <button
              type="button"
              aria-pressed={characterShortcutsEnabled}
              onClick={handleToggleCharacterShortcuts}
              title={
                characterShortcutsEnabled
                  ? 'Single-key shortcuts (/, j, k) are on. Click to turn off (Ctrl/Cmd+K search stays on).'
                  : 'Single-key shortcuts (/, j, k) are off. Click to turn on (Ctrl/Cmd+K search stays on).'
              }
              className={`inline-flex items-center gap-1.5 min-h-6 px-2 py-0.5 rounded-md border text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                characterShortcutsEnabled
                  ? 'bg-[#141923] border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Keyboard className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Shortcuts: {characterShortcutsEnabled ? 'On' : 'Off'}</span>
            </button>
          </div>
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
          savedOnly ? (
            <div className="text-center py-16 px-4 bg-zinc-900/50 border border-zinc-800 rounded-2xl mt-4">
              <Bookmark className="w-8 h-8 text-zinc-600 mx-auto mb-3" aria-hidden="true" />
              <h2 className="text-base font-semibold text-white text-balance">
                {savedIds.length === 0
                  ? 'No saved spots yet'
                  : visibleSavedCount === 0 && hiddenSavedIds.length > 0
                    ? hiddenSavedIds.length === 1
                      ? 'Your saved spot is hidden'
                      : 'All saved spots are hidden'
                    : visibleSavedCount === 0
                      ? 'Saved spots unavailable'
                      : 'No saved spots match your filters'}
              </h2>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto text-pretty">
                {savedIds.length === 0
                  ? 'Tap the bookmark icon on any restaurant to save it here for quick access.'
                  : visibleSavedCount === 0 && hiddenSavedIds.length > 0
                    ? hiddenSavedIds.length === 1
                      ? '1 saved restaurant is currently hidden. Open Hidden Places to unhide it.'
                      : `${hiddenSavedIds.length} saved restaurants are currently hidden. Open Hidden Places to unhide them.`
                    : visibleSavedCount === 0
                      ? 'Your saved restaurants are no longer in the current catalog. Browse all spots to save new ones.'
                      : 'Try toggling off "Open Now", clearing your search, or viewing all spots.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {visibleSavedCount === 0 && hiddenSavedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleOpenHiddenModal(hiddenSavedIds)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    View Hidden Places
                  </button>
                )}
                <button
                  ref={resetFiltersButtonRef}
                  type="button"
                  onClick={() => {
                    mainRef.current?.focus();
                    handleResetFilters();
                  }}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 rounded-xl transition-colors duration-150 inline-flex items-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset All Filters
                </button>
              </div>
            </div>
          ) : emptyStateRecovery ? (
            <EmptyStateRecovery
              recovery={emptyStateRecovery}
              hiddenCount={hiddenVenuesList.length}
              onRelaxFilter={handleRelaxFilter}
              onUnhideMatching={handleUnhideMatchingVenues}
              onOpenHiddenModal={handleOpenHiddenModal}
              onResetAllFilters={() => {
                mainRef.current?.focus();
                handleResetFilters();
              }}
              searchQuery={searchQuery}
              onOpenQuickStack={(query) => setQuickStackTarget({ query })}
              primaryActionButtonRef={primaryRecoveryActionRef}
              resetFiltersButtonRef={resetFiltersButtonRef}
            />
          ) : null
        ) : displayMode === 'map' ? (
          <MapErrorBoundary onReturnToList={() => setDisplayMode('list')}>
            <Suspense
              fallback={
                <div
                  role="status"
                  aria-live="polite"
                  className="w-full h-[calc(100dvh-14.5rem)] min-h-[460px] sm:min-h-[540px] rounded-xl border border-slate-800 bg-[#0b111c] flex items-center justify-center text-xs text-slate-400"
                >
                  Loading interactive map...
                </div>
              }
            >
              <VenueMapView
                venues={filteredVenues}
                totalCatalogCount={resolvedVenues.length}
                hasActiveFilters={hasActiveMapFilters}
                userLocation={userLocation}
                userCards={cards}
                isRentDay={isRentDay}
                filterKey={mapFilterKey}
                onAreaCountChange={setMapAreaCount}
                onHideVenue={handleHideVenue}
                onFlagVenue={handleFlagVenue}
                onShowDetails={handleShowDetails}
                onSwitchToList={() => setDisplayMode('list')}
                asOf={CATALOG_AS_OF}
                now={now}
              />
            </Suspense>
          </MapErrorBoundary>
        ) : (
          <div className="space-y-4">
            {effectiveViewMode === 'table' ? (
              <VenueCompareTable
                items={visibleVenues}
                onShowDetails={handleShowDetails}
                onHideVenue={handleHideVenue}
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {visibleVenues.map(({ venue, distance, stack, higherOverallStack, isOpen }) => (
                  <VenueCard
                    key={venue.id}
                    venue={venue}
                    userCards={cards}
                    isRentDay={isRentDay}
                    includeUnverifiedBilt={includeUnverifiedBilt}
                    valuations={valuations}
                    inKindCreditDiscountPct={inKindCreditDiscountPct}
                    tipPercent={tipPercent}
                    distance={distance}
                    stack={stack}
                    higherOverallStack={higherOverallStack}
                    isOpen={isOpen}
                    isSaved={savedIdSet.has(venue.id)}
                    onToggleSave={handleToggleSave}
                    onHideVenue={handleHideVenue}
                    onFlagVenue={handleFlagVenue}
                    onShowDetails={handleShowDetails}
                    asOf={CATALOG_AS_OF}
                    now={now}
                  />
                ))}
              </div>
            )}

            {filteredVenues.length > visibleCount && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => Math.min(prev + 40, filteredVenues.length))}
                  className="w-full py-3.5 bg-[#141923] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold tracking-wide uppercase text-slate-200 hover:text-white rounded-xl transition-[color,background-color,transform] duration-150 motion-safe:active:scale-[0.99] shadow-sm flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums"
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

      {/* Page Footer with global Improve feedback link */}
      <footer className="border-t border-slate-800/80 py-6 px-4 text-center">
        <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>Dining Arbitrage NYC</span>
          <button
            ref={improveButtonRef}
            type="button"
            onClick={() => setFeedbackTarget({ surface: 'header' })}
            aria-label="Improve"
            title="Improve app / report an issue"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Improve app / report an issue</span>
          </button>
        </div>
      </footer>

      {/* Persistent polite live region for hide/undo status updates */}
      <LiveRegionAnnouncer announcement={feedStatus} />

      {/* Floating Back to top */}
      <BackToTopButton
        hasUndoToast={activeUndo !== null}
        hidden={isAnyModalOpen}
        focusTargetRef={mainRef}
      />

      {/* Undo Toast */}
      {activeUndo && (
        <UndoToast
          message={
            activeUndo.kind === 'hide'
              ? `Hidden "${activeUndo.name}"`
              : activeUndo.kind === 'unhide-single'
                ? `Restored "${activeUndo.name}"`
                : formatRestoredPlacesMessage(activeUndo.ids.length)
          }
          variant={activeUndo.kind === 'hide' ? 'hide' : 'restore'}
          onUndo={handleUndo}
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
        includeUnverifiedBilt={includeUnverifiedBilt}
        valuations={valuations}
        inKindCreditDiscountPct={inKindCreditDiscountPct}
        tipPercent={tipPercent}
        rankedStacks={detailRankedStacks}
        activePlatformFilter={platformFilter}
        enabledPrograms={enabledProgramSet}
        onTestLiveRates={(venue) => {
          setDetailVenue(null);
          setQuickStackTarget({ venue });
        }}
        isSaved={detailVenue ? savedIdSet.has(detailVenue.id) : false}
        onToggleSave={handleToggleSave}
        onClose={() => setDetailVenue(null)}
        asOf={CATALOG_AS_OF}
        now={now}
        onFlagVenue={handleFlagVenueFromDetail}
      />
      <QuickStackCheckModal
        isOpen={quickStackTarget !== null}
        onClose={() => setQuickStackTarget(null)}
        userCards={cards}
        isRentDay={isRentDay}
        valuations={valuations}
        tipPercent={tipPercent}
        initialVenue={quickStackTarget?.venue ?? null}
        initialQuery={quickStackTarget?.query ?? ''}
      />
      <HiddenPlacesModal
        isOpen={isModalOpen}
        onClose={handleCloseHiddenModal}
        hiddenVenues={hiddenVenuesList}
        matchingIds={hiddenModalMatchingIds}
        onUnhide={handleUnhideVenue}
        onRestoreAll={handleRestoreAll}
        fallbackFocusRef={improveButtonRef}
      />

      {/* Wallet Settings Modal */}
      <WalletModal
        isOpen={isWalletOpen}
        onDismiss={handleDismissWallet}
        onConfirm={handleConfirmWallet}
        walletConfirmed={walletConfirmed}
        cards={cards}
        valuations={valuations}
        inKindCreditDiscountPct={inKindCreditDiscountPct}
        tipPercent={tipPercent}
        onToggleCard={handleToggleCard}
        enabledPrograms={enabledProgramSet}
        onToggleProgram={handleToggleProgram}
        onUpdateCardMultiplier={handleUpdateCardMultiplier}
        onAddCustomCard={handleAddCustomCard}
        onDeleteCustomCard={handleDeleteCustomCard}
        onClearAllCards={handleClearAllCards}
        onResetDefaultCards={handleResetDefaultCards}
        onUpdateValuations={handleUpdateValuations}
        onUpdateInKindCreditDiscount={handleUpdateInKindCreditDiscount}
        isRentDay={isRentDay && canUseRentDay}
        onToggleRentDay={handleToggleRentDay}
        rentDayOfferLive={rentDayOfferLive}
        now={now}
        onUpdateTipPercent={handleUpdateTipPercent}
      />

      {/* Improve / Flag Feedback Modal */}
      <ImproveModal
        isOpen={feedbackTarget !== null}
        onClose={() => setFeedbackTarget(null)}
        app={FEEDBACK_APP_ID}
        surface={feedbackTarget?.surface ?? 'header'}
        itemId={
          feedbackTarget && feedbackTarget.surface !== 'header'
            ? feedbackTarget.venue.id || feedbackTarget.venue.name
            : 'global'
        }
        itemLabel={
          feedbackTarget && feedbackTarget.surface !== 'header'
            ? feedbackTarget.venue.name
            : undefined
        }
        itemMeta={
          feedbackTarget && feedbackTarget.surface !== 'header'
            ? `${normalizeNeighborhood(feedbackTarget.venue.neighborhood)} · ${feedbackTarget.venue.cuisine}`
            : undefined
        }
      />
    </div>
  );
};
