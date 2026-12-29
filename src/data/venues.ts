import { Venue } from '../types';
import venuesJson from './venues.json';
import { dedupeVenues, DedupeDrop } from '../utils/dedupe';
export { CATALOG_CHECKED_AT, CATALOG_CHANGED_AT, CATALOG_AS_OF, USER_CARDS } from './catalogMeta';

// JER-788 piece 3: duplicate venue records collapse at load (same normalized name within
// 300m; the richer record wins). The dropped rows stay visible in VENUE_DEDUPE_DROPS.
const catalogDedupe = dedupeVenues(venuesJson as Venue[]);
export const VENUES: Venue[] = catalogDedupe.venues;
export const VENUE_DEDUPE_DROPS: DedupeDrop[] = catalogDedupe.dropped;
