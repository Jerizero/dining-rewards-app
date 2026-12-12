import type { CardProfile } from '../types';

export const CARDS_STORAGE_KEY = 'dining_arbitrage_cards_v1';
export const HIDDEN_KEY = 'dining_arbitrage_hidden_venues_v1';
export const NEIGHBORHOOD_KEY = 'dining_arbitrage_neighborhood_v1';

function isValidCardProfile(value: unknown): value is CardProfile {
  if (typeof value !== 'object' || value === null) return false;
  const card = value as Record<string, unknown>;
  return (
    typeof card.id === 'string' &&
    card.id.length > 0 &&
    typeof card.name === 'string' &&
    typeof card.diningMultiplier === 'number' &&
    Number.isFinite(card.diningMultiplier) &&
    typeof card.pointType === 'string' &&
    (card.enabled === undefined || typeof card.enabled === 'boolean') &&
    (card.rentDayMultiplier === undefined ||
      (typeof card.rentDayMultiplier === 'number' && Number.isFinite(card.rentDayMultiplier)))
  );
}

export function getSavedCards(defaultCards: CardProfile[]): CardProfile[] {
  try {
    const raw = localStorage.getItem(CARDS_STORAGE_KEY);
    if (!raw) return defaultCards;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isValidCardProfile)) {
      return defaultCards;
    }
    return parsed;
  } catch (e) {
    console.error('Failed to read saved cards from localStorage', e);
    return defaultCards;
  }
}

function toggleCardInList(cards: CardProfile[], cardId: string): CardProfile[] {
  return cards.map((c) =>
    c.id === cardId ? { ...c, enabled: c.enabled === false ? true : false } : c
  );
}

export function toggleSavedCard(
  cardId: string,
  defaultCards: CardProfile[],
  currentCards: CardProfile[] = defaultCards
): CardProfile[] {
  const stored = getSavedCards(defaultCards);
  const updated = toggleCardInList(stored, cardId);
  try {
    localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.error('Failed to save cards to localStorage', e);
    return toggleCardInList(currentCards, cardId);
  }
}

export function getHiddenVenueIds(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every((id): id is string => typeof id === 'string')) {
      return [];
    }
    return parsed;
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

export interface StorageSyncHandlers {
  onCardsChange?: () => void;
  onHiddenChange?: () => void;
  onNeighborhoodChange?: () => void;
}

export function subscribeStorageSync(handlers: StorageSyncHandlers): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.storageArea && typeof localStorage !== 'undefined' && event.storageArea !== localStorage) {
      return;
    }

    if (event.key === null) {
      handlers.onCardsChange?.();
      handlers.onHiddenChange?.();
      handlers.onNeighborhoodChange?.();
      return;
    }

    if (event.key === CARDS_STORAGE_KEY) {
      handlers.onCardsChange?.();
    } else if (event.key === HIDDEN_KEY) {
      handlers.onHiddenChange?.();
    } else if (event.key === NEIGHBORHOOD_KEY) {
      handlers.onNeighborhoodChange?.();
    }
  };

  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener('storage', handleStorage);
  };
}
