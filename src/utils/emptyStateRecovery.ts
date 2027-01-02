import type { CuisineType, Neighborhood, Venue } from '../types';
import { getPlatformDisplayName, isBiltEligible, isOpenNow, isVenueStackable } from './calculator';
import { normalizeNeighborhood } from './neighborhoods';
import {
  buildVenueSearchText,
  matchesSearchTokens,
  tokenizeSearchQuery,
  type VenueSearchIndex,
} from './search';
import type { PlatformMatchMode } from './storage';

export interface VenueFilterCriteria {
  hiddenIdSet: ReadonlySet<string>;
  selectedCuisine: CuisineType;
  selectedNeighborhood: Neighborhood;
  platformFilter: string;
  selectedPlatforms?: readonly string[];
  platformMatchMode?: PlatformMatchMode;
  stackableOnly?: boolean;
  includeUnverifiedBilt?: boolean;
  searchQuery: string;
  openNowOnly: boolean;
}

export type RecoveryActionKind =
  | 'openNow'
  | 'unverifiedBilt'
  | 'neighborhood'
  | 'cuisine'
  | 'platform'
  | 'stackable'
  | 'search'
  | 'hidden';

interface RecoveryAction {
  kind: RecoveryActionKind;
  label: string;
  count: number;
}

export interface EmptyStateRecoveryResult {
  heading: string;
  diagnostic: string;
  actions: RecoveryAction[];
  hiddenMatchCount: number;
  hiddenMatchIds: string[];
  hasFilterConstraint: boolean;
}

const ACTION_TIE_ORDER: Record<RecoveryActionKind, number> = {
  openNow: 0,
  unverifiedBilt: 1,
  platform: 2,
  stackable: 3,
  neighborhood: 4,
  cuisine: 5,
  search: 6,
  hidden: 7,
};

const MAX_SEARCH_LABEL_LENGTH = 20;

export function matchesPlatformFilter(
  venue: Venue,
  platformFilter: string,
  includeUnverifiedBilt = false
): boolean {
  if (platformFilter === 'inKind') return Boolean(venue.inKind?.available);
  if (platformFilter === 'Seated') return Boolean(venue.seated?.available);
  if (platformFilter === 'Bilt') return isBiltEligible(venue.bilt, includeUnverifiedBilt);
  if (platformFilter === 'Blackbird') return Boolean(venue.blackbird?.available);
  if (platformFilter === 'Resy Rewards') return Boolean(venue.resyRewards?.available);
  return true;
}

function getEffectivePlatforms(
  criteria: Pick<VenueFilterCriteria, 'platformFilter' | 'selectedPlatforms'>
): readonly string[] {
  if (criteria.selectedPlatforms !== undefined) return criteria.selectedPlatforms;
  return criteria.platformFilter && criteria.platformFilter !== 'all'
    ? [criteria.platformFilter]
    : [];
}

export function matchesPlatformsFilter(
  venue: Venue,
  platforms: readonly string[],
  matchMode: PlatformMatchMode = 'all',
  includeUnverifiedBilt = false
): boolean {
  if (platforms.length === 0) return true;
  return matchMode === 'any'
    ? platforms.some((p) => matchesPlatformFilter(venue, p, includeUnverifiedBilt))
    : platforms.every((p) => matchesPlatformFilter(venue, p, includeUnverifiedBilt));
}

function isVenueSearchIndex(
  source: ReadonlyMap<string, string> | VenueSearchIndex
): source is VenueSearchIndex {
  return typeof source.size === 'function';
}

