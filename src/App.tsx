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
import { EmptyStateRecovery, RelaxableFilterKind } from './components/EmptyStateRecovery';
import { useStickyChromeOffset } from './hooks/useStickyChromeOffset';
import { VENUES, USER_CARDS } from './data/venues';
import { CuisineType, Neighborhood, SortMode, CardProfile, Venue, Recommendation, PointValuations } from './types';
import { isOpenNow, isNycRentDay, calculateDistance, calculateRankedStacks, prepareWalletContext, selectScopedStack, getPlatformDisplayName } from './utils/calculator';
import { computeEmptyStateRecovery, matchesVenueStaticFilters } from './utils/emptyStateRecovery';
import { FEEDBACK_APP_ID } from './utils/feedback';
import { locationOutcome, requestLocation, resolveEffectiveSortMode } from './utils/location';
import { buildNeighborhoodOptions } from './utils/neighborhoods';
import { buildVenueSearchText, tokenizeSearchQuery } from './utils/search';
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
import { buildShareUrl, copyUrlToClipboard, parseUrlState, serializeUrlState, shareOrCopyUrl } from './utils/urlState';
import { X, CheckCircle2, AlertCircle } from 'lucide-react';

const SHARE_TOAST_DURATION_MS = 3500;

const NEIGHBORHOOD_OPTIONS = buildNeighborhoodOptions(VENUES);
const KNOWN_VENUE_IDS = new Set<string>(VENUES.map((v) => v.id));

const VENUE_SEARCH_TEXT = new Map<string, string>(
  VENUES.map((v) => [v.id, buildVenueSearchText(v)])
);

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

