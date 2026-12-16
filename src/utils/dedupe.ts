// JER-788 piece 3: collapse duplicate venue records in the data layer.
// Two rows are the same place when their normalized names match and either they sit
// within 300m of each other, or one of them has no street address (a name-as-address
// row is a geocoded centroid and carries no location value) within 2 miles - chains
// keep separate records because real locations have real street addresses.
// The richer record wins: a real street address beats a name-as-address row, then
// more reward programs, then the longer description. venues.json stays untouched
// (the generator owns it); the dropped rows are reported, never silently lost.

import { Venue } from '../types';
import { calculateDistance } from './calculator';

const DUPLICATE_RADIUS_MILES = 300 / 1609.34;
const CENTROID_RADIUS_MILES = 2;

export function normalizeVenueName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ nyc$/, '');
}

function hasStreetAddress(v: Venue): boolean {
  return /^\d+\s/.test(v.address.trim());
}

function programCount(v: Venue): number {
  return [v.inKind, v.seated, v.bilt, v.blackbird, v.resyRewards].filter((p) => p?.available).length;
}

function mergeProgram<T extends { available: boolean }>(winnerVal?: T, loserVal?: T): T | undefined {
  if (winnerVal?.available) return winnerVal;
  if (loserVal?.available) return loserVal;
  return winnerVal;
}

export function mergeVenues(winner: Venue, loser: Venue): Venue {
  const merged: Venue = { ...winner };

  const inKind = mergeProgram(winner.inKind, loser.inKind);
  if (inKind !== undefined) merged.inKind = inKind;

  const seated = mergeProgram(winner.seated, loser.seated);
  if (seated !== undefined) merged.seated = seated;

  const bilt = mergeProgram(winner.bilt, loser.bilt);
  if (bilt !== undefined) merged.bilt = bilt;

  const blackbird = mergeProgram(winner.blackbird, loser.blackbird);
  if (blackbird !== undefined) merged.blackbird = blackbird;

  const resyRewards = mergeProgram(winner.resyRewards, loser.resyRewards);
  if (resyRewards !== undefined) merged.resyRewards = resyRewards;

  if (!merged.bookingUrl && loser.bookingUrl) {
    merged.bookingUrl = loser.bookingUrl;
  }
  if (merged.rating === undefined && loser.rating !== undefined) {
    merged.rating = loser.rating;
  }
  if (merged.reviewCount === undefined && loser.reviewCount !== undefined) {
    merged.reviewCount = loser.reviewCount;
  }
  if (winner.tags || loser.tags) {
    merged.tags = Array.from(new Set([...(winner.tags ?? []), ...(loser.tags ?? [])]));
  }

  return merged;
}

export function richerVenue(a: Venue, b: Venue): Venue {
  const street = Number(hasStreetAddress(b)) - Number(hasStreetAddress(a));
  if (street !== 0) return street > 0 ? b : a;
  const programs = programCount(b) - programCount(a);
  if (programs !== 0) return programs > 0 ? b : a;
  return (b.description || '').length > (a.description || '').length ? b : a;
}

export interface DedupeDrop {
  keptId: string;
  droppedId: string;
  name: string;
}

export function dedupeVenues(venues: Venue[]): { venues: Venue[]; dropped: DedupeDrop[] } {
  const kept: Venue[] = [];
  const dropped: DedupeDrop[] = [];
  const byNormalizedName = new Map<string, number[]>();

  for (const v of venues) {
    const norm = normalizeVenueName(v.name);
    const bucket = byNormalizedName.get(norm);
    const vHasStreet = hasStreetAddress(v);

    let twinIndex = -1;
    if (bucket) {
      for (const idx of bucket) {
        const k = kept[idx];
        const miles = calculateDistance(k.lat, k.lng, v.lat, v.lng);
        if (
          miles <= DUPLICATE_RADIUS_MILES ||
          ((!hasStreetAddress(k) || !vHasStreet) && miles <= CENTROID_RADIUS_MILES)
        ) {
          twinIndex = idx;
          break;
        }
      }
    }

    if (twinIndex === -1) {
      const nextIndex = kept.length;
      kept.push(v);
      if (bucket) {
        bucket.push(nextIndex);
      } else {
        byNormalizedName.set(norm, [nextIndex]);
      }
      continue;
    }

    const winner = richerVenue(kept[twinIndex], v);
    const loser = winner === kept[twinIndex] ? v : kept[twinIndex];
    kept[twinIndex] = mergeVenues(winner, loser);
    dropped.push({ keptId: winner.id, droppedId: loser.id, name: winner.name });
  }
  return { venues: kept, dropped };
}
