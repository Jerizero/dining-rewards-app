import React, { useEffect, useRef, useState } from 'react';
import { Search, X, Clock, ArrowDownUp, RotateCcw, LoaderCircle, Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { CuisineType, DiningProgram, Neighborhood, SortMode } from '../types';
import { getPlatformDisplayName } from '../utils/calculator';
import { ALL_DINING_PROGRAMS, VALID_CUISINES, VALID_PLATFORMS } from '../utils/storage';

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
  sortMode: SortMode;
  onSortModeChange: (m: SortMode) => void;
  locationLoading?: boolean;
  onResetFilters?: () => void;
  enabledPrograms?: ReadonlySet<DiningProgram>;
  onToggleProgram?: (program: DiningProgram) => void;
  onOpenProgramsModal?: () => void;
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
  sortMode,
  onSortModeChange,
  locationLoading = false,
  onResetFilters,
  enabledPrograms,
  onToggleProgram,
  onOpenProgramsModal,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const programsContainerRef = useRef<HTMLDivElement>(null);
  const programsTriggerRef = useRef<HTMLButtonElement>(null);
  const [programsOpen, setProgramsOpen] = useState(false);

  useEffect(() => {
    if (!programsOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setProgramsOpen(false);
        programsTriggerRef.current?.focus();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (
        programsContainerRef.current &&
        e.target instanceof Node &&
        !programsContainerRef.current.contains(e.target)
      ) {
        setProgramsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [programsOpen]);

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
    onSortModeChange('top-reward');
  };
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCuisine !== 'All' ||
    selectedNeighborhood !== 'All' ||
    openNowOnly ||
    platformFilter !== 'all' ||
    sortMode !== 'top-reward';

  const selectBase =
    'w-full sm:w-auto min-w-0 truncate rounded-lg text-xs font-medium px-2 sm:px-2.5 py-1.5 control-field focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer';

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
              className="w-full pl-8 pr-9 py-1.5 bg-[#141923] control-field rounded-lg text-base sm:text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            />
            {searchQuery && (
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
            )}
          </div>

          <button
            type="button"
            aria-pressed={openNowOnly}
            onClick={onToggleOpenNow}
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

          {enabledPrograms && onToggleProgram && (
            <div ref={programsContainerRef} className="relative w-full sm:w-auto">
              <button
                ref={programsTriggerRef}
                type="button"
                aria-expanded={programsOpen}
                aria-haspopup="true"
                aria-controls="filterbar-programs-popover"
                onClick={() => setProgramsOpen((prev) => !prev)}
                className={`w-full sm:w-auto flex items-center justify-between sm:justify-start gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium control-toggle tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  enabledPrograms.size < ALL_DINING_PROGRAMS.length
                    ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                    : 'bg-[#141923] text-slate-200 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>Programs ({enabledPrograms.size}/{ALL_DINING_PROGRAMS.length})</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${programsOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {programsOpen && (
                <div
                  id="filterbar-programs-popover"
                  role="region"
                  aria-label="Enrolled dining programs"
                  className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 z-50 w-60 max-w-[calc(100vw-2rem)] rounded-xl bg-zinc-900 border border-slate-700/90 shadow-2xl p-2 space-y-1"
                >
                  <p className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    My dining programs
                  </p>
                  {ALL_DINING_PROGRAMS.map((program) => {
                    const isEnabled = enabledPrograms.has(program);
                    return (
                      <button
                        key={program}
                        type="button"
                        aria-pressed={isEnabled}
                        onClick={() => onToggleProgram(program)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                          isEnabled
                            ? 'bg-zinc-800/90 text-white hover:bg-zinc-800'
                            : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                        }`}
                      >
                        <span>{getPlatformDisplayName(program)}</span>
                        <span
                          aria-hidden="true"
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            isEnabled
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-zinc-950 border-zinc-700 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                        </span>
                      </button>
                    );
                  })}
                  {onOpenProgramsModal && (
                    <div className="pt-1 mt-1 border-t border-zinc-800">
                      <button
                        type="button"
                        onClick={() => {
                          setProgramsOpen(false);
                          onOpenProgramsModal();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-sky-300 hover:text-sky-200 hover:bg-zinc-800/70 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        Manage in Wallet...
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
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
        </div>
      </div>
    </search>
  );
};
