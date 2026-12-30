import React, { useRef, useState } from 'react';
import {
  PROGRAM_FACTS,
  canMarkMissing,
  describeEstimate,
  formatDay,
  rewardState,
  supportNote,
  visitNeedsLook,
  type RewardProgram,
  type RewardTone,
  type Visit,
  type VisitReward,
} from '../utils/visits';
import { createBackup, parseBackup, type SavedPlace } from '../utils/personalStorage';
import { PersonalSheet } from './PersonalSheet';

interface VisitLogProps {
  visits: Visit[];
  places: SavedPlace[];
  today: string;
  saveFailed: boolean;
  onSave: (visit: Visit) => void;
  onEdit: (visit: Visit) => void;
  onImport: (backup: { places: SavedPlace[]; visits: Visit[] }) => void;
  onClose: () => void;
}

const TONE_CLASS: Record<RewardTone, string> = {
  waiting: 'text-ink-soft',
  check: 'text-status-check',
  late: 'text-status-check',
  missing: 'text-status-check',
  posted: 'text-status-good',
  closed: 'text-ink-soft',
};

const SupportNote: React.FC<{ note: string; app: string }> = ({ note, app }) => {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(note);
      setState('copied');
    } catch {
      setState('manual');
    }
  };
  return (
    <>
      <button type="button" onClick={copy} className="btn-personal" data-primary="">
        {state === 'copied' ? 'Copied' : `Copy a note for ${app} support`}
      </button>
      {state === 'manual' && (
        <textarea
          readOnly
          aria-label={`Note for ${app} support`}
          value={note}
          rows={5}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full rounded-xl border border-edge bg-transparent p-3 text-base"
        />
      )}
    </>
  );
};

