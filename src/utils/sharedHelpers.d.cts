import type { Neighborhood } from '../types';

export const NEIGHBORHOOD_ALIASES: Record<string, Neighborhood>;
export function normalizeVenueName(name: string): string;
export function validateHttpUrl(raw: unknown): string | undefined;
export function normalizeNeighborhood(raw: string): string;
