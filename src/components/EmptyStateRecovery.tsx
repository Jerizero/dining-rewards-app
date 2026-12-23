import React, { RefObject } from 'react';
import { Eye, EyeOff, RotateCcw, Utensils } from 'lucide-react';
import type { EmptyStateRecoveryResult, RecoveryActionKind } from '../utils/emptyStateRecovery';

export type RelaxableFilterKind = Exclude<RecoveryActionKind, 'hidden'>;

interface EmptyStateRecoveryProps {
  recovery: EmptyStateRecoveryResult;
  hiddenCount?: number;
  onRelaxFilter: (kind: RelaxableFilterKind) => void;
  onOpenHiddenModal: () => void;
  onResetAllFilters: () => void;
  resetFiltersButtonRef?: RefObject<HTMLButtonElement | null>;
}

export const EmptyStateRecovery: React.FC<EmptyStateRecoveryProps> = ({
  recovery,
  hiddenCount = 0,
  onRelaxFilter,
  onOpenHiddenModal,
  onResetAllFilters,
  resetFiltersButtonRef,
}) => {
  const hasActions = recovery.actions.length > 0;
  const showManageHiddenFallback = hiddenCount > 0 && recovery.hiddenMatchCount === 0;

  return (
    <div className="text-center py-12 px-5 sm:px-8 sm:py-14 bg-zinc-900/50 border border-zinc-800 rounded-2xl mt-4">
      <Utensils className="w-8 h-8 text-zinc-600 mx-auto mb-3.5" aria-hidden="true" />
      <h2 className="text-base sm:text-lg font-semibold text-white tracking-tight text-balance">
        {recovery.heading}
      </h2>
      <p className="text-xs sm:text-sm text-zinc-400 mt-2 max-w-md mx-auto leading-relaxed text-pretty">
        {recovery.diagnostic}
      </p>

      {hasActions && (
        <div
          className="flex flex-wrap items-center justify-center gap-2.5 mt-6"
          data-empty-state-actions
        >
          {recovery.actions.map((action) => (
            <button
              key={action.kind}
              type="button"
              onClick={() => {
                if (action.kind === 'hidden') {
                  onOpenHiddenModal();
                } else {
                  onRelaxFilter(action.kind);
                }
              }}
              className="min-h-9 px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/40 text-emerald-100 transition-colors duration-150 tabular-nums cursor-pointer max-w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {action.kind === 'hidden' && (
                <Eye className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
              )}
              <span className="break-words">{action.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className={hasActions ? 'mt-6 flex flex-wrap items-center justify-center gap-2' : 'mt-5 flex flex-wrap items-center justify-center gap-2'}>
        <button
          ref={resetFiltersButtonRef}
          type="button"
          onClick={onResetAllFilters}
          className={
            hasActions
              ? 'min-h-9 px-4 py-2 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/70 text-xs font-semibold text-zinc-200 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400'
              : 'min-h-9 px-4 py-2 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/50 text-xs font-semibold text-emerald-100 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400'
          }
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset All Filters
        </button>
        {showManageHiddenFallback && (
          <button
            type="button"
            onClick={onOpenHiddenModal}
            className="min-h-9 px-4 py-2 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            Manage hidden places
          </button>
        )}
      </div>
    </div>
  );
};
