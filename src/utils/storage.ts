import type { CardProfile } from '../types';
import { USER_CARDS } from '../data/venues';

const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';
const NEIGHBORHOOD_KEY = 'dining_arbitrage_neighborhood_v1';
const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';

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

export function hideVenue(venueId: string): string[] {
  try {
    const current = getHiddenVenueIds();
    if (!current.includes(venueId)) {
      const updated = [...current, venueId];
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
      return updated;
    }
    return current;
  } catch (e) {
    console.error('Failed to save hidden venue', e);
    return [];
  }
}

export function unhideVenue(venueId: string): string[] {
  try {
    const current = getHiddenVenueIds();
    const updated = current.filter((id) => id !== venueId);
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to unhide venue', e);
    return [];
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

export function getSavedCards(defaultCards: CardProfile[] = USER_CARDS): CardProfile[] {
  try {
    const raw = localStorage.getItem(CARDS_STORAGE_KEY);
    if (!raw) return defaultCards.map((card) => ({ ...card }));
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultCards.map((card) => ({ ...card }));

    const enabledById = new Map<string, boolean>();
    for (const entry of parsed) {
      if (entry && typeof entry === 'object') {
        const record = entry as Record<string, unknown>;
        if (
          typeof record.id === 'string' &&
          record.id.length > 0 &&
          typeof record.enabled === 'boolean'
        ) {
          enabledById.set(record.id, record.enabled);
        }
      }
    }

    return defaultCards.map((card) =>
      enabledById.has(card.id)
        ? { ...card, enabled: enabledById.get(card.id) }
        : { ...card }
    );
  } catch (e) {
    console.error('Failed to read saved cards from localStorage', e);
    return defaultCards.map((card) => ({ ...card }));
  }
}

export function saveCards(cards: CardProfile[]): void {
  try {
    localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(cards));
  } catch (e) {
    console.error('Failed to save cards to localStorage', e);
  }
}

export function clearAppStorage(): void {
  try {
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(NEIGHBORHOOD_KEY);
    localStorage.removeItem(CARDS_STORAGE_KEY);
  } catch (e) {
    console.error('Failed to clear app storage', e);
  }
}
