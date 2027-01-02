import type { ProgramBadgeTone, RewardsProgram } from '../components/ProgramBadge';
import type { BiltReward, CardProfile, Recommendation, Venue } from '../types';
import { CATALOG_AS_OF, CATALOG_CHANGED_AT } from '../data/venues';
import {
  getEffectiveCardMultiplier,
  hasEstimatedHours,
  isBiltPointsCard,
  isOpenNow,
  isRentDayBoosted,
  isVerifiedBilt,
} from './calculator';
import { evaluateVenueFreshness, type VenueFreshnessEvaluation } from './freshness';

export interface ProgramBadgeDescriptor {
  program: RewardsProgram;
  label: string;
  tone?: ProgramBadgeTone;
  title?: string;
}

export type VenueHoursStatus = 'unverified' | 'open' | 'closed';

export interface BuildVenueProgramBadgesParams {
  venue: Venue;
  userCards: readonly CardProfile[];
  stack: Pick<Recommendation, 'primaryPlatform' | 'recommendedCardId' | 'recommendedCard'>;
  isRentDay: boolean;
  includeUnverifiedBilt?: boolean;
  freshnessEval?: VenueFreshnessEvaluation;
  asOf?: string | Date;
  now?: Date;
  changedAt?: string | Date;
}

export function resolveWinningCard(
  userCards: readonly CardProfile[],
  stack: Pick<Recommendation, 'recommendedCardId' | 'recommendedCard'>
): CardProfile | undefined {
  const activeCards = userCards.filter((c) => c.enabled !== false);
  return stack.recommendedCardId
    ? activeCards.find((c) => c.id === stack.recommendedCardId)
    : activeCards.find((c) => c.name === stack.recommendedCard);
}

export function buildBiltBadgeDescriptor(
  bilt: BiltReward,
  winningCard: CardProfile | undefined,
  stack: Pick<Recommendation, 'primaryPlatform'>,
  isRentDay: boolean,
  now?: Date
): ProgramBadgeDescriptor {
  const usingWinningBiltCard = Boolean(
    winningCard &&
      isBiltPointsCard(winningCard) &&
      stack.primaryPlatform !== 'inKind'
  );
  const showBiltRentDay = Boolean(
    usingWinningBiltCard && isRentDayBoosted(winningCard, isRentDay, now)
  );
  const isProxy = !isVerifiedBilt(bilt);
  const biltCardMultiplier =
    usingWinningBiltCard && winningCard
      ? getEffectiveCardMultiplier(winningCard, isRentDay, now)
      : 0;
  const rawMultText =
    usingWinningBiltCard && winningCard
      ? showBiltRentDay
        ? `${bilt.baseMultiplier + biltCardMultiplier}x Rent Day`
        : `${bilt.baseMultiplier + biltCardMultiplier}x`
      : `+${bilt.baseMultiplier}x`;
  const multText = `${isProxy ? '~' : ''}${rawMultText}`;
  const tone: ProgramBadgeTone = showBiltRentDay
    ? 'rent-day'
    : isProxy
      ? 'proxy'
      : 'default';

  return {
    program: 'Bilt',
    label: `Bilt ${multText}${isProxy ? ' · Unverified' : ''}`,
    tone,
    title: isProxy
      ? 'Unverified Bilt Dining listing — confirm enrollment in the Bilt app'
      : undefined,
  };
}

export function buildVenueProgramBadges({
  venue,
  userCards,
  stack,
  isRentDay,
  includeUnverifiedBilt = true,
  freshnessEval,
  asOf = CATALOG_AS_OF,
  now,
  changedAt,
}: BuildVenueProgramBadgesParams): ProgramBadgeDescriptor[] {
  const resolvedFreshness =
    freshnessEval ??
    evaluateVenueFreshness(
      venue,
      asOf,
      now,
      changedAt ?? (asOf === CATALOG_AS_OF ? CATALOG_CHANGED_AT : undefined)
    );

  if (resolvedFreshness.freshness === 'hidden') {
    return [];
  }

  const { visibleOffers } = resolvedFreshness;
  const badges: ProgramBadgeDescriptor[] = [];

  if (visibleOffers.inKind && venue.inKind) {
    badges.push({
      program: 'inKind',
      label: `inKind ${venue.inKind.bonusPercentage}%`,
    });
  }

  if (visibleOffers.seated && venue.seated) {
    const base = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
    const max = venue.seated.maxRewardPercentage;
    const rateLabel = max !== undefined && max > base ? `${base}% to ${max}%` : `${base}%`;
    badges.push({
      program: 'Seated',
      label: `Seated ${rateLabel}`,
    });
  }

  if (visibleOffers.bilt && venue.bilt && (includeUnverifiedBilt || isVerifiedBilt(venue.bilt))) {
    const winningCard = resolveWinningCard(userCards, stack);
    badges.push(buildBiltBadgeDescriptor(venue.bilt, winningCard, stack, isRentDay, now));
  }

  if (visibleOffers.blackbird && venue.blackbird) {
    badges.push({
      program: 'Blackbird',
      label: `Blackbird ${venue.blackbird.flyEarn} $FLY`,
    });
  }

  if (visibleOffers.resyRewards && venue.resyRewards) {
    badges.push({
      program: 'Resy Rewards',
      label: `Resy Rewards +${venue.resyRewards.bonusMultiplier || 4}x MR`,
    });
  }

  return badges;
}

export function resolveVenueHoursStatus(
  venue: Pick<Venue, 'hours' | 'hoursEstimated'>,
  isOpen?: boolean,
  now?: Date
): VenueHoursStatus {
  if (hasEstimatedHours(venue)) {
    return 'unverified';
  }
  const open = isOpen ?? isOpenNow(venue.hours, now);
  return open ? 'open' : 'closed';
}

export function formatVenueHoursLabel(status: VenueHoursStatus): string {
  switch (status) {
    case 'unverified':
      return 'Hours unverified';
    case 'open':
      return 'Open Now';
    case 'closed':
      return 'Closed';
  }
}

export function getPaymentMechanicLabel(
  stack: Pick<Recommendation, 'primaryPlatform'>,
  venue: Pick<Venue, 'seated' | 'bilt'>
): string {
  switch (stack.primaryPlatform) {
    case 'inKind':
      return 'Pay In-App at Table';
    case 'Seated':
      return venue.seated?.bookingRequired === true
        ? 'Book in Seated + Linked Card'
        : 'Activate Monthly + Linked Card';
    case 'Bilt':
      return isVerifiedBilt(venue.bilt)
        ? 'Swipe Any Linked Card'
        : 'Confirm in Bilt App + Linked Card';
    case 'Blackbird':
      return 'NFC Puck Tap / In-App Pay';
    case 'Resy Rewards':
      return 'Book in Resy Rewards Tab';
    default:
      return 'Pay Directly with Card';
  }
}
