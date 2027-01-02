import { CardProfile } from '../types';
import catalogMeta from './catalog-meta.json';

/**
 * Catalog dates (JER-788, JER-1281). Both come from catalog-meta.json, which only
 * scripts/catalog_meta.mjs writes, at the end of a refresh that fetched the live sources:
 * - CATALOG_CHECKED_AT: last refresh that ran cleanly. Freshness on every card reads this,
 *   so a verified "nothing changed" week keeps the badge fresh.
 * - CATALOG_CHANGED_AT: last refresh that found different reward terms. Never hand-edit;
 *   tests/catalogMeta.test.ts fails if venues.json's reward terms and this date drift apart.
 */
export const CATALOG_CHECKED_AT: string = catalogMeta.checkedAt;
export const CATALOG_CHANGED_AT: string = catalogMeta.termsChangedAt;
/** The date freshness is measured from: the last verified check. */
export const CATALOG_AS_OF = CATALOG_CHECKED_AT;

export const USER_CARDS: CardProfile[] = [
  { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points' },
  { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR' },
  { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR' },
  { id: 'csp', name: 'Chase Sapphire Preferred', diningMultiplier: 3, pointType: 'Chase UR' },
  { id: 'capone-savor', name: 'Capital One Savor', diningMultiplier: 3, pointType: 'CapOne Miles' },
  { id: 'capone-vx', name: 'Capital One Venture X', diningMultiplier: 2, pointType: 'CapOne Miles' },
  { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back' },
];
