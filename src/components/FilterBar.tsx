import React, { useEffect, useRef, useState } from 'react';
import { Search, X, Clock, ArrowDownUp, RotateCcw, LoaderCircle, AlertTriangle, Bookmark, LayoutGrid, Table2 } from 'lucide-react';
import { CuisineType, DisplayMode, Neighborhood, SortMode, ViewMode } from '../types';
import {
  CHECK_SIZE_PRESETS,
  REFERENCE_CHECK_DOLLARS,
  getPlatformDisplayName,
  normalizeCheckDollars,
} from '../utils/calculator';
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
  checkDollars?: number;
  onCheckDollarsChange?: (amount: number) => void;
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
  checkDollars = REFERENCE_CHECK_DOLLARS,
  onCheckDollarsChange,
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
  const [checkInput, setCheckInput] = useState(() => String(checkDollars));

  useEffect(() => {
    setCheckInput((prev) => {
      const parsed = Number(prev);
      return Number.isFinite(parsed) && parsed === checkDollars && prev.trim() !== ''
        ? prev
        : String(checkDollars);
    });
  }, [checkDollars]);

  const handleCheckInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    const sanitized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
    setCheckInput(sanitized);
    const parsed = Number(sanitized);
    if (sanitized !== '' && Number.isFinite(parsed) && parsed > 0) {
      onCheckDollarsChange?.(normalizeCheckDollars(parsed));
    }
  };

  const syncCheckInput = () => {
    const parsed = Number(checkInput);
    if (checkInput.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      const normalized = normalizeCheckDollars(parsed);
      onCheckDollarsChange?.(normalized);
      setCheckInput(String(normalized));
    } else {
      setCheckInput(String(checkDollars));
    }
  };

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
    onCheckDollarsChange?.(REFERENCE_CHECK_DOLLARS);
  };
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCuisine !== 'All' ||
    selectedNeighborhood !== 'All' ||
    openNowOnly ||
    savedOnly ||
    platformFilter !== 'all' ||
    sortMode !== 'top-reward' ||
    includeUnverifiedBilt ||
    checkDollars !== REFERENCE_CHECK_DOLLARS;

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
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
                className={`px-2.5 py-1 min-h-6 rounded-md text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
                className={`px-2.5 py-1 min-h-6 rounded-md text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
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
        {/* Row 3: Check-Size Presets & Custom Input */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-medium text-slate-400 shrink-0">Check</span>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Check size presets">
              {CHECK_SIZE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={checkDollars === preset}
                  onClick={() => onCheckDollarsChange?.(preset)}
                  className={`h-7 px-2 rounded-md text-[11px] font-medium tabular-nums control-toggle shrink-0 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    checkDollars === preset
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 font-semibold'
                      : 'bg-[#141923] text-slate-300 hover:text-white'
                  }`}
                >
                  ${preset}
                </button>
              ))}
            </div>
          </div>
          <div className="relative shrink-0">
            <span
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400"
              aria-hidden="true"
            >
              $
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Custom check amount in dollars"
              value={checkInput}
              onChange={handleCheckInputChange}
              onBlur={syncCheckInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  syncCheckInput();
                } else if (e.key === 'Escape') {
                  setCheckInput(String(checkDollars));
                  e.currentTarget.blur();
                }
              }}
              className="w-[72px] h-7 pl-4.5 pr-1.5 rounded-md bg-[#141923] control-field text-xs font-medium text-slate-100 text-right tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            />
          </div>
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
