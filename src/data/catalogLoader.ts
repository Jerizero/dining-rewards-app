import type { Venue } from '../types';

let cachedVenues: Venue[] | null = null;
let inflightPromise: Promise<Venue[]> | null = null;

export function getCachedVenueCatalog(): Venue[] | null {
  return cachedVenues;
}

export function loadVenueCatalog(): Promise<Venue[]> {
  if (cachedVenues !== null) return Promise.resolve(cachedVenues);
  if (inflightPromise !== null) return inflightPromise;
  inflightPromise = import('./venues')
    .then((mod) => ((cachedVenues = mod.VENUES), cachedVenues))
    .catch((err) => {
      inflightPromise = null;
      throw err;
    });
  return inflightPromise;
}

export function resetVenueCatalogCache(): void {
  cachedVenues = null;
  inflightPromise = null;
}
