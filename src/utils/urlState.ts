import type { CuisineType, Neighborhood, SortMode, Venue } from '../types';
import { normalizeNeighborhood } from './neighborhoods';

export const MANAGED_QUERY_KEYS = [
  'q',
  'area',
  'cuisine',
  'program',
  'open',
  'sort',
  'venue',
] as const;

const VALID_CUISINES: readonly CuisineType[] = [
  'All',
  'Italian',
  'Japanese',
  'Cocktails & Bar',
  'American',
  'French',
  'Mexican',
  'Mediterranean',
  'Korean',
  'Indian',
  'Thai',
  'Chinese',
  'Vietnamese',
  'Steakhouse',
  'Seafood',
  'Greek',
  'Spanish',
  'Middle Eastern',
  'Bakery & Coffee',
];

const CUISINE_BY_LOWER = new Map<string, CuisineType>(
  VALID_CUISINES.map((c) => [c.toLowerCase(), c])
);

const VALID_PROGRAMS = [
  'all',
  'inKind',
  'Seated',
  'Bilt',
  'Blackbird',
  'Resy Rewards',
] as const;

const PROGRAM_BY_LOWER = new Map<string, string>(
  VALID_PROGRAMS.map((p) => [p.toLowerCase(), p])
);

const VALID_SORT_MODES = new Set<SortMode>(['top-reward', 'closest']);

export interface SerializableUrlState {
  searchQuery: string;
  selectedNeighborhood: Neighborhood;
  selectedCuisine: CuisineType;
  platformFilter: string;
  openNowOnly: boolean;
  sortMode: SortMode;
  venueId: string | null;
}

export interface ParsedUrlState extends SerializableUrlState {
  hasValidUrlQuery: boolean;
  hasValidUrlArea: boolean;
  hasValidUrlCuisine: boolean;
  hasValidUrlProgram: boolean;
  hasValidUrlOpen: boolean;
  hasValidUrlSort: boolean;
}

export function parseUrlState(
  search: string,
  neighborhoodOptions: readonly Neighborhood[],
  venues: readonly Pick<Venue, 'id'>[]
): ParsedUrlState {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return {
      searchQuery: '',
      hasValidUrlQuery: false,
      selectedNeighborhood: 'All',
      hasValidUrlArea: false,
      selectedCuisine: 'All',
      hasValidUrlCuisine: false,
      platformFilter: 'all',
      hasValidUrlProgram: false,
      openNowOnly: false,
      hasValidUrlOpen: false,
      sortMode: 'top-reward',
      hasValidUrlSort: false,
      venueId: null,
    };
  }

  const rawQ = params.get('q');
  const searchQuery = rawQ ? rawQ.trim() : '';
  const hasValidUrlQuery = rawQ !== null;

  const rawArea = params.get('area');
  let selectedNeighborhood: Neighborhood = 'All';
  let hasValidUrlArea = false;
  if (rawArea && rawArea.trim().length > 0) {
    const normalized = normalizeNeighborhood(rawArea);
    if (normalized === 'All') {
      selectedNeighborhood = 'All';
      hasValidUrlArea = true;
    } else if (normalized && neighborhoodOptions.includes(normalized as Neighborhood)) {
      selectedNeighborhood = normalized as Neighborhood;
      hasValidUrlArea = true;
    }
  }

  const rawCuisine = params.get('cuisine')?.trim().toLowerCase() ?? '';
  const matchedCuisine = CUISINE_BY_LOWER.get(rawCuisine);
  const selectedCuisine: CuisineType = matchedCuisine ?? 'All';
  const hasValidUrlCuisine = matchedCuisine !== undefined;

  const rawProgram = params.get('program')?.trim().toLowerCase() ?? '';
  const matchedProgram = PROGRAM_BY_LOWER.get(rawProgram);
  const platformFilter = matchedProgram ?? 'all';
  const hasValidUrlProgram = matchedProgram !== undefined;

  const rawOpen = params.get('open')?.trim().toLowerCase() ?? '';
  const hasValidUrlOpen =
    rawOpen === '1' || rawOpen === 'true' || rawOpen === '0' || rawOpen === 'false';
  const openNowOnly = rawOpen === '1' || rawOpen === 'true';

  const rawSort = params.get('sort')?.trim() ?? '';
  const hasValidUrlSort = VALID_SORT_MODES.has(rawSort as SortMode);
  const sortMode: SortMode = hasValidUrlSort ? (rawSort as SortMode) : 'top-reward';

  const rawVenue = params.get('venue')?.trim() ?? '';
  const venueId =
    rawVenue && venues.some((v) => v.id === rawVenue) ? rawVenue : null;

  return {
    searchQuery,
    hasValidUrlQuery,
    selectedNeighborhood,
    hasValidUrlArea,
    selectedCuisine,
    hasValidUrlCuisine,
    platformFilter,
    hasValidUrlProgram,
    openNowOnly,
    hasValidUrlOpen,
    sortMode,
    hasValidUrlSort,
    venueId,
  };
}

