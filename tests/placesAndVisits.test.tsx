import './domSetup';
import { after, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { App } from '../src/App';
import { VENUES } from '../src/data/venues';
import { PLACES_KEY, VISITS_KEY, loadVisits } from '../src/utils/personalStorage';
import { WALLET_CONFIRMED_KEY } from '../src/utils/storage';
import { addDays, mealDate, type Visit } from '../src/utils/visits';
import { mountElement, typeIntoInput, type MountedView } from './testDom';

(globalThis as Record<string, unknown>).HTMLInputElement = window.HTMLInputElement;
(globalThis as Record<string, unknown>).HTMLTextAreaElement = window.HTMLTextAreaElement;

// A fixed evening: the real date would change results on Rent Day and once catalog terms age out.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-29T23:00:00Z') });
const today = mealDate(new Date());
// The weekly refresh runs these tests on new data, so pick a restaurant by its programs, not its name.
const spot = VENUES.find((v) => v.bilt?.verified && v.blackbird?.available && !v.seated && !v.inKind && !v.resyRewards)!;
const biltRate = spot.bilt!.baseMultiplier;
let view: MountedView | null = null;

const all = <T extends Element = HTMLElement>(sel: string) => Array.from(document.querySelectorAll<T>(sel));
const button = (label: string | RegExp, root: ParentNode = document) => {
  const found = Array.from(root.querySelectorAll<HTMLElement>('button, a')).find((el) => {
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    return typeof label === 'string' ? name === label : label.test(name);
  });
  assert.ok(found, `Expected a control named ${label}`);
  return found;
};
const click = (el: Element) =>
  act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
const section = () => document.querySelector<HTMLElement>('section[aria-labelledby="your-places-title"]');
const dialog = () => {
  const el = document.querySelector<HTMLElement>('[role="dialog"]');
  assert.ok(el, 'a dialog is open');
  return el;
};
const open = async () => { view = await mountElement(<App />); };
const reopen = async () => { await view?.unmount(); await open(); };

function seedVisit(overrides: Partial<Visit>): Visit {
  return {
    id: 'seed', venueId: VENUES[0].id, venueName: VENUES[0].name, date: today, platform: 'Bilt', cardName: 'Amex Gold',
    bill: 100, tipPercent: 20,
    rewards: [{ program: 'Bilt', basis: { kind: 'points', rate: 5, of: 'bill' }, expectedBy: addDays(today, 7), status: 'waiting' }],
    ...overrides,
  };
}
const seed = (...visits: Visit[]) => localStorage.setItem(VISITS_KEY, JSON.stringify(visits));

beforeEach(async () => {
  await view?.unmount();
  view = null;
  localStorage.clear();
  localStorage.setItem(WALLET_CONFIRMED_KEY, 'true');
});
after(async () => { await view?.unmount(); });

describe('Your places and visits, start to finish', () => {
  it('on day one, explains itself and saves the first place with one tap on a card', async () => {
    await open();
    assert.match(section()!.textContent!, /Save a spot below and it stays up here/);
    const save = document.querySelector('main article')!.querySelector<HTMLElement>('button[aria-label^="Save "]')!;
    await click(save);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(save.textContent, 'Saved');
    assert.equal(all('[data-your-place]').length, 1);
  });

  it('saves from a card, ranks by today\'s reward after a reload, and undoes a removal', async () => {
    await open();
    assert.match(section()!.textContent!, /Save a spot below/);
    const saves = all('main article button').filter((b) => b.getAttribute('aria-label')?.startsWith('Save '));
    const names = [saves[5], saves[0]].map((b) => b.getAttribute('aria-label')!.replace('Save ', ''));
    await click(saves[5]);
    await click(saves[0]);

    await reopen();
    const rows = all('[data-your-place]');
    assert.equal(rows.length, 2);
    const percents = rows.map((r) => Number(r.textContent!.match(/(\d+(?:\.\d)?)%\s*est\. back/)?.[1]));
    assert.ok(percents[0] >= percents[1], `ranked best first: ${percents}`);
    for (const name of names) assert.ok(rows.some((r) => r.textContent!.includes(name)));

    await click(button(`Remove ${names[0]} from your places`));
    assert.equal(all('[data-your-place]').length, 1);
    await click(button('Undo', section()!));
    assert.equal(all('[data-your-place]').length, 2);
  });

  it('logs a meal in one tap, corrects it in place, and does not log the same night twice', async () => {
    localStorage.setItem(PLACES_KEY, JSON.stringify([{ id: spot.id, name: spot.name }]));
    await open();
    await click(button(`I went to ${spot.name}`, section()!));

    // Saved before anything else is touched.
    let [visit] = loadVisits();
    assert.deepEqual([visit.date, visit.venueId], [today, spot.id]);
    assert.deepEqual(visit.rewards.map((r) => r.program), ['Bilt', 'Blackbird']);
    assert.match(dialog().textContent!, new RegExp(`Up to ${biltRate}x Bilt points`));

    const bill = dialog().querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
    await act(async () => typeIntoInput(bill, '100'));
    assert.match(dialog().textContent!, new RegExp(`Up to ${(biltRate * 100).toLocaleString('en-US')} Bilt points`));
    await act(async () => typeIntoInput(bill, '10x'));
    assert.equal(bill.getAttribute('aria-invalid'), 'true');
    assert.equal(loadVisits()[0].bill, 100, 'an unreadable amount never replaces a good one');

    const radios = Array.from(dialog().querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    await click(radios.at(-1)!);
    assert.deepEqual(loadVisits()[0].rewards, []);
    await click(radios[0]);
    [visit] = loadVisits();
    assert.deepEqual(visit.rewards.map((r) => r.program), ['Bilt', 'Blackbird']);

    await click(button('Done'));
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await click(button(`I went to ${spot.name}`, section()!));
    assert.equal(loadVisits().length, 1);
    await click(button('Delete visit'));
    assert.equal(loadVisits().length, 0);
  });

  it('undoes a mistaken tap', async () => {
    await open();
    await click(all('main article button').find((b) => b.getAttribute('aria-label')?.startsWith('I went to '))!);
    assert.equal(loadVisits().length, 1);
    await click(button("Undo, I didn't go"));
    assert.equal(loadVisits().length, 0);
  });

  it('raises a late reward on the home screen and walks it to an answer', async () => {
    const date = addDays(today, -10);
    seed(seedVisit({ date, rewards: [{ program: 'Bilt', basis: { kind: 'points', rate: 5, of: 'bill' }, expectedBy: addDays(date, 7), status: 'waiting' }] }));
    await open();
    await click(button(/^Bilt Dining points from .+ are late/));
    assert.match(dialog().textContent!, /Needs a look/);
    assert.match(dialog().textContent!, /Not posted yet, expected by/);

    await click(button(/^It's missing/));
    assert.match(dialog().textContent!, /The card was linked in Bilt before you paid/);
    let copied = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { copied = t; } } });
    await click(button('Copy a note for Bilt support'));
    assert.ok(copied.includes(`I ate at ${VENUES[0].name}`));

    await click(button(/^It posted/));
    assert.equal(loadVisits()[0].rewards[0].status, 'posted');
    await click(button('Close visits'));
    assert.doesNotMatch(section()!.textContent!, /late|missing/i);
  });

  it('offers no Missing button before the expected day', async () => {
    seed(seedVisit({}));
    await open();
    await click(button('Visits', section()!));
    assert.match(dialog().textContent!, /On the way/);
    assert.ok(!all('[role="dialog"] button').some((b) => /missing/i.test(b.getAttribute('aria-label') ?? '')));
  });

  it('returns to the log after an edit started there', async () => {
    seed(seedVisit({}));
    await open();
    await click(button('Visits', section()!));
    await click(button(`Edit visit to ${VENUES[0].name}`));
    await click(button('Done'));
    assert.match(dialog().textContent!, /On the way/);
  });

  it('steps aside while searching so the match is first', async () => {
    await open();
    const search = document.querySelector<HTMLInputElement>('input[aria-label="Search spot, dish, or neighborhood"]')!;
    await act(async () => typeIntoInput(search, spot.name));
    assert.equal(section(), null);
    await act(async () => typeIntoInput(search, ''));
    assert.ok(section());
  });

  it('names a saved place that left the catalog and one that is hidden', async () => {
    localStorage.setItem(PLACES_KEY, JSON.stringify([{ id: 'gone-for-good', name: 'Gone Bistro' }, { id: spot.id, name: spot.name }]));
    localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify([spot.id]));
    seed(seedVisit({ venueId: 'gone-for-good', venueName: 'Gone Bistro' }));
    await open();
    assert.match(section()!.textContent!, /Gone Bistro isn't in the rewards list any more/);
    assert.match(section()!.textContent!, /1 saved place is hidden/);
    await click(button('Visits', section()!));
    await click(button('Edit visit to Gone Bistro'));
    assert.equal(dialog().querySelector('input[type="radio"]'), null, 'payment stays as logged');
    assert.equal(loadVisits()[0].rewards.length, 1);
  });

  it('says so when the browser refuses to save', async () => {
    await open();
    const proto = Object.getPrototypeOf(localStorage);
    const original = proto.setItem;
    proto.setItem = () => { throw new Error('quota'); };
    try {
      await click(all('main article button').find((b) => b.getAttribute('aria-label')?.startsWith('I went to '))!);
      assert.match(dialog().querySelector('[role="alert"]')!.textContent!, /won't save the visit/);
    } finally {
      proto.setItem = original;
    }
    await click(button("Undo, I didn't go"));
  });

  it('gives every new control a 44px target', async () => {
    localStorage.setItem(PLACES_KEY, JSON.stringify(VENUES.filter((v) => v.bookingUrl).slice(0, 4).map(({ id, name }) => ({ id, name }))));
    seed(seedVisit({ date: addDays(today, -30) }));
    await open();
    const tall = /(^| )(btn-personal|min-h-11|min-h-12)( |$)/;
    for (const el of all('section[aria-labelledby="your-places-title"] :is(button, a)')) assert.match(el.className, tall);
    await click(button('Visits', section()!));
    for (const el of all('[role="dialog"] button')) assert.match(el.className, tall);
  });
});
