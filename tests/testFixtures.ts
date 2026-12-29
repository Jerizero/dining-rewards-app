import type { CardProfile, CuisineType, Neighborhood, SortMode, Venue } from '../src/types';

export interface FilterBarFixtureProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedCuisine: CuisineType;
  onCuisineChange: (c: CuisineType) => void;
  selectedNeighborhood: Neighborhood;
  onNeighborhoodChange: (n: Neighborhood) => void;
  neighborhoods?: readonly Neighborhood[];
  openNowOnly: boolean;
  onToggleOpenNow: () => void;
  platformFilter: string;
  onPlatformFilterChange: (p: string) => void;
  sortMode: SortMode;
  onSortModeChange: (m: SortMode) => void;
  locationLoading?: boolean;
  onResetFilters?: () => void;
}

const DEFAULT_CARDS: readonly CardProfile[] = [
  {
    id: 'amex-gold',
    name: 'American Express Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  },
  {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
    enabled: true,
  },
];

export function createVenue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: 'v-swagat',
    name: 'Swagat',
    neighborhood: 'Upper West Side',
    address: '411 Amsterdam Ave, New York, NY 10024',
    lat: 40.7834,
    lng: -73.9776,
    cuisine: 'Indian',
    priceRange: '$$',
    description: 'Classic Upper West Side Indian dining.',
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11, closeHour: 23 }],
    tags: [],
    rating: 4.3,
    reviewCount: 551,
    seated: { available: true, rewardPercentage: 30, bookingRequired: false },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    ...overrides,
  };
}

export function createCards(overrides?: readonly Partial<CardProfile>[]): CardProfile[] {
  if (!overrides) {
    return DEFAULT_CARDS.map((card) => ({ ...card }));
  }
  return overrides.map((override, index) => {
    const base =
      (override.id ? DEFAULT_CARDS.find((c) => c.id === override.id) : undefined) ??
      DEFAULT_CARDS[index] ??
      DEFAULT_CARDS[0];
    return { ...base, ...override };
  });
}

const noop = () => {};

export function createFilterBarProps(
  overrides: Partial<FilterBarFixtureProps> = {}
): FilterBarFixtureProps {
  return {
    searchQuery: '',
    onSearchChange: noop,
    selectedCuisine: 'All',
    onCuisineChange: noop,
    selectedNeighborhood: 'All',
    onNeighborhoodChange: noop,
    neighborhoods: ['All'],
    openNowOnly: false,
    onToggleOpenNow: noop,
    platformFilter: 'all',
    onPlatformFilterChange: noop,
    sortMode: 'top-reward',
    onSortModeChange: noop,
    ...overrides,
  };
}
