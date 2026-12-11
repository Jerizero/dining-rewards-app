import { Venue, OperatingHours, CardProfile, Recommendation } from '../types';

export function isOpenNow(hours: OperatingHours[], date: Date = new Date()): boolean {
  if (!hours || hours.length === 0) return true;

  const dayOfWeek = date.getDay();
  const currentHourDecimal = date.getHours() + date.getMinutes() / 60;

  for (const schedule of hours) {
    if (schedule.days.includes(dayOfWeek)) {
      if (currentHourDecimal >= schedule.openHour && currentHourDecimal <= schedule.closeHour) {
        return true;
      }
    }
    const yesterday = (dayOfWeek + 6) % 7;
    if (schedule.days.includes(yesterday) && schedule.closeHour > 24.0) {
      const carriedOverClose = schedule.closeHour - 24.0;
      if (currentHourDecimal <= carriedOverClose) {
        return true;
      }
    }
  }

  return false;
}

export function formatHours(hours: OperatingHours[]): string {
  if (!hours || hours.length === 0) return 'Hours variable';
  const first = hours[0];
  const fmt = (h: number) => {
    const norm = h >= 24 ? h - 24 : h;
    const hour = Math.floor(norm);
    const min = Math.round((norm - hour) * 60);
    const period = h >= 12 && h < 24 ? 'PM' : 'AM';
    const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${displayHour}:${min < 10 ? '0' : ''}${min} ${period}`;
  };
  return `${fmt(first.openHour)} to ${fmt(first.closeHour)}`;
}

export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 3958.8; // miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(miles: number): string {
  if (miles < 0.1) return 'Steps away';
  if (miles < 1.0) {
    const mins = Math.round(miles * 20);
    return `${miles.toFixed(1)} mi (${mins} min walk)`;
  }
  return `${miles.toFixed(1)} mi`;
}

function pointCentsPerPoint(pointType: CardProfile['pointType']): number {
  switch (pointType) {
    case 'Amex MR':
    case 'Chase UR':
      return 2;
    case 'Bilt Points':
    case 'CapOne Miles':
      return 1.8;
    case 'Cash Back':
      return 1;
    default: {
      // Handle abbreviated test fixtures like 'MR' or 'Bilt'
      const normalized = String(pointType).toLowerCase();
      if (normalized.includes('mr') || normalized.includes('ur')) return 2;
      if (normalized.includes('bilt') || normalized.includes('mile')) return 1.8;
      if (normalized.includes('cash')) return 1;
      return 1.5;
    }
  }
}

function shortCardName(card: CardProfile): string {
  if (card.id === 'bilt') return 'Bilt Card';
  if (card.id === 'amex-gold') return 'Amex Gold';
  if (card.id === 'csr') return 'Chase Sapphire';
  if (card.id === 'robinhood') return 'Robinhood Gold';
  return card.name;
}

export function calculateBestStack(
  venue: Venue,
  cards: CardProfile[],
  isRentDay: boolean
): Recommendation {
  const activeCards = cards.filter((c) => c.enabled !== false);

  const activeBiltCard = activeCards.find((c) => c.id === 'bilt');
  const activeAmexGold = activeCards.find((c) => c.id === 'amex-gold');

  // Evaluate every active card's dining return to pick the best dining card for today
  const evaluatedCards = activeCards.map((card) => {
    const isBiltRentDay = card.id === 'bilt' && isRentDay;
    const multiplier = isBiltRentDay ? (card.rentDayMultiplier || 6) : card.diningMultiplier;
    const pct = Math.round(multiplier * pointCentsPerPoint(card.pointType));
    return { card, multiplier, pct, isBiltRentDay };
  });
  evaluatedCards.sort((a, b) => b.pct - a.pct || b.multiplier - a.multiplier);

  const bestCardEntry = evaluatedCards[0] ?? null;
  const hasActiveCard = bestCardEntry !== null;
  const useBiltCard = Boolean(bestCardEntry && bestCardEntry.card.id === 'bilt');

  const bestDiningCard = bestCardEntry ? bestCardEntry.card.name : 'Any dining card';
  const bestDiningCardShort = bestCardEntry ? shortCardName(bestCardEntry.card) : 'your dining card';
  const bestDiningCardMult = bestCardEntry ? bestCardEntry.multiplier : 0;
  const bestDiningCardPct = bestCardEntry ? bestCardEntry.pct : 0;
  const bestCardPointType = bestCardEntry ? bestCardEntry.card.pointType : '';
  const defaultCardPoints = bestCardEntry
    ? useBiltCard
      ? `${bestDiningCardMult}x ${bestCardPointType}${isRentDay ? ' (Rent Day 2x, 1k pt cap)' : ''}`
      : `${bestDiningCardMult}x ${bestCardPointType}`
    : 'standard card earn';

  const biltDiningBonusPts = venue.bilt?.available ? venue.bilt.baseMultiplier : 0;
  const biltDiningBonusPct = Math.round(biltDiningBonusPts * 1.8);

  const candidates: Recommendation[] = [];

  // 1. inKind
  if (venue.inKind?.available) {
    const bonus = venue.inKind.bonusPercentage;
    const rawVal = bonus + (hasActiveCard ? 6 : 0);
    candidates.push({
      primaryPlatform: 'inKind',
      headline: `Save ${bonus}% upfront with inKind`,
      directive: hasActiveCard
        ? `Pay in-app with inKind credit (${bonus}% bonus + card earn on credit purchase)`
        : `Pay in-app with inKind credit (${bonus}% bonus)`,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Pay check in the inKind app for ${bonus}% bonus credit`,
        hasActiveCard
          ? `Buy discounted inKind credit (e.g. Costco / promos) with ${bestDiningCardShort} to stack upfront savings`
          : 'Buy discounted inKind credit (e.g. Costco / promos) to stack upfront savings',
      ],
    });
  }

  // 2. Seated (stacks automatically with card earn + Bilt Neighborhood Dining when linked!)
  if (venue.seated?.available) {
    const reward = venue.seated.rewardPercentage;
    const stackBilt = biltDiningBonusPts > 0;
    const rawVal = reward + bestDiningCardPct + (stackBilt ? biltDiningBonusPct : 0);
    const cardClause = stackBilt
      ? `${bestDiningCardShort} (linked in Bilt for +${biltDiningBonusPts}x)`
      : bestDiningCardShort;
    const directive = venue.seated.bookingRequired
      ? `Book via Seated, pay with ${cardClause}, upload receipt`
      : `Pay with ${cardClause}, then upload receipt to Seated`;
    const details = [
      `${reward}% back via Seated in brand gift cards (Amazon, Lyft, Uber)`,
      hasActiveCard
        ? `${defaultCardPoints} from ${bestDiningCardShort}`
        : 'Enable a card in Wallet to include your card dining multiplier',
    ];
    if (stackBilt) {
      details.push(`+${biltDiningBonusPts}x Bilt Neighborhood Dining bonus auto-stacks when ${bestDiningCardShort} is linked in Bilt Wallet`);
    }
    candidates.push({
      primaryPlatform: 'Seated',
      headline: `Get ${reward}% back via Seated`,
      directive,
      effectiveValue: `~${rawVal}% back`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details,
    });
  }

  // 3. Resy Rewards (+4x MR with enrolled Amex Gold = 8x total, stackable with Bilt Neighborhood Dining)
  if (venue.resyRewards?.available) {
    const resyBonus = venue.resyRewards.bonusMultiplier || 4;
    const biltClause = biltDiningBonusPts > 0 ? ` (+${biltDiningBonusPts}x Bilt if linked)` : '';
    if (activeAmexGold) {
      const amexShort = shortCardName(activeAmexGold);
      const totalMr = activeAmexGold.diningMultiplier + resyBonus;
      const rawVal = Math.round(totalMr * 2) + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
      candidates.push({
        primaryPlatform: 'Resy Rewards',
        headline: `Up to ${totalMr}x Amex MR via Resy Rewards`,
        directive: `Book in Resy iOS Rewards tab, pay with enrolled ${amexShort}${biltClause}`,
        effectiveValue: `${totalMr}x MR (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: activeAmexGold.name,
        details: [
          `Enroll ${amexShort} in Resy Rewards and book via the Resy Rewards tab for +${resyBonus}x bonus MR on food & beverage`,
          `Stacks with standard ${activeAmexGold.diningMultiplier}x ${amexShort} dining = ${totalMr}x Membership Rewards`,
        ],
      });
    } else {
      const rawVal = Math.round(resyBonus * 2) + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
      candidates.push({
        primaryPlatform: 'Resy Rewards',
        headline: `Resy Rewards: +${resyBonus}x bonus Membership Rewards`,
        directive: `Book in Resy iOS Rewards tab with an enrolled Amex card (+${resyBonus}x bonus)${biltClause}`,
        effectiveValue: `+${resyBonus}x bonus (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: 'Enrolled Amex card',
        details: [
          `Book via the Resy Rewards tab and pay with an enrolled Amex card for +${resyBonus}x bonus Membership Rewards on food & beverage`,
          hasActiveCard
            ? `No eligible Amex card enabled in Wallet — or pay directly with ${bestDiningCardShort} (${defaultCardPoints})`
            : 'Enable an eligible Amex card in Wallet to include its base dining earn',
        ],
      });
    }
  }

  // 4. Bilt Neighborhood Dining (auto-stacks with ANY linked active card)
  if (venue.bilt?.available) {
    const basePts = venue.bilt.baseMultiplier;
    const rawVal = Math.round(basePts * 1.8) + bestDiningCardPct;

    if (!hasActiveCard) {
      candidates.push({
        primaryPlatform: 'Bilt',
        headline: `+${basePts}x Bilt Neighborhood Dining`,
        directive: `Link a dining card in Bilt Wallet for +${basePts}x Bilt bonus`,
        effectiveValue: `+${basePts}x Bilt (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: 'Any linked dining card',
        details: [
          `+${basePts}x Bilt Neighborhood Dining bonus automatically via any linked card`,
          'Enable a card in Wallet to include your card dining multiplier',
        ],
      });
    } else {
      const totalPts = basePts + bestDiningCardMult;
      const biltCardRentDayActive = useBiltCard && isRentDay;
      const directive = useBiltCard
        ? `Pay with Bilt Card (${biltCardRentDayActive ? 'Rent Day 2x, 1k bonus pt cap' : `${totalPts}x total Bilt pts`})`
        : `Pay with ${bestDiningCardShort} linked in Bilt Wallet (${bestDiningCardMult}x ${bestCardPointType} + ${basePts}x Bilt)`;
      const secondaryDetail = useBiltCard
        ? `Earns ${bestDiningCardMult}x from Bilt Card (${biltCardRentDayActive ? 'Double Points on Rent Day, capped at 1,000 bonus pts / ~$333 spend' : `${activeBiltCard?.diningMultiplier ?? bestDiningCardMult}x standard dining`})`
        : activeBiltCard
          ? `Earns ${bestDiningCardMult}x ${bestCardPointType} from linked ${bestDiningCardShort} (beats ${activeBiltCard.diningMultiplier}x Bilt Card on non-Rent Days)`
          : `Earns ${bestDiningCardMult}x ${bestCardPointType} from linked ${bestDiningCardShort}`;
      candidates.push({
        primaryPlatform: 'Bilt',
        headline: biltCardRentDayActive
          ? `Rent Day Peak: ${totalPts}x Bilt Points`
          : `${totalPts}x combined (${bestDiningCardShort} + Bilt Dining)`,
        directive,
        effectiveValue: `${totalPts}x (~${rawVal}%)`,
        rawPercentValue: rawVal,
        recommendedCard: bestDiningCard,
        details: [
          `+${basePts}x Bilt Neighborhood Dining bonus automatically via linked card`,
          secondaryDetail,
        ],
      });
    }
  }

  // 5. Blackbird
  if (venue.blackbird?.available) {
    const fly = venue.blackbird.flyEarn;
    const rawVal = 12 + (biltDiningBonusPts > 0 ? biltDiningBonusPct : 0);
    candidates.push({
      primaryPlatform: 'Blackbird',
      headline: `Earn ${fly} $FLY + In-app perk`,
      directive: `Tap Blackbird puck at host/table, pay with ${bestDiningCardShort}`,
      effectiveValue: `${fly} $FLY (~${rawVal}%)`,
      rawPercentValue: rawVal,
      recommendedCard: bestDiningCard,
      details: [
        `Check in via Blackbird at table/counter to earn ${fly} $FLY`,
        venue.blackbird.perkTitle ? `Perk: ${venue.blackbird.perkTitle}` : 'Counts toward Blackbird status perks',
      ],
    });
  }

  // If no platform, direct card
  if (candidates.length === 0) {
    if (!hasActiveCard) {
      return {
        primaryPlatform: 'Direct Card',
        headline: 'Pay directly with your dining card',
        directive: 'Pay directly with your preferred dining card (no cards enabled in Wallet)',
        effectiveValue: 'Standard earn',
        rawPercentValue: 0,
        recommendedCard: 'Any dining card',
        details: [
          'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
          'Enable cards in Wallet to calculate personalized dining multipliers',
        ],
      };
    }

    return {
      primaryPlatform: 'Direct Card',
      headline: 'Pay directly with highest multiplier card',
      directive: `Pay directly with ${bestDiningCardShort} (${defaultCardPoints})`,
      effectiveValue: `~${bestDiningCardPct}% back`,
      rawPercentValue: bestDiningCardPct,
      recommendedCard: bestDiningCard,
      details: [
        'Not currently enrolled on inKind, Seated, Bilt, or Blackbird',
        `Use ${bestDiningCardShort} for ${defaultCardPoints}`,
      ],
    };
  }

  // Sort candidates by highest rawPercentValue
  candidates.sort((a, b) => b.rawPercentValue - a.rawPercentValue);
  const winner = candidates[0];

  // If there are other available platforms, append arbitrage comparison note!
  if (candidates.length > 1) {
    const runnersUp = candidates.slice(1).map((c) => `${c.primaryPlatform} (${c.effectiveValue})`).join(', ');
    winner.details.push(`Also on: ${runnersUp}.`);
  }

  return winner;
}
