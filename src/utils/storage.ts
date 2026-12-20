import { CardProfile } from '../types';
import { USER_CARDS } from '../data/venues';

const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';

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

export function clearAppStorage(): void {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(NEIGHBORHOOD_KEY);
    localStorage.removeItem(CARDS_STORAGE_KEY);
    localStorage.removeItem(SAVED_VENUES_STORAGE_KEY);
  } catch (e) {
    console.error('Failed to clear app storage', e);
  }
}
