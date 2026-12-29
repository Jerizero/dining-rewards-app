import type { ProgramConflict, Recommendation, RecommendationWarning } from '../types';

export interface RewardAlertPill {
  key: string;
  label: string;
  kind: 'cap' | 'inkind-conflict' | 'booking-conflict';
}

export interface RewardAlertDetail {
  key: string;
  label: string;
  text: string;
  tone: 'cap' | 'conflict';
}

export interface ExtractedRewardAlerts {
  capWarnings: RecommendationWarning[];
  inKindConflictTargets: string[];
  seatedBookingConflict: ProgramConflict | undefined;
  pills: RewardAlertPill[];
  details: RewardAlertDetail[];
  hasAlerts: boolean;
}

export interface ExtractRewardAlertsOptions {
  includeInKindConflict?: boolean;
}

export function formatInKindConflictWarning(targets: string[]): string | null {
  if (targets.length === 0) return null;
  return `Paying in-app with inKind forfeits card-linked ${targets.join(' & ')} rewards. Pay in-app with inKind OR swipe a linked card.`;
}

export function extractRewardAlerts(
  stack: Recommendation | undefined,
  options: ExtractRewardAlertsOptions = {}
): ExtractedRewardAlerts {
  const { includeInKindConflict = true } = options;
  const capWarnings = (stack?.warnings ?? []).filter((w) => w.code !== 'stale-terms');
  const inKindConflicts = (stack?.conflicts ?? []).filter((c) => c.code === 'inkind-vs-card-linked');
  const inKindConflictTargets = inKindConflicts.map((c) => c.programs[1]);
  const seatedBookingConflict = (stack?.conflicts ?? []).find(
    (c) => c.code === 'seated-booking-vs-third-party'
  );

  const pills: RewardAlertPill[] = capWarnings.map((w, idx) => ({
    key: `${w.code}-${idx}`,
    label: w.label,
    kind: 'cap',
  }));

  if (includeInKindConflict && inKindConflictTargets.length > 0) {
    pills.push({
      key: 'conflict-inkind',
      label: `Conflict: inKind forfeits ${inKindConflictTargets.join(' & ')}`,
      kind: 'inkind-conflict',
    });
  }

  if (seatedBookingConflict) {
    pills.push({
      key: 'conflict-seated-booking',
      label: seatedBookingConflict.label,
      kind: 'booking-conflict',
    });
  }

  const details: RewardAlertDetail[] = capWarnings.map((w, idx) => ({
    key: `${w.code}-${idx}`,
    label:
      w.code === 'rent-day-cap'
        ? 'Cap & Crossover: '
        : w.code === 'unverified-proxy'
          ? 'Proxy Listing: '
          : 'Cap Note: ',
    text: w.detail,
    tone: 'cap',
  }));

  const inKindConflictSummary = includeInKindConflict
    ? formatInKindConflictWarning(inKindConflictTargets)
    : null;
  if (inKindConflictSummary) {
    details.push({
      key: 'conflict-inkind',
      label: 'Conflict Warning: ',
      text: inKindConflictSummary,
      tone: 'conflict',
    });
  }

  if (seatedBookingConflict) {
    details.push({
      key: 'conflict-seated-booking',
      label: 'Booking Warning: ',
      text: seatedBookingConflict.detail,
      tone: 'conflict',
    });
  }

  return {
    capWarnings,
    inKindConflictTargets,
    seatedBookingConflict,
    pills,
    details,
    hasAlerts: pills.length > 0 || details.length > 0,
  };
}
