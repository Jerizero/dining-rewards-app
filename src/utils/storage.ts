import type { CardProfile, CuisineType, DiningProgram, Neighborhood, PointType, PointValuations, SortMode, ViewMode } from '../types';
import {
  DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  DEFAULT_POINT_VALUATIONS,
  DEFAULT_TIP_PERCENT,
  clampInKindDiscount,
  clampMultiplier,
  clampTipPercent,
  clampValuation,
} from './calculator';
import { normalizeNeighborhood, resolveSavedNeighborhoods } from './neighborhoods';

export const ALL_DINING_PROGRAMS: readonly DiningProgram[] = ['inKind', 'Seated', 'Bilt', 'Blackbird', 'Resy Rewards'];
const VALID_PROGRAM_SET = new Set<string>(ALL_DINING_PROGRAMS);
const isDiningProgram = (value: unknown): value is DiningProgram => typeof value === 'string' && VALID_PROGRAM_SET.has(value);

export const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';
const NEIGHBORHOOD_KEY = 'dining_arbitrage_neighborhood_v1';
export const VIEW_STATE_KEY = 'dining_arbitrage_view_state_v1';
export const VIEW_MODE_KEY = 'dining_arbitrage_view_mode_v1';
export const KEYBOARD_SHORTCUTS_KEY = 'dining_arbitrage_keyboard_shortcuts_v1';
export const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';
export const CARDS_V2_KEY = 'dining_arbitrage_cards_v2';
export const VALUATIONS_KEY = 'dining_arbitrage_valuations_v1';
export const INKIND_DISCOUNT_KEY = 'dining_arbitrage_inkind_discount_v1';
export const TIP_PERCENT_KEY = 'dining_arbitrage_tip_percent_v1';
export const WALLET_CONFIRMED_KEY = 'dining_arbitrage_wallet_confirmed_v1';
export const RECENT_SEARCHES_KEY = 'dining_arbitrage_recent_searches_v1';
export const MAX_RECENT_SEARCHES = 5;
export const SESSION_LOCATION_KEY = 'dining_arbitrage_session_location_v1';
export const SESSION_LOCATION_TTL_MS = 15 * 60 * 1000;

interface SessionLocation {
  lat: number;
  lng: number;
}

function getSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage
      : typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

export function loadSessionLocation(now: number = Date.now()): SessionLocation | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_LOCATION_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Record<string, unknown> | null;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    if (!isValidCoordinate(obj.lat, obj.lng) || typeof obj.savedAt !== 'number' || !Number.isFinite(obj.savedAt)) {
      return null;
    }
    const ageMs = now - obj.savedAt;
    if (ageMs < 0 || ageMs > SESSION_LOCATION_TTL_MS) {
      clearSessionLocation();
      return null;
    }
    return { lat: obj.lat, lng: obj.lng as number };
  } catch {
    return null;
  }
}

export function saveSessionLocation(coords: SessionLocation, now: number = Date.now()): boolean {
  if (!isValidCoordinate(coords.lat, coords.lng) || !Number.isFinite(now)) return false;
  const storage = getSessionStorage();
  if (!storage) return false;
  try {
    storage.setItem(SESSION_LOCATION_KEY, JSON.stringify({ lat: coords.lat, lng: coords.lng, savedAt: now }));
    return true;
  } catch {
    return false;
  }
}

export function clearSessionLocation(): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(SESSION_LOCATION_KEY);
  } catch {
    // Ignore blocked sessionStorage errors
  }
}

const VALID_POINT_TYPES = new Set<string>(Object.keys(DEFAULT_POINT_VALUATIONS));

function sanitizeCard(raw: unknown): CardProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<CardProfile>;
  if (typeof c.id !== 'string' || !c.id.trim() || typeof c.name !== 'string' || !c.name.trim()) {
    return null;
  }
  const pointType: PointType =
    typeof c.pointType === 'string' && VALID_POINT_TYPES.has(c.pointType)
      ? (c.pointType as PointType)
      : 'Cash Back';
  const card: CardProfile = {
    id: c.id,
    name: c.name.trim(),
    diningMultiplier: clampMultiplier(Number(c.diningMultiplier)),
    pointType,
    enabled: c.enabled !== false,
  };
  if (typeof c.rentDayMultiplier === 'number' && Number.isFinite(c.rentDayMultiplier)) {
    card.rentDayMultiplier = clampMultiplier(c.rentDayMultiplier, 6);
  }
  if (c.isCustom === true) {
    card.isCustom = true;
  }
  return card;
}

