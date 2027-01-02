export type CuisineType = 
  | 'All'
  | 'Italian'
  | 'Japanese'
  | 'American'
  | 'French'
  | 'Mexican'
  | 'Mediterranean'
  | 'Korean'
  | 'Indian'
  | 'Thai'
  | 'Chinese'
  | 'Vietnamese'
  | 'Steakhouse'
  | 'Seafood'
  | 'Greek'
  | 'Spanish'
  | 'Middle Eastern'
  | 'Cocktails & Bar'
  | 'Bakery & Coffee';

export type OutsideNycRegion = 'New Jersey' | 'Westchester & Rockland' | 'Long Island' | 'Connecticut';

export interface NeighborhoodOption { value: Neighborhood; label: string; }
export interface NeighborhoodOptionGroup { label: string; options: NeighborhoodOption[]; }

export type Neighborhood =
  | 'All'
  | 'All NYC'
  | 'West Village'
  | 'SoHo'
  | 'East Village'
  | 'Lower East Side'
  | 'Williamsburg'
  | 'Flatiron'
  | 'Flatiron & NoMad'
  | 'Nolita'
  | 'Chinatown & Little Italy'
  | 'Chelsea'
  | 'Greenpoint'
  | 'Midtown'
  | "Hell's Kitchen"
  | 'Upper East Side'
  | 'Upper West Side'
  | 'Tribeca & FiDi'
  | 'DUMBO & Heights'
  | 'Park Slope & Boerum Hill'
  | 'Bushwick'
  | 'Astoria'
  | 'Long Island City'
  | 'Harlem'
  | 'Brooklyn'
  | 'Queens'
  | 'The Bronx'
  | 'Staten Island'
  | 'Gramercy & Murray Hill'
  | 'Greenwich Village'
  | 'Washington Heights & Inwood'
  | 'Outside NYC'
  | OutsideNycRegion
  | 'Area unknown'
  | (string & {});

export type SortMode = 'top-reward' | 'closest';

export type ViewMode = 'cards' | 'table';

export type DisplayMode = 'list' | 'map';

export interface FilteredVenueItem {
  venue: Venue;
  distance: number | undefined;
  stack: Recommendation;
  higherOverallStack?: Recommendation;
  isOpen: boolean;
}

export interface StackComponent {
  kind: 'platform' | 'card' | 'bonus';
  label: string;
  unverified?: boolean;
  rentDay?: boolean;
}

export interface OperatingHours {
  days: number[];
  openHour: number;
  closeHour: number;
}

export interface RewardTermMetadata {
  verifiedAt?: string;
  expiresAt?: string;
  capNote?: string;
}

export interface InKindReward extends RewardTermMetadata {
  available: boolean;
  bonusPercentage: number;
  tierNote?: string;
}

export interface SeatedReward extends RewardTermMetadata {
  available: boolean;
  rewardPercentage: number;
  baseRewardPercentage?: number;
  maxRewardPercentage?: number;
  activationRequired?: boolean;
  bookingRequired: boolean;
  notes?: string;
}

export interface BiltReward extends RewardTermMetadata {
  available: boolean;
  baseMultiplier: number;
  isNeighborhoodPartner: boolean;
  source?: 'curated' | 'rewards-network-proxy';
  verified?: boolean;
}

export interface BlackbirdReward extends RewardTermMetadata {
  available: boolean;
  flyEarn: number;
  perkTitle?: string;
  hasResyHook?: boolean;
  hasOpenTableHook?: boolean;
}

export interface ResyRewardsOffer extends RewardTermMetadata {
  available: boolean;
  bonusMultiplier: number; // 4 extra Membership Rewards points per dollar; up to 8x total on Amex Gold
  source?: string;
}

export interface Venue {
  id: string;
  name: string;
  neighborhood: Neighborhood;
  address: string;
  lat: number;
  lng: number;
  approximateLocation?: boolean;
  coordinatesApproximate?: boolean;
  cuisine: CuisineType;
  priceRange: '$' | '$$' | '$$$' | '$$$$';
  description: string;
  hours: OperatingHours[];
  hoursEstimated?: boolean;
  inKind?: InKindReward;
  seated?: SeatedReward;
  bilt?: BiltReward;
  blackbird?: BlackbirdReward;
  resyRewards?: ResyRewardsOffer;
  tags?: string[];
  rating?: number;
  reviewCount?: number;
  mapsUrl?: string;
  bookingUrl?: string;
}

export type PointType = 'Amex MR' | 'Chase UR' | 'Bilt Points' | 'Cash Back' | 'CapOne Miles';

export type PointValuations = Record<PointType, number>;

export interface CardProfile {
  id: string;
  name: string;
  diningMultiplier: number;
  rentDayMultiplier?: number;
  pointType: PointType;
  enabled?: boolean;
  isCustom?: boolean;
}

export interface RecommendationWarning {
  code: 'rent-day-cap' | 'offer-cap' | 'stale-terms' | 'unverified-proxy';
  label: string;
  detail: string;
}

export interface ProgramConflict {
  code: 'inkind-vs-card-linked' | 'seated-booking-vs-third-party';
  programs: [string, string];
  label: string;
  detail: string;
}

export type DiningProgram = 'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards';

export interface StackBreakdownLayer {
  label: string;
  formula: string;
  percentValue: number;
  kind: 'program' | 'card' | 'bonus';
}

export interface Recommendation {
  primaryPlatform: DiningProgram | 'Direct Card';
  headline: string;
  directive: string;
  effectiveValue: string;
  rawPercentValue: number; // For sorting by highest yield
  recommendedCard: string;
  recommendedCardId?: string;
  details: string[];
  breakdown: StackBreakdownLayer[];
  marginVsNextPct?: number;
  runnerUpPlatform?: Recommendation['primaryPlatform'];
  isExactTie?: boolean;
  warnings: RecommendationWarning[];
  conflicts: ProgramConflict[];
  freshness?: 'fresh' | 'muted' | 'hidden';
  stackComponents?: StackComponent[];
}
