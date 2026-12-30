/**
 * Saved places and the visit log. Both stay in this browser's localStorage and are never
 * sent anywhere. The error screen's reset (clearAppStorage) deliberately leaves these keys
 * alone: a reload can rebuild filters, but nothing can rebuild months of visits.
 */
import {
  PROGRAM_FACTS,
  isCalendarDate,
  type RewardBasis,
  type RewardProgram,
  type RewardStatus,
  type Visit,
  type VisitReward,
} from './visits';
import { clampTipPercent } from './calculator';

export const PLACES_KEY = 'dining_arbitrage_places_v1';
export const VISITS_KEY = 'dining_arbitrage_visits_v1';

/** The name travels with the id so a place that leaves the catalog can still be named. */
export interface SavedPlace {
  id: string;
  name: string;
}

const STATUSES: readonly RewardStatus[] = ['waiting', 'posted', 'missing', 'closed'];
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function sanitizeBasis(raw: unknown): RewardBasis | null {
  const b = raw as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return null;
  if (b.kind === 'percent' && positive(b.rate)) return { kind: 'percent', rate: b.rate };
  if (b.kind === 'flat' && positive(b.amount)) return { kind: 'flat', amount: b.amount };
  if (b.kind === 'points' && positive(b.rate)) {
    return {
      kind: 'points',
      rate: b.rate,
      of: b.of === 'food' ? 'food' : 'bill',
      ...(positive(b.cap) ? { cap: b.cap } : {}),
    };
  }
  return null;
}

function sanitizeReward(raw: unknown): VisitReward | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || !text(r.program) || !Object.keys(PROGRAM_FACTS).includes(r.program)) return null;
  const basis = sanitizeBasis(r.basis);
  if (!basis) return null;
  return {
    program: r.program as RewardProgram,
    basis,
    expectedBy: isCalendarDate(r.expectedBy) ? r.expectedBy : null,
    status: STATUSES.includes(r.status as RewardStatus) ? (r.status as RewardStatus) : 'waiting',
    ...(r.used === true ? { used: true } : {}),
  };
}

function sanitizeVisit(raw: unknown): Visit | null {
  const v = raw as Record<string, unknown> | null;
  if (!v || typeof v !== 'object') return null;
  if (!text(v.id) || !text(v.venueId) || !text(v.venueName) || !isCalendarDate(v.date)) return null;
  return {
    id: v.id,
    venueId: v.venueId,
    venueName: v.venueName,
    date: v.date,
    platform: text(v.platform) ? v.platform : 'none',
    cardName: text(v.cardName) ? v.cardName : '',
    bill: positive(v.bill) ? v.bill : null,
    tipPercent: clampTipPercent(Number(v.tipPercent)),
    rewards: Array.isArray(v.rewards)
      ? v.rewards.map(sanitizeReward).filter((r): r is VisitReward => r !== null)
      : [],
  };
}

function sanitizePlace(raw: unknown): SavedPlace | null {
  const p = raw as Record<string, unknown> | null;
  return p && typeof p === 'object' && text(p.id) && text(p.name) ? { id: p.id, name: p.name } : null;
}

function uniqueById<T extends { id: string }>(items: (T | null)[]): T[] {
  const byId = new Map<string, T>();
  for (const item of items) if (item && !byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
}

function readList<T extends { id: string }>(key: string, sanitize: (raw: unknown) => T | null): T[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('not a list');
    return uniqueById(parsed.map(sanitize));
  } catch (e) {
    console.error(`[Personal] Could not read ${key}`, e);
    // The next save would overwrite unreadable data, so set a copy aside first.
    try {
      if (raw) localStorage.setItem(`${key}_unreadable`, raw);
    } catch {
      // Storage is blocked or full; nothing more to do.
    }
    return [];
  }
}

/** What couldn't be written this session, so a full or blocked store doesn't lose the last change. */
const unsaved = new Map<string, { id: string }[]>();

/** Reads fresh, changes, writes. Two open tabs can't erase each other's entries this way. */
function updateList<T extends { id: string }>(
  key: string,
  sanitize: (raw: unknown) => T | null,
  change: (current: T[]) => T[]
): { items: T[]; saved: boolean } {
  const items = change((unsaved.get(key) as T[] | undefined) ?? readList(key, sanitize));
  try {
    localStorage.setItem(key, JSON.stringify(items));
    unsaved.delete(key);
    return { items, saved: true };
  } catch (e) {
    console.error(`[Personal] Could not save ${key}`, e);
    unsaved.set(key, items);
    return { items, saved: false };
  }
}

export const loadPlaces = () => readList(PLACES_KEY, sanitizePlace);
export const loadVisits = () => readList(VISITS_KEY, sanitizeVisit);
export const updatePlaces = (change: (current: SavedPlace[]) => SavedPlace[]) =>
  updateList(PLACES_KEY, sanitizePlace, change);
export const updateVisits = (change: (current: Visit[]) => Visit[]) => updateList(VISITS_KEY, sanitizeVisit, change);

export function newVisitId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const BACKUP_KIND = 'dining-arbitrage-backup';

export function createBackup(places: SavedPlace[], visits: Visit[]): string {
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, places, visits }, null, 2);
}

/** Null means "not one of our backups", so the caller can say so instead of importing nothing. */
export function parseBackup(raw: string): { places: SavedPlace[]; visits: Visit[] } | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || parsed.kind !== BACKUP_KIND || !Array.isArray(parsed.places) || !Array.isArray(parsed.visits)) {
      return null;
    }
    return {
      places: uniqueById(parsed.places.map(sanitizePlace)),
      visits: uniqueById(parsed.visits.map(sanitizeVisit)),
    };
  } catch {
    return null;
  }
}

/** Adds what this device lacks. An entry already here is never overwritten by an older copy. */
export function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  return uniqueById([...current, ...incoming]);
}

/** Asks the browser to keep this site's data. Best effort: some browsers ignore it. */
export function requestDurableStorage(): void {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Unsupported browser.
  }
}
