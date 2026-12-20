import React, { useRef } from 'react';
import { Search, X, Clock, RotateCcw, Bookmark } from 'lucide-react';
import { CuisineType, Neighborhood, PriceRange, SortMode } from '../types';

export interface FilterCounts {
  neighborhoods: Record<string, number>;
  cuisines: Record<string, number>;
  programs: Record<string, number>;
  totalWithoutNeighborhood: number;
  totalWithoutCuisine: number;
  totalWithoutProgram: number;
}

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
  platformFilter: string;
  onPlatformFilterChange: (p: string) => void;
  selectedPrices?: readonly PriceRange[];
  onTogglePrice?: (price: PriceRange) => void;
  highRatedOnly?: boolean;
  onToggleHighRated?: () => void;
  savedOnly?: boolean;
  onToggleSavedOnly?: () => void;
  savedCount?: number;
  filterCounts?: FilterCounts;
  sortMode: SortMode;
  onSortModeChange: (m: SortMode) => void;
  locationLoading?: boolean;
  onResetFilters?: () => void;
}

const CUISINES: CuisineType[] = [
  'All',
  'Italian',
  'Japanese',
  'Cocktails & Bar',
  'American',
  'French',
  'Mexican',
  'Mediterranean',
  'Korean',
  'Indian',
  'Thai',
  'Chinese',
  'Vietnamese',
  'Steakhouse',
  'Seafood',
  'Greek',
  'Spanish',
  'Middle Eastern',
  'Bakery & Coffee',
];

const PLATFORMS = [
  { value: 'all', label: 'All Programs' },
  { value: 'inKind', label: 'inKind' },
  { value: 'Seated', label: 'Seated' },
  { value: 'Bilt', label: 'Bilt Dining' },
  { value: 'Blackbird', label: 'Blackbird' },
  { value: 'Resy Rewards', label: 'Resy Rewards' },
];

const PRICE_TIERS: readonly PriceRange[] = ['$', '$$', '$$$', '$$$$'];

const SORT_OPTIONS: ReadonlyArray<{ value: SortMode; label: string }> = [
  { value: 'top-reward', label: 'Sort: Top %' },
  { value: 'rating-desc', label: 'Sort: Highest Rated' },
  { value: 'closest', label: 'Sort: Closest' },
  { value: 'price-asc', label: 'Sort: Price ($–$$$$)' },
  { value: 'name', label: 'Sort: Name (A–Z)' },
];

function formatCount(count: number | undefined): string {
  return typeof count === 'number' ? ` (${count.toLocaleString('en-US')})` : '';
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
  platformFilter,
  onPlatformFilterChange,
  selectedPrices = [],
  onTogglePrice,
  highRatedOnly = false,
  onToggleHighRated,
  savedOnly = false,
  onToggleSavedOnly,
  savedCount = 0,
  filterCounts,
  sortMode,
  onSortModeChange,
  locationLoading = false,
  onResetFilters,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);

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
    onPlatformFilterChange('all');
    if (onTogglePrice) {
      for (const price of selectedPrices) {
        onTogglePrice(price);
      }
    }
    if (highRatedOnly && onToggleHighRated) onToggleHighRated();
    if (savedOnly && onToggleSavedOnly) onToggleSavedOnly();
    onSortModeChange('top-reward');
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCuisine !== 'All' ||
    selectedNeighborhood !== 'All' ||
    openNowOnly ||
    platformFilter !== 'all' ||
    selectedPrices.length > 0 ||
    highRatedOnly ||
    savedOnly ||
    sortMode !== 'top-reward';

  const selectBase =
    'w-full sm:w-auto min-w-0 truncate rounded-lg text-xs font-medium px-2 sm:px-2.5 py-1.5 control-field focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer';

  return (
    <search
      aria-label="Search and filter spots"
      className="px-4 py-2.5 space-y-2 bg-[#0B0E14]/95 backdrop-blur-md border-b border-slate-800/90"
    >
      <div className="max-w-2xl mx-auto space-y-2">
        {/* Row 1: Search + Open Now + Sort */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Search spot, dish, or neighborhood"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search spot, dish, or area..."
              className="w-full pl-8 pr-9 py-1.5 bg-[#141923] control-field rounded-lg text-base sm:text-sm text-slate-100 placeholder-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  searchInputRef.current?.focus();
                  onSearchChange('');
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-6 min-h-6 inline-flex items-center justify-center text-slate-400 hover:text-white p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            aria-pressed={openNowOnly}
            onClick={onToggleOpenNow}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              openNowOnly
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-[#141923] text-slate-300 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open</span>
          </button>

          <select
            aria-label="Sort order"
            value={sortMode}
            onChange={(e) => onSortModeChange(e.target.value as SortMode)}
            disabled={locationLoading}
            aria-busy={locationLoading}
            title={locationLoading ? 'Locating...' : 'Sort order'}
            className={`rounded-lg text-xs font-medium px-2.5 py-1.5 bg-[#141923] control-field text-slate-200 hover:text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer ${
              locationLoading ? 'opacity-70 cursor-wait' : ''
            }`}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#141923] text-slate-100">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Row 2: Clean Dropdowns for Area, Cuisine, Program with live counts */}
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
                {area === 'All'
                  ? `All Areas${formatCount(filterCounts?.totalWithoutNeighborhood)}`
                  : `${area}${formatCount(filterCounts?.neighborhoods[area] ?? (filterCounts ? 0 : undefined))}`}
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
            {CUISINES.map((c) => (
              <option key={c} value={c} className="bg-[#141923] text-slate-100">
                {c === 'All'
                  ? `All Cuisines${formatCount(filterCounts?.totalWithoutCuisine)}`
                  : `${c}${formatCount(filterCounts?.cuisines[c] ?? (filterCounts ? 0 : undefined))}`}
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
            {PLATFORMS.map((p) => (
              <option key={p.value} value={p.value} className="bg-[#141923] text-slate-100">
                {p.value === 'all'
                  ? `${p.label}${formatCount(filterCounts?.totalWithoutProgram)}`
                  : `${p.label}${formatCount(filterCounts?.programs[p.value] ?? (filterCounts ? 0 : undefined))}`}
              </option>
            ))}
          </select>
        </div>

        {/* Row 3: Inline Diner Filters (Price Tiers, 4.5+ Rating, Saved Shortlist) + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div
              role="group"
              aria-label="Price tier"
              className="inline-flex items-center rounded-full border border-slate-700/80 bg-[#141923] p-0.5"
            >
              {PRICE_TIERS.map((tier) => {
                const active = selectedPrices.includes(tier);
                return (
                  <button
                    key={tier}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onTogglePrice?.(tier)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      active
                        ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200 font-semibold'
                        : 'border border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tier}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-pressed={highRatedOnly}
              onClick={onToggleHighRated}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium control-toggle motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                highRatedOnly
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-[#141923] text-slate-300 hover:text-white'
              }`}
            >
              <span>4.5+</span>
              <span className="text-amber-400" aria-hidden="true">★</span>
            </button>

            <button
              type="button"
              aria-pressed={savedOnly}
              onClick={onToggleSavedOnly}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium control-toggle motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 tabular-nums ${
                savedOnly
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-[#141923] text-slate-300 hover:text-white'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${savedOnly ? 'fill-current text-emerald-300' : 'text-slate-400'}`} aria-hidden="true" />
              <span>{savedCount > 0 ? `Saved (${savedCount})` : 'Saved'}</span>
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-400 hover:text-white shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              title="Reset filters"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>
    </search>
  );
};
