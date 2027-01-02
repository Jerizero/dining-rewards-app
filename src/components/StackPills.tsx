import React from 'react';
import type { StackComponent } from '../types';

interface StackPillsProps {
  components: StackComponent[];
  as?: 'data' | 'span';
  ariaLabel?: string;
  className?: string;
}

export const StackPills: React.FC<StackPillsProps> = ({
  components,
  as = 'span',
  ariaLabel,
  className,
}) => {
  if (components.length === 0) return null;

  const PillTag = as;
  const containerClass = className
    ? `flex flex-wrap items-center gap-1 ${className}`
    : 'flex flex-wrap items-center gap-1';

  return (
    <div data-stack-pills="true" className={containerClass} aria-label={ariaLabel}>
      {components.map((comp, idx) => (
        <React.Fragment key={`${comp.kind}-${comp.label}-${idx}`}>
          {idx > 0 && (
            <span className="text-[10px] font-mono text-slate-500" aria-hidden="true">
              +
            </span>
          )}
          <PillTag
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-mono font-medium leading-none ${
              comp.rentDay
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : comp.unverified
                  ? 'bg-amber-950/40 border-amber-700/50 text-amber-300'
                  : comp.kind === 'platform'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : comp.kind === 'bonus'
                      ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                      : 'bg-slate-800/90 border-slate-700/80 text-slate-200'
            }`}
          >
            {comp.label}
          </PillTag>
        </React.Fragment>
      ))}
    </div>
  );
};
