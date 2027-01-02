import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Clock,
  ArrowDownUp,
  RotateCcw,
  LoaderCircle,
  ChevronDown,
  TriangleAlert,
  Bookmark,
  LayoutGrid,
  Table2,
  MapPin,
  Utensils,
  Tag,
  ChevronRight,
  History,
} from 'lucide-react';
import { CuisineType, DisplayMode, Neighborhood, SortMode, Venue, ViewMode } from '../types';
import { getPlatformDisplayName, getSelectedProgramConflict } from '../utils/calculator';
import {
  EMPTY_GROUPED_SUGGESTIONS,
  type CuisineSuggestion,
  type GroupedSearchSuggestions,
  type NeighborhoodSuggestion,
  type TagSuggestion,
  type VenueSuggestion,
} from '../utils/search';
import { VALID_CUISINES, VALID_PLATFORMS, type PlatformMatchMode } from '../utils/storage';

type ComboboxOption =
  | { kind: 'recent'; id: string; term: string }
  | { kind: 'venue'; id: string; suggestion: VenueSuggestion }
  | { kind: 'neighborhood'; id: string; suggestion: NeighborhoodSuggestion }
  | { kind: 'cuisine'; id: string; suggestion: CuisineSuggestion }
  | { kind: 'tag'; id: string; suggestion: TagSuggestion };

interface FilterBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedCuisine: CuisineType;
  onCuisineChange: (c: CuisineType) => void;
  selectedNeighborhood: Neighborhood;
  onNeighborhoodChange: (n: Neighborhood) => void;
  neighborhoods?: readonly Neighborhood[];
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  savedOnly?: boolean;
  savedCount?: number;
  onToggleSavedOnly?: () => void;
  platformFilter?: string;
  onPlatformFilterChange?: (p: string) => void;
  selectedPlatforms?: readonly string[];
  onSelectedPlatformsChange?: (platforms: string[]) => void;
  platformMatchMode?: PlatformMatchMode;
  onPlatformMatchModeChange?: (mode: PlatformMatchMode) => void;
  stackableOnly?: boolean;
  onToggleStackableOnly?: () => void;
  sortMode: SortMode;
  onSortModeChange: (m: SortMode) => void;
  includeUnverifiedBilt?: boolean;
  onToggleIncludeUnverifiedBilt?: () => void;
  locationLoading?: boolean;
  onResetFilters?: () => void;
  suggestions?: GroupedSearchSuggestions;
  recentSearches?: readonly string[];
  onSelectVenueSuggestion?: (venue: Venue) => void;
  onSelectNeighborhoodSuggestion?: (neighborhood: Neighborhood) => void;
  onSelectCuisineSuggestion?: (cuisine: CuisineType) => void;
  onSelectTagSuggestion?: (tag: string) => void;
  onSelectRecentSearch?: (term: string) => void;
  onRemoveRecentSearch?: (term: string) => void;
  onClearRecentSearches?: () => void;
  onSubmitSearch?: (query: string) => void;
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
  displayMode?: DisplayMode;
  onDisplayModeChange?: (mode: DisplayMode) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  characterShortcutsEnabled?: boolean;
}

function getSearchModifierHint(): string {
  if (typeof navigator === 'undefined') return 'Ctrl+K';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl+K';
}

const PLATFORMS = VALID_PLATFORMS.filter((p) => p !== 'all').map((value) => ({
  value,
  label: getPlatformDisplayName(value),
}));