function mergePresets(saved: CardProfile[], presets: CardProfile[]): CardProfile[] {
  const byId = new Set(saved.map((c) => c.id));
  const merged = [...saved];
  for (const preset of presets) {
    if (!byId.has(preset.id)) {
      merged.push({ ...preset, enabled: false });
    }
  }
  return merged;
}

function readStoredCards(key: string): CardProfile[] | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return null;
  const sanitized = parsed.map(sanitizeCard).filter((c): c is CardProfile => c !== null);
  return sanitized.length > 0 ? sanitized : null;
}

export function loadWalletCards(presets: CardProfile[]): CardProfile[] {
  try {
    const savedV2 = readStoredCards(CARDS_V2_KEY);
    if (savedV2) {
      return mergePresets(savedV2, presets);
    }

    const savedV1 = readStoredCards(CARDS_STORAGE_KEY);
    if (savedV1) {
      const migrated = mergePresets(savedV1, presets);
      saveWalletCards(migrated);
      return migrated;
    }
  } catch (e) {
    console.error('Failed to load wallet cards from localStorage', e);
  }
  return presets.map((c) => ({ ...c, enabled: c.enabled !== false }));
}

export function saveWalletCards(cards: CardProfile[]): void {
  try {
    localStorage.setItem(CARDS_V2_KEY, JSON.stringify(cards));
  } catch (e) {
    console.error('Failed to save wallet cards to localStorage', e);
  }
}

export function loadPointValuations(): PointValuations {
  try {
    const raw = localStorage.getItem(VALUATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const result = { ...DEFAULT_POINT_VALUATIONS };
        for (const key of Object.keys(DEFAULT_POINT_VALUATIONS) as PointType[]) {
          if (key === 'Cash Back') {
            result[key] = 1.0;
          } else if (key in parsed) {
            result[key] = clampValuation(Number(parsed[key]), DEFAULT_POINT_VALUATIONS[key]);
          }
        }
        return result;
      }
    }
  } catch (e) {
    console.error('Failed to load point valuations from localStorage', e);
  }
  return { ...DEFAULT_POINT_VALUATIONS };
}

export function savePointValuations(valuations: PointValuations): void {
  try {
    localStorage.setItem(VALUATIONS_KEY, JSON.stringify({ ...valuations, 'Cash Back': 1.0 }));
  } catch (e) {
    console.error('Failed to save point valuations to localStorage', e);
  }
}

export function loadInKindCreditDiscount(): number {
  try {
    const raw = localStorage.getItem(INKIND_DISCOUNT_KEY);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'number') {
        return clampInKindDiscount(parsed, DEFAULT_INKIND_CREDIT_DISCOUNT_PCT);
      }
    }
  } catch (e) {
    console.error('Failed to load inKind credit discount from localStorage', e);
  }
  return DEFAULT_INKIND_CREDIT_DISCOUNT_PCT;
}

export function saveInKindCreditDiscount(discountPct: number): void {
  try {
    localStorage.setItem(
      INKIND_DISCOUNT_KEY,
      JSON.stringify(clampInKindDiscount(discountPct, DEFAULT_INKIND_CREDIT_DISCOUNT_PCT))
    );
  } catch (e) {
    console.error('Failed to save inKind credit discount to localStorage', e);
  }
}

export function loadTipPercent(): number {
  try {
    const raw = localStorage.getItem(TIP_PERCENT_KEY);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'number' && Number.isFinite(parsed)) {
        return clampTipPercent(parsed, DEFAULT_TIP_PERCENT);
      }
      if (typeof parsed === 'string' && parsed.trim() !== '') {
        const numeric = Number(parsed);
        if (Number.isFinite(numeric)) {
          return clampTipPercent(numeric, DEFAULT_TIP_PERCENT);
        }
      }
    }
  } catch (e) {
    console.error('Failed to load tip percentage from localStorage', e);
  }
  return DEFAULT_TIP_PERCENT;
}

