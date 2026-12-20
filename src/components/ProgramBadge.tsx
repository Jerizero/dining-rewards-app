import React from 'react';

export type RewardsProgram = 'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards';
export type ProgramBadgeTone = 'default' | 'rent-day' | 'proxy';

interface ProgramBadgeProps {
  program: RewardsProgram;
  label: string;
  tone?: ProgramBadgeTone;
  title?: string;
}

const DEFAULT_STYLES: Record<RewardsProgram, { pill: string; icon: string }> = {
  inKind: {
    pill: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
    icon: 'text-emerald-400',
  },
  Seated: {
    pill: 'bg-sky-500/10 border-sky-500/30 text-sky-300',
    icon: 'text-sky-400',
  },
  Bilt: {
    pill: 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300',
    icon: 'text-indigo-400',
  },
  Blackbird: {
    pill: 'bg-purple-500/10 border-purple-500/30 text-purple-300',
    icon: 'text-purple-400',
  },
  'Resy Rewards': {
    pill: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
    icon: 'text-rose-400',
  },
};

const TONE_OVERRIDES: Record<Exclude<ProgramBadgeTone, 'default'>, { pill: string; icon: string }> = {
  'rent-day': {
    pill: 'bg-amber-500/20 border-amber-400/60 text-amber-200 font-semibold',
    icon: 'text-amber-300',
  },
  proxy: {
    pill: 'bg-amber-950/30 border-amber-700/50 text-amber-300',
    icon: 'text-amber-400',
  },
};

function ProgramBrandMark({ program, className }: { program: RewardsProgram; className: string }) {
  switch (program) {
    case 'inKind':
      return (
        <svg aria-hidden="true" className={`w-3 h-3 shrink-0 ${className}`} fill="none" viewBox="0 0 16 16">
          <rect x="2" y="2" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="8" cy="8" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'Seated':
      return (
        <svg
          aria-hidden="true"
          className={`w-3 h-3 shrink-0 ${className}`}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
          viewBox="0 0 16 16"
        >
          <path d="M4.5 2.5v5.5a1 1 0 001 1h5a1 1 0 001-1V2.5" />
          <path d="M3.5 9h9" />
          <path d="M5 9v4.5M11 9v4.5" />
        </svg>
      );
    case 'Bilt':
      return (
        <svg
          aria-hidden="true"
          className={`w-3 h-3 shrink-0 ${className}`}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
          viewBox="0 0 16 16"
        >
          <path d="M4.5 3h4a2.2 2.2 0 010 4.4H4.5V3z" />
          <path d="M4.5 7.4h4.5a2.4 2.4 0 010 4.8H4.5V7.4z" />
        </svg>
      );
    case 'Blackbird':
      return (
        <svg
          aria-hidden="true"
          className={`w-3 h-3 shrink-0 ${className}`}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
          viewBox="0 0 16 16"
        >
          <path d="M2.5 11.5C4.5 6.5 8 4 13.5 3.5c-1.8 2.2-2.6 4.4-2.5 6.5-2.2-.2-4.6.3-8.5 1.5z" />
          <path d="M6.5 9.5L13.5 3.5" />
        </svg>
      );
    case 'Resy Rewards':
      return (
        <svg
          aria-hidden="true"
          className={`w-3 h-3 shrink-0 ${className}`}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
          viewBox="0 0 16 16"
        >
          <path d="M4.5 13V3h4a2.5 2.5 0 010 5H4.5" />
          <path d="M8.5 8l3 5" />
        </svg>
      );
  }
}

export const ProgramBadge: React.FC<ProgramBadgeProps> = ({
  program,
  label,
  tone = 'default',
  title,
}) => {
  const style = tone === 'default' ? DEFAULT_STYLES[program] : TONE_OVERRIDES[tone];

  return (
    <span
      data-program-badge={program}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium ${style.pill}`}
      title={title}
    >
      <ProgramBrandMark program={program} className={style.icon} />
      <span>{label}</span>
    </span>
  );
};
