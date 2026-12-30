import React, { useMemo, useState } from 'react';
import type { CardProfile, Recommendation, Venue } from '../types';
import {
  PROGRAM_FACTS,
  buildRewards,
  carryStatus,
  describeEstimate,
  describeWayToPay,
  formatDay,
  isCalendarDate,
  parseBill,
  type Visit,
} from '../utils/visits';
import { getCardShortName } from '../utils/calculator';
import { PersonalSheet } from './PersonalSheet';

export interface WaysToPay {
  stacks: Recommendation[];
  isRentDay: boolean;
}

interface VisitSheetProps {
  visit: Visit;
  isNew: boolean;
  /** Undefined when the restaurant has left the catalog; payment then stays as logged. */
  venue: Venue | undefined;
  cards: CardProfile[];
  today: string;
  waysToPayOn: (venue: Venue, date: string) => WaysToPay;
  saveFailed: boolean;
  onSave: (visit: Visit) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/** Re-derives what a visit should earn for a given way to pay and day. */
export function applyWayToPay(
  visit: Visit,
  venue: Venue,
  cards: CardProfile[],
  platform: string,
  date: string,
  { stacks, isRentDay }: WaysToPay
): Visit {
  const stack = stacks.find((s) => s.primaryPlatform === platform);
  const card = stack && cards.find((c) => c.id === stack.recommendedCardId);
  return {
    ...visit,
    date,
    platform: stack ? platform : 'none',
    cardName: card ? getCardShortName(card) : '',
    rewards: stack
      ? carryStatus(buildRewards(venue, stack, card, date, isRentDay), visit.rewards, date === visit.date)
      : [],
  };
}

/** The visit is already saved when this opens, so closing it is always safe. */
export const VisitSheet: React.FC<VisitSheetProps> = ({
  visit,
  isNew,
  venue,
  cards,
  today,
  waysToPayOn,
  saveFailed,
  onSave,
  onDelete,
  onClose,
}) => {
  const [billText, setBillText] = useState(visit.bill === null ? '' : String(visit.bill));
  const billInvalid = billText.trim() !== '' && parseBill(billText) === null;
  const ways = useMemo(
    () => (venue ? waysToPayOn(venue, visit.date) : null),
    [venue, visit.date, waysToPayOn]
  );

  const handleDate = (date: string) => {
    if (!isCalendarDate(date) || date > today) return;
    onSave(
      venue ? applyWayToPay(visit, venue, cards, visit.platform, date, waysToPayOn(venue, date)) : { ...visit, date }
    );
  };
  const handleWay = (platform: string) => {
    if (venue && ways) onSave(applyWayToPay(visit, venue, cards, platform, visit.date, ways));
  };
  const handleBill = (raw: string) => {
    setBillText(raw);
    const bill = parseBill(raw);
    if (bill !== null || raw.trim() === '') onSave({ ...visit, bill });
  };

  return (
    <PersonalSheet
      titleId="visit-sheet-title"
      title={isNew ? `Logged: ${visit.venueName}` : visit.venueName}
      closeLabel="Close visit"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-personal grow" data-primary="">
            Done
          </button>
          <button
            type="button"
            onClick={() => {
              onDelete(visit.id);
              onClose();
            }}
            className="btn-personal"
          >
            {isNew ? "Undo, I didn't go" : 'Delete visit'}
          </button>
        </>
      }
    >
      <div className="space-y-6 px-4 py-4">
        {saveFailed && (
          <p role="alert" className="text-base font-medium text-status-check">
            This browser won't save the visit, so it will be gone when you close the app. Free up space or leave private
            browsing, then change anything here to try again.
          </p>
        )}

        <section aria-labelledby="visit-expect-title">
          <h3 id="visit-expect-title" className="text-base font-semibold">
            What to expect
          </h3>
          {visit.rewards.length === 0 ? (
            <p className="mt-2 text-base text-pretty text-ink-soft">
              No program reward to follow up. The visit still counts in your log.
            </p>
          ) : (
            <ul aria-live="polite" className="mt-1">
              {visit.rewards.map((reward) => (
                <li key={reward.program} className="border-b border-rule py-2 last:border-b-0">
                  <div className="text-base font-medium tabular-nums">{describeEstimate(reward, visit)}</div>
                  <div className="text-sm text-ink-soft">
                    {reward.expectedBy ? `By ${formatDay(reward.expectedBy, today)}. ` : ''}
                    {PROGRAM_FACTS[reward.program].timing}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {ways && (
          <fieldset>
            <legend className="text-base font-semibold">How did you pay?</legend>
            <div className="mt-2 space-y-2">
              {[...ways.stacks.map((s) => s.primaryPlatform as string), 'none'].map((platform) => {
                const stack = ways.stacks.find((s) => s.primaryPlatform === platform);
                const checked = visit.platform === platform;
                return (
                  <label
                    key={platform}
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-base ${
                      checked ? 'border-ink font-semibold' : 'border-edge'
                    }`}
                  >
                    <input
                      type="radio"
                      name="visit-way-to-pay"
                      checked={checked}
                      onChange={() => handleWay(platform)}
                      className="h-5 w-5 shrink-0 accent-action"
                    />
                    <span>{stack ? describeWayToPay(stack, cards) : 'Another way'}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <div className="flex flex-wrap gap-4">
          <label className="min-w-0 flex-1 basis-36 text-base font-semibold">
            Date
            <input
              type="date"
              value={visit.date}
              max={today}
              onChange={(e) => handleDate(e.target.value)}
              className="mt-2 block min-h-12 w-full rounded-xl border border-edge bg-transparent px-3 text-base font-normal text-ink dark:[color-scheme:dark]"
            />
          </label>
          <div className="min-w-0 flex-1 basis-36">
            <label className="block text-base font-semibold">
              Total bill (optional)
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={billText}
                onChange={(e) => handleBill(e.target.value)}
                aria-invalid={billInvalid}
                aria-describedby={billInvalid ? 'visit-bill-error' : undefined}
                className="mt-2 block min-h-12 w-full rounded-xl border border-edge bg-transparent px-3 text-base font-normal tabular-nums text-ink"
              />
            </label>
            {billInvalid && (
              <p id="visit-bill-error" role="alert" className="mt-1 text-sm text-status-check">
                Enter an amount like 84.50.
              </p>
            )}
          </div>
        </div>
      </div>
    </PersonalSheet>
  );
};