export function saveTipPercent(tipPercent: number): void {
  try {
    localStorage.setItem(TIP_PERCENT_KEY, JSON.stringify(clampTipPercent(tipPercent, DEFAULT_TIP_PERCENT)));
  } catch (e) {
    console.error('Failed to save tip percentage to localStorage', e);
  }
}

export const VALID_CUISINES: readonly CuisineType[] = [
  'All',
  'Italian',
  'Japanese',
  'Cocktails & Bar',
  'American',
  'French',
  'Mexican',
  'Mediterranean',
  'Korean',
  'Indian',
  'Thai',
  'Chinese',
  'Vietnamese',
  'Steakhouse',
  'Seafood',
  'Greek',
  'Spanish',
  'Middle Eastern',
  'Bakery & Coffee',
];

export const VALID_PLATFORMS = [
  'all',
  'inKind',
  'Seated',
  'Bilt',
  'Blackbird',
  'Resy Rewards',
] as const;

const VALID_SORT_MODES: readonly SortMode[] = ['top-reward', 'closest'];
const VALID_VIEW_MODES: readonly ViewMode[] = ['cards', 'table'];

const VALID_CUISINE_SET = new Set<string>(VALID_CUISINES);
const VALID_PLATFORM_SET = new Set<string>(VALID_PLATFORMS);
const VALID_SORT_MODE_SET = new Set<string>(VALID_SORT_MODES);
const VALID_VIEW_MODE_SET = new Set<string>(VALID_VIEW_MODES);

export interface PersistedViewState {
  searchQuery: string;
  selectedCuisine: CuisineType;
  selectedNeighborhood: Neighborhood;
  openNowOnly: boolean;
  platformFilter: string;
  sortMode: SortMode;
  isRentDay: boolean;
  includeUnverifiedBilt: boolean;
}

interface SaveViewStateInput extends Omit<PersistedViewState, 'isRentDay'> {
  selectedCuisines?: readonly CuisineType[];
  selectedNeighborhoods?: readonly Neighborhood[];
  isRentDay?: boolean;
  rentDayDate?: string;
}

export interface MultiSelectViewState extends PersistedViewState {
  selectedCuisines: CuisineType[];
  selectedNeighborhoods: Neighborhood[];
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultViewState(defaultIsRentDay: boolean): PersistedViewState {
  return {
    searchQuery: '',
    selectedCuisine: 'All',
    selectedNeighborhood: 'All',
    openNowOnly: false,
    platformFilter: 'all',
    sortMode: 'top-reward',
    isRentDay: defaultIsRentDay,
    includeUnverifiedBilt: false,
  };
}

function resolveNeighborhoodValue(value: unknown, validSet: Set<string>): Neighborhood | null {
  if (typeof value !== 'string') return null;
  const normalized = normalizeNeighborhood(value);
  if (!normalized) return null;
  if (normalized === 'All' || validSet.has(normalized)) {
    return normalized as Neighborhood;
  }
  return null;
}

export function loadViewState(
  validNeighborhoods: Iterable<string>,
  defaultIsRentDay?: boolean,
  now: Date = new Date()
): PersistedViewState {
  const resolvedDefaultRentDay = defaultIsRentDay ?? now.getDate() === 1;
  const defaults = getDefaultViewState(resolvedDefaultRentDay);
  const validNeighborhoodSet = new Set<string>(validNeighborhoods);

  let raw: string | null = null;
  try {
    raw = localStorage.getItem(VIEW_STATE_KEY);
  } catch (e) {
    console.error('Failed to read view state from localStorage', e);
    return defaults;
  }

  // First-time migration from legacy neighborhood key when unified key is absent
  if (raw === null) {
    const legacyNeighborhood = resolveNeighborhoodValue(
      getSavedNeighborhood(),
      validNeighborhoodSet
    );
    if (legacyNeighborhood) {
      return {
        ...defaults,
        selectedNeighborhood: legacyNeighborhood,
      };
    }
    return defaults;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaults;
    }
    const obj = parsed as Record<string, unknown>;
    const hasTodayRentDayOverride =
      typeof obj.isRentDay === 'boolean' && obj.rentDayDate === getLocalDateKey(now);

    return {
      searchQuery: typeof obj.searchQuery === 'string' ? obj.searchQuery : defaults.searchQuery,
      selectedCuisine:
        typeof obj.selectedCuisine === 'string' && VALID_CUISINE_SET.has(obj.selectedCuisine)
          ? (obj.selectedCuisine as CuisineType)
          : defaults.selectedCuisine,
      selectedNeighborhood:
        resolveNeighborhoodValue(obj.selectedNeighborhood, validNeighborhoodSet) ??
        defaults.selectedNeighborhood,
      openNowOnly: typeof obj.openNowOnly === 'boolean' ? obj.openNowOnly : defaults.openNowOnly,
      platformFilter:
        typeof obj.platformFilter === 'string' && VALID_PLATFORM_SET.has(obj.platformFilter)
          ? obj.platformFilter
          : defaults.platformFilter,
      sortMode:
        typeof obj.sortMode === 'string' && VALID_SORT_MODE_SET.has(obj.sortMode)
          ? (obj.sortMode as SortMode)
          : defaults.sortMode,
      isRentDay: hasTodayRentDayOverride ? (obj.isRentDay as boolean) : defaults.isRentDay,
      includeUnverifiedBilt:
        typeof obj.includeUnverifiedBilt === 'boolean'
          ? obj.includeUnverifiedBilt
          : defaults.includeUnverifiedBilt,
    };
  } catch (e) {
    console.error('Failed to parse view state from localStorage', e);
    return defaults;
  }
}

