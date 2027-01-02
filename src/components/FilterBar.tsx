import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, X, Clock, ArrowDownUp, RotateCcw, LoaderCircle, SlidersHorizontal, TriangleAlert, Bookmark, LayoutGrid, Table2 } from 'lucide-react';
import { CuisineType, DisplayMode, Neighborhood, SortMode, ViewMode } from '../types';
import { getPlatformDisplayName } from '../utils/calculator';
import { VALID_CUISINES, VALID_PLATFORMS } from '../utils/storage';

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
  platformFilter: string;
  onPlatformFilterChange: (p: string) => void;
  sortMode: SortMode;
  onSortModeChange: (m: SortMode) => void;
  includeUnverifiedBilt?: boolean;
  onToggleIncludeUnverifiedBilt?: () => void;
  locationLoading?: boolean;
  onResetFilters?: () => void;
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
  platformFilter,
  onPlatformFilterChange,
  sortMode,
  onSortModeChange,
  includeUnverifiedBilt = false,
  onToggleIncludeUnverifiedBilt,
  locationLoading = false,
  onResetFilters,
  viewMode = 'cards',
  onViewModeChange,
  displayMode = 'list',
  onDisplayModeChange,
  searchInputRef: externalSearchInputRef,
  characterShortcutsEnabled = true,
}) => {
  const internalSearchInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = externalSearchInputRef ?? internalSearchInputRef;
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const drawerId = useId();

  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = event.target as { tagName?: string } | null;
      const tagName = target?.tagName?.toUpperCase();
      if (tagName === 'INPUT' || tagName === 'SELECT' || tagName === 'TEXTAREA') return;
      event.preventDefault();
      setIsDrawerOpen(false);
      filtersButtonRef.current?.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen]);

  const handleReset = () => {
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
    onPlatformFilterChange('all');
    onSortModeChange('top-reward');
    if (includeUnverifiedBilt && onToggleIncludeUnverifiedBilt) {
      onToggleIncludeUnverifiedBilt();
    }
  };

  const activeDrawerFilterCount =
    (selectedNeighborhood !== 'All' ? 1 : 0) +
    (selectedCuisine !== 'All' ? 1 : 0) +
    (platformFilter !== 'all' ? 1 : 0) +
    (includeUnverifiedBilt ? 1 : 0);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    activeDrawerFilterCount > 0 ||
    openNowOnly ||
    savedOnly ||
    sortMode !== 'top-reward';

  const selectBase =
    'w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 truncate rounded-xl sm:rounded-lg text-xs font-medium px-3 sm:px-2.5 py-2 sm:py-1.5 control-field focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer';

  return (
    <search
      aria-label="Search and filter spots"
      className="px-3 sm:px-4 py-1.5 sm:py-2.5 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90"
    >
      <div className="max-w-7xl mx-auto">
        {/* Row 1 (mobile): Full-width search input | Row 2 (mobile): Open, Sort, Filters, Reset */}
        {/* Desktop (sm+): Search + Open + Sort + View Toggle + Reset inline */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2">
          <div className="relative basis-full sm:basis-auto sm:flex-1 min-w-[140px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Search spot, dish, or neighborhood"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search spot, dish, or area..."
              className={`w-full h-11 sm:h-auto pl-9 sm:pl-8 ${!searchQuery && !characterShortcutsEnabled ? 'pr-9 lg:pr-16' : 'pr-9'} max-sm:pr-14 py-2 sm:py-1.5 bg-[#131822] sm:bg-[#141923] control-field rounded-xl sm:rounded-lg text-base sm:text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400`}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  searchInputRef.current?.focus();
                  onSearchChange('');
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-6 min-h-6 w-11 h-11 sm:w-6 sm:h-6 inline-flex items-center justify-center text-slate-400 hover:text-white p-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 basis-full sm:basis-auto shrink-0">
            <button
              type="button"
              aria-pressed={openNowOnly}
              onClick={onToggleOpenNow}
              title="Show venues with verified hours open right now"
              className={`grow sm:grow-0 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg text-xs font-medium control-toggle shrink-0 whitespace-nowrap motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                openNowOnly
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-[#131822] sm:bg-[#141923] text-slate-200 sm:text-slate-300 hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
              className={`grow sm:grow-0 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg text-xs font-medium bg-[#131822] sm:bg-[#141923] control-toggle text-slate-200 hover:text-white shrink-0 whitespace-nowrap motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                locationLoading ? 'opacity-70 cursor-wait' : ''
              }`}
              title={locationLoading ? 'Locating...' : 'Toggle sort order'}
            >
              {locationLoading ? (
                <LoaderCircle className="w-3.5 h-3.5 text-sky-300 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <ArrowDownUp className="w-3.5 h-3.5 text-slate-300 sm:text-slate-400 shrink-0" aria-hidden="true" />
              )}
              <span>{locationLoading ? '...' : sortMode === 'top-reward' ? 'Top %' : 'Closest'}</span>
            </button>

            {onToggleSavedOnly && (
              <button
                type="button"
                aria-pressed={savedOnly}
                onClick={onToggleSavedOnly}
                className={`grow sm:grow-0 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg text-xs font-medium control-toggle shrink-0 whitespace-nowrap motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  savedOnly
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-[#131822] sm:bg-[#141923] text-slate-200 sm:text-slate-300 hover:text-white'
                }`}
              >
                <Bookmark
                  className={`w-3.5 h-3.5 shrink-0 ${savedOnly ? 'fill-current text-emerald-400' : ''}`}
                  aria-hidden="true"
                />
                <span className="tabular-nums">Saved{savedCount > 0 ? ` ${savedCount}` : ''}</span>
              </button>
            )}

            <button
              ref={filtersButtonRef}
              type="button"
              aria-expanded={isDrawerOpen}
              aria-controls={drawerId}
              aria-label={
                activeDrawerFilterCount > 0
                  ? `Filters (${activeDrawerFilterCount} active)`
                  : 'Filters'
              }
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              className={`sm:hidden grow min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium control-toggle shrink-0 whitespace-nowrap motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                isDrawerOpen || activeDrawerFilterCount > 0
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#131822] text-slate-200 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Filters</span>
              {activeDrawerFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[11px] font-semibold text-emerald-400 tabular-nums">
                  {activeDrawerFilterCount}
                </span>
              )}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1 px-2.5 sm:px-2 py-2 sm:py-1.5 rounded-xl sm:rounded-lg text-xs text-slate-300 sm:text-slate-400 hover:text-white bg-[#131822] sm:bg-transparent border border-slate-700/80 sm:border-transparent shrink-0 whitespace-nowrap transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                title="Reset filters"
              >
                <RotateCcw className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" aria-hidden="true" />
                <span>Reset</span>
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
            {onDisplayModeChange && (
              <div
                role="group"
                aria-label="View mode"
                className="inline-flex items-center p-0 sm:p-0.5 rounded-xl sm:rounded-lg bg-[#131822] sm:bg-[#141923] border border-[var(--color-control-border)] shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={displayMode === 'list'}
                  onClick={() => onDisplayModeChange('list')}
                  className={`px-2.5 py-1 min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-0 rounded-xl sm:rounded-md text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
                  className={`px-2.5 py-1 min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-0 rounded-xl sm:rounded-md text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
        </div>

        {/* Collapsible mobile filter drawer / inline desktop selects for Area, Cuisine, Program */}
        <div
          id={drawerId}
          className={`${
            isDrawerOpen
              ? 'grid grid-cols-1 mt-1.5 pt-2 border-t border-slate-800/80'
              : 'hidden'
          } sm:flex sm:flex-wrap sm:items-center sm:mt-2 sm:pt-0 sm:border-t-0 gap-2`}
        >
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

          <select
            aria-label="Rewards Program"
            value={platformFilter}
            onChange={(e) => onPlatformFilterChange(e.target.value)}
            className={`${selectBase} ${
              platformFilter !== 'all'
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : 'bg-[#141923] text-slate-200'
            }`}
          >
            {VALID_PLATFORMS.map((p) => (
              <option key={p} value={p} className="bg-[#141923] text-slate-100">
                {p === 'all' ? 'All Programs' : getPlatformDisplayName(p)}
              </option>
            ))}
          </select>
          {onToggleIncludeUnverifiedBilt && (
            <button
              type="button"
              aria-pressed={includeUnverifiedBilt}
              onClick={onToggleIncludeUnverifiedBilt}
              className={`w-full sm:w-auto flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-2.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 rounded-xl sm:rounded-lg text-xs font-medium control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
        </div>
        {openNowOnly && (
          <p className="mt-1.5 text-[11px] text-slate-400">
            Verified hours only — venues with unverified hours are excluded.
          </p>
        )}
      </div>
    </search>
  );
};
