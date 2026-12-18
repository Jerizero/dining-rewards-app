import { CardProfile, PointType, PointValuations } from '../types';
import { USER_CARDS } from '../data/venues';
import { DEFAULT_POINT_VALUATIONS, clampMultiplier, clampValuation } from './calculator';

const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';
const CARDS_V1_KEY = 'dining_arbitrage_cards_v1';
const CARDS_V2_KEY = 'dining_arbitrage_cards_v2';
const VALUATIONS_KEY = 'dining_arbitrage_valuations_v1';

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

export function loadWalletCards(presets: CardProfile[]): CardProfile[] {
  try {
    const rawV2 = localStorage.getItem(CARDS_V2_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        const sanitized = parsed.map(sanitizeCard).filter((c): c is CardProfile => c !== null);
        if (sanitized.length > 0) {
          return mergePresets(sanitized, presets);
        }
      }
    }

    const rawV1 = localStorage.getItem(CARDS_V1_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      if (Array.isArray(parsed)) {
        const sanitized = parsed.map(sanitizeCard).filter((c): c is CardProfile => c !== null);
        if (sanitized.length > 0) {
          const migrated = mergePresets(sanitized, presets);
          saveWalletCards(migrated);
          return migrated;
        }
      }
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
          if (key in parsed) {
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
    localStorage.setItem(VALUATIONS_KEY, JSON.stringify(valuations));
  } catch (e) {
    console.error('Failed to save point valuations to localStorage', e);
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

export function hideVenue(venueId: string, currentIds?: string[]): string[] {
  const current = currentIds ?? getHiddenVenueIds();
  const updated = current.includes(venueId) ? current : [...current, venueId];
  if (updated !== current) {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to save hidden venue', e);
    }
  }
  return updated;
}

export function unhideVenue(venueId: string, currentIds?: string[]): string[] {
  const current = currentIds ?? getHiddenVenueIds();
  const updated = current.filter((id) => id !== venueId);
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to unhide venue', e);
  }
  return updated;
}

export function resetHiddenVenues(): string[] {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    return [];
  } catch (e) {
    return [];
  }
}

const NEIGHBORHOOD_KEY = 'dining_arbitrage_neighborhood_v1';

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

const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';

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

export function clearAppStorage(): void {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(NEIGHBORHOOD_KEY);
    localStorage.removeItem(CARDS_STORAGE_KEY);
    localStorage.removeItem(CARDS_V2_KEY);
    localStorage.removeItem(VALUATIONS_KEY);
  } catch (e) {
    console.error('Failed to clear app storage', e);
  }
}