export function matchesVenueStaticFilters(
  venue: Venue,
  criteria: Omit<VenueFilterCriteria, 'openNowOnly' | 'searchQuery'>,
  searchTokens: readonly string[],
  venueSearchText: string | VenueSearchIndex
): boolean {
  if (criteria.hiddenIdSet.has(venue.id)) return false;
  if (criteria.selectedCuisine !== 'All' && venue.cuisine !== criteria.selectedCuisine) return false;
  if (
    criteria.selectedNeighborhood !== 'All' &&
    normalizeNeighborhood(venue.neighborhood) !== criteria.selectedNeighborhood
  ) {
    return false;
  }
  if (
    !matchesPlatformsFilter(
      venue,
      getEffectivePlatforms(criteria),
      criteria.platformMatchMode,
      criteria.includeUnverifiedBilt === true
    )
  ) {
    return false;
  }
  if (searchTokens.length > 0) {
    const haystack =
      typeof venueSearchText === 'string' ? venueSearchText : venueSearchText.get(venue);
    if (!matchesSearchTokens(haystack, searchTokens)) {
      return false;
    }
  }
  return true;
}

function pluralizeSpot(count: number): string {
  return count === 1 ? 'spot' : 'spots';
}

export function truncateSearchLabel(query: string, maxLength = MAX_SEARCH_LABEL_LENGTH): string {
  const collapsed = query.trim().replace(/\s+/g, ' ');
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function buildSubjectPhrase(
  criteria: VenueFilterCriteria,
  truncatedSearch: string,
  count?: number
): string {
  const effectivePlatforms = getEffectivePlatforms(criteria);
  const stackablePrefix = criteria.stackableOnly ? 'stackable ' : '';
  const spotWord = count === undefined ? 'spots' : pluralizeSpot(count);
  const parts: string[] = [
    criteria.selectedCuisine !== 'All'
      ? `${stackablePrefix}${criteria.selectedCuisine} ${spotWord}`
      : `${stackablePrefix}${spotWord}`,
  ];
  if (truncatedSearch) {
    parts.push(`matching "${truncatedSearch}"`);
  }
  if (criteria.selectedNeighborhood !== 'All') {
    parts.push(`in ${criteria.selectedNeighborhood}`);
  }
  if (effectivePlatforms.length > 0) {
    const joiner = criteria.platformMatchMode === 'any' ? ' or ' : ' + ';
    const formatPlatform = (platform: string) =>
      platform === 'Bilt' && !criteria.includeUnverifiedBilt
        ? `verified ${getPlatformDisplayName(platform)}`
        : getPlatformDisplayName(platform);
    parts.push(`on ${effectivePlatforms.map(formatPlatform).join(joiner)}`);
  }
  return parts.join(' ');
}

function buildHeadingCopy(hiddenMatchCount: number, hasFilterConstraint: boolean): string {
  if (hiddenMatchCount > 0) {
    if (!hasFilterConstraint) {
      return 'All spots are hidden';
    }
    return hiddenMatchCount === 1
      ? '1 matching spot is hidden'
      : `${hiddenMatchCount} matching spots are hidden`;
  }
  if (!hasFilterConstraint) {
    return 'No spots available';
  }
  return 'No spots match your filters';
}

function buildDiagnosticCopy(
  criteria: VenueFilterCriteria,
  truncatedSearch: string,
  actions: readonly RecoveryAction[],
  hiddenMatchCount: number,
  hasFilterConstraint: boolean
): string {
  const subject = buildSubjectPhrase(criteria, truncatedSearch);

  if (hiddenMatchCount > 0) {
    if (!hasFilterConstraint) {
      return `All ${hiddenMatchCount} matching ${hiddenMatchCount === 1 ? 'spot is' : 'spots are'} currently hidden. Unhide ${hiddenMatchCount === 1 ? 'it' : 'them'} to restore your list.`;
    }
    const hiddenSubject = buildSubjectPhrase(criteria, truncatedSearch, hiddenMatchCount);
    const openSuffix = criteria.openNowOnly ? ' open right now' : '';
    const verb = hiddenMatchCount === 1 ? 'is' : 'are';
    const pronoun = hiddenMatchCount === 1 ? 'it' : 'them';
    return `${hiddenMatchCount} ${hiddenSubject}${openSuffix} ${verb} currently hidden. Unhide ${pronoun} to see ${pronoun}.`;
  }

  if (actions.length > 0) {
    if (criteria.openNowOnly) {
      return `No ${subject} are open right now. Relax one filter to see matches:`;
    }
    return `No ${subject} were found. Relax one filter to see matches:`;
  }

  if (!hasFilterConstraint) {
    return 'No spots are available right now.';
  }

  if (criteria.openNowOnly) {
    return `No ${subject} are open right now, and relaxing any single filter still leaves no matches. Reset filters to start fresh.`;
  }
  return `No ${subject} were found, and relaxing any single filter still leaves no matches. Reset filters to start fresh.`;
}

/**
 * Computes counterfactual single-filter relaxation counts in one pass over `venues`
 * when `filteredVenues.length === 0`. Restricts `isOpenNow` evaluations to venues
 * with at most one non-time predicate miss.
 */
export function computeEmptyStateRecovery(
  venues: readonly Venue[],
  criteria: VenueFilterCriteria,
  now: Date = new Date(),
  venueSearchTextSource?: ReadonlyMap<string, string> | VenueSearchIndex,
  isVenueOpen: (venue: Venue, currentNow: Date) => boolean = (venue, currentNow) =>
    isOpenNow(venue.hours, currentNow)
): EmptyStateRecoveryResult {
  const searchTokens = tokenizeSearchQuery(criteria.searchQuery);
  const hasSearch = searchTokens.length > 0;
  const includeUnverifiedBilt = criteria.includeUnverifiedBilt === true;
  const hasHidden = criteria.hiddenIdSet.size > 0;
  const hasCuisine = criteria.selectedCuisine !== 'All';
  const hasNeighborhood = criteria.selectedNeighborhood !== 'All';
  const effectivePlatforms = getEffectivePlatforms(criteria);
  const canRecoverUnverifiedBilt = effectivePlatforms.includes('Bilt') && !includeUnverifiedBilt;
  const hasPlatform = effectivePlatforms.length > 0;
  const hasStackable = Boolean(criteria.stackableOnly);
  const hasFilterConstraint =
    hasCuisine || hasNeighborhood || hasPlatform || hasStackable || hasSearch || criteria.openNowOnly;

  const counts: Record<RecoveryActionKind, number> = {
    openNow: 0,
    unverifiedBilt: 0,
    neighborhood: 0,
    cuisine: 0,
    platform: 0,
    stackable: 0,
    search: 0,
    hidden: 0,
  };
  const hiddenMatchIds: string[] = [];

  for (const venue of venues) {
    let missKind: Exclude<RecoveryActionKind, 'openNow' | 'unverifiedBilt'> | null = null;
    let cheapMissCount = 0;

    if (hasHidden && criteria.hiddenIdSet.has(venue.id)) {
      missKind = 'hidden';
      cheapMissCount += 1;
    }
    if (hasCuisine && venue.cuisine !== criteria.selectedCuisine) {
      if (cheapMissCount >= 1) continue;
      missKind = 'cuisine';
      cheapMissCount += 1;
    }
    if (
      hasNeighborhood &&
      normalizeNeighborhood(venue.neighborhood) !== criteria.selectedNeighborhood
    ) {
      if (cheapMissCount >= 1) continue;
      missKind = 'neighborhood';
      cheapMissCount += 1;
    }
    if (
      hasPlatform &&
      !matchesPlatformsFilter(venue, effectivePlatforms, criteria.platformMatchMode, includeUnverifiedBilt)
    ) {
      if (cheapMissCount >= 1) continue;
      missKind = 'platform';
      cheapMissCount += 1;
    }
    if (hasStackable && !isVenueStackable(venue, { now, includeUnverifiedBilt: criteria.includeUnverifiedBilt })) {
      if (cheapMissCount >= 1) continue;
      missKind = 'stackable';
      cheapMissCount += 1;
    }
    if (hasSearch) {
      const searchText = !venueSearchTextSource
        ? buildVenueSearchText(venue)
        : isVenueSearchIndex(venueSearchTextSource)
          ? venueSearchTextSource.get(venue)
          : venueSearchTextSource.get(venue.id) ?? buildVenueSearchText(venue);
      if (!matchesSearchTokens(searchText, searchTokens)) {
        if (cheapMissCount >= 1) continue;
        missKind = 'search';
        cheapMissCount += 1;
      }
    }

    if (cheapMissCount === 0) {
      if (criteria.openNowOnly && !isVenueOpen(venue, now)) {
        counts.openNow += 1;
      }
      continue;
    }

    // cheapMissCount === 1
    if (criteria.openNowOnly && !isVenueOpen(venue, now)) {
      continue;
    }
    if (missKind) {
      counts[missKind] += 1;
      if (
        missKind === 'platform' &&
        canRecoverUnverifiedBilt &&
        matchesPlatformsFilter(venue, effectivePlatforms, criteria.platformMatchMode, true)
      ) {
        counts.unverifiedBilt += 1;
      }
      if (missKind === 'hidden') {
        hiddenMatchIds.push(venue.id);
      }
    }
  }

  const truncatedSearch = hasSearch ? truncateSearchLabel(criteria.searchQuery) : '';
  const actions: RecoveryAction[] = [];

  if (counts.openNow > 0) {
    actions.push({
      kind: 'openNow',
      label: `Turn off Open Now (${counts.openNow} ${pluralizeSpot(counts.openNow)})`,
      count: counts.openNow,
    });
  }
  if (counts.unverifiedBilt > 0) {
    actions.push({
      kind: 'unverifiedBilt',
      label: `Include unverified Bilt (${counts.unverifiedBilt} ${pluralizeSpot(counts.unverifiedBilt)})`,
      count: counts.unverifiedBilt,
    });
  }
  if (counts.platform > 0) {
    actions.push({
      kind: 'platform',
      label: `All programs (${counts.platform} ${pluralizeSpot(counts.platform)})`,
      count: counts.platform,
    });
  }
  if (counts.stackable > 0) {
    actions.push({
      kind: 'stackable',
      label: `Turn off Stackable (2+) (${counts.stackable} ${pluralizeSpot(counts.stackable)})`,
      count: counts.stackable,
    });
  }
  if (counts.neighborhood > 0) {
    actions.push({
      kind: 'neighborhood',
      label: `All areas (${counts.neighborhood} ${pluralizeSpot(counts.neighborhood)})`,
      count: counts.neighborhood,
    });
  }
  if (counts.cuisine > 0) {
    actions.push({
      kind: 'cuisine',
      label: `All cuisines (${counts.cuisine} ${pluralizeSpot(counts.cuisine)})`,
      count: counts.cuisine,
    });
  }
  if (counts.search > 0) {
    actions.push({
      kind: 'search',
      label: `Clear "${truncatedSearch}" (${counts.search} ${pluralizeSpot(counts.search)})`,
      count: counts.search,
    });
  }
  if (counts.hidden > 0) {
    actions.push({
      kind: 'hidden',
      label: `View ${counts.hidden} hidden ${counts.hidden === 1 ? 'match' : 'matches'}`,
      count: counts.hidden,
    });
  }

  actions.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return ACTION_TIE_ORDER[a.kind] - ACTION_TIE_ORDER[b.kind];
  });

  return {
    heading: buildHeadingCopy(counts.hidden, hasFilterConstraint),
    diagnostic: buildDiagnosticCopy(
      criteria,
      truncatedSearch,
      actions,
      counts.hidden,
      hasFilterConstraint
    ),
    actions,
    hiddenMatchCount: counts.hidden,
    hiddenMatchIds,
    hasFilterConstraint,
  };
}
