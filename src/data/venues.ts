import { Venue, CardProfile } from '../types';
import venuesJson from './venues.json';
import venueDedupeDropsJson from './venue-dedupe-drops.json';
import type { DedupeDrop } from '../utils/dedupe';

/**
 * Date the venue catalog's reward terms were last verified/refreshed, matching the
 * last real change to venues.json. The catalog generator (scripts/generate_full_catalog.cjs)
 * and any manual refresh MUST bump this constant; the freshness line on every card
 * (JER-788) reads it. Never bump without an actual data pass - it is a claim, not a timer.
 */
export const CATALOG_AS_OF = '2026-12-06';

export const USER_CARDS: CardProfile[] = [
  {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
  },
  {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
  },
  {
    id: 'csr',
    name: 'Chase Sapphire Reserve',
    diningMultiplier: 3,
    pointType: 'Chase UR',
  },
  {
    id: 'csp',
    name: 'Chase Sapphire Preferred',
    diningMultiplier: 3,
    pointType: 'Chase UR',
  },
  {
    id: 'capone-savor',
    name: 'Capital One Savor',
    diningMultiplier: 3,
    pointType: 'CapOne Miles',
  },
  {
    id: 'capone-vx',
    name: 'Capital One Venture X',
    diningMultiplier: 2,
    pointType: 'CapOne Miles',
  },
  {
    id: 'robinhood',
    name: 'Robinhood Gold Card',
    diningMultiplier: 3,
    pointType: 'Cash Back',
  },
];

// JER-788 piece 3: venues.json is pre-deduplicated offline by scripts/generate_full_catalog.cjs
// (same normalized name within 300m, or 2 miles for centroid rows; richer record wins).
// The dropped audit records live in venue-dedupe-drops.json.
export const VENUES: Venue[] = venuesJson as Venue[];
export const VENUE_DEDUPE_DROPS: DedupeDrop[] = venueDedupeDropsJson as DedupeDrop[];