function resolveCuisineList(value: unknown): CuisineType[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const seen = new Set<string>();
  const resolved: CuisineType[] = [];
  for (const item of items) {
    if (typeof item !== 'string' || item === 'All' || !VALID_CUISINE_SET.has(item)) continue;
    if (!seen.has(item)) {
      seen.add(item);
      resolved.push(item as CuisineType);
    }
  }
  return resolved;
}

export function loadMultiSelectViewState(
  validNeighborhoods: Iterable<string>,
  defaultIsRentDay?: boolean,
  now: Date = new Date()
): MultiSelectViewState {
  const validList = Array.from(validNeighborhoods) as Neighborhood[];
  const base = loadViewState(validList, defaultIsRentDay, now);

  let raw: string | null = null;
  try {
    raw = localStorage.getItem(VIEW_STATE_KEY);
  } catch {
    return {
      ...base,
      selectedCuisines: [],
      selectedNeighborhoods: [],
    };
  }

  if (raw === null) {
    return {
      ...base,
      selectedCuisines: [],
      selectedNeighborhoods: resolveSavedNeighborhoods(getSavedNeighborhoods(), validList),
    };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ...base,
        selectedCuisines: [],
        selectedNeighborhoods: [],
      };
    }
    const obj = parsed as Record<string, unknown>;
    const selectedNeighborhoods = Array.isArray(obj.selectedNeighborhoods)
      ? resolveSavedNeighborhoods(
          obj.selectedNeighborhoods.filter((v): v is string => typeof v === 'string'),
          validList
        )
      : base.selectedNeighborhood !== 'All'
        ? [base.selectedNeighborhood]
        : [];
    const selectedCuisines = Array.isArray(obj.selectedCuisines)
      ? resolveCuisineList(obj.selectedCuisines)
      : base.selectedCuisine !== 'All'
        ? [base.selectedCuisine]
        : [];
    return {
      ...base,
      selectedCuisines,
      selectedNeighborhoods,
    };
  } catch {
    return {
      ...base,
      selectedCuisines: [],
      selectedNeighborhoods: [],
    };
  }
}

