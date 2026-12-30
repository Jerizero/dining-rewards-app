import type { PriceTier, Recommendation, SortMode, Venue } from '../types';
import { getPlatformDisplayName } from './calculator';

export const PRICE_TIERS: readonly PriceTier[] = ['$', '$$', '$$$', '$$$$'];

export const MIN_RATING_OPTIONS: ReadonlyArray<{ value: string; label: string; threshold: number | null }> = [
  { value: '', label: 'Any Rating', threshold: null },
  { value: '4', label: '4.0+ ★', threshold: 4 },
  { value: '4.5', label: '4.5+ ★', threshold: 4.5 },
];

export const SORT_MODE_OPTIONS: ReadonlyArray<{ value: SortMode; label: string }> = [
  { value: 'top-reward', label: 'Top %' },
  { value: 'closest', label: 'Closest' },
  { value: 'rating-desc', label: 'Rating' },
  { value: 'price-asc', label: 'Price: Low-High' },
  { value: 'name', label: 'Name' },
];

export interface SortableVenueEntry {
  venue: Pick<Venue, 'name' | 'priceRange' | 'rating' | 'reviewCount'>;
  distance: number | undefined;
  stack: Pick<Recommendation, 'rawPercentValue'>;
}

export function matchesPriceFilter(priceRange: PriceTier, selectedPrices: readonly PriceTier[]): boolean {
  if (selectedPrices.length === 0) return true;
  return selectedPrices.includes(priceRange);
}

export function matchesMinRating(rating: number | undefined, minRating: number | null): boolean {
  if (minRating === null) return true;
  return typeof rating === 'number' && !Number.isNaN(rating) && rating >= minRating;
}

const PRICE_TIER_RANK: Record<string, number> = {
  $: 1,
  $$: 2,
  $$$: 3,
  $$$$: 4,
};

function getPriceTierRank(priceRange: string | undefined): number {
  return (priceRange && PRICE_TIER_RANK[priceRange]) || Number.POSITIVE_INFINITY;
}

export function compareVenueEntries(
  a: SortableVenueEntry,
  b: SortableVenueEntry,
  sortMode: SortMode
): number {
  switch (sortMode) {
    case 'closest': {
      const aHasDist = typeof a.distance === 'number' && !Number.isNaN(a.distance);
      const bHasDist = typeof b.distance === 'number' && !Number.isNaN(b.distance);
      if (aHasDist && bHasDist) {
        if (a.distance! !== b.distance!) return a.distance! - b.distance!;
        return b.stack.rawPercentValue - a.stack.rawPercentValue;
      }
      if (aHasDist) return -1;
      if (bHasDist) return 1;
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
    }
    case 'rating-desc': {
      const aHasRating = typeof a.venue.rating === 'number' && !Number.isNaN(a.venue.rating);
      const bHasRating = typeof b.venue.rating === 'number' && !Number.isNaN(b.venue.rating);
      if (aHasRating && bHasRating) {
        if (a.venue.rating! !== b.venue.rating!) {
          return b.venue.rating! - a.venue.rating!;
        }
        const aReviews = a.venue.reviewCount ?? 0;
        const bReviews = b.venue.reviewCount ?? 0;
        if (aReviews !== bReviews) {
          return bReviews - aReviews;
        }
        return b.stack.rawPercentValue - a.stack.rawPercentValue;
      }
      if (aHasRating) return -1;
      if (bHasRating) return 1;
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
    }
    case 'price-asc': {
      const priceDiff = getPriceTierRank(a.venue.priceRange) - getPriceTierRank(b.venue.priceRange);
      if (priceDiff !== 0) return priceDiff;
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
    }
    case 'name': {
      const nameDiff = a.venue.name.localeCompare(b.venue.name);
      if (nameDiff !== 0) return nameDiff;
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
    }
    case 'top-reward':
    default:
      return b.stack.rawPercentValue - a.stack.rawPercentValue;
  }
}

export function getSortBannerLabel(sortMode: SortMode, platformFilter: string): string {
  switch (sortMode) {
    case 'closest':
      return ' sorted by proximity';
    case 'rating-desc':
      return ' sorted by highest rating';
    case 'price-asc':
      return ' sorted by price (low to high)';
    case 'name':
      return ' sorted by name';
    case 'top-reward':
    default:
      return platformFilter !== 'all'
        ? ` sorted by highest ${getPlatformDisplayName(platformFilter)} reward`
        : ' sorted by highest reward';
  }
}