export interface SerializeUrlStateOptions {
  includeDefaults?: boolean;
}

export function serializeUrlState(
  state: SerializableUrlState,
  currentSearch = '',
  options: SerializeUrlStateOptions = {}
): string {
  const { includeDefaults = false } = options;
  const params = new URLSearchParams(currentSearch);
  for (const key of MANAGED_QUERY_KEYS) {
    params.delete(key);
  }

  const trimmedQuery = state.searchQuery.trim();
  if (includeDefaults || trimmedQuery) {
    params.set('q', trimmedQuery);
  }
  if (includeDefaults) {
    params.set('area', state.selectedNeighborhood || 'All');
  } else if (state.selectedNeighborhood && state.selectedNeighborhood !== 'All') {
    params.set('area', state.selectedNeighborhood);
  }
  if (includeDefaults) {
    params.set('cuisine', state.selectedCuisine || 'All');
  } else if (state.selectedCuisine && state.selectedCuisine !== 'All') {
    params.set('cuisine', state.selectedCuisine);
  }
  if (includeDefaults) {
    params.set('program', state.platformFilter || 'all');
  } else if (state.platformFilter && state.platformFilter !== 'all') {
    params.set('program', state.platformFilter);
  }
  if (includeDefaults) {
    params.set('open', state.openNowOnly ? '1' : '0');
  } else if (state.openNowOnly) {
    params.set('open', '1');
  }
  if (includeDefaults) {
    const validSort =
      state.sortMode && VALID_SORT_MODES.has(state.sortMode) ? state.sortMode : 'top-reward';
    params.set('sort', validSort);
  } else if (state.sortMode && state.sortMode !== 'top-reward' && VALID_SORT_MODES.has(state.sortMode)) {
    params.set('sort', state.sortMode);
  }
  if (state.venueId) {
    params.set('venue', state.venueId);
  }

  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function buildShareUrl(
  baseHref: string,
  state: SerializableUrlState
): string {
  const url = new URL(baseHref);
  url.search = serializeUrlState(state, url.search, { includeDefaults: true });
  return url.toString();
}

export type ShareOutcome =
  | { status: 'shared' }
  | { status: 'copied' }
  | { status: 'cancelled' }
  | { status: 'error' };

export interface SharePayload {
  url: string;
  title: string;
  text?: string;
}

export async function copyUrlToClipboard(url: string): Promise<'copied' | 'error'> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(url);
      return 'copied';
    } catch {
      return 'error';
    }
  }
  return 'error';
}

export async function shareOrCopyUrl(payload: SharePayload): Promise<ShareOutcome> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;

  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return { status: 'shared' };
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Fall through to clipboard fallback when Web Share is rejected for other reasons.
    }
  }

  const copyStatus = await copyUrlToClipboard(payload.url);
  return { status: copyStatus };
}