function formatProgramTriggerLabel(programs: readonly string[]): string {
  if (programs.length === 0) return 'All Programs';
  if (programs.length === 1) return getPlatformDisplayName(programs[0]);
  const shortName = (p: string) => (p === 'Bilt' ? 'Bilt' : p);
  return programs.length === 2
    ? `${shortName(programs[0])} + ${shortName(programs[1])}`
    : `${shortName(programs[0])} + ${programs.length - 1} more`;
}
export const FilterBar: React.FC<FilterBarProps> = ({
  searchQuery,
  onSearchChange,
  selectedCuisine,
  onCuisineChange,
  selectedNeighborhood,
  onNeighborhoodChange,
  neighborhoods = ['All'],
  openNowOnly,
  onToggleOpenNow,
  savedOnly = false,
  savedCount = 0,
  onToggleSavedOnly,
  platformFilter = 'all',
  onPlatformFilterChange,
  selectedPlatforms,
  onSelectedPlatformsChange,
  platformMatchMode = 'all',
  onPlatformMatchModeChange,
  stackableOnly = false,
  onToggleStackableOnly,
  sortMode,
  onSortModeChange,
  includeUnverifiedBilt = false,
  onToggleIncludeUnverifiedBilt,
  locationLoading = false,
  onResetFilters,
  suggestions = EMPTY_GROUPED_SUGGESTIONS,
  recentSearches = [],
  onSelectVenueSuggestion,
  onSelectNeighborhoodSuggestion,
  onSelectCuisineSuggestion,
  onSelectTagSuggestion,
  onSelectRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onSubmitSearch,
  viewMode = 'cards',
  onViewModeChange,
  displayMode = 'list',
  onDisplayModeChange,
  searchInputRef: externalSearchInputRef,
  characterShortcutsEnabled = true,
}) => {
  const internalSearchInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = externalSearchInputRef ?? internalSearchInputRef;
  const programMenuRef = useRef<HTMLDivElement>(null);
  const programButtonRef = useRef<HTMLButtonElement>(null);
  const [isProgramMenuOpen, setIsProgramMenuOpen] = useState(false);

  const effectivePlatforms =
    selectedPlatforms !== undefined ? [...selectedPlatforms] : platformFilter && platformFilter !== 'all' ? [platformFilter] : [];

  const updatePlatforms = (next: string[]) =>
    onSelectedPlatformsChange ? onSelectedPlatformsChange(next) : onPlatformFilterChange?.(next.length === 1 ? next[0] : 'all');

  const togglePlatform = (value: string) =>
    updatePlatforms(effectivePlatforms.includes(value) ? effectivePlatforms.filter((p) => p !== value) : [...effectivePlatforms, value]);

  useEffect(() => {
    if (!isProgramMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setIsProgramMenuOpen(false); programButtonRef.current?.focus(); }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (programMenuRef.current && !programMenuRef.current.contains(e.target as Node)) setIsProgramMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('mousedown', onMouseDown); };
  }, [isProgramMenuOpen]);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = searchQuery.trim();
  const hasQuery = trimmedQuery.length > 0;

  const flatOptions = useMemo<ComboboxOption[]>(() => {
    if (!hasQuery) {
      return recentSearches.slice(0, 5).map((term, i) => ({
        kind: 'recent',
        id: `${listboxId}-recent-${i}`,
        term,
      }));
    }
    const items: ComboboxOption[] = [];
    for (const suggestion of suggestions.venues) {
      items.push({ kind: 'venue', id: `${listboxId}-venue-${suggestion.id}`, suggestion });
    }
    for (let i = 0; i < suggestions.neighborhoods.length; i++) {
      items.push({
        kind: 'neighborhood',
        id: `${listboxId}-area-${i}`,
        suggestion: suggestions.neighborhoods[i],
      });
    }
    for (let i = 0; i < suggestions.cuisines.length; i++) {
      items.push({
        kind: 'cuisine',
        id: `${listboxId}-cuisine-${i}`,
        suggestion: suggestions.cuisines[i],
      });
    }
    for (let i = 0; i < suggestions.tags.length; i++) {
      items.push({
        kind: 'tag',
        id: `${listboxId}-tag-${i}`,
        suggestion: suggestions.tags[i],
      });
    }
    return items;
  }, [hasQuery, recentSearches, suggestions, listboxId]);

  const optionIndexById = useMemo(() => {
    const map = new Map<string, number>();
    flatOptions.forEach((opt, idx) => map.set(opt.id, idx));
    return map;
  }, [flatOptions]);

  const isPopoverVisible = isOpen && (hasQuery || recentSearches.length > 0);
  const safeActiveIndex =
    isPopoverVisible && activeIndex >= 0 && activeIndex < flatOptions.length ? activeIndex : -1;
  const activeOptionId = safeActiveIndex >= 0 ? flatOptions[safeActiveIndex].id : undefined;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const closePopover = () => {
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleSelectOption = (option: ComboboxOption) => {
    closePopover();
    switch (option.kind) {
      case 'recent':
        if (onSelectRecentSearch) {
          onSelectRecentSearch(option.term);
        } else {
          onSearchChange(option.term);
        }
        break;
      case 'venue':
        onSelectVenueSuggestion?.(option.suggestion.venue);
        break;
      case 'neighborhood':
        if (onSelectNeighborhoodSuggestion) {
          onSelectNeighborhoodSuggestion(option.suggestion.value);
        } else {
          onNeighborhoodChange(option.suggestion.value);
          onSearchChange('');
        }
        break;
      case 'cuisine':
        if (onSelectCuisineSuggestion) {
          onSelectCuisineSuggestion(option.suggestion.value);
        } else {
          onCuisineChange(option.suggestion.value);
          onSearchChange('');
        }
        break;
      case 'tag':
        if (onSelectTagSuggestion) {
          onSelectTagSuggestion(option.suggestion.value);
        } else {
          onSearchChange(option.suggestion.value);
        }
        break;
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (hasQuery || recentSearches.length > 0) {
        e.preventDefault();
        if (!isOpen) {
          setIsOpen(true);
          setActiveIndex(flatOptions.length > 0 ? 0 : -1);
        } else if (flatOptions.length > 0) {
          setActiveIndex((prev) => (prev < 0 || prev >= flatOptions.length - 1 ? 0 : prev + 1));
        }
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (hasQuery || recentSearches.length > 0) {
        e.preventDefault();
        if (!isOpen) {
          setIsOpen(true);
          setActiveIndex(flatOptions.length > 0 ? flatOptions.length - 1 : -1);
        } else if (flatOptions.length > 0) {
          setActiveIndex((prev) => (prev <= 0 ? flatOptions.length - 1 : prev - 1));
        }
      }
      return;
    }

    if (e.key === 'Enter') {
      if (isPopoverVisible && safeActiveIndex >= 0) {
        e.preventDefault();
        handleSelectOption(flatOptions[safeActiveIndex]);
      } else {
        if (hasQuery) {
          onSubmitSearch?.(trimmedQuery);
          closePopover();
        }
        e.currentTarget.blur();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isPopoverVisible) {
        e.preventDefault();
        closePopover();
      } else {
        e.currentTarget.blur();
      }
      return;
    }

    if (e.key === 'Tab') {
      closePopover();
    }
  };

  const handleReset = () => {
    setIsProgramMenuOpen(false);
    closePopover();
    searchInputRef.current?.focus();
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    onSearchChange('');
    onCuisineChange('All');
    onNeighborhoodChange('All');
    if (openNowOnly) onToggleOpenNow();
    if (savedOnly && onToggleSavedOnly) onToggleSavedOnly();
    updatePlatforms([]);
    onPlatformMatchModeChange?.('all');
    if (stackableOnly) onToggleStackableOnly?.();
    onSortModeChange('top-reward');
    if (includeUnverifiedBilt && onToggleIncludeUnverifiedBilt) {
      onToggleIncludeUnverifiedBilt();
    }
  };
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCuisine !== 'All' ||
    selectedNeighborhood !== 'All' ||
    openNowOnly ||
    savedOnly ||
    effectivePlatforms.length > 0 ||
    stackableOnly ||
    sortMode !== 'top-reward' ||
    includeUnverifiedBilt;

  const conflictNote =
    platformMatchMode === 'all' ? getSelectedProgramConflict(effectivePlatforms) : null;

  const selectBase =
    'w-full sm:w-auto min-w-0 truncate rounded-lg text-xs font-medium px-2 sm:px-2.5 py-1.5 control-field focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer';

  const hasAnySuggestions =
    suggestions.venues.length > 0 ||
    suggestions.neighborhoods.length > 0 ||
    suggestions.cuisines.length > 0 ||
    suggestions.tags.length > 0;

  return (
    <search
      aria-label="Search and filter spots"
      className="px-4 py-2.5 space-y-2 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90"
    >
      <div className="max-w-7xl mx-auto space-y-2">
        {/* Row 1: Search + Open Now + Sort + Desktop View Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            ref={searchContainerRef}
            className="relative flex-1 min-w-[140px]"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                closePopover();
              }
            }}
          >
            <Search
              className={`absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none transition-colors ${
                isPopoverVisible ? 'text-emerald-400' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              role="combobox"
              aria-label="Search spot, dish, or neighborhood"
              aria-expanded={isPopoverVisible}
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              aria-autocomplete="list"
              autoComplete="off"
              value={searchQuery}
              onFocus={() => setIsOpen(true)}
              onClick={() => setIsOpen(true)}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setIsOpen(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleInputKeyDown}
              placeholder="Search spot, dish, or area..."
              className={`w-full pl-8 ${!searchQuery && !characterShortcutsEnabled ? 'pr-9 lg:pr-16' : 'pr-9'} py-1.5 bg-[#141923] control-field rounded-lg text-base sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-400 ${
                isPopoverVisible ? 'border-emerald-500/80' : ''
              }`}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  searchInputRef.current?.focus();
                  onSearchChange('');
                  setActiveIndex(-1);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-6 min-h-6 inline-flex items-center justify-center text-slate-400 hover:text-white p-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="hidden lg:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-800/80 border border-slate-700/80 rounded pointer-events-none"
              >
                {characterShortcutsEnabled ? '/' : getSearchModifierHint()}
              </kbd>
            )}

            {isPopoverVisible && (
              <div
                id={listboxId}
                role="listbox"
                aria-label="Search suggestions"
                className="absolute left-0 top-full z-50 mt-2 w-[calc(100vw-2rem)] sm:w-full max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-700/80 bg-[#111827] shadow-2xl shadow-black/80"
              >
                <div className="max-h-[min(65vh,26rem)] overflow-y-auto divide-y divide-slate-800/90">
                  {!hasQuery ? (
                    <div className="py-2">
                      <div className="mb-1.5 flex items-center justify-between px-3.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Recent Searches
                        </span>
                        {onClearRecentSearches && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              onClearRecentSearches();
                              closePopover();
                            }}
                            className="text-[11px] font-medium text-slate-400 transition hover:text-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 rounded px-1"
                          >
                            Clear all
                          </button>
                        )}
                      </div>
                      <div>
                        {flatOptions.map((option) => {
                          if (option.kind !== 'recent') return null;
                          const idx = optionIndexById.get(option.id) ?? -1;
                          const isActive = idx === safeActiveIndex;
                          return (
                            <div
                              key={option.id}
                              className={`flex items-center justify-between gap-2 border-l-2 pr-2 transition ${
                                isActive
                                  ? 'border-emerald-400 bg-slate-800/75'
                                  : 'border-transparent hover:bg-slate-800/50'
                              }`}
                            >
                              <button
                                id={option.id}
                                role="option"
                                aria-selected={isActive}
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => handleSelectOption(option)}
                                className="flex min-w-0 flex-1 items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-200 cursor-pointer"
                              >
                                <History className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span className="truncate">{option.term}</span>
                              </button>
                              {onRemoveRecentSearch && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  aria-label={`Remove ${option.term} from recent searches`}
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    onRemoveRecentSearch(option.term);
                                    setActiveIndex(-1);
                                  }}
                                  className="min-w-6 min-h-6 inline-flex shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-700/70 hover:text-slate-200 transition cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : hasAnySuggestions ? (
                    <>
                      {suggestions.venues.length > 0 && (
                        <div className="py-2">
                          <div className="px-3.5 pb-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Top Matching Venues
                            </span>
                          </div>
                          {suggestions.venues.map((venueSuggestion) => {
                            const optId = `${listboxId}-venue-${venueSuggestion.id}`;
                            const idx = optionIndexById.get(optId) ?? -1;
                            const isActive = idx === safeActiveIndex;
                            const option = flatOptions[idx];
                            return (
                              <button
                                key={optId}
                                id={optId}
                                role="option"
                                aria-selected={isActive}
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => option && handleSelectOption(option)}
                                className={`flex w-full items-center justify-between gap-2.5 border-l-2 px-3.5 py-2 text-left transition cursor-pointer ${
                                  isActive
                                    ? 'border-emerald-400 bg-slate-800/75'
                                    : 'border-transparent hover:bg-slate-800/50'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div
                                    className={`font-display text-lg leading-tight truncate ${
                                      isActive ? 'text-white' : 'text-slate-100'
                                    }`}
                                  >
                                    {venueSuggestion.venue.name}
                                  </div>
                                  <div className="mt-0.5 text-xs text-slate-400 truncate">
                                    {venueSuggestion.neighborhood} · {venueSuggestion.cuisine}
                                    {venueSuggestion.venue.priceRange
                                      ? ` · ${venueSuggestion.venue.priceRange}`
                                      : ''}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {venueSuggestion.rewardLabel && (
                                    <span className="rounded border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                                      {venueSuggestion.rewardLabel}
                                    </span>
                                  )}
                                  <ChevronRight
                                    className={`h-4 w-4 shrink-0 transition-opacity ${
                                      isActive ? 'text-slate-300 opacity-100' : 'text-slate-500 opacity-60'
                                    }`}
                                    aria-hidden="true"
                                  />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {suggestions.neighborhoods.length > 0 && (
                        <div className="py-2">
                          <div className="px-3.5 pb-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Neighborhoods
                            </span>
                          </div>
                          {suggestions.neighborhoods.map((areaSuggestion, i) => {
                            const optId = `${listboxId}-area-${i}`;
                            const idx = optionIndexById.get(optId) ?? -1;
                            const isActive = idx === safeActiveIndex;
                            const option = flatOptions[idx];
                            return (
                              <button
                                key={optId}
                                id={optId}
                                role="option"
                                aria-selected={isActive}
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => option && handleSelectOption(option)}
                                className={`flex w-full items-center justify-between gap-2 border-l-2 px-3.5 py-1.5 text-left text-xs transition cursor-pointer ${
                                  isActive
                                    ? 'border-emerald-400 bg-slate-800/75'
                                    : 'border-transparent hover:bg-slate-800/50'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2 font-medium text-slate-200">
                                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                  <span className="truncate">{areaSuggestion.label}</span>
                                </span>
                                <span className="shrink-0 text-[11px] text-slate-400">Filter area</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {suggestions.cuisines.length > 0 && (
                        <div className="py-2">
                          <div className="px-3.5 pb-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Cuisines
                            </span>
                          </div>
                          {suggestions.cuisines.map((cuisineSuggestion, i) => {
                            const optId = `${listboxId}-cuisine-${i}`;
                            const idx = optionIndexById.get(optId) ?? -1;
                            const isActive = idx === safeActiveIndex;
                            const option = flatOptions[idx];
                            return (
                              <button
                                key={optId}
                                id={optId}
                                role="option"
                                aria-selected={isActive}
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => option && handleSelectOption(option)}
                                className={`flex w-full items-center justify-between gap-2 border-l-2 px-3.5 py-1.5 text-left text-xs transition cursor-pointer ${
                                  isActive
                                    ? 'border-emerald-400 bg-slate-800/75'
                                    : 'border-transparent hover:bg-slate-800/50'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2 font-medium text-slate-200">
                                  <Utensils className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                  <span className="truncate">{cuisineSuggestion.label}</span>
                                </span>
                                <span className="shrink-0 text-[11px] text-slate-400">Filter cuisine</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {suggestions.tags.length > 0 && (
                        <div className="py-2">
                          <div className="px-3.5 pb-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Tags
                            </span>
                          </div>
                          {suggestions.tags.map((tagSuggestion, i) => {
                            const optId = `${listboxId}-tag-${i}`;
                            const idx = optionIndexById.get(optId) ?? -1;
                            const isActive = idx === safeActiveIndex;
                            const option = flatOptions[idx];
                            return (
                              <button
                                key={optId}
                                id={optId}
                                role="option"
                                aria-selected={isActive}
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => option && handleSelectOption(option)}
                                className={`flex w-full items-center justify-between gap-2 border-l-2 px-3.5 py-1.5 text-left text-xs transition cursor-pointer ${
                                  isActive
                                    ? 'border-emerald-400 bg-slate-800/75'
                                    : 'border-transparent hover:bg-slate-800/50'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2 font-medium text-slate-200">
                                  <Tag className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                  <span className="truncate">{tagSuggestion.label}</span>
                                </span>
                                <span className="shrink-0 text-[11px] text-slate-400">Search tag</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="px-3.5 py-4 text-center">
                      <p className="text-xs font-medium text-slate-200 truncate">
                        No matches for &ldquo;{trimmedQuery}&rdquo;
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Try a different restaurant name, neighborhood, cuisine, or tag.
                      </p>
                    </div>
                  )}
                </div>
                <div className="border-t border-slate-800/90 bg-[#0d131f] px-3.5 py-1.5 text-[11px] text-slate-400">
                  ↑↓ Navigate · Enter Select · Esc Close
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-pressed={openNowOnly}
            onClick={onToggleOpenNow}
            title="Show venues with verified hours open right now"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              openNowOnly
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-[#141923] text-slate-300 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open</span>
          </button>

          <button
            type="button"
            onClick={() => onSortModeChange(sortMode === 'top-reward' ? 'closest' : 'top-reward')}
            disabled={locationLoading}
            aria-busy={locationLoading}
            aria-label={
              locationLoading
                ? 'Locating to sort by closest'
                : sortMode === 'top-reward'
                  ? 'Top %, sorted by top reward. Switch to Closest'
                  : 'Closest, sorted by distance. Switch to Top %'
            }
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141923] control-toggle text-slate-200 hover:text-white shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              locationLoading ? 'opacity-70 cursor-wait' : ''
            }`}
            title={locationLoading ? 'Locating...' : 'Toggle sort order'}
          >
            {locationLoading ? (
              <LoaderCircle className="w-3.5 h-3.5 text-sky-300 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <ArrowDownUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{locationLoading ? '...' : sortMode === 'top-reward' ? 'Top %' : 'Closest'}</span>
          </button>

          {onToggleSavedOnly && (
            <button
              type="button"
              aria-pressed={savedOnly}
              onClick={onToggleSavedOnly}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                savedOnly
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-[#141923] text-slate-300 hover:text-white'
              }`}
            >
              <Bookmark
                className={`w-3.5 h-3.5 ${savedOnly ? 'fill-current text-emerald-400' : ''}`}
                aria-hidden="true"
              />
              <span className="tabular-nums">Saved{savedCount > 0 ? ` ${savedCount}` : ''}</span>
            </button>
          )}

          {onViewModeChange && (
            <div
              role="group"
              aria-label="Feed view"
              className="hidden lg:inline-flex items-center rounded-lg bg-[#141923] border border-slate-700/80 p-0.5 shrink-0"
            >
              <button
                type="button"
                aria-pressed={displayMode !== 'map' && viewMode === 'cards'}
                onClick={() => onViewModeChange('cards')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  displayMode !== 'map' && viewMode === 'cards'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                aria-pressed={displayMode !== 'map' && viewMode === 'table'}
                onClick={() => onViewModeChange('table')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  displayMode !== 'map' && viewMode === 'table'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
            </div>
          )}
        </div>

        {/* Row 2: Clean Dropdowns for Area, Cuisine, Program */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
          <select
            aria-label="Neighborhood"
            value={selectedNeighborhood}
            onChange={(e) => onNeighborhoodChange(e.target.value as Neighborhood)}
            className={`${selectBase} ${
              selectedNeighborhood !== 'All'
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : 'bg-[#141923] text-slate-200'
            }`}
          >
            {neighborhoods.map((area) => (
              <option key={area} value={area} className="bg-[#141923] text-slate-100">
                {area === 'All' ? 'All Areas' : area}
              </option>
            ))}
          </select>

          <select
            aria-label="Cuisine"
            value={selectedCuisine}
            onChange={(e) => onCuisineChange(e.target.value as CuisineType)}
            className={`${selectBase} ${
              selectedCuisine !== 'All'
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : 'bg-[#141923] text-slate-200'
            }`}
          >
            {VALID_CUISINES.map((c) => (
              <option key={c} value={c} className="bg-[#141923] text-slate-100">
                {c === 'All' ? 'All Cuisines' : c}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-auto" ref={programMenuRef}>
            <button
              ref={programButtonRef}
              type="button"
              aria-label={`Rewards Program: ${formatProgramTriggerLabel(effectivePlatforms)}`}
              aria-haspopup="dialog"
              aria-expanded={isProgramMenuOpen}
              aria-controls="program-filter-popover"
              onClick={() => setIsProgramMenuOpen((prev) => !prev)}
              className={`${selectBase} inline-flex items-center justify-between gap-1.5 ${
                effectivePlatforms.length > 0 ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200' : 'bg-[#141923] text-slate-200'
              }`}
            >
              <span className="truncate">{formatProgramTriggerLabel(effectivePlatforms)}</span>
              <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${effectivePlatforms.length > 0 ? 'text-emerald-300' : 'text-slate-400'} ${isProgramMenuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {isProgramMenuOpen && (
              <div id="program-filter-popover" role="dialog" aria-label="Rewards Program" className="absolute left-0 top-full z-40 mt-2 w-60 rounded-xl border border-slate-700/80 bg-[#141923] p-3 shadow-2xl shadow-black/70">
                {effectivePlatforms.length > 0 && (
                  <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    {effectivePlatforms.length >= 2 ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-400">Match:</span>
                        <div role="group" aria-label="Match mode" className="inline-flex rounded-md border border-slate-700/80 bg-slate-900/80 p-0.5">
                          {(['all', 'any'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={platformMatchMode === mode}
                              onClick={() => onPlatformMatchModeChange?.(mode)}
                              className={`rounded px-2 py-0.5 text-[11px] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                                platformMatchMode === mode ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold' : 'text-slate-400 hover:text-slate-200 font-medium border border-transparent'
                              }`}
                            >
                              {mode === 'all' ? 'All' : 'Any'}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : <span className="text-[11px] font-medium text-slate-400">Programs</span>}
                    <button type="button" onClick={() => updatePlatforms([])} className="ml-auto text-[11px] font-medium text-slate-400 hover:text-slate-200 rounded px-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400">Clear</button>
                  </div>
                )}
                {conflictNote && (
                  <p role="note" className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-300">{conflictNote}</p>
                )}
                <div className="space-y-1">
                  {PLATFORMS.map((p) => {
                    const checked = effectivePlatforms.includes(p.value);
                    return (
                      <label key={p.value} className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-slate-800/70 ${checked ? 'bg-emerald-500/10 font-medium text-slate-100' : 'text-slate-300'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlatform(p.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); togglePlatform(p.value); } }}
                          className="h-3.5 w-3.5 rounded control-checkbox [color-scheme:dark] accent-emerald-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                        />
                        <span>{p.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-pressed={stackableOnly}
            disabled={!onToggleStackableOnly}
            onClick={() => onToggleStackableOnly?.()}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium control-toggle shrink-0 whitespace-nowrap motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed ${
              stackableOnly ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' : 'bg-[#141923] text-slate-300 hover:text-white'
            }`}
          >
            <span>Stackable (2+)</span>
          </button>

          {onToggleIncludeUnverifiedBilt && (
            <button
              type="button"
              aria-pressed={includeUnverifiedBilt}
              onClick={onToggleIncludeUnverifiedBilt}
              className={`col-span-2 sm:col-span-1 flex items-center justify-center sm:justify-start gap-1.5 px-2.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-lg text-xs font-medium control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                includeUnverifiedBilt
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-[#141923] text-slate-300 hover:text-white'
              }`}
              title="Include unverified Rewards Network proxy listings in Bilt stack rankings"
            >
              <TriangleAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Include unverified Bilt</span>
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="justify-self-start flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white shrink-0 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              title="Reset filters"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}

          {onDisplayModeChange && (
            <div
              role="group"
              aria-label="View mode"
              className="justify-self-end sm:ml-auto inline-flex items-center p-0.5 rounded-lg bg-[#141923] border border-[var(--color-control-border)] shrink-0"
            >
              <button
                type="button"
                aria-pressed={displayMode === 'list'}
                onClick={() => onDisplayModeChange('list')}
                className={`px-2.5 py-1 min-h-6 rounded-md text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  displayMode === 'list'
                    ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-semibold'
                    : 'border border-transparent text-slate-400 hover:text-slate-100 font-medium'
                }`}
              >
                List
              </button>
              <button
                type="button"
                aria-pressed={displayMode === 'map'}
                onClick={() => onDisplayModeChange('map')}
                className={`px-2.5 py-1 min-h-6 rounded-md text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  displayMode === 'map'
                    ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-semibold'
                    : 'border border-transparent text-slate-400 hover:text-slate-100 font-medium'
                }`}
              >
                Map
              </button>
            </div>
          )}
        </div>
        {openNowOnly && (
          <p className="text-[11px] text-slate-400">
            Verified hours only — venues with unverified hours are excluded.
          </p>
        )}
      </div>
    </search>
  );
};
