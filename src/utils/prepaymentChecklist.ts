import type { ProgramAction } from './nextActions';

export type PrepaymentStageId = 'before-arriving' | 'on-arrival' | 'when-paying';

export interface PrepaymentChecklistStage {
  id: PrepaymentStageId;
  label: string;
  actions: ProgramAction[];
}

const STAGE_ORDER: ReadonlyArray<{ id: PrepaymentStageId; label: string }> = [
  { id: 'before-arriving', label: 'Before arriving' },
  { id: 'on-arrival', label: 'On arrival' },
  { id: 'when-paying', label: 'When paying' },
];

export function classifyPrepaymentStage(action: ProgramAction): PrepaymentStageId {
  switch (action.program) {
    case 'Resy Rewards':
    case 'Seated':
    case 'Book':
    case 'Go':
      return 'before-arriving';
    case 'Blackbird':
      return 'on-arrival';
    case 'inKind':
    case 'Bilt':
    default:
      return 'when-paying';
  }
}

/**
 * Groups venueNextActions / visibleActions output into chronological pre-payment
 * stages while preserving every action's conflict metadata, exclusivity group,
 * and freshness filtering. Empty stages are omitted.
 */
export function groupPrepaymentChecklist(
  actions: readonly ProgramAction[]
): PrepaymentChecklistStage[] {
  const buckets: Record<PrepaymentStageId, ProgramAction[]> = {
    'before-arriving': [],
    'on-arrival': [],
    'when-paying': [],
  };

  for (const action of actions) {
    buckets[classifyPrepaymentStage(action)].push(action);
  }

  return STAGE_ORDER.filter(({ id }) => buckets[id].length > 0).map(({ id, label }) => ({
    id,
    label,
    actions: buckets[id],
  }));
}
