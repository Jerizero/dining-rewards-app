import React from 'react';
import type { RewardAlertDetail, RewardAlertPill } from '../utils/rewardAlerts';

interface RewardAlertPillsProps {
  pills: RewardAlertPill[];
  variant?: 'default' | 'compact';
  className?: string;
}

export const RewardAlertPills: React.FC<RewardAlertPillsProps> = ({
  pills,
  variant = 'default',
  className,
}) => {
  if (pills.length === 0) return null;

  const isCompact = variant === 'compact';
  const containerClass = className
    ? `flex flex-wrap items-center ${isCompact ? 'gap-1' : 'gap-1.5'} ${className}`
    : `flex flex-wrap items-center ${isCompact ? 'gap-1' : 'gap-1.5'}`;
  const pillSizeClass = isCompact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]';

  return (
    <div className={containerClass}>
      {pills.map(({ key, label }, idx) => (
        <React.Fragment key={key}>
          {idx > 0 ? ' ' : null}
          <span
            className={`inline-flex items-center rounded border border-amber-500/40 bg-amber-500/10 ${pillSizeClass} font-medium text-amber-300`}
          >
            {label}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};

interface RewardAlertDetailsProps {
  details: RewardAlertDetail[];
  variant?: 'card' | 'compact';
}

export const RewardAlertDetails: React.FC<RewardAlertDetailsProps> = ({
  details,
  variant = 'card',
}) => {
  if (details.length === 0) return null;

  const sizeClass = variant === 'compact' ? 'text-[11px]' : 'text-xs';
  const capTextClass = variant === 'compact' ? 'text-zinc-300' : 'text-slate-300';

  return (
    <>
      {details.map(({ key, label, text, tone }) => (
        <p
          key={key}
          className={`${sizeClass} leading-relaxed text-pretty ${
            tone === 'cap' ? capTextClass : 'text-amber-200/90'
          }`}
        >
          <span className={`font-semibold ${tone === 'cap' ? 'text-amber-300' : 'text-amber-400'}`}>
            {label}
          </span>
          {text}
        </p>
      ))}
    </>
  );
};