export function saveViewState(state: Partial<SaveViewStateInput>): boolean {
  try {
    let existing: Record<string, unknown> = {};
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    if (raw === null) {
      if (state.selectedNeighborhood === undefined && state.selectedNeighborhoods === undefined) {
        const legacyNeighborhoods = getSavedNeighborhoods();
        if (legacyNeighborhoods.length > 0) {
          existing.selectedNeighborhoods = legacyNeighborhoods;
          existing.selectedNeighborhood = legacyNeighborhoods[0];
        }
      }
    } else {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existing = parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore corrupt existing value and overwrite with clean payload
      }
    }

    const cuisinePatch: Record<string, unknown> =
      state.selectedCuisines !== undefined
        ? {
            selectedCuisines: [...state.selectedCuisines],
            selectedCuisine: state.selectedCuisines[0] ?? 'All',
          }
        : state.selectedCuisine !== undefined
          ? {
              selectedCuisine: state.selectedCuisine,
              selectedCuisines: state.selectedCuisine === 'All' ? [] : [state.selectedCuisine],
            }
          : {};

    const neighborhoodPatch: Record<string, unknown> =
      state.selectedNeighborhoods !== undefined
        ? {
            selectedNeighborhoods: [...state.selectedNeighborhoods],
            selectedNeighborhood: state.selectedNeighborhoods[0] ?? 'All',
          }
        : state.selectedNeighborhood !== undefined
          ? {
              selectedNeighborhood: state.selectedNeighborhood,
              selectedNeighborhoods:
                state.selectedNeighborhood === 'All' ? [] : [state.selectedNeighborhood],
            }
          : {};

    const payload: Record<string, unknown> = {
      ...existing,
      ...(state.searchQuery !== undefined ? { searchQuery: state.searchQuery } : {}),
      ...cuisinePatch,
      ...neighborhoodPatch,
      ...(state.openNowOnly !== undefined ? { openNowOnly: state.openNowOnly } : {}),
      ...(state.platformFilter !== undefined ? { platformFilter: state.platformFilter } : {}),
      ...(state.sortMode !== undefined ? { sortMode: state.sortMode } : {}),
      ...(typeof state.isRentDay === 'boolean'
        ? { isRentDay: state.isRentDay, rentDayDate: state.rentDayDate ?? getLocalDateKey() }
        : {}),
      ...(typeof state.includeUnverifiedBilt === 'boolean'
        ? { includeUnverifiedBilt: state.includeUnverifiedBilt }
        : {}),
    };
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.error('Failed to save view state to localStorage', e);
    return false;
  }
}

export function loadViewMode(): ViewMode {
  try {
    const raw = localStorage.getItem(VIEW_MODE_KEY);
    if (raw && VALID_VIEW_MODE_SET.has(raw)) {
      return raw as ViewMode;
    }
  } catch (e) {
    console.error('Failed to read view mode from localStorage', e);
  }
  return 'cards';
}

export function saveViewMode(mode: ViewMode): boolean {
  if (!VALID_VIEW_MODE_SET.has(mode)) {
    return false;
  }
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
    return true;
  } catch (e) {
    console.error('Failed to save view mode to localStorage', e);
    return false;
  }
}

export function loadKeyboardShortcutsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(KEYBOARD_SHORTCUTS_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch (e) {
    console.error('Failed to read keyboard shortcuts preference from localStorage', e);
  }
  return true;
}

export function saveKeyboardShortcutsEnabled(enabled: boolean): boolean {
  try {
    localStorage.setItem(KEYBOARD_SHORTCUTS_KEY, enabled ? 'true' : 'false');
    return true;
  } catch (e) {
    console.error('Failed to save keyboard shortcuts preference to localStorage', e);
    return false;
  }
}

export function getHiddenVenueIds(validIds?: ReadonlySet<string>): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const reconciled: string[] = [];
    for (const id of parsed) {
      if (typeof id !== 'string' || id.trim().length === 0) continue;
      if (validIds && !validIds.has(id)) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      reconciled.push(id);
    }

    if (reconciled.length !== parsed.length) {
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(reconciled));
      } catch (writeErr) {
        console.error('Failed to persist reconciled hidden venues to localStorage', writeErr);
      }
    }

    return reconciled;
  } catch (e) {
    console.error('Failed to read hidden venues from localStorage', e);
    return [];
  }
}

function updateHiddenVenues(
  venueId: string,
  currentIds: string[] | undefined,
  mutate: (ids: string[], venueId: string) => string[],
  errorMessage: string
): string[] {
  const stored = getHiddenVenueIds();
  const updated = mutate(stored, venueId);
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error(errorMessage, e);
    return mutate(currentIds ?? stored, venueId);
  }
}

export function hideVenue(venueId: string, currentIds?: string[]): string[] {
  return updateHiddenVenues(
    venueId,
    currentIds,
    (ids, id) => (ids.includes(id) ? ids : [...ids, id]),
    'Failed to save hidden venue'
  );
}

