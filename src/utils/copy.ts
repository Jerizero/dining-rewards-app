export const COPY = {
  biltUnverifiedDesc:
    'Listing not yet confirmed directly with Bilt. Confirm enrollment in the Bilt app, then pay with any linked card',
  biltUnverifiedTooltip:
    'Unverified listing — confirm enrollment in the Bilt app before dining',
  biltUnverifiedDetailNote: 'unverified — confirm enrollment in the Bilt app',
  blackbirdMechanicLabel: 'Tap phone on Blackbird reader or pay in app',
  blackbirdMechanicDesc:
    'Tap phone on the Blackbird reader at the host stand or table, or pay in the Blackbird app',
  blackbirdDirectivePrefix: 'Tap phone on Blackbird reader or pay in app',
  rentDayCapPrefix: 'Rent Day point limit: ',
  capNotePrefix: 'Cap Note: ',
  mobileRentDayLabel: 'Rent Day',
} as const;

export function formatFlyPoints(amount: number): string {
  return `${amount} FLY points`;
}

export function normalizeDinerCopy(text: string): string {
  return text.replace(/\$FLY(?:\s+points)?\b/gi, 'FLY points');
}

export function formatAmexPointsMultiplier(multiplier: number, prefix = ''): string {
  return `${prefix}${multiplier}x Amex points`;
}

export function formatCheckedDate(isoDate: string, isMuted = false): string {
  const mmdd = /^\d{4}-\d{2}-\d{2}/.test(isoDate)
    ? isoDate.slice(5, 10).replace('-', '/')
    : isoDate;
  return `Checked ${mmdd}${isMuted ? ' · re-verify' : ''}`;
}

export function formatWarningPrefix(code: string): string {
  return code === 'rent-day-cap' ? COPY.rentDayCapPrefix : COPY.capNotePrefix;
}

export function formatFeedbackTarget(
  surface: 'venue-card' | 'venue-detail' | 'header',
  itemLabel?: string
): string {
  if (surface === 'venue-card' || surface === 'venue-detail') {
    return itemLabel?.trim() || 'this restaurant';
  }
  return 'Dining Arbitrage';
}
