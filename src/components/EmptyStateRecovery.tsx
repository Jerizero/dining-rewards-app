import React, { RefObject } from 'react';
import { Calculator, Eye, EyeOff, RotateCcw, Utensils } from 'lucide-react';
import type { EmptyStateRecoveryResult, RecoveryActionKind } from '../utils/emptyStateRecovery';

export type RelaxableFilterKind = Exclude<RecoveryActionKind, 'hidden'>;

interface EmptyStateRecoveryProps {
  recovery: EmptyStateRecoveryResult;
  hiddenCount?: number;
  onRelaxFilter: (kind: RelaxableFilterKind) => void;
  onUnhideMatching: (ids: string[]) => void;
  onOpenHiddenModal: (matchingIds?: string[]) => void;
  onResetAllFilters: () => void;
  searchQuery?: string;
  onOpenQuickStack?: (query: string) => void;
  primaryActionButtonRef?: RefObject<HTMLButtonElement | null>;
  resetFiltersButtonRef?: RefObject<HTMLButtonElement | null>;
}

export const EmptyStateRecovery: React.FC<EmptyStateRecoveryProps> = ({
  recovery,
  hiddenCount = 0,
  onRelaxFilter,
  onUnhideMatching,
  onOpenHiddenModal,
  onResetAllFilters,
  searchQuery,
  onOpenQuickStack,
  primaryActionButtonRef,
  resetFiltersButtonRef,
}) => {
  const hasHiddenMatches = recovery.hiddenMatchIds.length > 0;
  const hiddenMatchCount = recovery.hiddenMatchIds.length;
  const relaxActions = recovery.actions.filter(
    (action): action is typeof action & { kind: RelaxableFilterKind } => action.kind !== 'hidden'
  );
  const trimmedQuery = searchQuery?.trim() ?? '';
  const showQuickStack = Boolean(onOpenQuickStack && trimmedQuery.length > 0);
  const hasActions = showQuickStack || hasHiddenMatches || relaxActions.length > 0;
  const showManageHiddenFallback = hiddenCount > 0 && !hasHiddenMatches;

  return (
    <div className="text-center py-12 px-5 sm:px-8 sm:py-14 bg-zinc-900/50 border border-zinc-800 rounded-2xl mt-4">
      <div className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto mb-3.5">
        {hasHiddenMatches ? (
          <EyeOff className="w-5 h-5 text-zinc-400" aria-hidden="true" />
        ) : (
          <Utensils className="w-5 h-5 text-zinc-400" aria-hidden="true" />
        )}
      </div>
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
          {showQuickStack && (
            <button
              type="button"
              onClick={() => onOpenQuickStack!(trimmedQuery)}
              className="min-h-9 px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 transition-colors duration-150 cursor-pointer max-w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <Calculator className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
              <span className="break-words">Check stack for &ldquo;{trimmedQuery}&rdquo;</span>
            </button>
          )}
          {hasHiddenMatches && (
            <>
              <button
                ref={primaryActionButtonRef}
                type="button"
                onClick={() => onUnhideMatching(recovery.hiddenMatchIds)}
                className="min-h-9 px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/40 text-emerald-100 transition-colors duration-150 tabular-nums cursor-pointer max-w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                <span className="wrap-break-word">
                  Unhide {hiddenMatchCount} matching {hiddenMatchCount === 1 ? 'spot' : 'spots'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenHiddenModal(recovery.hiddenMatchIds)}
                className="min-h-9 px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/80 text-zinc-100 transition-colors duration-150 cursor-pointer max-w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span className="wrap-break-word">Review in Hidden Places</span>
              </button>
            </>
          )}
          {relaxActions.map((action, index) => (
            <button
              key={action.kind}
              ref={!hasHiddenMatches && index === 0 ? primaryActionButtonRef : undefined}
              type="button"
              onClick={() => onRelaxFilter(action.kind)}
              className="min-h-9 px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/40 text-emerald-100 transition-colors duration-150 tabular-nums cursor-pointer max-w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <span className="wrap-break-word">{action.label}</span>
            </button>
          ))}
        </div>
      )}

      {(recovery.hasFilterConstraint || showManageHiddenFallback) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {recovery.hasFilterConstraint && (
            <button
              ref={resetFiltersButtonRef}
              type="button"
              onClick={onResetAllFilters}
              className={
                hasActions
                  ? 'min-h-9 px-3.5 py-1.5 bg-transparent hover:bg-zinc-800/80 text-xs font-medium text-zinc-400 hover:text-zinc-100 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400'
                  : 'min-h-9 px-4 py-2 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/50 text-xs font-semibold text-emerald-100 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400'
              }
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset All Filters
            </button>
          )}
          {showManageHiddenFallback && (
            <button
              type="button"
              onClick={() => onOpenHiddenModal()}
              className="min-h-9 px-4 py-2 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 rounded-lg transition-colors duration-150 inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              Manage hidden places
            </button>
          )}
        </div>
      )}
    </div>
  );
};
