import type { CardProfile, CuisineType, Neighborhood, SortMode } from '../types';
import { USER_CARDS } from '../data/venues';
import { normalizeNeighborhood } from './neighborhoods';

export const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';
const NEIGHBORHOOD_KEY = 'dining_arbitrage_neighborhood_v1';
export const VIEW_STATE_KEY = 'dining_arbitrage_view_state_v1';

export const VALID_CUISINES: readonly CuisineType[] = [
  'All',
  'Italian',
  'Japanese',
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
  'Cocktails & Bar',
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

export const VALID_SORT_MODES: readonly SortMode[] = ['top-reward', 'closest'];

const VALID_CUISINE_SET = new Set<string>(VALID_CUISINES);
const VALID_PLATFORM_SET = new Set<string>(VALID_PLATFORMS);
const VALID_SORT_MODE_SET = new Set<string>(VALID_SORT_MODES);

export interface PersistedViewState {
  searchQuery: string;
  selectedCuisine: CuisineType;
  selectedNeighborhood: Neighborhood;
  openNowOnly: boolean;
  platformFilter: string;
  sortMode: SortMode;
  isRentDay: boolean;
}

export interface SaveViewStateInput extends Omit<PersistedViewState, 'isRentDay'> {
  isRentDay?: boolean;
  rentDayDate?: string;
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

export function hasSavedRentDay(now: Date = new Date()): boolean {
  try {
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const obj = parsed as Record<string, unknown>;
    return typeof obj.isRentDay === 'boolean' && obj.rentDayDate === getLocalDateKey(now);
  } catch {
    return false;
  }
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
    };
  } catch (e) {
    console.error('Failed to parse view state from localStorage', e);
    return defaults;
  }
}

export function saveViewState(state: Partial<SaveViewStateInput>): boolean {
  try {
    let existing: Record<string, unknown> = {};
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    if (raw === null) {
      if (state.selectedNeighborhood === undefined) {
        const legacyNeighborhood = getSavedNeighborhood();
        if (legacyNeighborhood) {
          existing.selectedNeighborhood = legacyNeighborhood;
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

    const payload: Record<string, unknown> = {
      ...existing,
      ...(state.searchQuery !== undefined ? { searchQuery: state.searchQuery } : {}),
      ...(state.selectedCuisine !== undefined ? { selectedCuisine: state.selectedCuisine } : {}),
      ...(state.selectedNeighborhood !== undefined
        ? { selectedNeighborhood: state.selectedNeighborhood }
        : {}),
      ...(state.openNowOnly !== undefined ? { openNowOnly: state.openNowOnly } : {}),
      ...(state.platformFilter !== undefined ? { platformFilter: state.platformFilter } : {}),
      ...(state.sortMode !== undefined ? { sortMode: state.sortMode } : {}),
      ...(typeof state.isRentDay === 'boolean'
        ? { isRentDay: state.isRentDay, rentDayDate: state.rentDayDate ?? getLocalDateKey() }
        : {}),
    };
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.error('Failed to save view state to localStorage', e);
    return false;
  }
}

export function getHiddenVenueIds(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch (e) {
    console.error('Failed to read hidden venues from localStorage', e);
    return [];
  }
}

export function hideVenue(venueId: string, currentIds?: string[]): string[];
export function hideVenue(currentIds: string[], venueId: string): string[];
export function hideVenue(
  first: string | string[],
  second?: string | string[]
): string[] {
  const venueId = Array.isArray(first) ? (second as string) : first;
  const currentIds = Array.isArray(first) ? first : (second as string[] | undefined);
  const stored = getHiddenVenueIds();
  const updated = stored.includes(venueId) ? stored : [...stored, venueId];
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to save hidden venue', e);
    const fallback = currentIds ?? stored;
    return fallback.includes(venueId) ? fallback : [...fallback, venueId];
  }
}

export function unhideVenue(venueId: string, currentIds?: string[]): string[];
export function unhideVenue(currentIds: string[], venueId: string): string[];
export function unhideVenue(
  first: string | string[],
  second?: string | string[]
): string[] {
  const venueId = Array.isArray(first) ? (second as string) : first;
  const currentIds = Array.isArray(first) ? first : (second as string[] | undefined);
  const stored = getHiddenVenueIds();
  const updated = stored.filter((id) => id !== venueId);
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to unhide venue', e);
    const fallback = currentIds ?? stored;
    return fallback.filter((id) => id !== venueId);
  }
}

export function resetHiddenVenues(): string[] {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    return [];
  } catch (e) {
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

export function saveNeighborhood(neighborhood: string): void {
  try {
    localStorage.setItem(NEIGHBORHOOD_KEY, JSON.stringify(neighborhood));
  } catch (e) {
    console.error('Failed to save neighborhood', e);
  }
}

export const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';
export const WALLET_CONFIRMED_KEY = 'dining_arbitrage_wallet_confirmed_v1';

export function getSavedCards(defaultCards: CardProfile[] = USER_CARDS): CardProfile[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CARDS_STORAGE_KEY) || 'null');
    if (!Array.isArray(parsed)) return defaultCards.map((c) => ({ ...c }));
    const enabledById = new Map<string, boolean>();
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof item.id === 'string' && typeof item.enabled === 'boolean') {
        enabledById.set(item.id, item.enabled);
      }
    }
    return defaultCards.map((c) => (enabledById.has(c.id) ? { ...c, enabled: enabledById.get(c.id) } : { ...c }));
  } catch (e) {
    console.error('Failed to read saved cards from localStorage', e);
    return defaultCards.map((c) => ({ ...c }));
  }
}

export function saveCards(cards: CardProfile[]): void {
  try {
    localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(cards));
  } catch (e) {
    console.error('Failed to save cards', e);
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
  } catch (e) {
    console.error('Failed to save bookmarked venues', e);
  }
  return updated;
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
      localStorage.getItem(CARDS_STORAGE_KEY) !== null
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

export function clearAppStorage(): void {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(NEIGHBORHOOD_KEY);
    localStorage.removeItem(CARDS_STORAGE_KEY);
    localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
    localStorage.removeItem(WALLET_CONFIRMED_KEY);
    localStorage.removeItem(VIEW_STATE_KEY);
  } catch (e) {
    console.error('Failed to clear app storage', e);
  }
}