export const App: React.FC = () => {
  // Rent Day default calculation (1st of current month in America/New_York)
  const [initialDate] = useState(() => new Date());
  const isActualRentDay = isNycRentDay(initialDate);

  // Lazily hydrate unified view state and URL query state once before first render.
  // Valid URL parameters take precedence over localStorage without overwriting it.
  const [initialViewState] = useState(() =>
    loadViewState(NEIGHBORHOOD_OPTIONS, isActualRentDay, initialDate)
  );
  const [initialUrl] = useState(() =>
    parseUrlState(
      typeof window !== 'undefined' ? window.location.search : '',
      NEIGHBORHOOD_OPTIONS,
      VENUES
    )
  );
  const [initialViewStateRaw] = useState(() => readRawViewState());
  const dirtyViewFieldsRef = useRef<Set<ViewStateField>>(new Set());
  const lastKnownViewStateRawRef = useRef<string | null>(initialViewStateRaw);

  // State
  const [searchQuery, setSearchQuery] = useState(() =>
    initialUrl.hasValidUrlQuery ? initialUrl.searchQuery : initialViewState.searchQuery
  );
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedCuisine, setSelectedCuisine] = useState<CuisineType>(() =>
    initialUrl.hasValidUrlCuisine ? initialUrl.selectedCuisine : initialViewState.selectedCuisine
  );
  const [selectedNeighborhood, setSelectedNeighborhood] = useState<Neighborhood>(() =>
    initialUrl.hasValidUrlArea
      ? initialUrl.selectedNeighborhood
      : initialViewState.selectedNeighborhood
  );
  const [openNowOnly, setOpenNowOnly] = useState(() =>
    initialUrl.hasValidUrlOpen ? initialUrl.openNowOnly : initialViewState.openNowOnly
  );
  const [platformFilter, setPlatformFilter] = useState(() =>
    initialUrl.hasValidUrlProgram ? initialUrl.platformFilter : initialViewState.platformFilter
  );
  const [sortMode, setSortMode] = useState<SortMode>(() =>
    initialUrl.hasValidUrlSort ? initialUrl.sortMode : initialViewState.sortMode
  );
  const [isRentDay, setIsRentDay] = useState(initialViewState.isRentDay);

  // Hidden places & Toast (initialized synchronously to prevent initial-render flicker)
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => getHiddenVenueIds(KNOWN_VENUE_IDS));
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

  const activeCards = useMemo(
    () => cards.filter((c) => c.enabled !== false),
    [cards]
  );
  const activeCardCount = activeCards.length;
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
  const [detailVenue, setDetailVenue] = useState<Venue | null>(() =>
    initialUrl.venueId ? VENUES.find((v) => v.id === initialUrl.venueId) ?? null : null
  );
  const [shareToast, setShareToast] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const shareToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareRequestIdRef = useRef(0);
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

  // Track mount status to avoid state updates after unmount and clean up share toast timer
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (shareToastTimerRef.current !== null) {
        clearTimeout(shareToastTimerRef.current);
        shareToastTimerRef.current = null;
      }
    };
  }, []);

  // Sync active filter, sort, and venue modal state to URL query parameters
  useEffect(() => {
    try {
      const nextSearch = serializeUrlState(
        {
          searchQuery,
          selectedNeighborhood,
          selectedCuisine,
          platformFilter,
          openNowOnly,
          sortMode,
          venueId: detailVenue?.id ?? null,
        },
        window.location.search
      );
      if (nextSearch !== window.location.search) {
        const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {
      // Ignore history API restrictions in sandboxed or opaque origins
    }
  }, [
    searchQuery,
    selectedNeighborhood,
    selectedCuisine,
    platformFilter,
    openNowOnly,
    sortMode,
    detailVenue,
  ]);

  const applyViewStateFromStorage = useCallback(
    (options?: { exclude?: readonly ViewStateField[]; forceAll?: boolean }) => {
      const syncDate = new Date();
      const synced = loadViewState(NEIGHBORHOOD_OPTIONS, isNycRentDay(syncDate), syncDate);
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
    []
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
        setHiddenIds(getHiddenVenueIds(KNOWN_VENUE_IDS));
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
  }, [applyViewStateFromStorage]);

  const updateViewField = <K extends ViewStateField>(
    field: K,
    setter: (value: PersistedViewState[K]) => void,
    value: PersistedViewState[K],
    extraDelta?: Parameters<typeof saveViewState>[0]
  ) => {
    syncStaleViewStateBeforeWrite([field]);
    setter(value);
    persistViewDelta([field], {
      ...extraDelta,
      [field]: value,
    } as Parameters<typeof saveViewState>[0]);
  };

  const handleSearchChange = (value: string) => {
    updateViewField('searchQuery', setSearchQuery, value);
  };

  const handleCuisineChange = (value: CuisineType) => {
    updateViewField('selectedCuisine', setSelectedCuisine, value);
  };

  const handleNeighborhoodChange = (value: Neighborhood) => {
    updateViewField('selectedNeighborhood', setSelectedNeighborhood, value);
  };

  const handleToggleOpenNow = () => {
    updateViewField('openNowOnly', setOpenNowOnly, !openNowOnly);
  };

  const handlePlatformFilterChange = (value: string) => {
    updateViewField('platformFilter', setPlatformFilter, value);
  };

  const handleToggleRentDay = () => {
    updateViewField('isRentDay', setIsRentDay, !isRentDay, {
      rentDayDate: getLocalDateKey(),
    });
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

  const handleToggleCard = (cardId: string) => {
    updateWalletCards((prev) =>
      prev.map((c) =>
        c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
      )
    );
  };

  const handleUpdateCardMultiplier = (cardId: string, multiplier: number) => {
    updateWalletCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, diningMultiplier: multiplier } : c))
    );
  };

  const handleAddCustomCard = (card: CardProfile) => {
    updateWalletCards((prev) => [...prev, card]);
  };

  const handleDeleteCustomCard = (cardId: string) => {
    updateWalletCards((prev) => prev.filter((c) => c.id !== cardId));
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
          updateViewField('sortMode', setSortMode, 'closest');
          setLocationNotice(null);
        }
      } else if (isCurrent) {
        if (result.kind === 'denied' || result.kind === 'unavailable') {
          setUserLocation(null);
          updateViewField('sortMode', setSortMode, 'top-reward');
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
    }
    updateViewField('sortMode', setSortMode, nextMode);
  };

  const handleResetFilters = () => {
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

  const handleRelaxFilter = (kind: RelaxableFilterKind) => {
    mainRef.current?.focus();
    switch (kind) {
      case 'openNow':
        syncStaleViewStateBeforeWrite(['openNowOnly']);
        setOpenNowOnly(false);
        persistViewDelta(['openNowOnly'], { openNowOnly: false });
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

  const dismissShareToast = useCallback(() => {
    if (shareToastTimerRef.current !== null) {
      clearTimeout(shareToastTimerRef.current);
      shareToastTimerRef.current = null;
    }
    setShareToast(null);
  }, []);

  const showShareToast = useCallback((message: string, tone: 'success' | 'error') => {
    if (shareToastTimerRef.current !== null) {
      clearTimeout(shareToastTimerRef.current);
      shareToastTimerRef.current = null;
    }
    setShareToast({ message, tone });
    shareToastTimerRef.current = setTimeout(() => {
      shareToastTimerRef.current = null;
      if (isMountedRef.current) {
        setShareToast(null);
      }
    }, SHARE_TOAST_DURATION_MS);
  }, []);

  const handleShareSearch = useCallback(async () => {
    const requestId = ++shareRequestIdRef.current;
    const url = buildShareUrl(window.location.href, {
      searchQuery,
      selectedNeighborhood,
      selectedCuisine,
      platformFilter,
      openNowOnly,
      sortMode,
      venueId: null,
    });
    const outcome = await shareOrCopyUrl({
      url,
      title: 'Dining Arbitrage NYC',
      text: 'Check out these NYC dining rewards spots',
    });
    if (!isMountedRef.current || requestId !== shareRequestIdRef.current) return;
    if (outcome.status === 'copied') {
      showShareToast('Search link copied', 'success');
    } else if (outcome.status === 'shared') {
      showShareToast('Search link shared', 'success');
    } else if (outcome.status === 'error') {
      showShareToast('Could not copy link', 'error');
    }
  }, [
    searchQuery,
    selectedNeighborhood,
    selectedCuisine,
    platformFilter,
    openNowOnly,
    sortMode,
    showShareToast,
  ]);

  const handleCopyVenueLink = useCallback(
    async (venue: Venue) => {
      const requestId = ++shareRequestIdRef.current;
      const url = buildShareUrl(window.location.href, {
        searchQuery,
        selectedNeighborhood,
        selectedCuisine,
        platformFilter,
        openNowOnly,
        sortMode,
        venueId: venue.id,
      });
      const outcome = await copyUrlToClipboard(url);
      if (!isMountedRef.current || requestId !== shareRequestIdRef.current) return;
      if (outcome === 'copied') {
        showShareToast(`Link copied for ${venue.name}`, 'success');
      } else {
        showShareToast('Could not copy link', 'error');
      }
    },
    [
      searchQuery,
      selectedNeighborhood,
      selectedCuisine,
      platformFilter,
      openNowOnly,
      sortMode,
      showShareToast,
    ]
  );

  const handleShareVenue = useCallback(
    async (venue: Venue) => {
      const requestId = ++shareRequestIdRef.current;
      const url = buildShareUrl(window.location.href, {
        searchQuery,
        selectedNeighborhood,
        selectedCuisine,
        platformFilter,
        openNowOnly,
        sortMode,
        venueId: venue.id,
      });
      const outcome = await shareOrCopyUrl({
        url,
        title: `${venue.name} — Dining Arbitrage NYC`,
        text: `Rewards details for ${venue.name} in ${venue.neighborhood}`,
      });
      if (!isMountedRef.current || requestId !== shareRequestIdRef.current) return;
      if (outcome.status === 'copied') {
        showShareToast(`Link copied for ${venue.name}`, 'success');
      } else if (outcome.status === 'shared') {
        showShareToast(`Shared ${venue.name}`, 'success');
      } else if (outcome.status === 'error') {
        showShareToast('Could not copy link', 'error');
      }
    },
    [
      searchQuery,
      selectedNeighborhood,
      selectedCuisine,
      platformFilter,
      openNowOnly,
      sortMode,
      showShareToast,
    ]
  );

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
    const passNow = new Date();
    const walletContext = prepareWalletContext(cards, isRentDay, valuations);
    const options = { now: passNow, walletContext };
    const stacks = new Map<string, Recommendation[]>();
    for (const venue of VENUES) {
      stacks.set(venue.id, calculateRankedStacks(venue, cards, isRentDay, valuations, options));
    }
    return stacks;
  }, [cards, isRentDay, valuations]);

  // Filtered & Sorted Venues
  const filteredVenues = useMemo(() => {
    const searchTokens = tokenizeSearchQuery(deferredSearchQuery);
    const staticCriteria = {
      hiddenIdSet,
      selectedCuisine,
      selectedNeighborhood,
      platformFilter,
    };
    const result: Array<{
      venue: Venue;
      distance: number | undefined;
      stack: Recommendation;
      higherOverallStack?: Recommendation;
      isOpen: boolean;
    }> = [];

    for (const venue of VENUES) {
      if (
        !matchesVenueStaticFilters(
          venue,
          staticCriteria,
          searchTokens,
          VENUE_SEARCH_TEXT.get(venue.id) ?? ''
        )
      ) {
        continue;
      }

      // Open now check (single Date per filter pass)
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

  const emptyStateRecovery = useMemo(() => {
    if (filteredVenues.length > 0) return null;
    return computeEmptyStateRecovery(
      VENUES,
      {
        hiddenIdSet,
        selectedCuisine,
        selectedNeighborhood,
        platformFilter,
        searchQuery: deferredSearchQuery,
        openNowOnly,
      },
      now,
      VENUE_SEARCH_TEXT
    );
  }, [
    filteredVenues.length,
    hiddenIdSet,
    selectedCuisine,
    selectedNeighborhood,
    platformFilter,
    deferredSearchQuery,
    openNowOnly,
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
          neighborhoods={NEIGHBORHOOD_OPTIONS}
          openNowOnly={openNowOnly}
          onToggleOpenNow={handleToggleOpenNow}
          platformFilter={platformFilter}
          onPlatformFilterChange={handlePlatformFilterChange}
          sortMode={effectiveSortMode}
          onSortModeChange={handleSortModeChange}
          locationLoading={locationLoading}
          onResetFilters={handleResetFilters}
          onShareSearch={handleShareSearch}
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
            cards={activeCards}
            onCustomize={() => setIsWalletOpen(true)}
            onConfirmDefaults={handleConfirmWalletDefaults}
          />
        )}
        <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1 flex-wrap gap-1">
          <span role="status" aria-live="polite" aria-atomic="true" className="tabular-nums">
            Showing <strong className="text-zinc-200">{Math.min(visibleCount, filteredVenues.length)}</strong> of{' '}
            <strong className="text-zinc-200">{filteredVenues.length}</strong> spots
            {effectiveSortMode === 'closest'
              ? ' sorted by proximity'
              : platformFilter !== 'all'
                ? ` sorted by highest ${getPlatformDisplayName(platformFilter)} reward`
                : ' sorted by highest reward'}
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

        {filteredVenues.length === 0 && emptyStateRecovery ? (
          <EmptyStateRecovery
            recovery={emptyStateRecovery}
            onRelaxFilter={handleRelaxFilter}
            onOpenHiddenModal={() => setIsModalOpen(true)}
            onResetAllFilters={() => {
              mainRef.current?.focus();
              handleResetFilters();
            }}
            resetFiltersButtonRef={resetFiltersButtonRef}
          />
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
                onShareVenue={handleShareVenue}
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

      {/* Share Confirmation Toast */}
      {shareToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${activeUndo ? 'bottom-20' : 'bottom-5'} left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] flex items-center gap-2.5 bg-[#131822]/95 backdrop-blur-sm border border-slate-700/80 shadow-xl rounded-full px-3.5 py-2`}
        >
          {shareToast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs font-medium text-slate-200 truncate">
            {shareToast.message}
          </span>
          <button
            type="button"
            onClick={dismissShareToast}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-200 transition-colors ml-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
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
        onCopyVenueLink={handleCopyVenueLink}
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
