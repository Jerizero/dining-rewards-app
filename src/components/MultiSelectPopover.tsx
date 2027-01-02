import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

interface MultiSelectPopoverProps {
  label: string;
  emptyLabel: string;
  options: readonly string[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  counts?: Readonly<Record<string, number>>;
  searchable?: boolean;
  searchPlaceholder?: string;
  align?: 'left' | 'right';
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export function formatTriggerLabel(selected: readonly string[], emptyLabel: string): string {
  if (selected.length === 0) return emptyLabel;
  if (selected.length === 1) return selected[0];
  return `${selected[0]} +${selected.length - 1}`;
}

export const MultiSelectPopover: React.FC<MultiSelectPopoverProps> = ({
  label,
  emptyLabel,
  options,
  selected,
  onChange,
  counts,
  searchable = false,
  searchPlaceholder,
  align = 'left',
  isOpen,
  onOpenChange,
}) => {
  const [query, setQuery] = useState('');
  const popoverId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const triggerLabel = formatTriggerLabel(selected, emptyLabel);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.toLowerCase().includes(q));
  }, [options, query]);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      if (wasOpen) {
        setQuery('');
      }
      return;
    }
    if (!wasOpen && searchable) {
      searchRef.current?.focus();
    }
  }, [isOpen, searchable]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onOpenChange]);

  const toggleOption = (option: string) => {
    if (selectedSet.has(option)) {
      onChange(selected.filter((item) => item !== option));
    } else {
      onChange([...selected, option]);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full sm:w-auto min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
        aria-label={`${triggerLabel}, filter ${label.toLowerCase()}`}
        onClick={() => onOpenChange(!isOpen)}
        className={`w-full sm:w-auto min-w-0 flex items-center justify-between gap-1.5 rounded-lg text-xs font-medium px-2 sm:px-2.5 py-1.5 control-field focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer ${
          selected.length > 0
            ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
            : 'bg-[#141923] text-slate-200'
        }`}
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            selected.length > 0 ? 'text-emerald-400' : 'text-slate-400'
          } ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={`Filter ${label.toLowerCase()}`}
          className={`absolute top-[calc(100%+6px)] ${
            align === 'right' ? 'right-0 sm:left-0 sm:right-auto' : 'left-0'
          } w-[268px] max-w-[calc(100vw-2rem)] bg-[#141c2c] border border-slate-700/90 rounded-xl shadow-2xl shadow-black/80 z-50 overflow-hidden`}
        >
          {searchable && (
            <div className="p-2 border-b border-slate-800">
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchRef}
                  type="text"
                  aria-label={`Search ${label.toLowerCase()}`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder ?? `Filter ${options.length} ${label.toLowerCase()}...`}
                  className="w-full bg-[#090d16]/90 border border-slate-700/80 rounded-lg pl-8 pr-2.5 py-1 text-xs text-slate-100 placeholder-slate-400 focus-visible:outline-hidden focus-visible:border-emerald-500/60"
                />
              </div>
            </div>
          )}

          <div className="max-h-[196px] sm:max-h-60 overflow-y-auto py-1 divide-y divide-slate-800/40">
            {filteredOptions.length === 0 ? (
              <p className="px-3 py-3 text-xs text-slate-400 text-center">
                No matching {label.toLowerCase()}
              </p>
            ) : (
              filteredOptions.map((option) => {
                const checked = selectedSet.has(option);
                const count = counts ? (counts[option] ?? 0) : undefined;
                return (
                  <label
                    key={option}
                    className="relative flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-slate-800/60 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOption(option)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleOption(option);
                          }
                        }}
                        className="sr-only peer"
                      />
                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-400 ${
                          checked
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                            : 'bg-[#090d16] border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <span
                        className={`text-xs truncate ${
                          checked ? 'font-medium text-slate-100' : 'text-slate-300'
                        }`}
                      >
                        {option}
                      </span>
                    </span>
                    {count !== undefined && (
                      <span
                        className={`text-[11px] tabular-nums shrink-0 ${
                          checked ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between px-3 py-2 bg-[#0f1522]/90 border-t border-slate-800">
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={selected.length === 0}
              className="text-xs font-medium text-slate-400 hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed px-1.5 py-0.5 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                triggerRef.current?.focus();
              }}
              className="px-3 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
