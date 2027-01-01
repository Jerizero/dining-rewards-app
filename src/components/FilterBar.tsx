import React, { useMemo, useRef, useState } from 'react';
import { Search, X, Clock, ArrowDownUp, RotateCcw, LoaderCircle, TriangleAlert, Bookmark, LayoutGrid, Table2 } from 'lucide-react';
import { CuisineType, DisplayMode, Neighborhood, SortMode, ViewMode } from '../types';
import { MultiSelectPopover } from './MultiSelectPopover';
import { getPlatformDisplayName } from '../utils/calculator';
import { VALID_CUISINES, VALID_PLATFORMS } from '../utils/storage';

interface FilterBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedCuisines?: readonly CuisineType[];
  onCuisinesChange?: (c: CuisineType[]) => void;
  selectedNeighborhoods?: readonly Neighborhood[];
  onNeighborhoodsChange?: (n: Neighborhood[]) => void;
  selectedCuisine?: CuisineType;
  onCuisineChange?: (c: CuisineType) => void;
  selectedNeighborhood?: Neighborhood;
  onNeighborhoodChange?: (n: Neighborhood) => void;
  neighborhoods?: readonly Neighborhood[];
  neighborhoodCounts?: Readonly<Record<string, number>>;
  cuisineCounts?: Readonly<Record<string, number>>;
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

const CUISINES: CuisineType[] = VALID_CUISINES.filter((c): c is CuisineType => c !== 'All');
export const FilterBar: React.FC<FilterBarProps> = ({
  searchQuery,
  onSearchChange,
  selectedCuisines,
  onCuisinesChange,
  selectedNeighborhoods,
  onNeighborhoodsChange,
  selectedCuisine,
  onCuisineChange,
  selectedNeighborhood,
  onNeighborhoodChange,
  neighborhoods = ['All'],
  neighborhoodCounts,
  cuisineCounts,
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
  const [openPopover, setOpenPopover] = useState<'areas' | 'cuisines' | null>(null);

  const activeCuisines = useMemo<readonly CuisineType[]>(
    () => selectedCuisines ?? (selectedCuisine && selectedCuisine !== 'All' ? [selectedCuisine] : []),
    [selectedCuisines, selectedCuisine]
  );
  const activeNeighborhoods = useMemo<readonly Neighborhood[]>(
    () =>
      selectedNeighborhoods ??
      (selectedNeighborhood && selectedNeighborhood !== 'All' ? [selectedNeighborhood] : []),
    [selectedNeighborhoods, selectedNeighborhood]
  );
  const areaOptions = useMemo(
    () => neighborhoods.filter((area) => area !== 'All'),
    [neighborhoods]
  );

  const updateCuisines = (next: CuisineType[]) => {
    if (onCuisinesChange) {
      onCuisinesChange(next);
    } else if (onCuisineChange) {
      onCuisineChange(next[0] ?? 'All');
    }
  };

  const updateNeighborhoods = (next: Neighborhood[]) => {
    if (onNeighborhoodsChange) {
      onNeighborhoodsChange(next);
    } else if (onNeighborhoodChange) {
      onNeighborhoodChange(next[0] ?? 'All');
    }
  };

  const handleReset = () => {
    setOpenPopover(null);
    searchInputRef.current?.focus();
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    onSearchChange('');
    updateCuisines([]);
    updateNeighborhoods([]);
    if (openNowOnly) onToggleOpenNow();
    if (savedOnly && onToggleSavedOnly) onToggleSavedOnly();
    onPlatformFilterChange('all');
    onSortModeChange('top-reward');
    if (includeUnverifiedBilt && onToggleIncludeUnverifiedBilt) {
      onToggleIncludeUnverifiedBilt();
    }
  };
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    activeCuisines.length > 0 ||
    activeNeighborhoods.length > 0 ||
    openNowOnly ||
    savedOnly ||
    platformFilter !== 'all' ||
    sortMode !== 'top-reward' ||
    includeUnverifiedBilt;

  const selectBase =
    'w-full sm:w-auto min-w-0 truncate rounded-lg text-xs font-medium px-2 sm:px-2.5 py-1.5 control-field focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer';

  return (
    <search
      aria-label="Search and filter spots"
      className="px-4 py-2.5 space-y-2 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90"
    >
      <div className="max-w-7xl mx-auto space-y-2">
        {/* Row 1: Search + Open Now + Sort + Desktop View Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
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
              className={`w-full pl-8 ${!searchQuery && !characterShortcutsEnabled ? 'pr-9 lg:pr-16' : 'pr-9'} py-1.5 bg-[#141923] control-field rounded-lg text-base sm:text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400`}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  searchInputRef.current?.focus();
                  onSearchChange('');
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

        {/* Row 2: Multi-select popovers for Area & Cuisine + Program dropdown */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
          <MultiSelectPopover
            label="Areas"
            emptyLabel="All Areas"
            options={areaOptions}
            selected={activeNeighborhoods}
            onChange={(next) => updateNeighborhoods(next as Neighborhood[])}
            counts={neighborhoodCounts}
            searchable
            searchPlaceholder={`Filter ${areaOptions.length} areas...`}
            align="left"
            isOpen={openPopover === 'areas'}
            onOpenChange={(open) => setOpenPopover(open ? 'areas' : null)}
          />

          <MultiSelectPopover
            label="Cuisines"
            emptyLabel="All Cuisines"
            options={CUISINES}
            selected={activeCuisines}
            onChange={(next) => updateCuisines(next as CuisineType[])}
            counts={cuisineCounts}
            align="right"
            isOpen={openPopover === 'cuisines'}
            onOpenChange={(open) => setOpenPopover(open ? 'cuisines' : null)}
          />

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
        {(activeNeighborhoods.length > 0 || activeCuisines.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" data-active-filter-chips="">
            {activeNeighborhoods.map((area) => (
              <span
                key={`area-${area}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-[11px] font-medium text-emerald-300"
              >
                <span>{area}</span>
                <button
                  type="button"
                  aria-label={`Remove ${area}`}
                  onClick={() => updateNeighborhoods(activeNeighborhoods.filter((item) => item !== area))}
                  className="text-emerald-400/80 hover:text-emerald-200 leading-none p-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
            {activeCuisines.map((cuisine) => (
              <span
                key={`cuisine-${cuisine}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-[11px] font-medium text-emerald-300"
              >
                <span>{cuisine}</span>
                <button
                  type="button"
                  aria-label={`Remove ${cuisine}`}
                  onClick={() => updateCuisines(activeCuisines.filter((item) => item !== cuisine))}
                  className="text-emerald-400/80 hover:text-emerald-200 leading-none p-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        {openNowOnly && (
          <p className="text-[11px] text-slate-400">
            Verified hours only — venues with unverified hours are excluded.
          </p>
        )}
      </div>
    </search>
  );
};