const RewardRow: React.FC<{
  visit: Visit;
  reward: VisitReward;
  today: string;
  onChange: (program: RewardProgram, patch: Partial<VisitReward>) => void;
}> = ({ visit, reward, today, onChange }) => {
  const facts = PROGRAM_FACTS[reward.program];
  const state = rewardState(reward, visit.date, today);
  const set = (patch: Partial<VisitReward>) => onChange(reward.program, patch);
  const what = `${facts.name} from ${visit.venueName}`;
  const settled = reward.status === 'posted' || reward.status === 'closed';

  return (
    <li data-reward={reward.program} className="border-t border-rule py-3">
      <div className="text-base font-medium tabular-nums">{describeEstimate(reward, visit)}</div>
      <p className={`text-sm font-medium ${TONE_CLASS[state.tone]}`}>{state.text}</p>

      {reward.status === 'missing' && (
        <div className="mt-2 text-sm">
          <h4 className="font-semibold">Check these first</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-pretty">
            {facts.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {reward.status === 'missing' && <SupportNote note={supportNote(visit, reward)} app={facts.app} />}
        {!settled && (
          <button
            type="button"
            onClick={() => set({ status: 'posted' })}
            aria-label={`It posted: ${what}`}
            className="btn-personal"
          >
            It posted
          </button>
        )}
        {reward.status === 'waiting' && canMarkMissing(reward, visit.date, today) && (
          <button
            type="button"
            onClick={() => set({ status: 'missing' })}
            aria-label={`It's missing: ${what}`}
            className="btn-personal"
          >
            It's missing
          </button>
        )}
        {reward.status === 'missing' && (
          <button
            type="button"
            onClick={() => set({ status: 'closed' })}
            aria-label={`Stop tracking ${what}`}
            className="btn-personal"
            data-quiet=""
          >
            Stop tracking
          </button>
        )}
        {reward.program === 'inKind' && state.tone === 'posted' && !reward.used && (
          <button
            type="button"
            onClick={() => set({ used: true })}
            aria-label={`I used it: ${what}`}
            className="btn-personal"
          >
            I used it
          </button>
        )}
        {settled && (
          <button
            type="button"
            onClick={() => set({ status: 'waiting', used: false })}
            aria-label={`Undo: ${what}`}
            className="btn-personal"
            data-quiet=""
          >
            Undo
          </button>
        )}
      </div>
    </li>
  );
};

export const VisitLog: React.FC<VisitLogProps> = ({
  visits,
  places,
  today,
  saveFailed,
  onSave,
  onEdit,
  onImport,
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [backupMessage, setBackupMessage] = useState('');
  // Fixed while the log is open, so a visit doesn't jump away from the finger that settled it.
  const [groupOf] = useState(() => {
    const groups = new Map(visits.map((v) => [v.id, groupFor(v, today)]));
    return (visit: Visit) => groups.get(visit.id) ?? groupFor(visit, today);
  });
  const newestFirst = [...visits].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const saveBackup = () => {
    const url = URL.createObjectURL(new Blob([createBackup(places, visits)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `dining-visits-${today}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMessage('Backup saved to your downloads.');
  };
  const loadBackup = async (file: File | undefined) => {
    if (!file) return;
    const backup = parseBackup(await file.text().catch(() => ''));
    if (!backup) {
      setBackupMessage("That file isn't a backup from this app. Nothing changed.");
      return;
    }
    const have = new Set(visits.map((v) => v.id));
    const added = backup.visits.filter((v) => !have.has(v.id)).length;
    onImport(backup);
    setBackupMessage(added === 1 ? 'Added 1 visit.' : `Added ${added} visits.`);
  };

  return (
    <PersonalSheet
      titleId="visit-log-title"
      title="Visits"
      closeLabel="Close visits"
      onClose={onClose}
      footer={
        <>
          <p className="basis-full text-sm text-pretty text-ink-soft">
            Your visits live only in this browser. Clearing its data erases them.
          </p>
          <button type="button" onClick={saveBackup} className="btn-personal">
            Save a backup
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-personal" data-quiet="">
            Load a backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Backup file"
            onChange={(e) => {
              void loadBackup(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <p role="status" className="text-sm">
            {backupMessage}
          </p>
        </>
      }
    >
      {saveFailed && (
        <p role="alert" className="px-4 pt-4 text-base font-medium text-status-check">
          This browser didn't save your last change. Save a backup before you close the app.
        </p>
      )}
      {visits.length === 0 && (
        <p className="px-4 py-6 text-base text-ink-soft">No visits yet. Tap "I went" on a restaurant after a meal.</p>
      )}
      {GROUPS.map((group) => {
        const inGroup = newestFirst.filter((v) => groupOf(v) === group);
        if (inGroup.length === 0) return null;
        return (
          <section key={group} aria-label={group} className="px-4 pt-4 pb-2">
            <h3 className="text-base font-semibold">{group}</h3>
            {inGroup.map((visit) => (
              <article key={visit.id} aria-label={`${visit.venueName}, ${formatDay(visit.date, today)}`} className="mt-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-display text-xl leading-6 wrap-break-word">{visit.venueName}</h4>
                    <p className="text-sm text-ink-soft tabular-nums">
                      {formatDay(visit.date, today)}
                      {visit.bill !== null ? `, $${visit.bill.toLocaleString('en-US')} total` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEdit(visit)}
                    aria-label={`Edit visit to ${visit.venueName}`}
                    className="btn-personal shrink-0"
                    data-quiet=""
                  >
                    Edit
                  </button>
                </div>
                {visit.rewards.length > 0 && (
                  <ul className="mt-2">
                    {visit.rewards.map((reward) => (
                      <RewardRow
                        key={reward.program}
                        visit={visit}
                        reward={reward}
                        today={today}
                        onChange={(program, patch) =>
                          onSave({
                            ...visit,
                            rewards: visit.rewards.map((r) => (r.program === program ? { ...r, ...patch } : r)),
                          })
                        }
                      />
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </section>
        );
      })}
    </PersonalSheet>
  );
};

const GROUPS = ['Needs a look', 'On the way', 'Done'] as const;

function groupFor(visit: Visit, today: string): (typeof GROUPS)[number] {
  if (visitNeedsLook(visit, today)) return 'Needs a look';
  return visit.rewards.some((r) => r.status === 'waiting') ? 'On the way' : 'Done';
}