export function unhideVenue(venueId: string, currentIds?: string[]): string[] {
  return updateHiddenVenues(
    venueId,
    currentIds,
    (ids, id) => ids.filter((existingId) => existingId !== id),
    'Failed to unhide venue'
  );
}

function mergeHiddenIds(base: readonly string[], toAdd: readonly string[]): string[] {
  const seen = new Set<string>(base);
  const next = [...base];
  for (const id of toAdd) {
    if (typeof id !== 'string' || id.trim().length === 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

export function unhideVenues(
  venueIds: readonly string[],
  currentIds?: readonly string[]
): string[] {
  const removeSet = new Set(venueIds);
  const stored = getHiddenVenueIds();
  const updated = stored.filter((id) => !removeSet.has(id));
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to unhide venues', e);
    return (currentIds ?? stored).filter((id) => !removeSet.has(id));
  }
}

export function restoreHiddenVenues(
  venueIds: readonly string[],
  currentIds?: readonly string[]
): string[] {
  const stored = getHiddenVenueIds();
  const updated = mergeHiddenIds(stored, venueIds);
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to restore hidden venues', e);
    return mergeHiddenIds(currentIds ?? stored, venueIds);
  }
}

export function resetHiddenVenues(): string[] {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    return [];
  } catch {
    return [];
  }
}

// JER-788 piece 5: the neighborhood filter survives reloads. Read side never throws
// and only ever returns a plain string; the caller validates it against the catalog.
export function getSavedNeighborhood(): string | null {
  try {
    const raw = localStorage.getItem(NEIGHBORHOOD_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch (e) {
    console.error('Failed to read saved neighborhood from localStorage', e);
    return null;
  }
}

export function getSavedNeighborhoods(): string[] {
  try {
    const raw = localStorage.getItem(NEIGHBORHOOD_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'string') {
      return parsed.trim().length > 0 ? [parsed] : [];
    }
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    }
    return [];
  } catch (e) {
    console.error('Failed to read saved neighborhoods from localStorage', e);
    return [];
  }
}

export function saveNeighborhoods(neighborhoods: readonly string[]): void {
  try {
    localStorage.setItem(NEIGHBORHOOD_KEY, JSON.stringify([...neighborhoods]));
  } catch (e) {
    console.error('Failed to save neighborhoods', e);
  }
}

export const PROGRAMS_STORAGE_KEY = 'dining_arbitrage_programs_v1';

export function getSavedPrograms(): DiningProgram[] {
  try {
    const raw = localStorage.getItem(PROGRAMS_STORAGE_KEY);
    if (!raw) return [...ALL_DINING_PROGRAMS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...ALL_DINING_PROGRAMS];
    if (parsed.length === 0) return [];
    const valid = new Set(parsed.filter(isDiningProgram));
    if (valid.size === 0) return [...ALL_DINING_PROGRAMS];
    return ALL_DINING_PROGRAMS.filter((p) => valid.has(p));
  } catch (e) {
    console.error('Failed to read saved programs from localStorage', e);
    return [...ALL_DINING_PROGRAMS];
  }
}

export function savePrograms(programs: readonly DiningProgram[]): void {
  try {
    localStorage.setItem(PROGRAMS_STORAGE_KEY, JSON.stringify(programs));
  } catch (e) {
    console.error('Failed to save programs', e);
  }
}

export const SAVED_VENUES_STORAGE_KEY = 'dining_arbitrage_saved_venues_v1';

export function getSavedVenueIds(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_VENUES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const id of parsed) {
      if (typeof id === 'string' && id.trim().length > 0 && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
    return result;
  } catch (e) {
    console.error('Failed to read saved venues from localStorage', e);
    return [];
  }
}

export function toggleSavedVenue(venueId: string, currentIds?: string[]): string[] {
  const current = currentIds ?? getSavedVenueIds();
  const updated = current.includes(venueId)
    ? current.filter((id) => id !== venueId)
    : [...current, venueId];
  try {
    localStorage.setItem(SAVED_VENUES_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to save bookmarked venues', e);
    return current;
  }
}

export function clearSavedVenues(): string[] {
  try {
    localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
  } catch (e) {
    console.error('Failed to clear saved venues', e);
  }
  return [];
}
export function isWalletConfirmed(): boolean {
  try {
    return (
      localStorage.getItem(WALLET_CONFIRMED_KEY) === 'true' ||
      localStorage.getItem(CARDS_STORAGE_KEY) !== null ||
      localStorage.getItem(CARDS_V2_KEY) !== null ||
      localStorage.getItem(PROGRAMS_STORAGE_KEY) !== null
    );
  } catch (e) {
    console.error('Failed to read wallet confirmation state from localStorage', e);
    return false;
  }
}

export function markWalletConfirmed(): void {
  try {
    localStorage.setItem(WALLET_CONFIRMED_KEY, 'true');
  } catch (e) {
    console.error('Failed to save wallet confirmation state', e);
  }
}

function cleanRecentSearchTerm(query: string): string {
  return (query ?? '').trim().replace(/\s+/g, ' ');
}

function sanitizeRecentSearches(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = cleanRecentSearchTerm(item);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_RECENT_SEARCHES) break;
  }
  return result;
}

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeRecentSearches(parsed);
  } catch (e) {
    console.error('Failed to read recent searches from localStorage', e);
    return [];
  }
}

