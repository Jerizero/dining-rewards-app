import React from 'react';
import { Recommendation } from '../types';
import {
  DEFAULT_TIP_PERCENT,
  NYC_SALES_TAX_RATE,
  formatMarginLabel,
  formatPercent,
  getMarginTone,
  getMarginToneClass,
} from '../utils/calculator';

interface StackMathBreakdownProps {
  stack: Recommendation;
  variant?: 'panel' | 'compact';
  surface?: 'slate' | 'zinc';
  tipPercent?: number;
}

const SURFACE_STYLES = {
  slate: {
    container: 'rounded-lg bg-slate-900/70 border border-slate-800/90 px-2.5 py-2 space-y-1',
    header: 'flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold uppercase tracking-wider text-slate-400',
    layerLabel: 'font-medium text-slate-100',
    value: 'text-emerald-300',
    footerBorder: 'border-white/[0.06]',
    footerLabel: 'text-slate-300',
  },
  zinc: {
    container: 'rounded-lg bg-zinc-900/60 border border-zinc-700/50 px-2.5 py-2 space-y-1',
    header: 'flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold uppercase tracking-wider text-zinc-400',
    layerLabel: 'font-medium text-zinc-100',
    value: 'text-emerald-400',
    footerBorder: 'border-white/5',
    footerLabel: 'text-zinc-300',
  },
} as const;

export const StackMathBreakdown: React.FC<StackMathBreakdownProps> = ({
  stack,
  variant = 'panel',
  surface = 'slate',
  tipPercent = DEFAULT_TIP_PERCENT,
}) => {
  const breakdown = stack.breakdown ?? [];
  if (breakdown.length === 0) return null;

  const isCompact = variant === 'compact';
  const tokens = SURFACE_STYLES[surface];

  const list = (
    <ul className={isCompact ? 'space-y-0.5 pt-1 border-t border-white/5' : 'space-y-1'}>
      {breakdown.map((layer, idx) => (
        <li
          key={`${layer.kind}-${layer.label}-${idx}`}
          className="flex items-baseline justify-between gap-2 text-[11px]"
        >
          {isCompact ? (
            <>
              <span className="text-zinc-400 min-w-0 wrap-break-word">
                <span className="text-zinc-200 font-medium">{layer.label}</span> · {layer.formula}
              </span>
              <span className="font-mono text-zinc-200 shrink-0 tabular-nums">
                +{formatPercent(layer.percentValue)}%
              </span>
            </>
          ) : (
            <>
              <span className="text-zinc-300 min-w-0 wrap-break-word">
                <span className={tokens.layerLabel}>{layer.label}</span>
                <span className="text-zinc-400"> · {layer.formula}</span>
              </span>
              <span className={`font-mono ${tokens.value} shrink-0 tabular-nums`}>
                +{formatPercent(layer.percentValue)}%
              </span>
            </>
          )}
        </li>
      ))}
    </ul>
  );

  if (isCompact) return list;

  const marginSummary =
    stack.runnerUpPlatform && stack.marginVsNextPct !== undefined && stack.marginVsNextPct >= 0
      ? formatMarginLabel(stack, true)
      : null;
  const marginToneClass = getMarginToneClass(getMarginTone(stack, true), 'header');
  const hasPreTaxProgram =
    stack.primaryPlatform === 'inKind' ||
    stack.primaryPlatform === 'Seated' ||
    stack.primaryPlatform === 'Resy Rewards' ||
    stack.primaryPlatform === 'Blackbird' ||
    breakdown.some((layer) => layer.kind !== 'card' && !layer.label.startsWith('Bilt'));

  return (
    <div className={tokens.container}>
      <div className={tokens.header}>
        <span>Stack math</span>
        {marginSummary && (
          <span className={`normal-case font-medium tabular-nums ${marginToneClass}`}>
            {marginSummary}
          </span>
        )}
      </div>
      {list}
      <div
        className={`pt-1 border-t ${tokens.footerBorder} flex items-center justify-between text-[11px] font-semibold`}
      >
        <span className={tokens.footerLabel}>Total estimated return</span>
        <span className={`font-mono ${tokens.value} tabular-nums`}>
          ~{formatPercent(stack.rawPercentValue)}%
        </span>
      </div>
      {hasPreTaxProgram ? (
        <p className="pt-1 text-[10px] leading-relaxed text-zinc-400 tabular-nums text-pretty">
          Effective return on total bill ({(NYC_SALES_TAX_RATE * 100).toFixed(3)}% NYC tax + {formatPercent(tipPercent)}% tip).
          {stack.primaryPlatform === 'inKind'
            ? ' inKind covers pre-tax F&B only; card earn applies to tax & tip.'
            : stack.primaryPlatform === 'Seated' || stack.primaryPlatform === 'Resy Rewards'
              ? ` ${stack.primaryPlatform} earns on pre-tax F&B only; card & Bilt earn on total bill.`
              : ''}
        </p>
      ) : (
        <p className="pt-1 text-[10px] leading-relaxed text-zinc-400 text-pretty">
          Earns on total bill including tax and tip.
        </p>
      )}
    </div>
  );
};
