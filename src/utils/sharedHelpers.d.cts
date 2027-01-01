import type { Neighborhood } from '../types';

export const NEIGHBORHOOD_ALIASES: Record<string, Neighborhood>;
export function foldDiacritics(value: string): string;
export function normalizeVenueName(name: string): string;
export type BookingProviderName = 'Resy' | 'OpenTable' | 'Yelp' | 'SevenRooms' | 'Google' | 'Tock' | 'Toast';
export function validateHttpUrl(raw: unknown): string | undefined;
export function sanitizeBookingUrl(raw: unknown): string | undefined;
export function getBookingProviderName(raw: unknown): BookingProviderName | undefined;
export function normalizeNeighborhood(raw: string): string;