function mergeRecordedSearch(list: readonly string[], cleaned: string): string[] {
  const key = cleaned.toLowerCase();
  const filtered = list.filter((item) => item.toLowerCase() !== key);
  return [cleaned, ...filtered].slice(0, MAX_RECENT_SEARCHES);
}

export interface RecentSearchPersistResult {
  searches: string[];
  persisted: boolean;
}

export function recordRecentSearchWithStatus(
  query: string,
  currentSearches?: readonly string[]
): { searches: string[]; persisted: boolean | null } {
  const cleaned = cleanRecentSearchTerm(query);
  if (!cleaned) {
    return {
      searches: currentSearches ? sanitizeRecentSearches(currentSearches) : loadRecentSearches(),
      persisted: null,
    };
  }
  const base = currentSearches ? sanitizeRecentSearches(currentSearches) : loadRecentSearches();
  const updated = mergeRecordedSearch(base, cleaned);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    return { searches: updated, persisted: true };
  } catch (e) {
    console.error('Failed to save recent searches to localStorage', e);
    return { searches: updated, persisted: false };
  }
}

export function recordRecentSearch(query: string, currentSearches?: readonly string[]): string[] {
  return recordRecentSearchWithStatus(query, currentSearches).searches;
}

export function removeRecentSearchWithStatus(
  query: string,
  currentSearches?: readonly string[]
): RecentSearchPersistResult {
  const key = cleanRecentSearchTerm(query).toLowerCase();
  const base = currentSearches ? sanitizeRecentSearches(currentSearches) : loadRecentSearches();
  const updated = key ? base.filter((item) => item.toLowerCase() !== key) : base;
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    return { searches: updated, persisted: true };
  } catch (e) {
    console.error('Failed to remove recent search from localStorage', e);
    return { searches: updated, persisted: false };
  }
}

export function removeRecentSearch(query: string, currentSearches?: readonly string[]): string[] {
  return removeRecentSearchWithStatus(query, currentSearches).searches;
}

export function clearRecentSearchesWithStatus(): RecentSearchPersistResult {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
    return { searches: [], persisted: true };
  } catch (e) {
    console.error('Failed to clear recent searches from localStorage', e);
    return { searches: [], persisted: false };
  }
}

export function clearRecentSearches(): string[] {
  return clearRecentSearchesWithStatus().searches;
}

export function clearAppStorage(): void {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(NEIGHBORHOOD_KEY);
    localStorage.removeItem(CARDS_STORAGE_KEY);
    localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
    localStorage.removeItem(CARDS_V2_KEY);
    localStorage.removeItem(VALUATIONS_KEY);
    localStorage.removeItem(PROGRAMS_STORAGE_KEY);
    localStorage.removeItem(INKIND_DISCOUNT_KEY);
    localStorage.removeItem(TIP_PERCENT_KEY);
    localStorage.removeItem(WALLET_CONFIRMED_KEY);
    localStorage.removeItem(VIEW_STATE_KEY);
    localStorage.removeItem(RECENT_SEARCHES_KEY);
    localStorage.removeItem(VIEW_MODE_KEY);
    localStorage.removeItem(KEYBOARD_SHORTCUTS_KEY);
  } catch (e) {
    console.error('Failed to clear app storage', e);
  }
  clearSessionLocation();
}
